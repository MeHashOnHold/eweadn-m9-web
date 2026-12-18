import { memo, useCallback, useEffect, useRef, type MouseEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { DOUBLE_CLICK_WINDOW_MS, useMousePreviewInput } from '../hooks/useMousePreviewInput';
import type { ConnectionMode, MouseLiveStatus } from '../types/mouse';
import { BatteryShowcase } from './BatteryShowcase';
import { MouseArtwork } from './MouseArtwork';

interface Props {
  connectionMode: ConnectionMode;
  hasTelemetryPipe: boolean;
  liveStatus: MouseLiveStatus;
  isBusy: boolean;
  selectedSlot: number | null;
  testing: boolean;
  onSelectSlot: (slotIndex: number) => void;
  onPairTelemetry: () => void;
  onRefreshStatus: () => void;
}

const millis = (value: number | null) => value === null ? '—' : `${Math.round(value)} ms`;

const preventNonPrimaryMouseDown = (event: MouseEvent<HTMLDivElement>) => {
  if (event.button !== 0) event.preventDefault();
};

const preventDefaultMouse = (event: MouseEvent<HTMLDivElement>) => {
  event.preventDefault();
};

function StatusCell({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="telemetry-cell">
      <span className="telemetry-lbl">{label}</span>
      <span className="telemetry-val mono">{value}</span>
      {note && <span className="telemetry-note">{note}</span>}
    </div>
  );
}

export const MousePreview = memo(function MousePreview({
  connectionMode,
  hasTelemetryPipe,
  liveStatus,
  isBusy,
  selectedSlot,
  testing,
  onSelectSlot,
  onPairTelemetry,
  onRefreshStatus,
}: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const { held, pulsed, pulse, wheelDirection, stats, resetStats } = useMousePreviewInput(stage, testing);

  const hardwareConnected = connectionMode === 'wired' || connectionMode === 'dongle';
  const { dpiStage } = liveStatus;

  useEffect(() => {
    if (hardwareConnected && dpiStage?.source === 'reported') pulse(3);
  }, [hardwareConnected, pulse, dpiStage]);

  const handleSelectSlot = useCallback(
    (slot: number) => {
      pulse(slot);
      onSelectSlot(slot);
    },
    [pulse, onSelectSlot]
  );

  return (
    <section className="showcase-card" aria-label={testing ? 'Mouse tester' : 'Mouse preview'} data-testing={testing}>
      <div
        ref={stage}
        className="mouse-preview-stage"
        data-test-surface={testing}
        aria-label={testing ? 'Click, hold, or scroll over this area to test the mouse' : undefined}
        onMouseDown={preventNonPrimaryMouseDown}
        onAuxClick={preventDefaultMouse}
        onContextMenu={preventDefaultMouse}
      >
        <div className="mouse-preview-image">
          <MouseArtwork
            held={held}
            pulsed={pulsed}
            wheelDirection={wheelDirection}
            connected={hardwareConnected}
            selectedSlot={testing ? null : selectedSlot}
            onSelect={testing ? undefined : handleSelectSlot}
          />
        </div>
      </div>

      <div className="mouse-readout">
        <div className="mouse-test-results" data-visible={testing} inert={!testing}>
          <div className="test-heading">
            <p>Click, hold, or scroll over the mouse.</p>
            <div className="test-actions">
              <span title="Time from the browser event timestamp to the test handler">
                Browser delay {millis(stats.browserDelay)}
              </span>
              <button className="btn btn-sm" type="button" onClick={resetStats}>
                <RotateCcw size={13} aria-hidden="true" /> Reset
              </button>
            </div>
          </div>
          <div className="telemetry-strip" aria-label="Mouse test results">
            <StatusCell
              label="Double clicks"
              value={String(stats.pairs)}
              note={`${stats.presses === 1 ? '1 press' : `${stats.presses} presses`} / ${DOUBLE_CLICK_WINDOW_MS} ms window`}
            />
            <StatusCell
              label="Click interval"
              value={millis(stats.interval)}
              note={`Hold duration ${millis(stats.hold)}`}
            />
            <StatusCell label="Wheel events" value={`Up ${stats.wheelUp} / Down ${stats.wheelDown}`} />
          </div>
        </div>
        <div className="mouse-profile-results" data-visible={!testing} inert={testing}>
          <BatteryShowcase
            connectionMode={connectionMode}
            hasTelemetryPipe={hasTelemetryPipe}
            liveStatus={liveStatus}
            isBusy={isBusy}
            onPairTelemetry={onPairTelemetry}
            onRefreshStatus={onRefreshStatus}
          />
        </div>
      </div>
    </section>
  );
});
