import { useState } from 'react';
import type { AutoSyncKind } from '../hooks/useWebHidMouse';
import {
  BUTTON_ACTIONS,
  HID_KEY_OPTIONS,
  MOUSE_BUTTON_SLOTS,
} from '../protocol/constants';
import { hasPhysicalLeftClick, isMacroAction, PHYSICAL_LEFT_CLICK_WARNING } from '../protocol/profileConfig';
import type { ButtonBinding, MouseConfig } from '../types/mouse';

interface Props {
  config: MouseConfig;
  selectedSlot: number;
  autoApply: boolean;
  canSend: boolean;
  isBusy: boolean;
  onSelectSlot: (slotIndex: number) => void;
  onPatch: (
    updater: (prev: MouseConfig) => MouseConfig,
    syncKind?: AutoSyncKind,
    debounceMs?: number
  ) => void;
  onManualApply: () => void;
}

const CATEGORIES = ['Basic', 'DPI', 'Special', 'Media', 'Browser', 'Shortcut'] as const;

export function ButtonsPanel({
  config,
  selectedSlot,
  autoApply,
  canSend,
  isBusy,
  onSelectSlot,
  onPatch,
  onManualApply,
}: Props) {
  const [showAll18, setShowAll18] = useState(false);
  const [guardWarning, setGuardWarning] = useState<string | null>(null);

  const visibleSlots = showAll18
    ? MOUSE_BUTTON_SLOTS
    : MOUSE_BUTTON_SLOTS.filter((s) => s.physicalVisible);

  const activeBinding: ButtonBinding = config.buttons[selectedSlot] ?? {
    slotIndex: selectedSlot,
    actionId: 0x00,
  };

  const getReadableBindingLabel = (binding: ButtonBinding) => {
    if (binding.actionId === 0x10) {
      const mods: string[] = [];
      const mask = binding.customModifierMask ?? 0;
      if (mask & 1) mods.push('Ctrl');
      if (mask & 2) mods.push('Shift');
      if (mask & 4) mods.push('Alt');
      if (mask & 8) mods.push('Win');
      const key = HID_KEY_OPTIONS.find((k) => k.code === binding.customKeyCode)?.label ?? 'Key';
      return [...mods, key].join('+');
    }
    if (isMacroAction(binding.actionId)) {
      const m = config.macros.find((mac) => mac.id === binding.macroId);
      return m ? `Macro: ${m.name}` : 'Macro';
    }
    return BUTTON_ACTIONS.find((a) => a.actionId === binding.actionId)?.label ?? 'Unassigned';
  };

  const updateSlot = (slotIdx: number, next: Partial<ButtonBinding>) => {
    const edit = (prev: MouseConfig) => {
      const buttons = prev.buttons.map((binding, index) => {
        if (index !== slotIdx) return binding;
        const updated = { ...binding, ...next, slotIndex: slotIdx };
        if (isMacroAction(updated.actionId)) {
          const macro = prev.macros.find((m) => m.id === updated.macroId) ?? prev.macros[0];
          updated.macroId = macro?.id;
        } else {
          updated.macroId = undefined;
        }
        return updated;
      });
      if (!hasPhysicalLeftClick(buttons) ||
          (isMacroAction(buttons[slotIdx].actionId) && !buttons[slotIdx].macroId)) {
        return prev;
      }
      return { ...prev, buttons };
    };
    if (edit(config) === config) {
      setGuardWarning(isMacroAction(next.actionId ?? activeBinding.actionId) && config.macros.length === 0
        ? 'Create a macro before assigning it to a button.'
        : PHYSICAL_LEFT_CLICK_WARNING);
      return;
    }
    setGuardWarning(null);
    onPatch(edit, 'buttons');
  };

  function selectAction(actionId: number) {
    const patch: Partial<ButtonBinding> = { actionId };
    if (actionId === 0x10 && !activeBinding.customKeyCode) {
      patch.customKeyCode = 0x04;
      patch.customModifierMask = 0x00;
    }
    updateSlot(selectedSlot, patch);
  }

  const toggleModifier = (bit: number) => {
    const current = activeBinding.customModifierMask ?? 0;
    updateSlot(selectedSlot, { customModifierMask: current ^ bit });
  };

  return (
    <div className="atelier-stack button-panel">
      <section className="atelier-card">
        <div className="atelier-header">
          <h2 className="atelier-title">Button assignments</h2>
          {!autoApply && (
            <button className="btn btn-primary" disabled={!canSend || isBusy} onClick={onManualApply}>
              Save Buttons
            </button>
          )}
        </div>

        {guardWarning && <div className="error-banner" role="status">{guardWarning}</div>}

        <div className="atelier-split-2 button-editor">
          <div>
            <label className="button-extra-toggle">
              <input className="device-toggle" type="checkbox" role="switch" checked={showAll18}
                onChange={(event) => setShowAll18(event.target.checked)} />
              Extra wheel and hidden slots
            </label>
            <div className="button-slot-list">
              {visibleSlots.map((slot) => {
                const binding = config.buttons[slot.slotIndex] ?? {
                  slotIndex: slot.slotIndex,
                  actionId: 0,
                };
                const isSelected = selectedSlot === slot.slotIndex;
                return (
                  <button
                    key={slot.slotIndex}
                    className={`atelier-choice row ${isSelected ? 'active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectSlot(slot.slotIndex)}
                  >
                    <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{slot.label}</span>
                    <span className="tag">{getReadableBindingLabel(binding)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="atelier-subpanel">
            <h3 className="button-edit-heading">{MOUSE_BUTTON_SLOTS[selectedSlot]?.label ?? `Button ${selectedSlot + 1}`}</h3>
            <div className="button-action-list" role="group" aria-label="Button actions">
              {CATEGORIES.map((category) => (
                <div className="button-action-group" key={category}>
                  <h4>{category}</h4>
                  {BUTTON_ACTIONS.filter((action) => action.category === category && action.actionId !== 0x17)
                    .map(({ actionId, label }) => (
                      <button type="button" key={actionId}
                        className={`atelier-choice row ${activeBinding.actionId === actionId ? 'active' : ''}`}
                        aria-pressed={activeBinding.actionId === actionId}
                        disabled={isMacroAction(actionId) && config.macros.length === 0}
                        onClick={() => selectAction(actionId)}>
                        {label}
                      </button>
                    ))}
                </div>
              ))}
            </div>

            {activeBinding.actionId === 0x10 && (
              <div className="atelier-subpanel" style={{ background: 'var(--bg-panel)', marginTop: 12 }}>
                <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
                  Custom Key Combination
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  {[
                    { bit: 1, label: 'Ctrl' },
                    { bit: 2, label: 'Shift' },
                    { bit: 4, label: 'Alt' },
                    { bit: 8, label: 'Win' },
                  ].map((m) => (
                    <button
                      key={m.bit}
                      type="button"
                      className={`btn btn-sm ${
                        (activeBinding.customModifierMask ?? 0) & m.bit ? 'btn-primary' : ''
                      }`}
                      onClick={() => toggleModifier(m.bit)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <select
                  style={{ width: '100%' }}
                  aria-label="Shortcut key"
                  value={activeBinding.customKeyCode ?? 0x04}
                  onChange={(e) => updateSlot(selectedSlot, { customKeyCode: Number(e.target.value) })}
                >
                  {HID_KEY_OPTIONS.map((k) => (
                    <option key={k.code} value={k.code}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isMacroAction(activeBinding.actionId) && (
              <div className="atelier-subpanel" style={{ background: 'var(--bg-panel)', marginTop: 12 }}>
                <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
                  Assign Macro
                </div>
                {config.macros.length === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--warn)' }}>
                    No macros created yet. Open the Macros tab to record or create one.
                  </div>
                ) : (
                  <select
                    style={{ width: '100%' }}
                    aria-label="Macro to assign"
                    value={config.macros.some((macro) => macro.id === activeBinding.macroId) ? activeBinding.macroId : ''}
                    onChange={(e) => updateSlot(selectedSlot, { macroId: e.target.value })}
                  >
                    {!config.macros.some((macro) => macro.id === activeBinding.macroId) && (
                      <option value="" disabled>Select a macro</option>
                    )}
                    {config.macros.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.steps.length} events)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
