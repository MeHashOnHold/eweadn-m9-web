import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { MAX_DPI, MIN_DPI } from '../protocol/constants';
import { snapDpi } from '../protocol/profileConfig';
import type { MouseConfig, PollingRateHz } from '../types/mouse';

type ApplyKind = 'dpi' | 'sensor' | 'polling' | 'power';

interface Props {
  config: MouseConfig;
  autoApply: boolean;
  canSend: boolean;
  isBusy: boolean;
  sharedSettingsUnsent: boolean;
  onPatch: (update: (prev: MouseConfig) => MouseConfig, kind?: ApplyKind, debounceMs?: number) => void;
  onManualApply: (kind: ApplyKind) => void;
}

const SENSITIVITY_BASE = 400;
const TOWER_STEPS = 2600;
const towerRange = Math.log((MAX_DPI + SENSITIVITY_BASE) / (MIN_DPI + SENSITIVITY_BASE));
const dpiToTrack = (dpi: number) => Math.log((dpi + SENSITIVITY_BASE) / (MIN_DPI + SENSITIVITY_BASE)) / towerRange;
const trackToDpi = (track: number) => snapDpi((MIN_DPI + SENSITIVITY_BASE) * Math.exp(track * towerRange) - SENSITIVITY_BASE);
const guides = [5000, 10000, 20000, MAX_DPI];
const towerColors = ['#fff0d4', '#ffd7aa', '#ffbb84', '#ff9568', '#fa6c50', '#ed4437'];

function ApplyButton({
  kind,
  autoApply,
  canSend,
  isBusy,
  onManualApply,
  children,
}: {
  kind: ApplyKind;
  autoApply: boolean;
  canSend: boolean;
  isBusy: boolean;
  onManualApply: (kind: ApplyKind) => void;
  children: ReactNode;
}) {
  if (autoApply) return null;
  return (
    <button
      type="button"
      className="btn btn-sm btn-primary"
      disabled={!canSend || isBusy}
      onClick={() => onManualApply(kind)}
    >
      {children}
    </button>
  );
}

function DpiValue({
  stage,
  dpi,
  enabled,
  onCommit,
}: {
  stage: number;
  dpi: number;
  enabled: boolean;
  onCommit: (dpi: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    setDraft(null);
    if (!enabled) setFocused(false);
  }, [dpi, enabled]);

  const shown = focused && enabled && draft !== null ? draft : String(dpi);

  return (
    <input
      type="text"
      inputMode="numeric"
      className="tower-value"
      aria-label={`Stage ${stage} DPI value`}
      disabled={!enabled}
      value={shown}
      maxLength={5}
      onFocus={() => setFocused(true)}
      onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
      onBlur={() => {
        setFocused(false);
        if (draft) {
          const snapped = snapDpi(Number(draft));
          if (snapped !== dpi) onCommit(snapped);
        }
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') setDraft(null);
      }}
    />
  );
}

interface DpiTowerProps {
  index: number;
  dpi: number;
  enabled: boolean;
  active: boolean;
  lastEnabled: boolean;
  onCommitDpi: (index: number, dpi: number, delay?: number) => void;
  onToggleStage: (index: number) => void;
}

const DpiTower = memo(function DpiTower({
  index,
  dpi,
  enabled,
  active,
  lastEnabled,
  onCommitDpi,
  onToggleStage,
}: DpiTowerProps) {
  const [dragStep, setDragStep] = useState<number | null>(null);
  const pointerActiveRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingDpiRef = useRef<number | null>(null);
  const committedDpiRef = useRef(dpi);
  const onCommitDpiRef = useRef(onCommitDpi);
  onCommitDpiRef.current = onCommitDpi;
  const indexRef = useRef(index);
  indexRef.current = index;
  const detachWindowListenersRef = useRef<(() => void) | null>(null);

  const clearWindowListeners = useCallback(() => {
    detachWindowListenersRef.current?.();
    detachWindowListenersRef.current = null;
  }, []);

  const cancelRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    cancelRaf();
    const nextDpi = pendingDpiRef.current;
    pendingDpiRef.current = null;
    if (nextDpi !== null && nextDpi !== committedDpiRef.current) {
      committedDpiRef.current = nextDpi;
      onCommitDpiRef.current(indexRef.current, nextDpi, 130);
    }
  }, [cancelRaf]);

  const finishInteraction = useCallback(() => {
    clearWindowListeners();
    pointerActiveRef.current = false;
    flushPending();
    setDragStep(null);
  }, [clearWindowListeners, flushPending]);

  const scheduleDpiCommit = useCallback((nextDpi: number) => {
    if (nextDpi === committedDpiRef.current && pendingDpiRef.current === null) {
      return;
    }
    pendingDpiRef.current = nextDpi;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const queued = pendingDpiRef.current;
        pendingDpiRef.current = null;
        if (queued !== null && queued !== committedDpiRef.current) {
          committedDpiRef.current = queued;
          onCommitDpiRef.current(indexRef.current, queued, 130);
        }
        if (!pointerActiveRef.current) {
          setDragStep(null);
        }
      });
    }
  }, []);

  useEffect(() => {
    if (dpi !== committedDpiRef.current || !enabled) {
      clearWindowListeners();
      cancelRaf();
      pendingDpiRef.current = null;
      pointerActiveRef.current = false;
      committedDpiRef.current = dpi;
      setDragStep(null);
    }
  }, [dpi, enabled, cancelRaf, clearWindowListeners]);

  useEffect(() => () => {
    clearWindowListeners();
    flushPending();
  }, [clearWindowListeners, flushPending]);

  const handlePointerDown = () => {
    pointerActiveRef.current = true;
    clearWindowListeners();
    const onEnd = () => finishInteraction();
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    detachWindowListenersRef.current = () => {
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  };

  const handleTextCommit = useCallback((nextDpi: number) => {
    clearWindowListeners();
    cancelRaf();
    pendingDpiRef.current = null;
    pointerActiveRef.current = false;
    setDragStep(null);
    if (nextDpi !== committedDpiRef.current) {
      committedDpiRef.current = nextDpi;
      onCommitDpiRef.current(indexRef.current, nextDpi, 0);
    }
  }, [cancelRaf, clearWindowListeners]);

  const basePosition = dpiToTrack(Math.max(MIN_DPI, dpi));
  const position = dragStep !== null ? dragStep / TOWER_STEPS : basePosition;
  const sliderValue = dragStep ?? Math.round(basePosition * TOWER_STEPS);
  const displayDpi = dragStep !== null ? trackToDpi(dragStep / TOWER_STEPS) : dpi;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const currentDpi = pendingDpiRef.current ?? displayDpi;
    const keys: Record<string, number> = {
      ArrowUp: currentDpi + 50,
      ArrowRight: currentDpi + 50,
      ArrowDown: currentDpi - 50,
      ArrowLeft: currentDpi - 50,
      PageUp: currentDpi + 500,
      PageDown: currentDpi - 500,
      Home: MIN_DPI,
      End: MAX_DPI,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    const nextDpi = snapDpi(keys[event.key]);
    if (nextDpi === currentDpi) return;
    setDragStep(Math.round(dpiToTrack(nextDpi) * TOWER_STEPS));
    scheduleDpiCommit(nextDpi);
  };

  return (
    <div
      className="dpi-tower"
      data-enabled={enabled}
      data-active={active}
      style={{ '--fill': `${position * 100}%`, '--stage-color': towerColors[index] } as CSSProperties}
    >
      <div className="tower-track">
        <div className="tower-fill" />
        <input
          type="range"
          className="tower-slider"
          min={0}
          max={TOWER_STEPS}
          step={1}
          value={sliderValue}
          disabled={!enabled}
          aria-label={`Stage ${index + 1} DPI slider`}
          aria-valuetext={`${displayDpi} DPI`}
          onPointerDown={handlePointerDown}
          onPointerUp={finishInteraction}
          onPointerCancel={finishInteraction}
          onBlur={finishInteraction}
          onKeyUp={finishInteraction}
          onChange={(event) => {
            const rawStep = Number(event.target.value);
            setDragStep(rawStep);
            scheduleDpiCommit(trackToDpi(rawStep / TOWER_STEPS));
          }}
          onKeyDown={handleKeyDown}
        />
      </div>
      <DpiValue
        stage={index + 1}
        dpi={displayDpi}
        enabled={enabled}
        onCommit={handleTextCommit}
      />
      <button
        className="tower-toggle"
        type="button"
        aria-pressed={enabled}
        aria-disabled={lastEnabled}
        title={lastEnabled ? 'At least one DPI stage must stay on' : undefined}
        onClick={() => {
          if (!lastEnabled) onToggleStage(index);
        }}
      >
        Stage {index + 1}
      </button>
    </div>
  );
});

export const DpiPanel = memo(function DpiPanel(props: Props) {
  const { config, autoApply, canSend, isBusy, sharedSettingsUnsent, onPatch, onManualApply } = props;
  const enabledCount = config.dpiStages.filter(({ enabled }) => enabled).length;

  const commitStageDpi = useCallback((index: number, dpi: number, delay = 0) => {
    onPatch((prev) => {
      const current = prev.dpiStages[index];
      if (!current || current.dpi === dpi) return prev;
      return {
        ...prev,
        dpiStages: prev.dpiStages.map((stage, i) => (i === index ? { ...stage, dpi } : stage)),
      };
    }, 'dpi', delay);
  }, [onPatch]);

  const toggleStage = useCallback((index: number) => {
    onPatch((prev) => {
      const current = prev.dpiStages[index];
      if (!current) return prev;
      if (current.enabled && prev.dpiStages.filter(({ enabled }) => enabled).length === 1) return prev;
      const dpiStages = prev.dpiStages.map((stage, i) =>
        i === index ? { ...stage, enabled: !stage.enabled, dpi: stage.dpi || 400 } : stage
      );
      let activeDpiStage = prev.activeDpiStage;
      if (activeDpiStage === index && current.enabled) {
        for (let offset = 1; offset < dpiStages.length; offset++) {
          const candidate = (index + offset) % dpiStages.length;
          if (dpiStages[candidate].enabled) {
            activeDpiStage = candidate;
            break;
          }
        }
      }
      return { ...prev, activeDpiStage, dpiStages };
    }, 'dpi');
  }, [onPatch]);

  return (
    <section className="atelier-card dpi-panel" aria-labelledby="dpi-heading">
      <div className="atelier-header">
        <h2 className="atelier-title" id="dpi-heading">DPI stages</h2>
        <ApplyButton
          kind="dpi"
          autoApply={autoApply}
          canSend={canSend}
          isBusy={isBusy}
          onManualApply={onManualApply}
        >
          Apply DPI
        </ApplyButton>
      </div>
      <div className="dpi-summary">
        <p className="panel-hint">The DPI button cycles through enabled stages.</p>
        <label>Starting stage
          <select
            value={config.activeDpiStage}
            onChange={(event) => {
              const activeDpiStage = Number(event.target.value);
              onPatch((prev) => (prev.activeDpiStage === activeDpiStage ? prev : { ...prev, activeDpiStage }), 'dpi');
            }}
          >
            {config.dpiStages.map((stage, index) =>
              stage.enabled && <option key={stage.id} value={index}>Stage {index + 1}</option>
            )}
          </select>
        </label>
      </div>
      {sharedSettingsUnsent && (
        <p className="shared-write-hint">The first DPI or sensor apply sends both groups from this profile.</p>
      )}
      <div className="dpi-chart">
        <div className="tower-guides" aria-hidden="true">
          {guides.map((value) => (
            <span key={value} style={{ bottom: `${dpiToTrack(value) * 100}%` }}>{value / 1000}K</span>
          ))}
          <span className="tower-floor">{MIN_DPI}</span>
        </div>
        {config.dpiStages.map((stage, index) => (
          <DpiTower
            key={stage.id}
            index={index}
            dpi={stage.dpi}
            enabled={stage.enabled}
            active={config.activeDpiStage === index}
            lastEnabled={stage.enabled && enabledCount === 1}
            onCommitDpi={commitStageDpi}
            onToggleStage={toggleStage}
          />
        ))}
      </div>
    </section>
  );
});

const rates: PollingRateHz[] = [125, 250, 500, 1000, 2000, 4000, 8000];
const sensorToggles = [
  { key: 'motionSync', label: 'Motion Sync' },
  { key: 'rippleControl', label: 'Ripple Control' },
  { key: 'angleSnapping', label: 'Angle Snapping' },
] as const;
const timers = [
  { key: 'keyDebounceMs', label: 'Key response', unit: 'ms', max: 50 },
  { key: 'lightOffMinutes', label: 'Sleep time', unit: 'min', max: 60 },
  { key: 'sleepMinutes', label: 'Deep sleep', unit: 'min', max: 60 },
] as const;

type TimerKey = (typeof timers)[number]['key'];

interface TimerTileProps {
  timerKey: TimerKey;
  label: string;
  unit: string;
  max: number;
  value: number;
  onCommit: (key: TimerKey, value: number) => void;
}

const TimerTile = memo(function TimerTile({
  timerKey,
  label,
  unit,
  max,
  value,
  onCommit,
}: TimerTileProps) {
  const [dragValue, setDragValue] = useState<number | null>(null);
  const pointerActiveRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingValueRef = useRef<number | null>(null);
  const committedValueRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const keyRef = useRef(timerKey);
  keyRef.current = timerKey;
  const detachWindowListenersRef = useRef<(() => void) | null>(null);

  const clearWindowListeners = useCallback(() => {
    detachWindowListenersRef.current?.();
    detachWindowListenersRef.current = null;
  }, []);

  const cancelRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    cancelRaf();
    const nextValue = pendingValueRef.current;
    pendingValueRef.current = null;
    if (nextValue !== null && nextValue !== committedValueRef.current) {
      committedValueRef.current = nextValue;
      onCommitRef.current(keyRef.current, nextValue);
    }
  }, [cancelRaf]);

  const finishInteraction = useCallback(() => {
    clearWindowListeners();
    pointerActiveRef.current = false;
    flushPending();
    setDragValue(null);
  }, [clearWindowListeners, flushPending]);

  const scheduleCommit = useCallback((nextValue: number) => {
    if (nextValue === committedValueRef.current && pendingValueRef.current === null) {
      return;
    }
    pendingValueRef.current = nextValue;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const queued = pendingValueRef.current;
        pendingValueRef.current = null;
        if (queued !== null && queued !== committedValueRef.current) {
          committedValueRef.current = queued;
          onCommitRef.current(keyRef.current, queued);
        }
        if (!pointerActiveRef.current) {
          setDragValue(null);
        }
      });
    }
  }, []);

  useEffect(() => {
    if (value !== committedValueRef.current) {
      clearWindowListeners();
      cancelRaf();
      pendingValueRef.current = null;
      pointerActiveRef.current = false;
      committedValueRef.current = value;
      setDragValue(null);
    }
  }, [value, cancelRaf, clearWindowListeners]);

  useEffect(() => () => {
    clearWindowListeners();
    flushPending();
  }, [clearWindowListeners, flushPending]);

  const handlePointerDown = () => {
    pointerActiveRef.current = true;
    clearWindowListeners();
    const onEnd = () => finishInteraction();
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    detachWindowListenersRef.current = () => {
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  };

  const shownValue = dragValue ?? value;

  return (
    <label className="device-tile timer-tile">
      <span>{label}</span><output>{shownValue} {unit}</output>
      <input
        type="range"
        min={1}
        max={max}
        value={shownValue}
        aria-label={label}
        style={{ '--range-progress': `${((shownValue - 1) / (max - 1)) * 100}%` } as CSSProperties}
        aria-valuetext={`${shownValue} ${unit}`}
        onPointerDown={handlePointerDown}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        onBlur={finishInteraction}
        onKeyUp={finishInteraction}
        onChange={(event) => {
          const nextValue = Number(event.target.value);
          setDragValue(nextValue);
          scheduleCommit(nextValue);
        }}
      />
    </label>
  );
});

export const DevicePanel = memo(function DevicePanel(
  props: Props & { reportedPollingRate: PollingRateHz | null }
) {
  const { config, autoApply, canSend, isBusy, sharedSettingsUnsent, onPatch, onManualApply, reportedPollingRate } = props;

  const commitTimer = useCallback((key: TimerKey, value: number) => {
    onPatch((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }), 'power', 140);
  }, [onPatch]);

  return (
    <section className="atelier-card device-panel" aria-labelledby="device-heading">
      <div className="atelier-header">
        <h2 className="atelier-title" id="device-heading">Device settings</h2>
      </div>
      <div className="device-group">
        <div className="device-grid polling-controls">
          <label className="device-tile">
            <span>Polling rate</span>
            <select
              value={config.pollingRateHz}
              onChange={(event) => {
                const pollingRateHz = Number(event.target.value) as PollingRateHz;
                onPatch((prev) => (prev.pollingRateHz === pollingRateHz ? prev : { ...prev, pollingRateHz }), 'polling');
              }}
            >
              {rates.map((hz) => <option key={hz} value={hz}>{hz.toLocaleString()} Hz</option>)}
            </select>
          </label>
          <div className="device-actions">
            {reportedPollingRate !== null && reportedPollingRate !== config.pollingRateHz && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  onPatch((prev) =>
                    prev.pollingRateHz === reportedPollingRate ? prev : { ...prev, pollingRateHz: reportedPollingRate }
                  )
                }
              >
                Use reported {reportedPollingRate} Hz
              </button>
            )}
            <ApplyButton
              kind="polling"
              autoApply={autoApply}
              canSend={canSend}
              isBusy={isBusy}
              onManualApply={onManualApply}
            >
              Apply Polling Rate
            </ApplyButton>
          </div>
        </div>
      </div>
      <div className="device-group">
        <div className="device-group-heading">
          <h3>Sensor</h3>
          <ApplyButton
            kind="sensor"
            autoApply={autoApply}
            canSend={canSend}
            isBusy={isBusy}
            onManualApply={onManualApply}
          >
            Apply Sensor Settings
          </ApplyButton>
        </div>
        {sharedSettingsUnsent && (
          <p className="shared-write-hint">The first DPI or sensor apply sends both groups from this profile.</p>
        )}
        <div className="device-grid">
          <label className="device-tile">
            <span>Lift-off distance</span>
            <select
              value={config.lodMm}
              onChange={(event) => {
                const lodMm = event.target.value === '2' ? 2 : 1;
                onPatch((prev) => (prev.lodMm === lodMm ? prev : { ...prev, lodMm }), 'sensor');
              }}
            >
              <option value={1}>1 mm</option><option value={2}>2 mm</option>
            </select>
          </label>
          {sensorToggles.map(({ key, label }) => (
            <label className="device-tile" key={key}>
              <span>{label}</span>
              <input
                className="device-toggle"
                type="checkbox"
                role="switch"
                checked={config[key]}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  onPatch((prev) => (prev[key] === enabled ? prev : { ...prev, [key]: enabled }), 'sensor');
                }}
              />
            </label>
          ))}
        </div>
      </div>
      <div className="device-group response-group">
        <div className="device-group-heading">
          <h3>Response &amp; sleep</h3>
          <ApplyButton
            kind="power"
            autoApply={autoApply}
            canSend={canSend}
            isBusy={isBusy}
            onManualApply={onManualApply}
          >
            Apply Response &amp; Sleep
          </ApplyButton>
        </div>
        <div className="device-grid timer-grid">
          {timers.map(({ key, label, unit, max }) => (
            <TimerTile
              key={key}
              timerKey={key}
              label={label}
              unit={unit}
              max={max}
              value={config[key]}
              onCommit={commitTimer}
            />
          ))}
        </div>
      </div>
    </section>
  );
});
