import { useState, type CSSProperties, type KeyboardEvent } from 'react';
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

function ApplyButton({ kind, children, props }: { kind: ApplyKind; children: React.ReactNode; props: Props }) {
  if (props.autoApply) return null;
  return (
    <button type="button" className="btn btn-sm btn-primary" disabled={!props.canSend || props.isBusy}
      onClick={() => props.onManualApply(kind)}>
      {children}
    </button>
  );
}

function DpiValue({ stage, dpi, enabled, onCommit }: {
  stage: number; dpi: number; enabled: boolean; onCommit: (dpi: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input type="text" inputMode="numeric" className="tower-value" aria-label={`Stage ${stage} DPI value`}
      disabled={!enabled} value={draft ?? String(dpi)} maxLength={5}
      onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, ''))}
      onBlur={() => {
        if (draft) onCommit(snapDpi(Number(draft)));
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') setDraft(null);
      }} />
  );
}

export function DpiPanel(props: Props) {
  const { config, onPatch } = props;
  const enabledCount = config.dpiStages.filter(({ enabled }) => enabled).length;

  function updateStage(index: number, update: Partial<MouseConfig['dpiStages'][number]>, delay = 0) {
    onPatch((prev) => ({ ...prev,
      dpiStages: prev.dpiStages.map((stage, i) => i === index ? { ...stage, ...update } : stage),
    }), 'dpi', delay);
  }

  function toggleStage(index: number) {
    onPatch((prev) => {
      const current = prev.dpiStages[index];
      if (current.enabled && prev.dpiStages.filter(({ enabled }) => enabled).length === 1) return prev;
      const dpiStages = prev.dpiStages.map((stage, i) => i === index
        ? { ...stage, enabled: !stage.enabled, dpi: stage.dpi || 400 }
        : stage);
      const activeDpiStage = prev.activeDpiStage === index && current.enabled
        ? (index + dpiStages.slice(index + 1).concat(dpiStages.slice(0, index)).findIndex(({ enabled }) => enabled) + 1) % dpiStages.length
        : prev.activeDpiStage;
      return { ...prev, activeDpiStage, dpiStages };
    }, 'dpi');
  }

  function adjustWithKeyboard(event: KeyboardEvent<HTMLInputElement>, index: number, dpi: number) {
    const keys: Record<string, number> = {
      ArrowUp: dpi + 50, ArrowRight: dpi + 50, ArrowDown: dpi - 50, ArrowLeft: dpi - 50,
      PageUp: dpi + 500, PageDown: dpi - 500, Home: MIN_DPI, End: MAX_DPI,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    updateStage(index, { dpi: snapDpi(keys[event.key]) }, 130);
  }

  return (
    <section className="atelier-card dpi-panel" aria-labelledby="dpi-heading">
      <div className="atelier-header">
        <h2 className="atelier-title" id="dpi-heading">DPI stages</h2>
        <ApplyButton kind="dpi" props={props}>Apply DPI</ApplyButton>
      </div>
      <div className="dpi-summary">
        <p className="panel-hint">The DPI button cycles through enabled stages.</p>
        <label>Starting stage
          <select value={config.activeDpiStage} onChange={(event) => {
            const activeDpiStage = Number(event.target.value);
            onPatch((prev) => ({ ...prev, activeDpiStage }), 'dpi');
          }}>
            {config.dpiStages.map((stage, index) => stage.enabled &&
              <option key={stage.id} value={index}>Stage {index + 1}</option>)}
          </select>
        </label>
      </div>
      {props.sharedSettingsUnsent && <p className="shared-write-hint">The first DPI or sensor apply sends both groups from this profile.</p>}
      <div className="dpi-chart">
        <div className="tower-guides" aria-hidden="true">
          {guides.map((value) => <span key={value} style={{ bottom: `${dpiToTrack(value) * 100}%` }}>{value / 1000}K</span>)}
          <span className="tower-floor">{MIN_DPI}</span>
        </div>
        {config.dpiStages.map((stage, index) => {
          const position = dpiToTrack(Math.max(MIN_DPI, stage.dpi));
          const active = config.activeDpiStage === index;
          const lastEnabled = stage.enabled && enabledCount === 1;
          return (
            <div className="dpi-tower" data-enabled={stage.enabled} data-active={active} key={stage.id}
              style={{ '--fill': `${position * 100}%`, '--stage-color': towerColors[index] } as CSSProperties}>
              <div className="tower-track">
                <div className="tower-fill" />
                <input type="range" className="tower-slider" min={0} max={TOWER_STEPS} step={1}
                  value={Math.round(position * TOWER_STEPS)} disabled={!stage.enabled}
                  aria-label={`Stage ${index + 1} DPI slider`} aria-valuetext={`${stage.dpi} DPI`}
                  onChange={(event) => updateStage(index, { dpi: trackToDpi(Number(event.target.value) / TOWER_STEPS) }, 130)}
                  onKeyDown={(event) => adjustWithKeyboard(event, index, stage.dpi)} />
              </div>
              <DpiValue stage={index + 1} dpi={stage.dpi} enabled={stage.enabled}
                onCommit={(dpi) => updateStage(index, { dpi })} />
              <button className="tower-toggle" type="button" aria-pressed={stage.enabled}
                aria-disabled={lastEnabled} title={lastEnabled ? 'At least one DPI stage must stay on' : undefined}
                onClick={() => { if (!lastEnabled) toggleStage(index); }}>
                Stage {index + 1}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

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

export function DevicePanel(props: Props & { reportedPollingRate: PollingRateHz | null }) {
  const { config, onPatch, reportedPollingRate } = props;
  return (
    <section className="atelier-card device-panel" aria-labelledby="device-heading">
      <div className="atelier-header">
        <h2 className="atelier-title" id="device-heading">Device settings</h2>
      </div>
      <div className="device-group">
        <div className="device-grid polling-controls">
          <label className="device-tile">
            <span>Polling rate</span>
            <select value={config.pollingRateHz}
              onChange={(event) => onPatch((prev) => ({ ...prev, pollingRateHz: Number(event.target.value) as PollingRateHz }), 'polling')}>
              {rates.map((hz) => <option key={hz} value={hz}>{hz.toLocaleString()} Hz</option>)}
            </select>
          </label>
          <div className="device-actions">
            {reportedPollingRate !== null && reportedPollingRate !== config.pollingRateHz &&
              <button className="btn btn-sm" onClick={() => onPatch((prev) => ({ ...prev, pollingRateHz: reportedPollingRate }))}>
                Use reported {reportedPollingRate} Hz
              </button>}
            <ApplyButton kind="polling" props={props}>Apply Polling Rate</ApplyButton>
          </div>
        </div>
      </div>
      <div className="device-group">
        <div className="device-group-heading">
          <h3>Sensor</h3>
          <ApplyButton kind="sensor" props={props}>Apply Sensor Settings</ApplyButton>
        </div>
        {props.sharedSettingsUnsent && <p className="shared-write-hint">The first DPI or sensor apply sends both groups from this profile.</p>}
        <div className="device-grid">
          <label className="device-tile">
            <span>Lift-off distance</span>
            <select value={config.lodMm} onChange={(event) => {
              const lodMm = event.target.value === '2' ? 2 : 1;
              onPatch((prev) => ({ ...prev, lodMm }), 'sensor');
            }}>
              <option value={1}>1 mm</option><option value={2}>2 mm</option>
            </select>
          </label>
          {sensorToggles.map(({ key, label }) => (
            <label className="device-tile" key={key}>
              <span>{label}</span>
              <input className="device-toggle" type="checkbox" role="switch" checked={config[key]} onChange={(event) => {
                const enabled = event.target.checked;
                onPatch((prev) => ({ ...prev, [key]: enabled }), 'sensor');
              }} />
            </label>
          ))}
        </div>
      </div>
      <div className="device-group response-group">
        <div className="device-group-heading">
          <h3>Response &amp; sleep</h3>
          <ApplyButton kind="power" props={props}>Apply Response &amp; Sleep</ApplyButton>
        </div>
        <div className="device-grid timer-grid">
          {timers.map(({ key, label, unit, max }) => (
            <label className="device-tile timer-tile" key={key}>
              <span>{label}</span><output>{config[key]} {unit}</output>
              <input type="range" min={1} max={max} value={config[key]} aria-label={label}
                style={{ '--range-progress': `${(config[key] - 1) / (max - 1) * 100}%` } as CSSProperties}
                aria-valuetext={`${config[key]} ${unit}`}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  onPatch((prev) => ({ ...prev, [key]: value }), 'power', 140);
                }} />
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}
