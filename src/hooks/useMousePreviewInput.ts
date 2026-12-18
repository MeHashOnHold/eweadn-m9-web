import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

// MouseEvent.button order: left, middle, right, back, forward.
const slots = [0, 2, 1, 6, 5];
const mask = [1, 4, 2, 8, 16];
export const DOUBLE_CLICK_WINDOW_MS = 250;

const initialStats = {
  presses: 0,
  pairs: 0,
  interval: null as number | null,
  hold: null as number | null,
  browserDelay: null as number | null,
  wheelUp: 0,
  wheelDown: 0,
};

export function useMousePreviewInput(stage: RefObject<HTMLDivElement | null>, testing: boolean) {
  const [held, setHeld] = useState(0);
  const [pulsed, setPulsed] = useState(0);
  const [wheelDirection, setWheelDirection] = useState<'up' | 'down' | null>(null);
  const [stats, setStats] = useState(initialStats);
  const heldButtons = useRef(new Map<number, number>());
  const releasedButtons = useRef(new Map<number, number>());
  const testPresses = useRef(new Map<number, number>());
  const latestPresses = useRef(new Map<number, number>());
  const pendingPairs = useRef(new Map<number, number>());
  const pulses = useRef(new Map<number, number>());
  const wheelTimer = useRef<number | undefined>(undefined);

  const pulse = useCallback((slot: number) => {
    window.clearTimeout(pulses.current.get(slot));
    if (slot === 2) {
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = undefined;
      setWheelDirection((previous) => (previous === null ? previous : null));
    }
    const bit = 1 << slot;
    setPulsed((previous) => (previous & bit ? previous : previous | bit));
    pulses.current.set(slot, window.setTimeout(() => {
      pulses.current.delete(slot);
      setPulsed((previous) => (previous & bit ? previous & ~bit : previous));
    }, 160));
  }, []);

  const resetStats = useCallback(() => {
    latestPresses.current.clear();
    pendingPairs.current.clear();
    testPresses.current.clear();
    setStats(initialStats);
  }, []);

  useEffect(() => {
    const timers = pulses.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = undefined;
    };
  }, []);

  useEffect(() => {
    let trackingMove = false;

    function insideStage(event: Event) {
      return event.target instanceof Node && stage.current?.contains(event.target);
    }

    function syncMoveListener() {
      const shouldTrack = heldButtons.current.size > 0;
      if (shouldTrack === trackingMove) return;
      trackingMove = shouldTrack;
      if (shouldTrack) {
        window.addEventListener('mousemove', onMouseMove, true);
      } else {
        window.removeEventListener('mousemove', onMouseMove, true);
      }
    }

    function clearHeld() {
      heldButtons.current.clear();
      releasedButtons.current.clear();
      testPresses.current.clear();
      latestPresses.current.clear();
      pendingPairs.current.clear();
      syncMoveListener();
      setHeld((previous) => (previous === 0 ? previous : 0));
    }

    function release(button: number, time: number) {
      const downAt = heldButtons.current.get(button);
      if (downAt === undefined) return;
      heldButtons.current.delete(button);
      syncMoveListener();
      releasedButtons.current.set(button, time);
      const bit = 1 << slots[button];
      setHeld((previous) => (previous & bit ? previous & ~bit : previous));
      if (time - downAt < 140) pulse(slots[button]);
      const start = testPresses.current.get(button);
      if (start !== undefined) {
        testPresses.current.delete(button);
        setStats((previous) => ({ ...previous, hold: time - start }));
      }
    }

    function recordPress(button: number, timeStamp: number) {
      const latest = latestPresses.current.get(button);
      const pending = pendingPairs.current.get(button);
      const isPair = pending !== undefined && timeStamp - pending <= DOUBLE_CLICK_WINDOW_MS;
      if (isPair) pendingPairs.current.delete(button);
      else pendingPairs.current.set(button, timeStamp);
      latestPresses.current.set(button, timeStamp);
      const browserDelay = Math.max(0, performance.now() - timeStamp);
      setStats((previous) => ({
        ...previous,
        presses: previous.presses + 1,
        pairs: previous.pairs + Number(isPair),
        interval: latest === undefined ? null : timeStamp - latest,
        browserDelay,
      }));
    }

    function onMouseDown(event: MouseEvent) {
      const { button, timeStamp } = event;
      if (slots[button] === undefined || heldButtons.current.has(button)) return;
      heldButtons.current.set(button, timeStamp);
      syncMoveListener();
      const bit = 1 << slots[button];
      setHeld((previous) => (previous & bit ? previous : previous | bit));
      if (!testing || !insideStage(event)) return;
      testPresses.current.set(button, timeStamp);
      recordPress(button, timeStamp);
    }

    function onPointerDown(event: PointerEvent) {
      if (event.pointerType === 'mouse') onMouseDown(event);
    }

    function onMouseUp(event: MouseEvent) {
      if ((event.button === 3 || event.button === 4) && insideStage(event)) event.preventDefault();
      release(event.button, event.timeStamp);
    }

    function onPointerUp(event: PointerEvent) {
      if (event.pointerType === 'mouse') onMouseUp(event);
    }

    function onAuxClick(event: MouseEvent) {
      const { button, timeStamp } = event;
      if ((button !== 3 && button !== 4) || !insideStage(event)) return;
      event.preventDefault();
      const released = releasedButtons.current.get(button);
      if (heldButtons.current.has(button)) release(button, timeStamp);
      else if (released === undefined || timeStamp - released > 60) {
        pulse(slots[button]);
        if (testing) recordPress(button, timeStamp);
      }
    }

    function onMouseMove(event: MouseEvent) {
      for (const button of heldButtons.current.keys()) {
        if ((event.buttons & mask[button]) === 0) release(button, event.timeStamp);
      }
    }

    function onWindowWheel(event: WheelEvent) {
      if (event.ctrlKey || event.deltaY === 0) return;
      const direction = event.deltaY < 0 ? 'up' : 'down';
      const wheelBit = 1 << 2;
      window.clearTimeout(pulses.current.get(2));
      pulses.current.delete(2);
      window.clearTimeout(wheelTimer.current);
      setPulsed((previous) => (previous & wheelBit ? previous : previous | wheelBit));
      setWheelDirection((previous) => (previous === direction ? previous : direction));
      wheelTimer.current = window.setTimeout(() => {
        wheelTimer.current = undefined;
        setWheelDirection((previous) => (previous === null ? previous : null));
        setPulsed((previous) => (previous & wheelBit ? previous & ~wheelBit : previous));
      }, 180);
    }

    function onStageWheel(event: WheelEvent) {
      if (event.ctrlKey || event.deltaY === 0) return;
      event.preventDefault();
      const axis = event.deltaY < 0 ? 'wheelUp' : 'wheelDown';
      setStats((previous) => ({ ...previous, [axis]: previous[axis] + 1 }));
    }

    const stageEl = testing ? stage.current : null;
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', clearHeld);
    window.addEventListener('auxclick', onAuxClick, true);
    window.addEventListener('wheel', onWindowWheel, { capture: true, passive: true });
    stageEl?.addEventListener('wheel', onStageWheel, { passive: false });
    window.addEventListener('blur', clearHeld);
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', clearHeld);
      window.removeEventListener('auxclick', onAuxClick, true);
      window.removeEventListener('wheel', onWindowWheel, true);
      stageEl?.removeEventListener('wheel', onStageWheel);
      window.removeEventListener('blur', clearHeld);
      clearHeld();
    };
  }, [stage, testing, pulse]);

  return { held, pulsed, pulse, wheelDirection, stats, resetStats };
}
