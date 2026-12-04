import { useLayoutEffect, useRef, useState } from 'react';
import type { AutoSyncKind } from '../hooks/useWebHidMouse';
import { HID_KEY_OPTIONS, MACRO_MOUSE_ACTIONS } from '../protocol/constants';
import { isMacroAction } from '../protocol/profileConfig';
import type { MacroAction, MacroDefinition, MacroLoopMode, MouseConfig } from '../types/mouse';

interface Props {
  config: MouseConfig;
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

const KEY_CODE_TO_HID: Record<string, { code: number; label: string }> = (() => {
  const map: Record<string, { code: number; label: string }> = {};
  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i);
    map[`Key${ch}`] = { code: 0x04 + i, label: ch };
  }
  '123456789'.split('').forEach((d, i) => {
    map[`Digit${d}`] = { code: 0x1e + i, label: d };
  });
  map.Digit0 = { code: 0x27, label: '0' };
  map.Enter = { code: 0x28, label: 'Enter' };
  map.Escape = { code: 0x29, label: 'Esc' };
  map.Backspace = { code: 0x2a, label: 'BackSpace' };
  map.Tab = { code: 0x2b, label: 'Tab' };
  map.Space = { code: 0x2c, label: 'Space' };
  map.Minus = { code: 0x2d, label: '-' };
  map.Equal = { code: 0x2e, label: '=' };
  map.BracketLeft = { code: 0x2f, label: '[' };
  map.BracketRight = { code: 0x30, label: ']' };
  map.Backslash = { code: 0x31, label: '\\' };
  map.Semicolon = { code: 0x33, label: ';' };
  map.Quote = { code: 0x34, label: "'" };
  map.Backquote = { code: 0x35, label: '`' };
  map.Comma = { code: 0x36, label: ',' };
  map.Period = { code: 0x37, label: '.' };
  map.Slash = { code: 0x38, label: '/' };
  for (let f = 1; f <= 12; f++) {
    map[`F${f}`] = { code: 0x3a + (f - 1), label: `F${f}` };
  }
  map.ArrowRight = { code: 0x4f, label: 'Right' };
  map.ArrowLeft = { code: 0x50, label: 'Left' };
  map.ArrowDown = { code: 0x51, label: 'Down' };
  map.ArrowUp = { code: 0x52, label: 'Up' };
  return map;
})();

export function MacroEditorPanel({
  config,
  autoApply,
  canSend,
  isBusy,
  onPatch,
  onManualApply,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(config.macros[0]?.id ?? '');
  const [isRecording, setIsRecording] = useState(false);
  const [manualKeyCode, setManualKeyCode] = useState(0x04);
  const [manualMouseCode, setManualMouseCode] = useState(0xf1);
  const [defaultDelay, setDefaultDelay] = useState(25);
  const lastEventTimeRef = useRef<number | null>(null);

  const selectedMacro =
    config.macros.find((m) => m.id === selectedId) ?? config.macros[0] ?? null;

  const isSelectedMacroBound = Boolean(
    selectedMacro &&
      config.buttons.some(
        (b) => isMacroAction(b.actionId) && b.macroId === selectedMacro.id
      )
  );

  const updateMacro = (
    macroId: string,
    updater: (m: MacroDefinition) => MacroDefinition,
    syncIfBound = true
  ) => {
    onPatch(
      (prev) => ({
        ...prev,
        macros: prev.macros.map((m) => (m.id === macroId ? updater(m) : m)),
      }),
      syncIfBound && isSelectedMacroBound ? 'buttons' : undefined,
      syncIfBound ? 350 : 0
    );
  };

  useLayoutEffect(() => {
    if (!isRecording || !selectedMacro) return;
    lastEventTimeRef.current = performance.now();

    const onKey = (direction: 'down' | 'up') => (e: KeyboardEvent) => {
      if (direction === 'down' && e.repeat) return;
      const mapped = KEY_CODE_TO_HID[e.code];
      if (!mapped) return;
      e.preventDefault();
      const now = performance.now();
      const elapsed = lastEventTimeRef.current ? Math.round(now - lastEventTimeRef.current) : 25;
      lastEventTimeRef.current = now;
      const delayMs = Math.max(2, Math.min(25000, elapsed));

      const nextStep: MacroAction = {
        kind: 'key',
        code: mapped.code,
        label: mapped.label,
        direction,
        delayMs,
      };
      updateMacro(selectedMacro.id, (m) => ({
        ...m,
        steps: [...m.steps, nextStep],
      }), false);
    };

    const handleDown = onKey('down');
    const handleUp = onKey('up');
    window.addEventListener('keydown', handleDown);
    window.addEventListener('keyup', handleUp);
    return () => {
      window.removeEventListener('keydown', handleDown);
      window.removeEventListener('keyup', handleUp);
    };
  }, [isRecording, selectedMacro?.id]);

  const addNewMacro = () => {
    const id = `macro-${Date.now()}`;
    const fresh: MacroDefinition = {
      id,
      name: `Macro ${config.macros.length + 1}`,
      loopMode: 0,
      loopCount: 1,
      steps: [],
    };
    onPatch((prev) => ({ ...prev, macros: [...prev.macros, fresh] }));
    setSelectedId(id);
  };

  const deleteMacro = (id: string) => {
    setIsRecording(false);
    onPatch(
      (prev) => ({
        ...prev,
        macros: prev.macros.filter((m) => m.id !== id),
        buttons: prev.buttons.map((b) =>
          isMacroAction(b.actionId) && b.macroId === id ? { ...b, actionId: 0x00, macroId: undefined } : b
        ),
      }),
      'buttons'
    );
  };

  const addPair = (kind: 'key' | 'mouse', code: number, label: string) => {
    if (!selectedMacro) return;
    const delay = Math.max(2, defaultDelay);
    updateMacro(selectedMacro.id, (m) => ({
      ...m,
      steps: [
        ...m.steps,
        { kind, code, label, direction: 'down', delayMs: delay },
        { kind, code, label, direction: 'up', delayMs: delay },
      ],
    }));
  };

  return (
    <div className="atelier-stack macro-panel">
      <section className="atelier-card">
        <div className="atelier-header">
          <h2 className="atelier-title">Macro Studio</h2>
          <div className="macro-toolbar">
            <button className="btn btn-sm" onClick={addNewMacro}>
              + New Macro
            </button>
            <button
              className="btn btn-sm btn-primary"
              disabled={!canSend || isBusy}
              onClick={onManualApply}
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
                {config.macros.map((macro) => (
                  <div className={`macro-saved-item ${selectedMacro?.id === macro.id ? 'active' : ''}`} key={macro.id}>
                    <button type="button" className="macro-choice" aria-pressed={selectedMacro?.id === macro.id}
                      title={macro.name} onClick={() => { setIsRecording(false); setSelectedId(macro.id); }}>
                      <span>{macro.name || 'Untitled macro'}</span>
                      <small>{macro.steps.length} events</small>
                    </button>
                    <button className="btn btn-sm" type="button" aria-label={`Delete ${macro.name || 'macro'}`}
                      title="Delete macro" onClick={() => deleteMacro(macro.id)}><span aria-hidden="true">&times;</span></button>
                  </div>
                ))}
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
                    value={selectedMacro.name}
                    onChange={(e) =>
                      updateMacro(selectedMacro.id, (m) => ({ ...m, name: e.target.value }), false)
                    }
                  />
                </label>

                <label>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Playback Mode
                  </div>
                  <select
                    style={{ width: '100%' }}
                    value={selectedMacro.loopMode}
                    onChange={(e) =>
                      updateMacro(selectedMacro.id, (m) => ({
                        ...m,
                        loopMode: Number(e.target.value) as MacroLoopMode,
                      }))
                    }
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
                    onChange={(e) =>
                      updateMacro(selectedMacro.id, (m) => ({
                        ...m,
                        loopCount: Math.max(1, Math.min(255, Number(e.target.value) || 1)),
                      }))
                    }
                  />
                </label>
              </div>

              <div className="macro-toolbar macro-record-actions">
                <button
                  className={`btn btn-sm ${isRecording ? 'btn-primary' : ''}`}
                  onClick={() => {
                    const next = !isRecording;
                    setIsRecording(next);
                    if (!next && isSelectedMacroBound && autoApply && canSend) {
                      onManualApply();
                    }
                  }}
                >
                  {isRecording ? 'Stop Recording' : 'Record Keyboard'}
                </button>

                <select
                  aria-label="Key to insert" value={manualKeyCode}
                  onChange={(e) => setManualKeyCode(Number(e.target.value))}
                >
                  {HID_KEY_OPTIONS.map((k) => (
                    <option key={k.code} value={k.code}>
                      {k.label}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const found = HID_KEY_OPTIONS.find((k) => k.code === manualKeyCode);
                    addPair('key', manualKeyCode, found?.label ?? 'Key');
                  }}
                >
                  + Key Tap
                </button>

                <select
                  aria-label="Mouse action to insert" value={manualMouseCode}
                  onChange={(e) => setManualMouseCode(Number(e.target.value))}
                >
                  {MACRO_MOUSE_ACTIONS.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const found = MACRO_MOUSE_ACTIONS.find((m) => m.code === manualMouseCode);
                    addPair('mouse', manualMouseCode, found?.label ?? 'Mouse');
                  }}
                >
                  + Click
                </button>

                <label style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Delay:
                  <input
                    type="number"
                    min={2}
                    max={25000}
                    style={{ width: 64, marginLeft: 5 }}
                    value={defaultDelay}
                    onChange={(e) => setDefaultDelay(Math.max(2, Number(e.target.value) || 2))}
                  />
                  ms
                </label>
              </div>

              <div className="macro-timeline" aria-label="Macro timeline">
                {selectedMacro.steps.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: 10 }}>
                    Click Record Keyboard or insert a Key Tap / Mouse Click above. Bind any saved
                    macro to a side button under the Buttons tab.
                  </div>
                ) : (
                  selectedMacro.steps.map((step, idx) => (
                    <div key={idx} className="macro-step-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          #{idx + 1}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>{step.label}</span>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updateMacro(selectedMacro.id, (m) => ({
                              ...m,
                              steps: m.steps.map((s, i) =>
                                i === idx
                                  ? { ...s, direction: s.direction === 'down' ? 'up' : 'down' }
                                  : s
                              ),
                            }))
                          }
                        >
                          {step.direction === 'down' ? '↓ Press' : '↑ Release'}
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input
                          type="number"
                          min={2}
                          max={25000}
                          className="mono"
                          aria-label={`Delay for event ${idx + 1}`}
                          style={{ width: 73 }}
                          value={step.delayMs}
                          onChange={(e) => {
                            const v = Math.max(2, Number(e.target.value) || 2);
                            updateMacro(selectedMacro.id, (m) => ({
                              ...m,
                              steps: m.steps.map((s, i) =>
                                i === idx ? { ...s, delayMs: v } : s
                              ),
                            }));
                          }}
                        />
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>ms</span>
                        <button
                          className="btn btn-sm"
                          aria-label={`Remove event ${idx + 1}`}
                          onClick={() =>
                            updateMacro(selectedMacro.id, (m) => ({
                              ...m,
                              steps: m.steps.filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
