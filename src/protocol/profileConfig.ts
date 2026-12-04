import type { ButtonBinding, MouseConfig } from '../types/mouse';
import { BUTTON_ACTIONS, DEFAULT_MOUSE_CONFIG, DPI_STAGE_COUNT, MAX_DPI, MIN_DPI, MOUSE_BUTTON_SLOTS, POLLING_RATE_CODES } from './constants';

export const PHYSICAL_LEFT_CLICK_WARNING = 'Keep Left Click assigned to at least one physical mouse button.';

export function isMacroAction(actionId: number): boolean {
  return actionId === 0x11 || actionId === 0x19;
}

export function hasPhysicalLeftClick(buttons: readonly ButtonBinding[]): boolean {
  return MOUSE_BUTTON_SLOTS.some(({ slotIndex, physicalVisible }) =>
    physicalVisible && buttons[slotIndex]?.slotIndex === slotIndex && buttons[slotIndex].actionId === 0x01
  );
}

export function assertSafeButtonMap(config: MouseConfig): void {
  if (!hasPhysicalLeftClick(config.buttons)) throw new Error(PHYSICAL_LEFT_CLICK_WARNING);
  const macroIds = new Set(config.macros.map(({ id }) => id));
  if (config.buttons.some((b) => isMacroAction(b.actionId) && (!b.macroId || !macroIds.has(b.macroId)))) {
    throw new Error('Assign an existing macro to each button set to run a macro.');
  }
}

export function snapDpi(dpi: number): number {
  return Math.max(MIN_DPI, Math.min(MAX_DPI, Math.round(dpi / 50) * 50));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integerIn(value: unknown, min: number, max: number): value is number {
  return numberIn(value, min, max) && Number.isInteger(value);
}

function numberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max;
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

const actionIds = new Set(BUTTON_ACTIONS.map(({ actionId }) => actionId));

function readDpiStage(value: unknown, index: number): MouseConfig['dpiStages'][number] {
  if (!isRecord(value) || value.id !== index || typeof value.enabled !== 'boolean' ||
      !numberIn(value.dpi, value.enabled ? MIN_DPI : 0, MAX_DPI) || !isColor(value.color)) {
    throw new Error(`Invalid DPI stage ${index + 1}.`);
  }
  return { id: index, enabled: value.enabled, dpi: value.dpi === 0 ? 0 : snapDpi(value.dpi), color: value.color };
}

function readBinding(value: unknown, index: number): ButtonBinding {
  if (!isRecord(value) || value.slotIndex !== index || typeof value.actionId !== 'number' ||
      !actionIds.has(value.actionId) ||
      (value.customKeyCode !== undefined && !integerIn(value.customKeyCode, 0, 255)) ||
      (value.customModifierMask !== undefined && !integerIn(value.customModifierMask, 0, 15)) ||
      (value.macroId !== undefined && !nonEmptyString(value.macroId))) {
    throw new Error(`Invalid button assignment in slot ${index + 1}.`);
  }
  return {
    slotIndex: index,
    actionId: value.actionId,
    customKeyCode: value.customKeyCode,
    customModifierMask: value.customModifierMask,
    macroId: isMacroAction(value.actionId) ? value.macroId : undefined,
  };
}

function readMacro(value: unknown, index: number): MouseConfig['macros'][number] {
  if (!isRecord(value) || !nonEmptyString(value.id) || typeof value.name !== 'string' ||
      (value.loopMode !== 0 && value.loopMode !== 1 && value.loopMode !== 2) ||
      !numberIn(value.loopCount, 1, 255) || !Array.isArray(value.steps)) {
    throw new Error(`Invalid macro ${index + 1}.`);
  }
  return {
    id: value.id,
    name: value.name,
    loopMode: value.loopMode,
    loopCount: Math.round(value.loopCount),
    steps: value.steps.map((step: unknown, stepIndex) => {
      if (!isRecord(step) || (step.kind !== 'key' && step.kind !== 'mouse') ||
          !integerIn(step.code, step.kind === 'key' ? 0x04 : 0xf1, step.kind === 'key' ? 0x65 : 0xf5) ||
          typeof step.label !== 'string' || (step.direction !== 'down' && step.direction !== 'up') ||
          typeof step.delayMs !== 'number' || !Number.isFinite(step.delayMs) || step.delayMs < 2) {
        throw new Error(`Invalid step ${stepIndex + 1} in macro ${index + 1}.`);
      }
      return { kind: step.kind, code: step.code, label: step.label, direction: step.direction, delayMs: step.delayMs };
    }),
  };
}

/**
 * Read an exported or stored profile. Older exports may omit fields introduced
 * after the original DPI table, so validate supplied values after applying defaults.
 */
export function parseProfileConfig(value: unknown): MouseConfig {
  if (!isRecord(value) || !Array.isArray(value.dpiStages) ||
      (value.dpiStages.length !== DPI_STAGE_COUNT && value.dpiStages.length !== 8)) {
    throw new Error('This file is not a valid Eweadn M9 profile backup.');
  }
  const config = { ...DEFAULT_MOUSE_CONFIG, ...value };
  if (!integerIn(config.activeDpiStage, 0, value.dpiStages.length - 1) ||
      typeof config.pollingRateHz !== 'number' || !Object.hasOwn(POLLING_RATE_CODES, config.pollingRateHz) ||
      (config.lodMm !== 1 && config.lodMm !== 2) ||
      typeof config.rippleControl !== 'boolean' || typeof config.angleSnapping !== 'boolean' ||
      typeof config.motionSync !== 'boolean' || !integerIn(config.keyDebounceMs, 1, 50) ||
      !integerIn(config.lightMode, 0, 11) || !integerIn(config.lightBrightness, 1, 8) ||
      !integerIn(config.lightSpeed, 1, 8) || !isColor(config.lightColor) ||
      !integerIn(config.lightOffMinutes, 1, 60) || !integerIn(config.sleepMinutes, 1, 60)) {
    throw new Error('This profile contains invalid mouse settings.');
  }
  if (!Array.isArray(config.buttons) || config.buttons.length !== MOUSE_BUTTON_SLOTS.length ||
      !Array.isArray(config.macros)) {
    throw new Error('This profile contains an invalid button map or macro list.');
  }
  const macros = config.macros.map(readMacro);
  if (new Set(macros.map(({ id }) => id)).size !== macros.length) {
    throw new Error('This profile contains duplicate macro IDs.');
  }
  const dpiStages = value.dpiStages.slice(0, DPI_STAGE_COUNT).map(readDpiStage);
  if (!dpiStages.some(({ enabled }) => enabled)) {
    dpiStages[0] = { ...dpiStages[0], enabled: true, dpi: dpiStages[0].dpi || DEFAULT_MOUSE_CONFIG.dpiStages[0].dpi };
  }
  const activeDpiStage = dpiStages[config.activeDpiStage]?.enabled
    ? config.activeDpiStage
    : dpiStages.reduce((last, stage, index) => stage.enabled ? index : last, 0);
  return {
    activeDpiStage,
    dpiStages,
    pollingRateHz: config.pollingRateHz,
    lodMm: config.lodMm,
    rippleControl: config.rippleControl,
    angleSnapping: config.angleSnapping,
    motionSync: config.motionSync,
    keyDebounceMs: config.keyDebounceMs,
    lightMode: config.lightMode,
    lightBrightness: config.lightBrightness,
    lightSpeed: config.lightSpeed,
    lightColor: config.lightColor,
    lightOffMinutes: config.lightOffMinutes,
    sleepMinutes: config.sleepMinutes,
    buttons: config.buttons.map(readBinding),
    macros,
  };
}
