import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { AutoSyncKind } from '../hooks/useWebHidMouse';
import {
  BUTTON_ACTIONS,
  HID_KEY_OPTIONS,
  MOUSE_BUTTON_SLOTS,
  type ButtonActionDef,
} from '../protocol/constants';
import { hasPhysicalLeftClick, isMacroAction, PHYSICAL_LEFT_CLICK_WARNING } from '../protocol/profileConfig';
import type { ButtonBinding, MacroDefinition, MouseConfig } from '../types/mouse';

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
type ActionCategory = (typeof CATEGORIES)[number];

const PHYSICAL_SLOTS = MOUSE_BUTTON_SLOTS.filter((slot) => slot.physicalVisible);
const ACTION_BY_ID = new Map<number, ButtonActionDef>(
  BUTTON_ACTIONS.map((action) => [action.actionId, action])
);
const KEY_LABEL_BY_CODE = new Map<number, string>(
  HID_KEY_OPTIONS.map((key) => [key.code, key.label])
);
const ACTIONS_BY_CATEGORY = new Map<ActionCategory, readonly ButtonActionDef[]>(
  CATEGORIES.map((category) => [
    category,
    BUTTON_ACTIONS.filter((action) => action.category === category && action.actionId !== 0x17),
  ])
);
const MODIFIER_BITS = [
  { bit: 1, label: 'Ctrl' },
  { bit: 2, label: 'Shift' },
  { bit: 4, label: 'Alt' },
  { bit: 8, label: 'Win' },
] as const;

function getReadableBindingLabel(
  binding: ButtonBinding,
  macrosById: ReadonlyMap<string, MacroDefinition>
): string {
  if (binding.actionId === 0x10) {
    const mods: string[] = [];
    const mask = binding.customModifierMask ?? 0;
    if (mask & 1) mods.push('Ctrl');
    if (mask & 2) mods.push('Shift');
    if (mask & 4) mods.push('Alt');
    if (mask & 8) mods.push('Win');
    const key =
      (binding.customKeyCode !== undefined ? KEY_LABEL_BY_CODE.get(binding.customKeyCode) : undefined) ?? 'Key';
    return [...mods, key].join('+');
  }
  if (isMacroAction(binding.actionId)) {
    const macro = binding.macroId ? macrosById.get(binding.macroId) : undefined;
    return macro ? `Macro: ${macro.name}` : 'Macro';
  }
  return ACTION_BY_ID.get(binding.actionId)?.label ?? 'Unassigned';
}

function resolveUpdatedBinding(
  prev: MouseConfig,
  slotIdx: number,
  next: Partial<ButtonBinding>
): ButtonBinding {
  const current = prev.buttons[slotIdx] ?? { slotIndex: slotIdx, actionId: 0x00 };
  const updated: ButtonBinding = { ...current, ...next, slotIndex: slotIdx };
  if (isMacroAction(updated.actionId)) {
    const hasExisting = updated.macroId !== undefined && prev.macros.some((m) => m.id === updated.macroId);
    updated.macroId = hasExisting ? updated.macroId : prev.macros[0]?.id;
  } else {
    updated.macroId = undefined;
  }
  return updated;
}

function isSameBinding(a: ButtonBinding | undefined, b: ButtonBinding): boolean {
  if (!a) return false;
  return (
    a.slotIndex === b.slotIndex &&
    a.actionId === b.actionId &&
    a.customKeyCode === b.customKeyCode &&
    a.customModifierMask === b.customModifierMask &&
    a.macroId === b.macroId
  );
}

function applySlotEdit(prev: MouseConfig, slotIdx: number, next: Partial<ButtonBinding>): MouseConfig {
  const current = prev.buttons[slotIdx];
  const updated = resolveUpdatedBinding(prev, slotIdx, next);
  if (isSameBinding(current, updated)) return prev;
  if (isMacroAction(updated.actionId) && !updated.macroId) return prev;
  const buttons = prev.buttons.map((binding, index) => (index === slotIdx ? updated : binding));
  if (!hasPhysicalLeftClick(buttons)) return prev;
  return { ...prev, buttons };
}

interface SlotButtonProps {
  slotIndex: number;
  label: string;
  bindingLabel: string;
  isSelected: boolean;
  onSelect: (slotIndex: number) => void;
}

const SlotButton = memo(function SlotButton({
  slotIndex,
  label,
  bindingLabel,
  isSelected,
  onSelect,
}: SlotButtonProps) {
  return (
    <button
      type="button"
      className={`atelier-choice row ${isSelected ? 'active' : ''}`}
      aria-pressed={isSelected}
      onClick={() => onSelect(slotIndex)}
    >
      <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{label}</span>
      <span className="tag">{bindingLabel}</span>
    </button>
  );
});

interface ActionButtonProps {
  actionId: number;
  label: string;
  isActive: boolean;
  disabled: boolean;
  onSelect: (actionId: number) => void;
}

const ActionButton = memo(function ActionButton({
  actionId,
  label,
  isActive,
  disabled,
  onSelect,
}: ActionButtonProps) {
  return (
    <button
      type="button"
      className={`atelier-choice row ${isActive ? 'active' : ''}`}
      aria-pressed={isActive}
      disabled={disabled}
      onClick={() => onSelect(actionId)}
    >
      {label}
    </button>
  );
});

export const ButtonsPanel = memo(function ButtonsPanel({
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
  const [guardWarning, setGuardWarning] = useState<{
    slot: number;
    config: MouseConfig;
    message: string;
  } | null>(null);

  const macrosById = useMemo(
    () => new Map(config.macros.map((macro) => [macro.id, macro])),
    [config.macros]
  );

  const visibleSlots = showAll18 ? MOUSE_BUTTON_SLOTS : PHYSICAL_SLOTS;
  const activeBinding: ButtonBinding = config.buttons[selectedSlot] ?? {
    slotIndex: selectedSlot,
    actionId: 0x00,
  };

  const latestRef = useRef({ config, selectedSlot, activeBinding, onPatch });
  latestRef.current = { config, selectedSlot, activeBinding, onPatch };

  const updateSlot = useCallback((slotIdx: number, next: Partial<ButtonBinding>) => {
    const { config: currentConfig, selectedSlot: currentSlot, onPatch: patch } = latestRef.current;
    const currentBinding = currentConfig.buttons[slotIdx] ?? { slotIndex: slotIdx, actionId: 0x00 };
    const candidate = resolveUpdatedBinding(currentConfig, slotIdx, next);
    if (isSameBinding(currentBinding, candidate)) {
      setGuardWarning(null);
      return;
    }
    const patched = applySlotEdit(currentConfig, slotIdx, next);
    if (patched === currentConfig) {
      setGuardWarning({
        slot: currentSlot,
        config: currentConfig,
        message:
          isMacroAction(candidate.actionId) && currentConfig.macros.length === 0
            ? 'Create a macro before assigning it to a button.'
            : PHYSICAL_LEFT_CLICK_WARNING,
      });
      return;
    }
    setGuardWarning(null);
    patch((prev) => (prev === currentConfig ? patched : applySlotEdit(prev, slotIdx, next)), 'buttons');
  }, []);

  const selectAction = useCallback((actionId: number) => {
    const { selectedSlot: currentSlot, activeBinding: binding } = latestRef.current;
    const patch: Partial<ButtonBinding> = { actionId };
    if (actionId === 0x10 && !binding.customKeyCode) {
      patch.customKeyCode = 0x04;
      patch.customModifierMask = 0x00;
    }
    updateSlot(currentSlot, patch);
  }, [updateSlot]);

  const toggleModifier = (bit: number) => {
    const current = activeBinding.customModifierMask ?? 0;
    updateSlot(selectedSlot, { customModifierMask: current ^ bit });
  };

  const activeWarning =
    guardWarning && guardWarning.slot === selectedSlot && guardWarning.config === config
      ? guardWarning.message
      : null;
  const hasNoMacros = config.macros.length === 0;
  const hasAssignedMacro = activeBinding.macroId !== undefined && macrosById.has(activeBinding.macroId);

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

        {activeWarning && <div className="error-banner" role="status">{activeWarning}</div>}

        <div className="atelier-split-2 button-editor">
          <div>
            <label className="button-extra-toggle">
              <input
                className="device-toggle"
                type="checkbox"
                role="switch"
                checked={showAll18}
                onChange={(event) => setShowAll18(event.target.checked)}
              />
              Extra wheel and hidden slots
            </label>
            <div className="button-slot-list">
              {visibleSlots.map((slot) => {
                const binding = config.buttons[slot.slotIndex] ?? {
                  slotIndex: slot.slotIndex,
                  actionId: 0,
                };
                return (
                  <SlotButton
                    key={slot.slotIndex}
                    slotIndex={slot.slotIndex}
                    label={slot.label}
                    bindingLabel={getReadableBindingLabel(binding, macrosById)}
                    isSelected={selectedSlot === slot.slotIndex}
                    onSelect={onSelectSlot}
                  />
                );
              })}
            </div>
          </div>

          <div className="atelier-subpanel">
            <h3 className="button-edit-heading">
              {MOUSE_BUTTON_SLOTS[selectedSlot]?.label ?? `Button ${selectedSlot + 1}`}
            </h3>
            <div className="button-action-list" role="group" aria-label="Button actions">
              {CATEGORIES.map((category) => (
                <div className="button-action-group" key={category}>
                  <h4>{category}</h4>
                  {(ACTIONS_BY_CATEGORY.get(category) ?? []).map(({ actionId, label }) => (
                    <ActionButton
                      key={actionId}
                      actionId={actionId}
                      label={label}
                      isActive={activeBinding.actionId === actionId}
                      disabled={isMacroAction(actionId) && hasNoMacros}
                      onSelect={selectAction}
                    />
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
                  {MODIFIER_BITS.map((m) => (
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
                {hasNoMacros ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--warn)' }}>
                    No macros created yet. Open the Macros tab to record or create one.
                  </div>
                ) : (
                  <select
                    style={{ width: '100%' }}
                    aria-label="Macro to assign"
                    value={hasAssignedMacro ? activeBinding.macroId : ''}
                    onChange={(e) => updateSlot(selectedSlot, { macroId: e.target.value })}
                  >
                    {!hasAssignedMacro && (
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
});
