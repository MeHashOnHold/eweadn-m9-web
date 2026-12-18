import { memo } from 'react';
import { Activity, RefreshCw, Zap } from 'lucide-react';
import type { ConnectionMode, MouseLiveStatus } from '../types/mouse';

interface Props {
  connectionMode: ConnectionMode;
  hasTelemetryPipe: boolean;
  liveStatus: MouseLiveStatus;
  isBusy: boolean;
  onPairTelemetry: () => void;
  onRefreshStatus: () => void;
}

type BatteryTone = 'high' | 'mid' | 'low' | 'wired' | 'idle';

function getBatteryTone(
  percent: number | null,
  isCharging: boolean,
  isFull: boolean,
  wiredWithoutBattery: boolean
): BatteryTone {
  if (wiredWithoutBattery) return 'wired';
  if (isCharging || isFull) return 'high';
  if (percent === null) return 'idle';
  if (percent <= 20) return 'low';
  if (percent <= 49) return 'mid';
  return 'high';
}

export const BatteryShowcase = memo(function BatteryShowcase({
  connectionMode,
  hasTelemetryPipe,
  liveStatus,
  isBusy,
  onPairTelemetry,
  onRefreshStatus,
}: Props) {
  const hardwareConnected = connectionMode === 'wired' || connectionMode === 'dongle';
  const { batteryPercent, isCharging, isFull, isAsleep } = liveStatus;
  const effectivePercent = isFull ? 100 : batteryPercent;
  const wiredWithoutBattery = connectionMode === 'wired' && effectivePercent === null && !isCharging;
  const waitingForReport = connectionMode === 'dongle' && effectivePercent === null && !isCharging;

  const tone = getBatteryTone(effectivePercent, isCharging, isFull, wiredWithoutBattery);
  const fillPercent = wiredWithoutBattery
    ? 100
    : effectivePercent !== null
      ? Math.max(4, Math.min(100, effectivePercent))
      : isCharging
        ? 68
        : 0;

  const modeLabel = connectionMode === 'dongle'
    ? '2.4 GHz'
    : connectionMode === 'wired'
      ? 'USB-C'
      : connectionMode === 'demo'
        ? 'Demo'
        : 'Offline';

  const valueText = isCharging
    ? effectivePercent !== null ? `${effectivePercent}%` : 'Charging'
    : wiredWithoutBattery
      ? 'USB Power'
      : effectivePercent !== null
        ? `${effectivePercent}%`
        : waitingForReport
          ? 'Waiting…'
          : '—';

  const statusNote = isFull
    ? 'Fully charged'
    : isCharging
      ? 'Charging over USB'
      : wiredWithoutBattery
        ? 'Powered via USB-C · level unreported'
        : isAsleep && effectivePercent !== null
          ? 'Mouse asleep · last reported level'
          : effectivePercent !== null
            ? connectionMode === 'demo' ? 'Demo telemetry' : 'Live wireless telemetry'
            : hardwareConnected && !hasTelemetryPipe
              ? 'Pair live status to read battery'
              : waitingForReport
                ? 'Listening for mouse battery report'
                : 'Connect mouse to monitor battery';

  const stateMode = isCharging
    ? 'charging'
    : wiredWithoutBattery
      ? 'wired'
      : waitingForReport
        ? 'scanning'
        : effectivePercent !== null
          ? 'live'
          : 'idle';

  return (
    <div className="battery-showcase" data-tone={tone} data-state={stateMode}>
      <div className="battery-showcase-head">
        <div className="battery-showcase-title">
          <span className="telemetry-lbl">Battery</span>
          <span className="battery-mode-pill">{modeLabel}</span>
        </div>
        <div className="battery-showcase-readout">
          {(isCharging || wiredWithoutBattery) && (
            <Zap size={14} className="battery-bolt-icon" aria-hidden="true" />
          )}
          <span className="battery-percent mono">{valueText}</span>
        </div>
      </div>

      <div
        className="battery-meter"
        role={effectivePercent !== null ? 'progressbar' : 'status'}
        aria-label="Mouse battery level"
        aria-valuenow={effectivePercent ?? undefined}
        aria-valuemin={effectivePercent !== null ? 0 : undefined}
        aria-valuemax={effectivePercent !== null ? 100 : undefined}
      >
        <div className="battery-shell">
          <div className="battery-track">
            {fillPercent > 0 && (
              <div className="battery-fill" style={{ width: `${fillPercent}%` }}>
                <span className="battery-sheen" aria-hidden="true" />
              </div>
            )}
            {waitingForReport && <span className="battery-scan" aria-hidden="true" />}
            <span className="battery-ticks" aria-hidden="true">
              <i /><i /><i /><i />
            </span>
          </div>
        </div>
        <span className="battery-cap" aria-hidden="true" />
      </div>

      <div className="battery-showcase-foot">
        <span className="telemetry-note">{statusNote}</span>
        {hardwareConnected && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={isBusy}
            onClick={hasTelemetryPipe ? onRefreshStatus : onPairTelemetry}
            title={hasTelemetryPipe ? 'Repeat the connection handshake and listen for mouse reports' : undefined}
          >
            {hasTelemetryPipe ? <RefreshCw size={12} aria-hidden="true" /> : <Activity size={12} aria-hidden="true" />}
            {hasTelemetryPipe ? 'Refresh' : 'Pair Live Status'}
          </button>
        )}
      </div>
    </div>
  );
});
