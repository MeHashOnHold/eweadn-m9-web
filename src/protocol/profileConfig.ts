import type { ButtonBinding, LightMode, LodMm, MouseConfig, PollingRateHz } from '../types/mouse';
import {
  BUTTON_ACTION_BY_ID,
  DEFAULT_MOUSE_CONFIG,
  DPI_STAGE_COUNT,
  MAX_DPI,
  MAX_MACROS,
  MAX_MACRO_STEPS,
  MAX_TEXT_LENGTH,
  MAX_WIRE_MACRO_DELAY_MS,
  MIN_DPI,
  MOUSE_BUTTON_SLOTS,
  PHYSICAL_BUTTON_SLOTS,
  POLLING_RATE_CODES,
} from './constants';

export const PHYSICAL_LEFT_CLICK_WARNING = 'Keep Left Click assigned to at least one physical mouse button.';

const MAX_STEP_LABEL_LENGTH = 32;

export function isMacroAction(actionId: number): boolean {
  return actionId === 0x11 || actionId === 0x19;
}

export function hasPhysicalLeftClick(buttons: readonly ButtonBinding[]): boolean {
  return PHYSICAL_BUTTON_SLOTS.some(({ slotIndex }) =>
    buttons[slotIndex]?.slotIndex === slotIndex && buttons[slotIndex].actionId === 0x01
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
  if (!Number.isFinite(dpi)) return MIN_DPI;
  return Math.max(MIN_DPI, Math.min(MAX_DPI, Math.round(dpi / 50) * 50));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function integerIn(value: unknown, min: number, max: number): value is number {
  return numberIn(value, min, max) && Number.isInteger(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function nonEmptyString(value: unknown, maxLength = MAX_TEXT_LENGTH): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function isPollingRateHz(value: unknown): value is PollingRateHz {
  return typeof value === 'number' && Object.hasOwn(POLLING_RATE_CODES, value);
}

function isLodMm(value: unknown): value is LodMm {
  return value === 1 || value === 2;
}

function isLightMode(value: unknown): value is LightMode {
  return integerIn(value, 0, 11);
}

function readDpiStage(value: unknown, index: number): MouseConfig['dpiStages'][number] {
  if (!isRecord(value) || value.id !== index || typeof value.enabled !== 'boolean' ||
      !numberIn(value.dpi, value.enabled ? MIN_DPI : 0, MAX_DPI) || !isColor(value.color)) {
    throw new Error(`Invalid DPI stage ${index + 1}.`);
  }
  return { id: index, enabled: value.enabled, dpi: value.dpi === 0 ? 0 : snapDpi(value.dpi), color: value.color };
}

function readBinding(value: unknown, index: number): ButtonBinding {
  if (!isRecord(value)) {
    throw new Error(`Invalid button assignment in slot ${index + 1}.`);
  }
  const { slotIndex, actionId, customKeyCode, customModifierMask, macroId } = value;
  if (slotIndex !== index || typeof actionId !== 'number' || !BUTTON_ACTION_BY_ID.has(actionId) ||
      (customKeyCode !== undefined && !integerIn(customKeyCode, 0, 255)) ||
      (customModifierMask !== undefined && !integerIn(customModifierMask, 0, 15)) ||
      (macroId !== undefined && !nonEmptyString(macroId))) {
    throw new Error(`Invalid button assignment in slot ${index + 1}.`);
  }
  const isCustomShortcut = actionId === 0x10;
  return {
    slotIndex: index,
    actionId,
    customKeyCode: isCustomShortcut ? (customKeyCode ?? 0x04) : undefined,
    customModifierMask: isCustomShortcut ? (customModifierMask ?? 0) : undefined,
    macroId: isMacroAction(actionId) ? macroId : undefined,
  };
}

function readMacro(value: unknown, index: number): MouseConfig['macros'][number] {
  if (!isRecord(value) || !nonEmptyString(value.id) ||
      typeof value.name !== 'string' || value.name.length > MAX_TEXT_LENGTH ||
      (value.loopMode !== 0 && value.loopMode !== 1 && value.loopMode !== 2) ||
      !numberIn(value.loopCount, 1, 255) ||
      !Array.isArray(value.steps) || value.steps.length > MAX_MACRO_STEPS) {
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
          typeof step.label !== 'string' || step.label.length > MAX_STEP_LABEL_LENGTH ||
          (step.direction !== 'down' && step.direction !== 'up') ||
          !numberIn(step.delayMs, 2, MAX_WIRE_MACRO_DELAY_MS)) {
        throw new Error(`Invalid step ${stepIndex + 1} in macro ${index + 1}.`);
      }
      return {
        kind: step.kind,
        code: step.code,
        label: step.label,
        direction: step.direction,
        delayMs: Math.round(step.delayMs),
      };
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

  const read = (key: keyof MouseConfig): unknown =>
    Object.hasOwn(value, key) ? value[key] : DEFAULT_MOUSE_CONFIG[key];

  const rawActiveDpiStage = read('activeDpiStage');
  const pollingRateHz = read('pollingRateHz');
  const lodMm = read('lodMm');
  const rippleControl = read('rippleControl');
  const angleSnapping = read('angleSnapping');
  const motionSync = read('motionSync');
  const keyDebounceMs = read('keyDebounceMs');
  const lightMode = read('lightMode');
  const lightBrightness = read('lightBrightness');
  const lightSpeed = read('lightSpeed');
  const lightColor = read('lightColor');
  const lightOffMinutes = read('lightOffMinutes');
  const sleepMinutes = read('sleepMinutes');
  const rawButtons = read('buttons');
  const rawMacros = read('macros');

  if (!integerIn(rawActiveDpiStage, 0, value.dpiStages.length - 1) ||
      !isPollingRateHz(pollingRateHz) ||
      !isLodMm(lodMm) ||
      typeof rippleControl !== 'boolean' || typeof angleSnapping !== 'boolean' ||
      typeof motionSync !== 'boolean' || !integerIn(keyDebounceMs, 1, 50) ||
      !isLightMode(lightMode) || !integerIn(lightBrightness, 1, 8) ||
      !integerIn(lightSpeed, 1, 8) || !isColor(lightColor) ||
      !integerIn(lightOffMinutes, 1, 60) || !integerIn(sleepMinutes, 1, 60)) {
    throw new Error('This profile contains invalid mouse settings.');
  }
  if (!Array.isArray(rawButtons) || rawButtons.length !== MOUSE_BUTTON_SLOTS.length ||
      !Array.isArray(rawMacros) || rawMacros.length > MAX_MACROS) {
    throw new Error('This profile contains an invalid button map or macro list.');
  }
  const macros = rawMacros.map(readMacro);
  if (new Set(macros.map(({ id }) => id)).size !== macros.length) {
    throw new Error('This profile contains duplicate macro IDs.');
  }
  const dpiStages = value.dpiStages.slice(0, DPI_STAGE_COUNT).map(readDpiStage);
  if (!dpiStages.some(({ enabled }) => enabled)) {
    dpiStages[0] = { ...dpiStages[0], enabled: true, dpi: dpiStages[0].dpi || DEFAULT_MOUSE_CONFIG.dpiStages[0].dpi };
  }
  const activeDpiStage = dpiStages[rawActiveDpiStage]?.enabled
    ? rawActiveDpiStage
    : dpiStages.reduce((last, stage, index) => stage.enabled ? index : last, 0);

  const parsed: MouseConfig = {
    activeDpiStage,
    dpiStages,
    pollingRateHz,
    lodMm,
    rippleControl,
    angleSnapping,
    motionSync,
    keyDebounceMs,
    lightMode,
    lightBrightness,
    lightSpeed,
    lightColor,
    lightOffMinutes,
    sleepMinutes,
    buttons: rawButtons.map(readBinding),
    macros,
  };
  assertSafeButtonMap(parsed);
  return parsed;
}
