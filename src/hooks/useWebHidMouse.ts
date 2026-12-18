import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MOUSE_CONFIG, HID_COLLECTIONS, MAX_PROFILES, MAX_TEXT_LENGTH,
  MOUSE_PID_DONGLE, MOUSE_PID_WIRED, MOUSE_VID, REPORT_ID_TX,
} from '../protocol/constants';
import {
  buildButtonMapUpdate, buildDpiSensorInner, buildHandshakeInner, buildLightPowerDebounceInner,
  buildPollingInner, parseInputReport, toWebHidReport04Payload, wrapFrame64,
} from '../protocol/mouseProtocol';
import { parseProfileConfig } from '../protocol/profileConfig';
import type {
  ConnectionMode, HidDeviceSummary, MouseConfig, MouseLiveStatus, MouseProfile,
  MouseReading, PacketLogEntry, PollingRateHz, SyncState,
} from '../types/mouse';
import {
  createWorkspacePersister, getActiveProfile, loadStoredWorkspace,
  withActiveConfig, type StoredWorkspace,
} from './workspaceStorage';

const PACKET_LOG_CAPACITY = 120;

export type AutoSyncKind = 'dpi' | 'sensor' | 'power' | 'polling' | 'buttons' | 'all';

const EMPTY_LIVE_STATUS: MouseLiveStatus = {
  batteryPercent: null, isCharging: false, isFull: false, isAsleep: false,
  dpiStage: null, dpiTableSent: null, pollingRate: null, lastRxAt: null,
};

interface MouseSession {
  demo: boolean;
  ready: boolean;
  tx: HIDDevice | null;
  rx: HIDDevice | null;
  txUsesNumbered04: boolean;
  txReportId: number;
  pairingTelemetry: boolean;
  pendingJobs: number;
  waveHadError: boolean;
  waveRan: boolean;
  txOpening?: Promise<void>;
  rxOpening?: Promise<void>;
  dpiReports?: number;
  pollingReports?: number;
  dpiSensorSent?: MouseConfig;
  activeDpiStage?: number;
}

const createSession = (demo: boolean, ready = demo): MouseSession => ({
  demo, ready, tx: null, rx: null, txUsesNumbered04: true, txReportId: REPORT_ID_TX,
  pairingTelemetry: false, pendingJobs: 0, waveHadError: false, waveRan: false,
});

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const hasCollection = (device: HIDDevice, usagePage: number, usage?: number) =>
  device.collections.some((c) => c.usagePage === usagePage && (usage === undefined || c.usage === usage));

function resolveTxTransport(device: HIDDevice): { txUsesNumbered04: boolean; txReportId: number } {
  const configCol = device.collections.find(
    (c) => c.usagePage === HID_COLLECTIONS.configUsagePage && c.usage === HID_COLLECTIONS.configUsage
  );
  const outputIds = (configCol?.outputReports ?? []).map((r) => r.reportId ?? 0);
  const txUsesNumbered04 = outputIds.includes(REPORT_ID_TX) || outputIds.length === 0;
  return { txUsesNumbered04, txReportId: txUsesNumbered04 ? REPORT_ID_TX : (outputIds[0] ?? 0) };
}

function resolveDpiSensorSettings(
  session: MouseSession, kind: 'dpi' | 'sensor' | 'all', target: MouseConfig
): MouseConfig {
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
    lodMm: sent.lodMm, motionSync: sent.motionSync,
    angleSnapping: sent.angleSnapping, rippleControl: sent.rippleControl,
  };
}

function afterSend<T>(
  current: MouseReading<T> | null, sent: T, receivedDuringSend: boolean
): MouseReading<T> {
  if (current?.source === 'reported' && (receivedDuringSend || current.value === sent)) return current;
  if (current?.source === 'sent' && current.value === sent) return current;
  return { value: sent, source: 'sent' };
}

export function useWebHidMouse() {
  const needsInitialPersistRef = useRef(false);
  const [workspace, setWorkspace] = useState<StoredWorkspace>(() => {
    const loaded = loadStoredWorkspace();
    needsInitialPersistRef.current = loaded.needsPersist;
    return loaded.workspace;
  });
  const workspaceRef = useRef(workspace);
  const [persister] = useState(() => createWorkspacePersister(() => workspaceRef.current));

  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('disconnected');
  const [isConnecting, setIsConnecting] = useState(false);
  const [hasTelemetryPipe, setHasTelemetryPipe] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [liveStatus, setLiveStatus] = useState(EMPTY_LIVE_STATUS);

  const activeProfile = getActiveProfile(workspace);
  const config = activeProfile.config;

  const sessionRef = useRef<MouseSession | null>(null);
  const closingRef = useRef<Promise<void>>(Promise.resolve());
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const nextLogId = useRef(1);
  const packetLogRef = useRef({
    entries: new Array<PacketLogEntry | undefined>(PACKET_LOG_CAPACITY), head: 0, count: 0,
  });
  const deviceSummariesRef = useRef<HidDeviceSummary[]>([]);
  const autoWrites = useRef(new Map<AutoSyncKind, { timer?: number; started?: boolean }>());

  const cancelAutoWrites = useCallback((kind: AutoSyncKind = 'all') => {
    for (const [pendingKind, pending] of autoWrites.current) {
      if (kind !== 'all' && pendingKind !== kind) continue;
      window.clearTimeout(pending.timer);
      autoWrites.current.delete(pendingKind);
    }
  }, []);

  const commitWorkspace = useCallback((
    next: StoredWorkspace, persist: 'debounced' | 'immediate' = 'immediate'
  ) => {
    // Keep consecutive edits in order even when React batches their renders.
    workspaceRef.current = next;
    setWorkspace(next);
    if (persist === 'immediate') {
      persister.markDirty();
      persister.flush();
    } else {
      persister.schedule();
    }
  }, [persister]);

  useEffect(() => {
    if (needsInitialPersistRef.current) {
      needsInitialPersistRef.current = false;
      persister.markDirty();
      persister.flush();
    }
    const onPageHide = () => persister.flush();
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') persister.flush(); };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      persister.flush();
      persister.dispose();
    };
  }, [persister]);

  const appendLog = useCallback((
    direction: 'TX' | 'RX', command: string, reportId: number, rawBytes: ArrayLike<number>, summary: string
  ) => {
    const ring = packetLogRef.current;
    ring.entries[ring.head] = {
      id: nextLogId.current++, timestamp: nowTimestamp(), direction, command, reportId,
      raw64: Array.from(rawBytes, (b) => b & 0xff), summary,
    };
    ring.head = (ring.head + 1) % PACKET_LOG_CAPACITY;
    if (ring.count < PACKET_LOG_CAPACITY) ring.count++;
  }, []);

  const getPacketLog = useCallback((): PacketLogEntry[] => {
    const { entries, head, count } = packetLogRef.current;
    const snapshot = new Array<PacketLogEntry>(count);
    for (let i = 0; i < count; i++) {
      snapshot[i] = entries[(head - 1 - i + PACKET_LOG_CAPACITY) % PACKET_LOG_CAPACITY]!;
    }
    return snapshot;
  }, []);

  const getDeviceSummaries = useCallback((): HidDeviceSummary[] => deviceSummariesRef.current.slice(), []);

  const applyInputReport = useCallback((session: MouseSession, event: HIDInputReportEvent) => {
    const bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    const parsed = parseInputReport(event.reportId, bytes);
    if (!parsed) return;

    if (parsed.activeDpiStage !== undefined) {
      session.dpiReports = (session.dpiReports ?? 0) + 1;
      session.activeDpiStage = parsed.activeDpiStage;
    }
    if (parsed.pollingRateHz !== undefined) session.pollingReports = (session.pollingReports ?? 0) + 1;

    appendLog('RX', `0x3C/${parsed.rawCode.toString(16).padStart(2, '0')}`, event.reportId,
      [event.reportId, ...bytes.slice(0, 15)], parsed.summary);

    setLiveStatus((prev) => {
      const batteryPercent = parsed.batteryPercent ?? prev.batteryPercent;
      const isCharging = parsed.isCharging ?? prev.isCharging;
      const isFull = parsed.isFull ?? prev.isFull;
      const isAsleep = parsed.isAsleep ?? prev.isAsleep;
      // Allocate a fresh dpiStage object on every 0x3C/0x10 report so MousePreview pulses even with 1 stage.
      const dpiStage: MouseReading<number> | null = parsed.activeDpiStage !== undefined
        ? { value: parsed.activeDpiStage, source: 'reported' }
        : prev.dpiStage;
      const pollingRate: MouseReading<PollingRateHz> | null = parsed.pollingRateHz !== undefined
        ? (prev.pollingRate?.source === 'reported' && prev.pollingRate.value === parsed.pollingRateHz
            ? prev.pollingRate
            : { value: parsed.pollingRateHz, source: 'reported' })
        : prev.pollingRate;

      if (batteryPercent === prev.batteryPercent && isCharging === prev.isCharging &&
          isFull === prev.isFull && isAsleep === prev.isAsleep &&
          dpiStage === prev.dpiStage && pollingRate === prev.pollingRate) {
        return prev;
      }
      return {
        batteryPercent, isCharging, isFull, isAsleep, dpiStage,
        dpiTableSent: prev.dpiTableSent, pollingRate, lastRxAt: Date.now(),
      };
    });
  }, [appendLog]);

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
    deviceSummariesRef.current = devices.map(summarizeDevice);
    setHasTelemetryPipe(Boolean(rx?.opened));
  }, []);

  const sendRawFrame64 = useCallback(async (
    session: MouseSession, commandLabel: string, frame64: Uint8Array, summary: string
  ) => {
    if (sessionRef.current !== session) return;
    if (session.demo) {
      appendLog('TX', commandLabel, REPORT_ID_TX, frame64, `[Demo] ${summary}`);
      return;
    }
    const dev = session.tx;
    if (!dev?.opened) throw new Error('Mouse configuration interface is not connected.');
    const payload = session.txUsesNumbered04 ? toWebHidReport04Payload(frame64) : frame64;
    await dev.sendReport(session.txReportId, payload);
    if (sessionRef.current === session) appendLog('TX', commandLabel, session.txReportId, frame64, summary);
  }, [appendLog]);

  const enqueue = useCallback((
    session: MouseSession, task: () => Promise<void>, shouldRun: () => boolean = () => true
  ) => {
    session.pendingJobs++;
    const next = queueRef.current.then(async () => {
      try {
        if (sessionRef.current !== session || !shouldRun()) return false;
        if (!session.waveRan) {
          session.waveRan = true;
          session.waveHadError = false;
          setIsBusy(true);
          setSyncState('syncing');
          setLastError(null);
        }
        await task();
        return sessionRef.current === session;
      } catch (err) {
        if (sessionRef.current === session && !session.waveHadError) {
          session.waveHadError = true;
          setLastError(err instanceof Error ? err.message : String(err));
        }
        return false;
      } finally {
        session.pendingJobs--;
        if (session.pendingJobs === 0 && session.waveRan) {
          const hadError = session.waveHadError;
          session.waveRan = false;
          session.waveHadError = false;
          if (sessionRef.current === session) {
            setIsBusy(false);
            setSyncState(hadError ? 'error' : 'synced');
          }
        }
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
    deviceSummariesRef.current = [];
    setLiveStatus(EMPTY_LIVE_STATUS);

    if (!session) return closingRef.current;
    const devices = new Set([session.tx, session.rx]);
    for (const device of devices) device?.removeEventListener('inputreport', handleInputReport);
    const closing = Promise.allSettled([closingRef.current, session.txOpening, session.rxOpening])
      .then(async () => {
        await Promise.allSettled([...devices].map((device) => (device?.opened ? device.close() : undefined)));
      });
    closingRef.current = closing;
    return closing;
  }, [cancelAutoWrites, handleInputReport]);

  useEffect(() => () => { void disconnect(); }, [disconnect]);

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
          dpiStage: prev.dpiStage, dpiTableSent: prev.dpiTableSent, pollingRate: prev.pollingRate,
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

    const session = createSession(false, false);
    sessionRef.current = session;
    setIsConnecting(true);
    try {
      const picked = await navigator.hid.requestDevice({
        filters: [MOUSE_PID_DONGLE, MOUSE_PID_WIRED].flatMap((productId) => [
          [HID_COLLECTIONS.configUsagePage, HID_COLLECTIONS.configUsage],
          [HID_COLLECTIONS.eventUsagePage, HID_COLLECTIONS.eventUsage],
        ].map(([usagePage, usage]) => ({ vendorId: MOUSE_VID, productId, usagePage, usage }))),
      });
      if (sessionRef.current !== session) return;
      if (picked.length === 0) { void disconnect(); return; }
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
      Object.assign(session, resolveTxTransport(device));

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
      setLastError(/access denied|failed to open/i.test(msg)
        ? 'Windows could not open the mouse. Close Mouse.exe from the system tray and try again.'
        : msg);
      setSyncState('error');
    }
  }, [attachTelemetry, disconnect, enqueue, refreshSummaries, sendRawFrame64]);

  const connectTelemetryPipe = useCallback(async () => {
    const session = sessionRef.current;
    if (!('hid' in navigator) || !session?.ready || !session.tx || session.rx || session.pairingTelemetry) return;
    session.pairingTelemetry = true;
    const { vendorId, productId } = session.tx;
    setLastError(null);
    try {
      const picked = await navigator.hid.requestDevice({
        filters: [{
          vendorId, productId,
          usagePage: HID_COLLECTIONS.eventUsagePage, usage: HID_COLLECTIONS.eventUsage,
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
      await closingRef.current;
      if (sessionRef.current !== session || session.rx) return;
      await attachTelemetry(session, candidates[0]);
      if (sessionRef.current === session) {
        refreshSummaries(session);
        await enqueue(session, () => sendRawFrame64(session, '0x0C Handshake',
          wrapFrame64(buildHandshakeInner()), 'Handshake after pairing live status'));
      }
    } catch (err) {
      if (sessionRef.current === session) setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      session.pairingTelemetry = false;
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
    sessionRef.current = createSession(true, true);
    setLastError(null);
    setConnectionMode('demo');
    setSyncState('synced');
    setLiveStatus({ ...EMPTY_LIVE_STATUS, batteryPercent: 84, lastRxAt: Date.now() });
    appendLog('TX', '0x0C Handshake', REPORT_ID_TX, wrapFrame64(buildHandshakeInner()), '[Demo] Virtual mouse connected');
  }, [appendLog]);

  const sendConfigUpdate = useCallback(async (
    session: MouseSession, kind: AutoSyncKind, target: MouseConfig
  ) => {
    // Build and validate the full button update before transmitting any part of a profile.
    const buttonUpdate = kind === 'all' || kind === 'buttons' ? buildButtonMapUpdate(target) : null;
    const send = (label: string, inner: Uint8Array, summary: string) =>
      sendRawFrame64(session, label, wrapFrame64(inner), summary);

    if (kind === 'all') await send('0x0C Handshake', buildHandshakeInner(), 'Profile sync handshake');
    if (kind === 'all' || kind === 'dpi' || kind === 'sensor') {
      const dpiReports = session.dpiReports;
      const settings = resolveDpiSensorSettings(session, kind, target);
      await send('0x04 DPI & Sensor', buildDpiSensorInner(settings),
        `Sent DPI stages (active #${settings.activeDpiStage + 1}) and sensor settings`);
      if (sessionRef.current === session) {
        const receivedDuringSend = session.dpiReports !== dpiReports;
        session.dpiSensorSent = settings;
        if (!receivedDuringSend) session.activeDpiStage = settings.activeDpiStage;
        if (!session.demo) {
          setLiveStatus((prev) => {
            const dpiStage = afterSend(prev.dpiStage, settings.activeDpiStage, receivedDuringSend);
            return dpiStage === prev.dpiStage && prev.dpiTableSent === settings.dpiStages
              ? prev
              : { ...prev, dpiStage, dpiTableSent: settings.dpiStages };
          });
        }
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
        setLiveStatus((prev) => {
          const pollingRate = afterSend(prev.pollingRate, target.pollingRateHz, receivedDuringSend);
          return pollingRate === prev.pollingRate ? prev : { ...prev, pollingRate };
        });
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

  const scheduleAutoApply = useCallback((kind: AutoSyncKind, target: MouseProfile, debounceMs = 0) => {
    cancelAutoWrites(kind);
    const session = sessionRef.current;
    if (!workspaceRef.current.autoApplyEnabled || !session?.ready) return;

    const pending: { timer?: number; started?: boolean } = {};
    autoWrites.current.set(kind, pending);
    const isCurrent = () => autoWrites.current.get(kind) === pending &&
      workspaceRef.current.activeProfileId === target.id;
    const queueWrite = () => {
      if (!isCurrent() || sessionRef.current !== session) return;
      void enqueue(session, () => {
        pending.started = true;
        return sendConfigUpdate(session, kind, target.config);
      }, isCurrent).then(() => {
        if (autoWrites.current.get(kind) === pending) autoWrites.current.delete(kind);
      });
    };
    if (kind !== 'all' && debounceMs > 0) pending.timer = window.setTimeout(queueWrite, debounceMs);
    else queueWrite();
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
    updater: (prev: MouseConfig) => MouseConfig, syncKind?: AutoSyncKind, debounceMs = 0
  ) => {
    const current = workspaceRef.current;
    const profile = getActiveProfile(current);
    const nextConfig = updater(profile.config);
    if (nextConfig === profile.config) return;
    commitWorkspace(withActiveConfig(current, nextConfig), 'debounced');
    if (syncKind) scheduleAutoApply(syncKind, { ...profile, config: nextConfig }, debounceMs);
  }, [commitWorkspace, scheduleAutoApply]);

  const importConfig = useCallback((data: unknown, profileId: string) => {
    const current = workspaceRef.current;
    if (current.activeProfileId !== profileId) {
      throw new Error('The active profile changed. Open its settings to import into that profile.');
    }
    const imported = parseProfileConfig(data);
    buildButtonMapUpdate(imported);
    const profile = getActiveProfile(current);
    commitWorkspace(withActiveConfig(current, imported), 'immediate');
    scheduleAutoApply('all', { ...profile, config: imported });
  }, [commitWorkspace, scheduleAutoApply]);

  const switchProfile = useCallback((profileId: string) => {
    const current = workspaceRef.current;
    if (profileId === current.activeProfileId) return;
    const target = current.profiles.find((p) => p.id === profileId);
    if (!target) return;
    commitWorkspace({ ...current, activeProfileId: profileId }, 'immediate');
    scheduleAutoApply('all', target);
  }, [commitWorkspace, scheduleAutoApply]);

  const createProfile = useCallback((name: string) => {
    const current = workspaceRef.current;
    if (current.profiles.length >= MAX_PROFILES) {
      setLastError(`Maximum of ${MAX_PROFILES} profiles reached. Delete a profile before creating another.`);
      return;
    }
    const pendingKinds = [...autoWrites.current.entries()]
      .filter(([, pending]) => !pending.started)
      .map(([kind]) => kind);
    const profile: MouseProfile = {
      id: crypto.randomUUID(),
      name: (name.trim() || `Profile ${current.profiles.length + 1}`).slice(0, MAX_TEXT_LENGTH),
      config: structuredClone(getActiveProfile(current).config),
    };
    commitWorkspace({ ...current, activeProfileId: profile.id, profiles: [...current.profiles, profile] }, 'immediate');
    cancelAutoWrites();
    if (pendingKinds.includes('all')) scheduleAutoApply('all', profile);
    else for (const kind of pendingKinds) scheduleAutoApply(kind, profile);
  }, [cancelAutoWrites, commitWorkspace, scheduleAutoApply]);

  const renameActiveProfile = useCallback((newName: string) => {
    const clean = newName.trim().slice(0, MAX_TEXT_LENGTH);
    if (!clean) return;
    const current = workspaceRef.current;
    if (clean === getActiveProfile(current).name) return;
    commitWorkspace({
      ...current,
      profiles: current.profiles.map((p) => (p.id === current.activeProfileId ? { ...p, name: clean } : p)),
    }, 'immediate');
  }, [commitWorkspace]);

  const deleteActiveProfile = useCallback(() => {
    const current = workspaceRef.current;
    if (current.profiles.length <= 1) return;
    const profiles = current.profiles.filter((p) => p.id !== current.activeProfileId);
    const next = profiles[0];
    commitWorkspace({ ...current, activeProfileId: next.id, profiles }, 'immediate');
    scheduleAutoApply('all', next);
  }, [commitWorkspace, scheduleAutoApply]);

  const setAutoApply = useCallback((enabled: boolean) => {
    if (workspaceRef.current.autoApplyEnabled === enabled) return;
    if (!enabled) cancelAutoWrites();
    commitWorkspace({ ...workspaceRef.current, autoApplyEnabled: enabled }, 'immediate');
  }, [cancelAutoWrites, commitWorkspace]);

  const resetToFactoryDefaults = useCallback(() => {
    const current = workspaceRef.current;
    const profile = getActiveProfile(current);
    const fresh = structuredClone(DEFAULT_MOUSE_CONFIG);
    commitWorkspace(withActiveConfig(current, fresh), 'immediate');
    scheduleAutoApply('all', { ...profile, config: fresh });
  }, [commitWorkspace, scheduleAutoApply]);

  return {
    config, profiles: workspace.profiles, activeProfile, autoApply: workspace.autoApplyEnabled,
    setAutoApply, switchProfile, createProfile, renameActiveProfile, deleteActiveProfile,
    importConfig, patchConfig, connectionMode, getDeviceSummaries, hasTelemetryPipe,
    lastError, isConnecting, isBusy, syncState, getPacketLog, liveStatus,
    webHidSupported: typeof navigator !== 'undefined' && 'hid' in navigator,
    connect, connectTelemetryPipe, refreshLiveStatus, disconnect, enterDemoMode,
    sendButtonsAndMacros, applyManually, syncAllSettings, resetToFactoryDefaults,
  };
}
