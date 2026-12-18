import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type { AutoSyncKind } from '../hooks/useWebHidMouse';
import { HID_KEY_OPTIONS, MACRO_MOUSE_ACTIONS } from '../protocol/constants';
import { isMacroAction } from '../protocol/profileConfig';
import type { MacroAction, MacroDefinition, MacroLoopMode, MouseConfig } from '../types/mouse';

interface Props {
  config: MouseConfig;
  profileId: string;
  isActive: boolean;
  autoApply: boolean;
  canSend: boolean;
  isBusy: boolean;
  onPatch: (
    updater: (prev: MouseConfig) => MouseConfig,
    syncKind?: AutoSyncKind,
    debounceMs?: number
  ) => void;
  onManualApply: () => void;
}

const MAX_MACROS = 64;
const MAX_MACRO_STEPS = 512;
const MIN_MACRO_DELAY_MS = 2;
const MAX_MACRO_DELAY_MS = 25000;
const MAX_TEXT_LENGTH = 128;

const KEY_LABEL_BY_CODE = new Map<number, string>(
  HID_KEY_OPTIONS.map((key) => [key.code, key.label])
);
const MOUSE_ACTION_LABEL_BY_CODE = new Map<number, string>(
  MACRO_MOUSE_ACTIONS.map((action) => [action.code, action.label])
);

const KEY_CODE_TO_HID: ReadonlyMap<string, { code: number; label: string }> = (() => {
  const map = new Map<string, { code: number; label: string }>();
  const register = (eventCode: string, hidCode: number, fallbackLabel: string) => {
    map.set(eventCode, {
      code: hidCode,
      label: KEY_LABEL_BY_CODE.get(hidCode) ?? fallbackLabel,
    });
  };

  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i);
    register(`Key${ch}`, 0x04 + i, ch);
  }
  for (let i = 0; i < 9; i++) {
    const digit = String(i + 1);
    register(`Digit${digit}`, 0x1e + i, digit);
  }
  register('Digit0', 0x27, '0');
  register('Enter', 0x28, 'Enter');
  register('Escape', 0x29, 'Esc');
  register('Backspace', 0x2a, 'BackSpace');
  register('Tab', 0x2b, 'Tab');
  register('Space', 0x2c, 'Space');
  register('Minus', 0x2d, '-');
  register('Equal', 0x2e, '=');
  register('BracketLeft', 0x2f, '[');
  register('BracketRight', 0x30, ']');
  register('Backslash', 0x31, '\\');
  register('Semicolon', 0x33, ';');
  register('Quote', 0x34, "'");
  register('Backquote', 0x35, '`');
  register('Comma', 0x36, ',');
  register('Period', 0x37, '.');
  register('Slash', 0x38, '/');
  register('CapsLock', 0x39, 'CapsLock');
  for (let f = 1; f <= 12; f++) {
    register(`F${f}`, 0x3a + (f - 1), `F${f}`);
  }
  register('Insert', 0x49, 'Insert');
  register('Home', 0x4a, 'Home');
  register('PageUp', 0x4b, 'Page Up');
  register('Delete', 0x4c, 'Delete');
  register('End', 0x4d, 'End');
  register('PageDown', 0x4e, 'Page Down');
  register('ArrowRight', 0x4f, 'Right');
  register('ArrowLeft', 0x50, 'Left');
  register('ArrowDown', 0x51, 'Down');
  register('ArrowUp', 0x52, 'Up');

  return map;
})();

function clampMacroDelay(value: number): number {
  if (!Number.isFinite(value)) return MIN_MACRO_DELAY_MS;
  return Math.min(MAX_MACRO_DELAY_MS, Math.max(MIN_MACRO_DELAY_MS, Math.round(value)));
}

function isEditableElement(target: EventTarget | Element | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

interface MacroInsertToolbarProps {
  isRecording: boolean;
  canRecord: boolean;
  canInsertPair: boolean;
  defaultDelay: number;
  onToggleRecording: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onInsertKeyTap: (keyCode: number) => void;
  onInsertMouseClick: (mouseCode: number) => void;
  onDefaultDelayChange: (delayMs: number) => void;
}

const MacroInsertToolbar = memo(function MacroInsertToolbar({
  isRecording,
  canRecord,
  canInsertPair,
  defaultDelay,
  onToggleRecording,
  onInsertKeyTap,
  onInsertMouseClick,
  onDefaultDelayChange,
}: MacroInsertToolbarProps) {
  const [manualKeyCode, setManualKeyCode] = useState(0x04);
  const [manualMouseCode, setManualMouseCode] = useState(0xf1);

  return (
    <div className="macro-toolbar macro-record-actions">
      <button
        type="button"
        className={`btn btn-sm ${isRecording ? 'btn-primary' : ''}`}
        disabled={!isRecording && !canRecord}
        onClick={onToggleRecording}
      >
        {isRecording ? 'Stop Recording' : 'Record Keyboard'}
      </button>

      <select
        aria-label="Key to insert"
        value={manualKeyCode}
        onChange={(e) => setManualKeyCode(Number(e.target.value))}
      >
        {HID_KEY_OPTIONS.map((k) => (
          <option key={k.code} value={k.code}>
            {k.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!canInsertPair}
        onClick={() => onInsertKeyTap(manualKeyCode)}
      >
        + Key Tap
      </button>

      <select
        aria-label="Mouse action to insert"
        value={manualMouseCode}
        onChange={(e) => setManualMouseCode(Number(e.target.value))}
      >
        {MACRO_MOUSE_ACTIONS.map((m) => (
          <option key={m.code} value={m.code}>
            {m.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!canInsertPair}
        onClick={() => onInsertMouseClick(manualMouseCode)}
      >
        + Click
      </button>

      <label style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
        Delay:
        <input
          type="number"
          min={MIN_MACRO_DELAY_MS}
          max={MAX_MACRO_DELAY_MS}
          style={{ width: 64, marginLeft: 5 }}
          value={defaultDelay}
          onChange={(e) =>
            onDefaultDelayChange(clampMacroDelay(Number(e.target.value) || MIN_MACRO_DELAY_MS))
          }
        />
        ms
      </label>
    </div>
  );
});

interface MacroStepRowProps {
  index: number;
  step: MacroAction;
  onToggleDirection: (index: number) => void;
  onChangeDelay: (index: number, delayMs: number) => void;
  onRemove: (index: number) => void;
}

const MacroStepRow = memo(function MacroStepRow({
  index,
  step,
  onToggleDirection,
  onChangeDelay,
  onRemove,
}: MacroStepRowProps) {
  return (
    <div className="macro-step-row">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          #{index + 1}
        </span>
        <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>{step.label}</span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onToggleDirection(index)}
        >
          {step.direction === 'down' ? '↓ Press' : '↑ Release'}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          type="number"
          min={MIN_MACRO_DELAY_MS}
          max={MAX_MACRO_DELAY_MS}
          className="mono"
          aria-label={`Delay for event ${index + 1}`}
          style={{ width: 73 }}
          value={step.delayMs}
          onChange={(e) =>
            onChangeDelay(index, clampMacroDelay(Number(e.target.value) || MIN_MACRO_DELAY_MS))
          }
        />
        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>ms</span>
        <button
          type="button"
          className="btn btn-sm"
          aria-label={`Remove event ${index + 1}`}
          onClick={() => onRemove(index)}
        >
          ✕
        </button>
      </div>
    </div>
  );
});

interface RecordingSession {
  profileId: string;
  macroId: string;
  macroRef: MacroDefinition;
  baseSteps: readonly MacroAction[];
}

export const MacroEditorPanel = memo(function MacroEditorPanel({
  config,
  profileId,
  isActive,
  autoApply,
  canSend,
  isBusy,
  onPatch,
  onManualApply,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(config.macros[0]?.id ?? '');
  const [isRecording, setIsRecording] = useState(false);
  const [defaultDelay, setDefaultDelay] = useState(25);
  const [draftSteps, setDraftSteps] = useState<MacroAction[] | null>(null);

  const defaultDelayRef = useRef(defaultDelay);
  defaultDelayRef.current = defaultDelay;
  const lastEventTimeRef = useRef<number | null>(null);
  const pressedKeysRef = useRef<Set<number>>(new Set());
  const recordedStepsRef = useRef<MacroAction[]>([]);
  const recordingSessionRef = useRef<RecordingSession | null>(null);
  const draftRafRef = useRef<number | null>(null);

  const selectedMacro =
    config.macros.find((m) => m.id === selectedId) ?? config.macros[0] ?? null;

  const isSelectedMacroBound = Boolean(
    selectedMacro &&
      config.buttons.some(
        (b) => isMacroAction(b.actionId) && b.macroId === selectedMacro.id
      )
  );

  if (
    recordingSessionRef.current &&
    recordingSessionRef.current.profileId === profileId &&
    selectedMacro &&
    recordingSessionRef.current.macroId === selectedMacro.id
  ) {
    recordingSessionRef.current.macroRef = selectedMacro;
  }

  const latestRef = useRef({
    config,
    profileId,
    selectedMacro,
    isSelectedMacroBound,
    isRecording,
    autoApply,
    canSend,
    onPatch,
    onManualApply,
  });
  latestRef.current = {
    config,
    profileId,
    selectedMacro,
    isSelectedMacroBound,
    isRecording,
    autoApply,
    canSend,
    onPatch,
    onManualApply,
  };

  const cancelDraftRaf = useCallback(() => {
    if (draftRafRef.current !== null) {
      cancelAnimationFrame(draftRafRef.current);
      draftRafRef.current = null;
    }
  }, []);

  const stopAndCommitRecording = useCallback((skipAutoUpload = false) => {
    cancelDraftRaf();
    const session = recordingSessionRef.current;
    const buffered = recordedStepsRef.current;

    recordingSessionRef.current = null;
    recordedStepsRef.current = [];
    lastEventTimeRef.current = null;
    pressedKeysRef.current.clear();
    setDraftSteps(null);
    setIsRecording(false);

    if (!session || buffered.length === 0) return;

    const {
      config: currentConfig,
      profileId: currentProfileId,
      autoApply: currentAutoApply,
      canSend: currentCanSend,
      onPatch: patch,
      onManualApply: manualApply,
    } = latestRef.current;

    const sameProfile = session.profileId === currentProfileId;
    const wasBound = currentConfig.buttons.some(
      (b) => isMacroAction(b.actionId) && b.macroId === session.macroId
    );

    patch((prev) => {
      let changed = false;
      const macros = prev.macros.map((m) => {
        const matches = sameProfile ? m.id === session.macroId : m === session.macroRef;
        if (!matches) return m;
        const remaining = Math.max(0, MAX_MACRO_STEPS - m.steps.length);
        if (remaining === 0) return m;
        changed = true;
        return {
          ...m,
          steps: [...m.steps, ...buffered.slice(0, remaining)],
        };
      });
      return changed ? { ...prev, macros } : prev;
    });

    if (!skipAutoUpload && sameProfile && wasBound && currentAutoApply && currentCanSend) {
      manualApply();
    }
  }, [cancelDraftRaf]);

  const updateMacro = useCallback((
    macroId: string,
    updater: (m: MacroDefinition) => MacroDefinition,
    syncIfBound = true
  ) => {
    const { config: currentConfig, onPatch: patch } = latestRef.current;
    const isBound = currentConfig.buttons.some(
      (b) => isMacroAction(b.actionId) && b.macroId === macroId
    );
    patch(
      (prev) => {
        let changed = false;
        const macros = prev.macros.map((m) => {
          if (m.id !== macroId) return m;
          const next = updater(m);
          if (next !== m) changed = true;
          return next;
        });
        return changed ? { ...prev, macros } : prev;
      },
      syncIfBound && isBound ? 'buttons' : undefined,
      syncIfBound ? 350 : 0
    );
  }, []);

  const selectedMacroId = selectedMacro?.id ?? null;

  useLayoutEffect(() => {
    if (!isRecording || !isActive || !selectedMacroId) {
      if (isRecording || recordingSessionRef.current) {
        stopAndCommitRecording();
      }
      return;
    }

    const currentMacro = latestRef.current.selectedMacro;
    if (!currentMacro || currentMacro.id !== selectedMacroId) {
      stopAndCommitRecording();
      return;
    }

    if (
      !recordingSessionRef.current ||
      recordingSessionRef.current.profileId !== profileId ||
      recordingSessionRef.current.macroId !== selectedMacroId
    ) {
      recordingSessionRef.current = {
        profileId,
        macroId: currentMacro.id,
        macroRef: currentMacro,
        baseSteps: currentMacro.steps,
      };
      recordedStepsRef.current = [];
      lastEventTimeRef.current = null;
      pressedKeysRef.current.clear();
    }

    const scheduleDraftPreview = () => {
      if (draftRafRef.current !== null) return;
      draftRafRef.current = requestAnimationFrame(() => {
        draftRafRef.current = null;
        const activeSession = recordingSessionRef.current;
        if (!activeSession) return;
        setDraftSteps([...activeSession.baseSteps, ...recordedStepsRef.current]);
      });
    };

    const appendRecordedStep = (
      e: KeyboardEvent,
      mapped: { code: number; label: string },
      direction: 'down' | 'up'
    ) => {
      const activeSession = recordingSessionRef.current;
      if (!activeSession) return;
      const buffered = recordedStepsRef.current;
      if (activeSession.baseSteps.length + buffered.length >= MAX_MACRO_STEPS) {
        return;
      }

      if (lastEventTimeRef.current !== null && buffered.length > 0) {
        const prevIdx = buffered.length - 1;
        const elapsed = clampMacroDelay(e.timeStamp - lastEventTimeRef.current);
        buffered[prevIdx] = { ...buffered[prevIdx], delayMs: elapsed };
      }

      lastEventTimeRef.current = e.timeStamp;
      buffered.push({
        kind: 'key',
        code: mapped.code,
        label: mapped.label,
        direction,
        delayMs: clampMacroDelay(defaultDelayRef.current),
      });
      scheduleDraftPreview();
    };

    const handleDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      const mapped = KEY_CODE_TO_HID.get(e.code);
      if (!mapped) return;
      e.preventDefault();
      if (e.repeat || pressedKeysRef.current.has(mapped.code)) return;
      const activeSession = recordingSessionRef.current;
      if (!activeSession) return;
      if (activeSession.baseSteps.length + recordedStepsRef.current.length >= MAX_MACRO_STEPS) return;
      pressedKeysRef.current.add(mapped.code);
      appendRecordedStep(e, mapped, 'down');
    };

    const handleUp = (e: KeyboardEvent) => {
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      const mapped = KEY_CODE_TO_HID.get(e.code);
      if (!mapped) return;
      if (!pressedKeysRef.current.has(mapped.code)) return;
      pressedKeysRef.current.delete(mapped.code);
      e.preventDefault();
      appendRecordedStep(e, mapped, 'up');
    };

    window.addEventListener('keydown', handleDown, true);
    window.addEventListener('keyup', handleUp, true);
    return () => {
      window.removeEventListener('keydown', handleDown, true);
      window.removeEventListener('keyup', handleUp, true);
      stopAndCommitRecording();
    };
  }, [isRecording, isActive, profileId, selectedMacroId, stopAndCommitRecording]);

  const addNewMacro = () => {
    if (isRecording) stopAndCommitRecording();
    if (latestRef.current.config.macros.length >= MAX_MACROS) return;
    const id = crypto.randomUUID();
    onPatch((prev) => {
      if (prev.macros.length >= MAX_MACROS) return prev;
      const fresh: MacroDefinition = {
        id,
        name: `Macro ${prev.macros.length + 1}`.slice(0, MAX_TEXT_LENGTH),
        loopMode: 0,
        loopCount: 1,
        steps: [],
      };
      return { ...prev, macros: [...prev.macros, fresh] };
    });
    setSelectedId(id);
  };

  const deleteMacro = (id: string) => {
    if (recordingSessionRef.current?.macroId === id) {
      cancelDraftRaf();
      recordingSessionRef.current = null;
      recordedStepsRef.current = [];
      lastEventTimeRef.current = null;
      pressedKeysRef.current.clear();
      setDraftSteps(null);
      setIsRecording(false);
    } else if (isRecording) {
      stopAndCommitRecording();
    }

    const wasBound = latestRef.current.config.buttons.some(
      (b) => isMacroAction(b.actionId) && b.macroId === id
    );
    onPatch(
      (prev) => ({
        ...prev,
        macros: prev.macros.filter((m) => m.id !== id),
        buttons: wasBound
          ? prev.buttons.map((b) =>
              isMacroAction(b.actionId) && b.macroId === id
                ? { ...b, actionId: 0x00, macroId: undefined }
                : b
            )
          : prev.buttons,
      }),
      wasBound ? 'buttons' : undefined
    );
  };

  const handleToggleRecording = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    const { isRecording: activeRecording, selectedMacro: currentMacro, profileId: currentProfileId } = latestRef.current;
    if (activeRecording) {
      stopAndCommitRecording();
      return;
    }
    if (!currentMacro || currentMacro.steps.length >= MAX_MACRO_STEPS) return;
    recordingSessionRef.current = {
      profileId: currentProfileId,
      macroId: currentMacro.id,
      macroRef: currentMacro,
      baseSteps: currentMacro.steps,
    };
    recordedStepsRef.current = [];
    lastEventTimeRef.current = null;
    pressedKeysRef.current.clear();
    setDraftSteps(null);
    setIsRecording(true);
  }, [stopAndCommitRecording]);

  const addPair = useCallback((kind: 'key' | 'mouse', code: number, label: string) => {
    if (latestRef.current.isRecording) {
      stopAndCommitRecording(true);
    }
    const targetMacro = latestRef.current.selectedMacro;
    if (!targetMacro) return;
    const delay = clampMacroDelay(defaultDelayRef.current);
    updateMacro(targetMacro.id, (m) => {
      if (m.steps.length + 2 > MAX_MACRO_STEPS) return m;
      return {
        ...m,
        steps: [
          ...m.steps,
          { kind, code, label, direction: 'down', delayMs: delay },
          { kind, code, label, direction: 'up', delayMs: delay },
        ],
      };
    });
  }, [stopAndCommitRecording, updateMacro]);

  const handleInsertKeyTap = useCallback((keyCode: number) => {
    addPair('key', keyCode, KEY_LABEL_BY_CODE.get(keyCode) ?? 'Key');
  }, [addPair]);

  const handleInsertMouseClick = useCallback((mouseCode: number) => {
    addPair('mouse', mouseCode, MOUSE_ACTION_LABEL_BY_CODE.get(mouseCode) ?? 'Mouse');
  }, [addPair]);

  const handleDefaultDelayChange = useCallback((delayMs: number) => {
    const clamped = clampMacroDelay(delayMs);
    defaultDelayRef.current = clamped;
    setDefaultDelay(clamped);
  }, []);

  const handleToggleStepDirection = useCallback((index: number) => {
    if (latestRef.current.isRecording) {
      stopAndCommitRecording(true);
    }
    const targetMacro = latestRef.current.selectedMacro;
    if (!targetMacro) return;
    updateMacro(targetMacro.id, (m) => {
      if (index < 0 || index >= m.steps.length) return m;
      return {
        ...m,
        steps: m.steps.map((s, i) =>
          i === index ? { ...s, direction: s.direction === 'down' ? 'up' : 'down' } : s
        ),
      };
    });
  }, [stopAndCommitRecording, updateMacro]);

  const handleChangeStepDelay = useCallback((index: number, delayMs: number) => {
    if (latestRef.current.isRecording) {
      stopAndCommitRecording(true);
    }
    const targetMacro = latestRef.current.selectedMacro;
    if (!targetMacro) return;
    const clamped = clampMacroDelay(delayMs);
    updateMacro(targetMacro.id, (m) => {
      const current = m.steps[index];
      if (!current || current.delayMs === clamped) return m;
      return {
        ...m,
        steps: m.steps.map((s, i) => (i === index ? { ...s, delayMs: clamped } : s)),
      };
    });
  }, [stopAndCommitRecording, updateMacro]);

  const handleRemoveStep = useCallback((index: number) => {
    if (latestRef.current.isRecording) {
      stopAndCommitRecording(true);
    }
    const targetMacro = latestRef.current.selectedMacro;
    if (!targetMacro) return;
    updateMacro(targetMacro.id, (m) => {
      if (index < 0 || index >= m.steps.length) return m;
      return {
        ...m,
        steps: m.steps.filter((_, i) => i !== index),
      };
    });
  }, [stopAndCommitRecording, updateMacro]);

  const handleManualSaveAndUpload = () => {
    if (isRecording) {
      stopAndCommitRecording(true);
    }
    onManualApply();
  };

  const activeSession = recordingSessionRef.current;
  const hasMatchingDraft =
    isRecording &&
    draftSteps !== null &&
    activeSession !== null &&
    activeSession.profileId === profileId &&
    activeSession.macroId === selectedMacro?.id;

  const displayedSteps = hasMatchingDraft
    ? draftSteps
    : (selectedMacro?.steps ?? []);

  return (
    <div className="atelier-stack macro-panel">
      <section className="atelier-card">
        <div className="atelier-header">
          <h2 className="atelier-title">Macro Studio</h2>
          <div className="macro-toolbar">
            <button
              type="button"
              className="btn btn-sm"
              disabled={config.macros.length >= MAX_MACROS}
              onClick={addNewMacro}
            >
              + New Macro
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!canSend || isBusy}
              onClick={handleManualSaveAndUpload}
            >
              {autoApply && isSelectedMacroBound ? 'Sync Macros Now' : 'Save & Upload'}
            </button>
          </div>
        </div>

        <div className="macro-workspace">
          <div className="macro-saved">
            <h3>Saved macros</h3>
            {config.macros.length ? (
              <div className="macro-saved-list" role="group" aria-label="Saved macros">
                {config.macros.map((macro) => {
                  const isCurrent = selectedMacro?.id === macro.id;
                  const eventCount = isCurrent ? displayedSteps.length : macro.steps.length;
                  return (
                    <div className={`macro-saved-item ${isCurrent ? 'active' : ''}`} key={macro.id}>
                      <button
                        type="button"
                        className="macro-choice"
                        aria-pressed={isCurrent}
                        title={macro.name}
                        onClick={() => {
                          if (isRecording) stopAndCommitRecording();
                          setSelectedId(macro.id);
                        }}
                      >
                        <span>{macro.name || 'Untitled macro'}</span>
                        <small>{eventCount} events</small>
                      </button>
                      <button
                        className="btn btn-sm"
                        type="button"
                        aria-label={`Delete ${macro.name || 'macro'}`}
                        title="Delete macro"
                        onClick={() => deleteMacro(macro.id)}
                      >
                        <span aria-hidden="true">&times;</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : <p className="panel-hint">Create a macro to start recording.</p>}
          </div>

          {selectedMacro && (
            <div className="atelier-subpanel macro-editor">
              <div className="macro-fields">
                <label>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Macro Name
                  </div>
                  <input
                    type="text"
                    style={{ width: '100%' }}
                    maxLength={MAX_TEXT_LENGTH}
                    value={selectedMacro.name}
                    onChange={(e) => {
                      const nextName = e.target.value.slice(0, MAX_TEXT_LENGTH);
                      updateMacro(
                        selectedMacro.id,
                        (m) => (m.name === nextName ? m : { ...m, name: nextName }),
                        false
                      );
                    }}
                  />
                </label>

                <label>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Playback Mode
                  </div>
                  <select
                    style={{ width: '100%' }}
                    value={selectedMacro.loopMode}
                    onChange={(e) => {
                      const nextMode = Number(e.target.value) as MacroLoopMode;
                      updateMacro(selectedMacro.id, (m) =>
                        m.loopMode === nextMode ? m : { ...m, loopMode: nextMode }
                      );
                    }}
                  >
                    <option value={0}>Play N Times</option>
                    <option value={1}>Stop on Release</option>
                    <option value={2}>Toggle Press / Stop</option>
                  </select>
                </label>

                <label className="macro-repeat">
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Repeats
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={255}
                    style={{ width: '100%' }}
                    value={selectedMacro.loopCount}
                    onChange={(e) => {
                      const nextCount = Math.max(1, Math.min(255, Math.round(Number(e.target.value) || 1)));
                      updateMacro(selectedMacro.id, (m) =>
                        m.loopCount === nextCount ? m : { ...m, loopCount: nextCount }
                      );
                    }}
                  />
                </label>
              </div>

              <MacroInsertToolbar
                isRecording={isRecording}
                canRecord={displayedSteps.length < MAX_MACRO_STEPS}
                canInsertPair={displayedSteps.length + 2 <= MAX_MACRO_STEPS}
                defaultDelay={defaultDelay}
                onToggleRecording={handleToggleRecording}
                onInsertKeyTap={handleInsertKeyTap}
                onInsertMouseClick={handleInsertMouseClick}
                onDefaultDelayChange={handleDefaultDelayChange}
              />

              <div className="macro-timeline" aria-label="Macro timeline">
                {displayedSteps.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: 10 }}>
                    Click Record Keyboard or insert a Key Tap / Mouse Click above. Bind any saved
                    macro to a side button under the Buttons tab.
                  </div>
                ) : (
                  displayedSteps.map((step, idx) => (
                    <MacroStepRow
                      key={idx}
                      index={idx}
                      step={step}
                      onToggleDirection={handleToggleStepDirection}
                      onChangeDelay={handleChangeStepDelay}
                      onRemove={handleRemoveStep}
                    />
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
});
