import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MOUSE_CONFIG,
  DEFAULT_PROFILES,
  HID_COLLECTIONS,
  MOUSE_PID_DONGLE,
  MOUSE_PID_WIRED,
  MOUSE_VID,
  REPORT_ID_TX,
} from '../protocol/constants';
import {
  buildButtonMapUpdate,
  buildDpiSensorInner,
  buildHandshakeInner,
  buildLightPowerDebounceInner,
  buildPollingInner,
  parseInputReport,
  toWebHidReport04Payload,
  wrapFrame64,
} from '../protocol/mouseProtocol';
import { parseProfileConfig } from '../protocol/profileConfig';
import type {
  ConnectionMode,
  HidDeviceSummary,
  MouseConfig,
  MouseLiveStatus,
  MouseProfile,
  MouseReading,
  PacketLogEntry,
  SyncState,
} from '../types/mouse';

const WORKSPACE_STORAGE_KEY = 'eweadn-m9-web:workspace:v2';
const LEGACY_CONFIG_KEY = 'eweadn-m9-web:config:v1';

interface StoredWorkspace {
  activeProfileId: string;
  autoApplyEnabled: boolean;
  profiles: MouseProfile[];
}

function normalizeStoredConfig(partial?: Partial<MouseConfig>): MouseConfig {
  try {
    return parseProfileConfig({ ...DEFAULT_MOUSE_CONFIG, ...partial });
  } catch {
    return structuredClone(DEFAULT_MOUSE_CONFIG);
  }
}

function isUneditedLegacyPreset(profile: MouseProfile): boolean {
  const baseline = structuredClone(DEFAULT_MOUSE_CONFIG);
  baseline.dpiStages[5].dpi = 5000;
  switch (profile.id) {
    case 'profile-desktop':
      if (profile.name !== 'Desktop') return false;
      break;
    case 'profile-fps':
      if (profile.name !== 'FPS Esports') return false;
      Object.assign(baseline, { pollingRateHz: 4000, rippleControl: false, keyDebounceMs: 2, sleepMinutes: 5 });
      break;
    case 'profile-work':
      if (profile.name !== 'Work & Edit') return false;
      Object.assign(baseline, { activeDpiStage: 2, pollingRateHz: 1000, rippleControl: false,
        keyDebounceMs: 4, lightOffMinutes: 5, sleepMinutes: 15 });
      break;
    default:
      return false;
  }
  return JSON.stringify(profile.config) === JSON.stringify(parseProfileConfig(baseline));
}

function loadStoredWorkspace(): StoredWorkspace {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
      if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        const legacyStages = parsed.profiles.some((profile) => profile?.config?.dpiStages?.length === 8);
        const storedProfiles = parsed.profiles.map((p, idx) => ({
          id: typeof p?.id === 'string' && p.id ? p.id : `profile-${idx}`,
          name: typeof p?.name === 'string' && p.name ? p.name : `Profile ${idx + 1}`,
          config: normalizeStoredConfig(p?.config),
        }));
        const profiles = legacyStages
          ? [...structuredClone(DEFAULT_PROFILES), ...storedProfiles.filter((profile, index) => {
              const original = parsed.profiles?.[index]?.config;
              const usedExtraStage = (original?.activeDpiStage ?? 0) >= 6 ||
                Array.isArray(original?.dpiStages) && original.dpiStages.slice(6).some((stage) => stage?.enabled);
              return !profile.id.startsWith('preset-') && (usedExtraStage || !isUneditedLegacyPreset(profile));
            })]
          : storedProfiles;
        const activeId = profiles.some((p) => p.id === parsed.activeProfileId)
          ? (parsed.activeProfileId as string)
          : profiles[0].id;
        return {
          activeProfileId: activeId,
          autoApplyEnabled: parsed.autoApplyEnabled === true,
          profiles,
        };
      }
    }
    const legacy = localStorage.getItem(LEGACY_CONFIG_KEY);
    if (legacy) {
      const migrated = normalizeStoredConfig(JSON.parse(legacy) as Partial<MouseConfig>);
      const profiles = structuredClone(DEFAULT_PROFILES);
      profiles[0].config = migrated;
      return {
        activeProfileId: profiles[0].id,
        autoApplyEnabled: false,
        profiles,
      };
    }
  } catch {
    // Fall through to clean defaults
  }
  const fresh = structuredClone(DEFAULT_PROFILES);
  return {
    activeProfileId: fresh[0].id,
    autoApplyEnabled: false,
    profiles: fresh,
  };
}

function summarizeDevice(device: HIDDevice): HidDeviceSummary {
  return {
    productName: device.productName || 'Eweadn M9 Mini-Ultra',
    vendorId: device.vendorId,
    productId: device.productId,
    opened: device.opened,
    collections: device.collections.map((c) => ({
      usagePage: c.usagePage ?? 0,
      usage: c.usage ?? 0,
      inputReportIds: (c.inputReports ?? []).map((r) => r.reportId ?? 0),
      outputReportIds: (c.outputReports ?? []).map((r) => r.reportId ?? 0),
      featureReportIds: (c.featureReports ?? []).map((r) => r.reportId ?? 0),
    })),
  };
}

function nowTimestamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8) + '.' + d.getMilliseconds().toString().padStart(3, '0');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasCollection(device: HIDDevice, usagePage: number, usage?: number): boolean {
  return device.collections.some(
    (c) => c.usagePage === usagePage && (usage === undefined || c.usage === usage)
  );
}

export type AutoSyncKind = 'dpi' | 'sensor' | 'power' | 'polling' | 'buttons' | 'all';

const EMPTY_LIVE_STATUS: MouseLiveStatus = {
  batteryPercent: null,
  isCharging: false,
  isFull: false,
  isAsleep: false,
  dpiStage: null,
  dpiTableSent: null,
  pollingRate: null,
  lastRxAt: null,
};

interface MouseSession {
  demo: boolean;
  ready: boolean;
  tx: HIDDevice | null;
  rx: HIDDevice | null;
  txOpening?: Promise<void>;
  rxOpening?: Promise<void>;
  dpiReports?: number;
  pollingReports?: number;
  dpiSensorSent?: MouseConfig;
  activeDpiStage?: number;
}

function resolveDpiSensorSettings(session: MouseSession, kind: 'dpi' | 'sensor' | 'all', target: MouseConfig): MouseConfig {
  const sent = session.dpiSensorSent;
  if (!sent || kind === 'all') return target;

  if (kind === 'sensor') {
    return {
      ...target,
      dpiStages: sent.dpiStages,
      activeDpiStage: session.activeDpiStage !== undefined && sent.dpiStages[session.activeDpiStage]?.enabled
        ? session.activeDpiStage
        : sent.activeDpiStage,
    };
  }

  return {
    ...target,
    lodMm: sent.lodMm,
    motionSync: sent.motionSync,
    angleSnapping: sent.angleSnapping,
    rippleControl: sent.rippleControl,
  };
}

function afterSend<T>(
  current: MouseReading<T> | null,
  sent: T,
  receivedDuringSend: boolean
): MouseReading<T> {
  if (current?.source === 'reported' && (receivedDuringSend || current.value === sent)) return current;
  return { value: sent, source: 'sent' };
}

function getActiveProfile(workspace: StoredWorkspace): MouseProfile {
  return workspace.profiles.find((p) => p.id === workspace.activeProfileId) ?? workspace.profiles[0];
}

function withActiveConfig(workspace: StoredWorkspace, config: MouseConfig): StoredWorkspace {
  return {
    ...workspace,
    profiles: workspace.profiles.map((p) => p.id === workspace.activeProfileId ? { ...p, config } : p),
  };
}

export function useWebHidMouse() {
  const [workspace, setWorkspace] = useState<StoredWorkspace>(loadStoredWorkspace);
  const workspaceRef = useRef(workspace);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('disconnected');
  const [isConnecting, setIsConnecting] = useState(false);
  const [deviceSummaries, setDeviceSummaries] = useState<HidDeviceSummary[]>([]);
  const [hasTelemetryPipe, setHasTelemetryPipe] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [packetLog, setPacketLog] = useState<PacketLogEntry[]>([]);
  const [liveStatus, setLiveStatus] = useState(EMPTY_LIVE_STATUS);

  const activeProfile = getActiveProfile(workspace);
  const config = activeProfile.config;

  const sessionRef = useRef<MouseSession | null>(null);
  const closingRef = useRef<Promise<void>>(Promise.resolve());
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const nextLogId = useRef(1);
  const autoWrites = useRef(new Map<AutoSyncKind, { timer?: number }>());

  const cancelAutoWrites = useCallback((kind: AutoSyncKind = 'all') => {
    for (const [pendingKind, pending] of autoWrites.current) {
      if (kind !== 'all' && pendingKind !== kind) continue;
      window.clearTimeout(pending.timer);
      autoWrites.current.delete(pendingKind);
    }
  }, []);

  const commitWorkspace = useCallback((next: StoredWorkspace) => {
    // Keep consecutive edits in order even when React batches their renders.
    workspaceRef.current = next;
    setWorkspace(next);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore storage quota issues
    }
  }, [workspace]);

  const appendLog = useCallback(
    (
      direction: 'TX' | 'RX',
      command: string,
      reportId: number,
      rawBytes: ArrayLike<number>,
      summary: string
    ) => {
      const entry: PacketLogEntry = {
        id: nextLogId.current++,
        timestamp: nowTimestamp(),
        direction,
        command,
        reportId,
        raw64: Array.from(rawBytes, (b) => b & 0xff),
        summary,
      };
      setPacketLog((prev) => [entry, ...prev].slice(0, 120));
    },
    []
  );

  const applyInputReport = useCallback(
    (session: MouseSession, event: HIDInputReportEvent) => {
      const bytes = new Uint8Array(
        event.data.buffer,
        event.data.byteOffset,
        event.data.byteLength
      );
      const parsed = parseInputReport(event.reportId, bytes);
      if (!parsed) return;

      if (parsed.activeDpiStage !== undefined) {
        session.dpiReports = (session.dpiReports ?? 0) + 1;
        session.activeDpiStage = parsed.activeDpiStage;
      }
      if (parsed.pollingRateHz !== undefined) session.pollingReports = (session.pollingReports ?? 0) + 1;

      appendLog(
        'RX',
        `0x3C/${parsed.rawCode.toString(16).padStart(2, '0')}`,
        event.reportId,
        [event.reportId, ...bytes.slice(0, 15)],
        parsed.summary
      );

      setLiveStatus((prev) => ({
        batteryPercent:
          parsed.batteryPercent !== undefined ? parsed.batteryPercent : prev.batteryPercent,
        isCharging: parsed.isCharging !== undefined ? parsed.isCharging : prev.isCharging,
        isFull: parsed.isFull !== undefined ? parsed.isFull : prev.isFull,
        isAsleep: parsed.isAsleep !== undefined ? parsed.isAsleep : prev.isAsleep,
        dpiStage:
          parsed.activeDpiStage !== undefined
            ? { value: parsed.activeDpiStage, source: 'reported' }
            : prev.dpiStage,
        pollingRate:
          parsed.pollingRateHz !== undefined
            ? { value: parsed.pollingRateHz, source: 'reported' }
            : prev.pollingRate,
        dpiTableSent: prev.dpiTableSent,
        lastRxAt: Date.now(),
      }));
    },
    [appendLog]
  );

  const handleInputReport = useCallback((event: HIDInputReportEvent) => {
    const session = sessionRef.current;
    if (session && event.device === session.rx) applyInputReport(session, event);
  }, [applyInputReport]);

  const attachTelemetry = useCallback(async (session: MouseSession, device: HIDDevice) => {
    session.rx = device;
    device.addEventListener('inputreport', handleInputReport);
    try {
      if (!device.opened) {
        session.rxOpening = device.open();
        await session.rxOpening;
      }
    } catch (err) {
      device.removeEventListener('inputreport', handleInputReport);
      if (session.rx === device) session.rx = null;
      throw err;
    }
  }, [handleInputReport]);

  const refreshSummaries = useCallback((session: MouseSession) => {
    const { tx, rx } = session;
    const devices = tx ? [tx] : [];
    if (rx && rx !== tx && rx.opened) devices.push(rx);
    setDeviceSummaries(devices.map(summarizeDevice));
    setHasTelemetryPipe(Boolean(rx?.opened));
  }, []);

  const sendRawFrame64 = useCallback(
    async (session: MouseSession, commandLabel: string, frame64: Uint8Array, summary: string) => {
      if (sessionRef.current !== session) return;
      if (session.demo) {
        appendLog('TX', commandLabel, REPORT_ID_TX, frame64, `[Demo] ${summary}`);
        return;
      }

      const dev = session.tx;
      if (!dev?.opened) throw new Error('Mouse configuration interface is not connected.');

      const configCol = dev.collections.find(
        (c) => c.usagePage === HID_COLLECTIONS.configUsagePage && c.usage === HID_COLLECTIONS.configUsage
      );
      const outputIds = (configCol?.outputReports ?? []).map((r) => r.reportId ?? 0);
      const usesNumbered04 = outputIds.includes(REPORT_ID_TX) || outputIds.length === 0;

      if (usesNumbered04) {
        await dev.sendReport(REPORT_ID_TX, toWebHidReport04Payload(frame64));
      } else {
        await dev.sendReport(outputIds[0] ?? 0, frame64);
      }

      if (sessionRef.current === session) appendLog('TX', commandLabel, REPORT_ID_TX, frame64, summary);
    },
    [appendLog]
  );

  const enqueue = useCallback((
    session: MouseSession,
    task: () => Promise<void>,
    shouldRun: () => boolean = () => true
  ) => {
    const next = queueRef.current.then(async () => {
      if (sessionRef.current !== session || !shouldRun()) return false;
      setIsBusy(true);
      setSyncState('syncing');
      setLastError(null);
      try {
        await task();
        if (sessionRef.current !== session) return false;
        setSyncState('synced');
        return true;
      } catch (err) {
        if (sessionRef.current === session) {
          setLastError(err instanceof Error ? err.message : String(err));
          setSyncState('error');
        }
        return false;
      } finally {
        if (sessionRef.current === session) setIsBusy(false);
      }
    });
    queueRef.current = next.then(() => undefined, () => undefined);
    return next;
  }, []);

  const disconnect = useCallback(() => {
    cancelAutoWrites();
    const session = sessionRef.current;
    sessionRef.current = null;

    setConnectionMode('disconnected');
    setIsConnecting(false);
    setIsBusy(false);
    setSyncState('idle');
    setHasTelemetryPipe(false);
    setDeviceSummaries([]);
    setLiveStatus(EMPTY_LIVE_STATUS);

    if (!session) return closingRef.current;
    const devices = new Set([session.tx, session.rx]);
    for (const device of devices) device?.removeEventListener('inputreport', handleInputReport);
    const closing = Promise.allSettled([closingRef.current, session.txOpening, session.rxOpening])
      .then(async () => {
        await Promise.allSettled([...devices].map((device) => device?.opened ? device.close() : undefined));
      });
    closingRef.current = closing;
    return closing;
  }, [cancelAutoWrites, handleInputReport]);

  useEffect(() => {
    if (!('hid' in navigator)) return;
    const onDisconnect = (e: HIDConnectionEvent) => {
      const session = sessionRef.current;
      if (!session) return;
      if (e.device === session.tx) {
        void disconnect();
        setLastError(`Device disconnected: ${e.device.productName || 'Eweadn M9 Mini-Ultra'}`);
      } else if (e.device === session.rx) {
        e.device.removeEventListener('inputreport', handleInputReport);
        session.rx = null;
        setLiveStatus((prev) => ({
          ...EMPTY_LIVE_STATUS,
          dpiStage: prev.dpiStage,
          dpiTableSent: prev.dpiTableSent,
          pollingRate: prev.pollingRate,
        }));
        refreshSummaries(session);
      }
    };
    navigator.hid.addEventListener('disconnect', onDisconnect);
    return () => navigator.hid.removeEventListener('disconnect', onDisconnect);
  }, [disconnect, handleInputReport, refreshSummaries]);

  const connect = useCallback(async () => {
    if (sessionRef.current) return;
    setLastError(null);
    if (!('hid' in navigator)) {
      setLastError('Browser hardware access is unavailable. Open this page in desktop Chrome or Edge.');
      return;
    }

    const session: MouseSession = { demo: false, ready: false, tx: null, rx: null };
    sessionRef.current = session;
    setIsConnecting(true);
    try {
      const picked = await navigator.hid.requestDevice({
        filters: [MOUSE_PID_DONGLE, MOUSE_PID_WIRED].flatMap((productId) => [
          [HID_COLLECTIONS.configUsagePage, HID_COLLECTIONS.configUsage],
          [HID_COLLECTIONS.eventUsagePage, HID_COLLECTIONS.eventUsage],
        ].map(([usagePage, usage]) => ({
          vendorId: MOUSE_VID,
          productId,
          usagePage,
          usage,
        }))),
      });
      if (sessionRef.current !== session) return;
      if (picked.length === 0) {
        void disconnect();
        return;
      }
      const candidates = picked.filter((device) =>
        device.vendorId === MOUSE_VID &&
        (device.productId === MOUSE_PID_DONGLE || device.productId === MOUSE_PID_WIRED) &&
        hasCollection(device, HID_COLLECTIONS.configUsagePage, HID_COLLECTIONS.configUsage)
      );
      if (candidates.length !== 1) throw new Error('Choose one Eweadn mouse configuration device.');
      const device = candidates[0];
      await closingRef.current;
      if (sessionRef.current !== session) return;

      session.tx = device;
      if (!device.opened) {
        session.txOpening = device.open();
        await session.txOpening;
      }
      if (sessionRef.current !== session) return;

      // Chromium returns the interfaces from this one physical device selection.
      // Start listening before the handshake so initial reports are observable.
      const telemetry = picked.filter((candidate) =>
        candidate.vendorId === device.vendorId && candidate.productId === device.productId &&
        hasCollection(candidate, HID_COLLECTIONS.eventUsagePage, HID_COLLECTIONS.eventUsage)
      );
      const rx = telemetry.includes(device) ? device : telemetry.length === 1 ? telemetry[0] : null;
      if (rx) {
        await attachTelemetry(session, rx).catch(() => undefined);
        if (sessionRef.current !== session) return;
      }

      const didHandshake = await enqueue(session, () =>
        sendRawFrame64(session, '0x0C Handshake', wrapFrame64(buildHandshakeInner()), 'Session handshake')
      );
      if (sessionRef.current !== session) return;
      if (!didHandshake) {
        void disconnect();
        setSyncState('error');
        return;
      }

      session.ready = true;
      setConnectionMode(device.productId === MOUSE_PID_WIRED ? 'wired' : 'dongle');
      setIsConnecting(false);
      refreshSummaries(session);
    } catch (err) {
      if (sessionRef.current !== session) return;
      void disconnect();
      const msg = err instanceof Error ? err.message : String(err);
      if (/access denied|failed to open/i.test(msg)) {
        setLastError('Windows could not open the mouse. Close Mouse.exe from the system tray and try again.');
      } else {
        setLastError(msg);
      }
      setSyncState('error');
    }
  }, [attachTelemetry, disconnect, enqueue, refreshSummaries, sendRawFrame64]);

  const connectTelemetryPipe = useCallback(async () => {
    const session = sessionRef.current;
    if (!('hid' in navigator) || !session?.ready || !session.tx || session.rx) return;
    const { vendorId, productId } = session.tx;
    setLastError(null);
    try {
      const picked = await navigator.hid.requestDevice({
        filters: [{
          vendorId,
          productId,
          usagePage: HID_COLLECTIONS.eventUsagePage,
          usage: HID_COLLECTIONS.eventUsage,
        }],
      });
      if (sessionRef.current !== session || session.rx || picked.length === 0) return;
      const candidates = picked.filter((device) => device.vendorId === vendorId && device.productId === productId &&
        hasCollection(device, HID_COLLECTIONS.eventUsagePage, HID_COLLECTIONS.eventUsage));
      const differentMouse = picked.some((device) => device !== session.tx &&
        hasCollection(device, HID_COLLECTIONS.configUsagePage, HID_COLLECTIONS.configUsage));
      if (candidates.length !== 1 || differentMouse) {
        throw new Error('Choose the telemetry device for the same USB-C or wireless connection.');
      }
      await attachTelemetry(session, candidates[0]);
      if (sessionRef.current === session) {
        refreshSummaries(session);
        await enqueue(session, () => sendRawFrame64(session, '0x0C Handshake',
          wrapFrame64(buildHandshakeInner()), 'Handshake after pairing live status'));
      }
    } catch (err) {
      if (sessionRef.current === session) setLastError(err instanceof Error ? err.message : String(err));
    }
  }, [attachTelemetry, enqueue, refreshSummaries, sendRawFrame64]);

  const refreshLiveStatus = useCallback(() => {
    const session = sessionRef.current;
    if (!session?.ready || !session.rx || session.demo) return;
    return enqueue(session, () => sendRawFrame64(session, '0x0C Handshake',
      wrapFrame64(buildHandshakeInner()), 'Live status handshake'));
  }, [enqueue, sendRawFrame64]);

  const enterDemoMode = useCallback(() => {
    if (sessionRef.current) return;
    sessionRef.current = { demo: true, ready: true, tx: null, rx: null };
    setLastError(null);
    setConnectionMode('demo');
    setSyncState('synced');
    setLiveStatus({
      ...EMPTY_LIVE_STATUS,
      batteryPercent: 84,
      lastRxAt: Date.now(),
    });
    appendLog('TX', '0x0C Handshake', REPORT_ID_TX, wrapFrame64(buildHandshakeInner()), '[Demo] Virtual mouse connected');
  }, [appendLog]);

  const sendConfigUpdate = useCallback(async (
    session: MouseSession,
    kind: AutoSyncKind,
    target: MouseConfig
  ) => {
    // Build and validate the full button update before transmitting any part of a profile.
    const buttonUpdate = kind === 'all' || kind === 'buttons' ? buildButtonMapUpdate(target) : null;
    const send = (label: string, inner: Uint8Array, summary: string) =>
      sendRawFrame64(session, label, wrapFrame64(inner), summary);

    if (kind === 'all') {
      await send('0x0C Handshake', buildHandshakeInner(), 'Profile sync handshake');
    }
    if (kind === 'all' || kind === 'dpi' || kind === 'sensor') {
      const dpiReports = session.dpiReports;
      const settings = resolveDpiSensorSettings(session, kind, target);
      await send('0x04 DPI & Sensor', buildDpiSensorInner(settings),
        `Sent DPI stages (active #${settings.activeDpiStage + 1}) and sensor settings`);
      if (sessionRef.current === session) {
        const receivedDuringSend = session.dpiReports !== dpiReports;
        session.dpiSensorSent = settings;
        if (!receivedDuringSend) session.activeDpiStage = settings.activeDpiStage;
        if (!session.demo) setLiveStatus((prev) => ({
          ...prev,
          dpiStage: afterSend(prev.dpiStage, settings.activeDpiStage, receivedDuringSend),
          dpiTableSent: settings.dpiStages,
        }));
      }
    }
    if (kind === 'all' || kind === 'power') {
      await send('0x05 Power & Debounce', buildLightPowerDebounceInner(target),
        `Synced sleep (${target.sleepMinutes}m) and debounce (${target.keyDebounceMs}ms)`);
    }
    if (kind === 'all' || kind === 'polling') {
      const pollingReports = session.pollingReports;
      await send('0x06 Polling Rate', buildPollingInner(target.pollingRateHz),
        `Sent ${target.pollingRateHz} Hz polling rate`);
      if (!session.demo && sessionRef.current === session) {
        const receivedDuringSend = session.pollingReports !== pollingReports;
        setLiveStatus((prev) => ({
          ...prev,
          pollingRate: afterSend(prev.pollingRate, target.pollingRateHz, receivedDuringSend),
        }));
      }
    }
    if (!buttonUpdate) return;
    for (const { macro, packets } of buttonUpdate.uploads) {
      for (const packet of packets) {
        if (sessionRef.current !== session) return;
        const slot = packet.inner[2];
        await sendRawFrame64(session, `0x09 Macro[${slot}] Chunk 1/2`, packet.frames64[0],
          `Macro "${macro.name}" (${macro.steps.length} events)`);
        if (sessionRef.current !== session) return;
        await sleep(session.demo ? 30 : 200);
        if (sessionRef.current !== session) return;
        await sendRawFrame64(session, `0x09 Macro[${slot}] Chunk 2/2`, packet.frames64[1],
          `Macro "${macro.name}" tail + checksum`);
        if (sessionRef.current !== session) return;
        await sleep(session.demo ? 30 : 300);
      }
    }
    await send('0x08 Button Map', buttonUpdate.inner, 'Updated 18-slot hardware button mapping table');
  }, [sendRawFrame64]);

  const scheduleAutoApply = useCallback((
    kind: AutoSyncKind,
    target: MouseProfile,
    debounceMs = 0
  ) => {
    cancelAutoWrites(kind);
    const session = sessionRef.current;
    if (!workspaceRef.current.autoApplyEnabled || !session?.ready) return;

    const pending: { timer?: number } = {};
    autoWrites.current.set(kind, pending);
    const isCurrent = () => autoWrites.current.get(kind) === pending &&
      workspaceRef.current.activeProfileId === target.id;
    const queueWrite = () => {
      if (!isCurrent() || sessionRef.current !== session) return;
      void enqueue(session, () => sendConfigUpdate(session, kind, target.config), isCurrent)
        .then(() => {
          if (autoWrites.current.get(kind) === pending) autoWrites.current.delete(kind);
        });
    };
    if (kind !== 'all' && debounceMs > 0) {
      pending.timer = window.setTimeout(queueWrite, debounceMs);
    } else {
      queueWrite();
    }
  }, [cancelAutoWrites, enqueue, sendConfigUpdate]);

  const applyManually = useCallback((kind: AutoSyncKind) => {
    const session = sessionRef.current;
    if (!session?.ready) return;
    cancelAutoWrites(kind);
    const target = getActiveProfile(workspaceRef.current);
    return enqueue(session, () => sendConfigUpdate(session, kind, target.config),
      () => workspaceRef.current.activeProfileId === target.id);
  }, [cancelAutoWrites, enqueue, sendConfigUpdate]);

  const syncAllSettings = useCallback(() => applyManually('all'), [applyManually]);
  const sendButtonsAndMacros = useCallback(() => applyManually('buttons'), [applyManually]);

  const patchConfig = useCallback((
    updater: (prev: MouseConfig) => MouseConfig,
    syncKind?: AutoSyncKind,
    debounceMs = 0
  ) => {
    const current = workspaceRef.current;
    const profile = getActiveProfile(current);
    const nextConfig = updater(profile.config);
    if (nextConfig === profile.config) return;
    commitWorkspace(withActiveConfig(current, nextConfig));
    if (syncKind) scheduleAutoApply(syncKind, { ...profile, config: nextConfig }, debounceMs);
  }, [commitWorkspace, scheduleAutoApply]);

  const importConfig = useCallback((data: unknown, profileId: string) => {
    if (workspaceRef.current.activeProfileId !== profileId) {
      throw new Error('The active profile changed. Open its settings to import into that profile.');
    }
    const imported = parseProfileConfig(data);
    buildButtonMapUpdate(imported);
    patchConfig(() => imported, 'all');
  }, [patchConfig]);

  const switchProfile = useCallback((profileId: string) => {
    const current = workspaceRef.current;
    if (profileId === current.activeProfileId) return;
    const target = current.profiles.find((p) => p.id === profileId);
    if (!target) return;
    commitWorkspace({ ...current, activeProfileId: profileId });
    scheduleAutoApply('all', target);
  }, [commitWorkspace, scheduleAutoApply]);

  const createProfile = useCallback((name: string) => {
    const current = workspaceRef.current;
    const profile: MouseProfile = {
      id: crypto.randomUUID(),
      name: name.trim() || `Profile ${current.profiles.length + 1}`,
      config: structuredClone(getActiveProfile(current).config),
    };
    commitWorkspace({
      ...current,
      activeProfileId: profile.id,
      profiles: [...current.profiles, profile],
    });
    scheduleAutoApply('all', profile);
  }, [commitWorkspace, scheduleAutoApply]);

  const renameActiveProfile = useCallback((newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    const current = workspaceRef.current;
    commitWorkspace({
      ...current,
      profiles: current.profiles.map((p) => p.id === current.activeProfileId ? { ...p, name: clean } : p),
    });
  }, [commitWorkspace]);

  const deleteActiveProfile = useCallback(() => {
    const current = workspaceRef.current;
    if (current.profiles.length <= 1) return;
    const profiles = current.profiles.filter((p) => p.id !== current.activeProfileId);
    const next = profiles[0];
    commitWorkspace({ ...current, activeProfileId: next.id, profiles });
    scheduleAutoApply('all', next);
  }, [commitWorkspace, scheduleAutoApply]);

  const setAutoApply = useCallback((enabled: boolean) => {
    if (!enabled) cancelAutoWrites();
    commitWorkspace({ ...workspaceRef.current, autoApplyEnabled: enabled });
  }, [cancelAutoWrites, commitWorkspace]);

  const resetToFactoryDefaults = useCallback(() => {
    patchConfig(() => structuredClone(DEFAULT_MOUSE_CONFIG), 'all');
  }, [patchConfig]);

  return {
    config,
    profiles: workspace.profiles,
    activeProfile,
    autoApply: workspace.autoApplyEnabled,
    setAutoApply,
    switchProfile,
    createProfile,
    renameActiveProfile,
    deleteActiveProfile,
    importConfig,
    patchConfig,
    connectionMode,
    deviceSummaries,
    hasTelemetryPipe,
    lastError,
    isConnecting,
    isBusy,
    syncState,
    packetLog,
    liveStatus,
    webHidSupported: typeof navigator !== 'undefined' && 'hid' in navigator,
    connect,
    connectTelemetryPipe,
    refreshLiveStatus,
    disconnect,
    enterDemoMode,
    sendButtonsAndMacros,
    applyManually,
    syncAllSettings,
    resetToFactoryDefaults,
  };
}
