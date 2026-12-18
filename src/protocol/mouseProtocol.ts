import type {
  MacroAction,
  MacroDefinition,
  MouseConfig,
  PollingRateHz,
} from '../types/mouse';
import {
  BUTTON_ACTION_BY_ID,
  CODE_TO_POLLING_RATE,
  DPI_STAGE_COUNT,
  MAX_WIRE_MACRO_DELAY_MS,
  PACKET_SIZE_BYTES,
  POLLING_RATE_CODES,
  REPORT_ID_RX,
  REPORT_ID_TX,
} from './constants';
import { assertSafeButtonMap, isMacroAction, snapDpi } from './profileConfig';

export interface ParsedRxEvent {
  kind: 'dpi' | 'polling' | 'battery' | 'sleep' | 'unknown';
  activeDpiStage?: number;
  pollingRateHz?: PollingRateHz;
  batteryPercent?: number;
  isCharging?: boolean;
  isFull?: boolean;
  isAsleep?: boolean;
  rawCode: number;
  summary: string;
}

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function calcSum16(bytes: ArrayLike<number>, start = 0, end = bytes.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) {
    sum = (sum + (bytes[i] & 0xff)) & 0xffff;
  }
  return sum;
}

function isAsciiSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13);
}

function hexNibble(code: number): number {
  if (code >= 48 && code <= 57) return code - 48; // '0'..'9'
  if (code >= 65 && code <= 70) return code - 55; // 'A'..'F'
  if (code >= 97 && code <= 102) return code - 87; // 'a'..'f'
  return -1;
}

export function parseHexRgb(hex: string): [number, number, number] {
  let start = 0;
  let end = hex.length;
  while (start < end && isAsciiSpace(hex.charCodeAt(start))) start++;
  while (end > start && isAsciiSpace(hex.charCodeAt(end - 1))) end--;
  if (start < end && hex.charCodeAt(start) === 35) start++; // '#'
  if (end - start !== 6) {
    return [0xff, 0x00, 0x00];
  }
  const n0 = hexNibble(hex.charCodeAt(start));
  const n1 = hexNibble(hex.charCodeAt(start + 1));
  const n2 = hexNibble(hex.charCodeAt(start + 2));
  const n3 = hexNibble(hex.charCodeAt(start + 3));
  const n4 = hexNibble(hex.charCodeAt(start + 4));
  const n5 = hexNibble(hex.charCodeAt(start + 5));
  if ((n0 | n1 | n2 | n3 | n4 | n5) < 0) {
    return [0xff, 0x00, 0x00];
  }
  return [(n0 << 4) | n1, (n2 << 4) | n3, (n4 << 4) | n5];
}

export function formatHexBytes(bytes: ArrayLike<number>): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    out.push((bytes[i] & 0xff).toString(16).padStart(2, '0'));
  }
  return out.join(' ');
}

/**
 * Outer USB HID framer verified against FUN_00414670 (0x414670.c)
 * and live Frida TX_WIN32_WRITEFILE captures.
 * Byte 0 = Report ID (0x04), Byte 1 = len + 5, Byte 2 = 0x00,
 * Bytes 3..3+len-1 = inner payload, Bytes 3+len..4+len = BE sum16(frame[0..3+len]).
 */
export function wrapFrame64(innerPayload: Uint8Array): Uint8Array {
  if (innerPayload.length > PACKET_SIZE_BYTES - 5) {
    throw new Error(`Standard payload too large (${innerPayload.length} bytes > 59)`);
  }
  const frame = new Uint8Array(PACKET_SIZE_BYTES);
  frame[0] = REPORT_ID_TX;
  frame[1] = (innerPayload.length + 5) & 0xff;
  frame[2] = 0x00;
  frame.set(innerPayload, 3);

  const checksumOffset = 3 + innerPayload.length;
  const sum = calcSum16(frame, 0, checksumOffset);
  frame[checksumOffset] = (sum >> 8) & 0xff;
  frame[checksumOffset + 1] = sum & 0xff;
  return frame;
}

/**
 * Macro command 0x09 splitter verified against FUN_00414670 lines 121-288.
 * Splits a 111-byte (0x6f) macro frame across two 64-byte HID reports.
 */
export function wrapMacroFrames64(inner111: Uint8Array): [Uint8Array, Uint8Array] {
  if (inner111.length !== 0x6f) {
    throw new Error(`Macro inner payload must be exactly 111 bytes, got ${inner111.length}`);
  }

  const chunk0 = new Uint8Array(PACKET_SIZE_BYTES);
  chunk0[0] = REPORT_ID_TX;
  chunk0[1] = 0x40;
  chunk0[2] = 0x00;
  chunk0.set(inner111.subarray(0, 59), 3);
  const sum0 = calcSum16(chunk0, 0, 62);
  chunk0[62] = (sum0 >> 8) & 0xff;
  chunk0[63] = sum0 & 0xff;

  const chunk1 = new Uint8Array(PACKET_SIZE_BYTES);
  chunk1[0] = REPORT_ID_TX;
  chunk1[1] = 0x39;
  chunk1[2] = 0x01;
  chunk1.set(inner111.subarray(59, 111), 3);
  const sum1 = calcSum16(chunk1, 0, 55);
  chunk1[55] = (sum1 >> 8) & 0xff;
  chunk1[56] = sum1 & 0xff;

  return [chunk0, chunk1];
}

/**
 * WebHID `sendReport(reportId, data)` prepends `reportId` to `data` on the wire.
 * Because Windows WriteFile expects Report ID 0x04 at index 0 of the 64-byte frame,
 * WebHID callers pass `frame64.slice(1)` (63 bytes) with `reportId = 0x04`.
 */
export function toWebHidReport04Payload(frame64: Uint8Array): Uint8Array {
  if (frame64.length !== PACKET_SIZE_BYTES || frame64[0] !== REPORT_ID_TX) {
    throw new Error('Expected 64-byte frame starting with Report ID 0x04');
  }
  return frame64.slice(1);
}

/**
 * Command 0x0C handshake / sync init from FUN_00414df0 (lines 77-82).
 */
export function buildHandshakeInner(): Uint8Array {
  return new Uint8Array([0x0c, 0x0a, 0x01, 0xfe, 0x01, 0xfe, 0x00, 0x00, 0x00, 0x00]);
}

/**
 * Command 0x04 DPI & Sensor configuration (56 bytes = 0x38).
 * Verified against FUN_004151c0 (0x4151c0.c) and live Frida TX captures.
 */
export function buildDpiSensorInner(config: MouseConfig): Uint8Array {
  const buf = new Uint8Array(0x38);
  buf[0] = 0x04;
  buf[1] = 0x38;
  buf[2] = 0x01;
  buf[3] = config.lodMm === 2 ? 0x01 : 0x00;
  buf[4] = config.rippleControl ? 0x01 : 0x00;

  // The fixed-width wire tables reserve two positions after the six profile stages.
  let enabledMask = 0;
  for (let i = 0; i < DPI_STAGE_COUNT; i++) {
    if (config.dpiStages[i]?.enabled) {
      enabledMask |= 1 << i;
    }
  }
  buf[5] = enabledMask & 0xff;
  buf[6] = config.angleSnapping ? 0x01 : 0x00;
  buf[7] = config.motionSync ? 0x01 : 0x00;

  for (let i = 0; i < DPI_STAGE_COUNT; i++) {
    const stage = config.dpiStages[i];
    if (!stage || stage.dpi <= 0) {
      continue; // FUN_004151c0 leaves disabled 0-DPI bytes as 0x00
    }
    const rawStep = snapDpi(stage.dpi) / 50;
    const encoded = rawStep - 1;
    buf[8 + i] = encoded & 0xff;
    buf[16 + i] = (encoded >> 8) & 0xff;
  }

  buf[24] = clamp(config.activeDpiStage, 0, DPI_STAGE_COUNT - 1) + 1;

  for (let i = 0; i < DPI_STAGE_COUNT; i++) {
    const [r, g, b] = parseHexRgb(config.dpiStages[i]?.color ?? '#ffffff');
    const base = 25 + i * 3;
    buf[base] = r;
    buf[base + 1] = g;
    buf[base + 2] = b;
  }

  // Verified constant 0x02 at byte 49 (local_3b = 2 in 0x4151c0.c L191)
  buf[49] = 0x02;

  const innerSum = calcSum16(buf, 3, 50);
  buf[50] = (innerSum >> 8) & 0xff;
  buf[51] = innerSum & 0xff;
  return buf;
}

/**
 * Command 0x05 Lighting, Power Timers, and Key Debounce (15 bytes = 0x0f).
 * Verified against FUN_00414df0 (0x414df0.c lines 87-117) and live Frida captures.
 */
export function buildLightPowerDebounceInner(config: MouseConfig): Uint8Array {
  const buf = new Uint8Array(0x0f);
  const mode = clamp(config.lightMode, 0, 11);
  const speedEncoded = (9 - clamp(config.lightSpeed, 1, 8)) & 0x0f;
  const brightness = clamp(config.lightBrightness, 1, 8);
  const sleepMin = clamp(config.sleepMinutes, 1, 60);
  const lightOffMin = clamp(config.lightOffMinutes, 1, 60);
  const debounceMs = clamp(config.keyDebounceMs, 1, 50);
  const [r, g, b] = parseHexRgb(config.lightColor);

  buf[0] = 0x05;
  buf[1] = 0x0f;
  buf[2] = 0x01;
  buf[3] = (mode & 0x0f) << 4;
  // High nibble of sleepMinutes in [4], low nibble of sleepMinutes in [5] high nibble
  buf[4] = (sleepMin & 0xf0) | speedEncoded;
  const lowNibble5 = mode === 1 || mode === 5 ? brightness & 0x0f : 8;
  buf[5] = ((sleepMin & 0x0f) << 4) | lowNibble5;
  buf[6] = r;
  buf[7] = g;
  buf[8] = b;
  buf[9] = lightOffMin & 0xff;
  buf[10] = debounceMs & 0xff;

  const innerSum = calcSum16(buf, 3, 11);
  buf[11] = (innerSum >> 8) & 0xff;
  buf[12] = innerSum & 0xff;
  return buf;
}

/**
 * Command 0x06 Polling Rate (9 bytes = 0x09).
 * Verified against FUN_00414df0 (lines 118-145) and live Frida captures.
 */
export function buildPollingInner(pollingRateHz: PollingRateHz): Uint8Array {
  const code = POLLING_RATE_CODES[pollingRateHz] ?? 0x04;
  const inv = (~code) & 0xff;
  return new Uint8Array([0x06, 0x09, 0x01, code, inv, 0x00, 0x00, 0x00, 0x00]);
}

/**
 * Command 0x08 18-Button Keymap (59 bytes = 0x3b).
 * Verified against FUN_00415960 (0x415960.c), 0x41e460 lookup table, and live Frida captures.
 */
export function buildButtonsInner(config: MouseConfig): Uint8Array {
  return buildButtonMapUpdate(config).inner;
}

export function buildButtonMapUpdate(config: MouseConfig) {
  assertSafeButtonMap(config);
  const buf = new Uint8Array(0x3b);
  buf[0] = 0x08;
  buf[1] = 0x3b;
  buf[2] = 0x01;

  let macrosById: Map<string, MacroDefinition> | null = null;
  let macroStartSlots: Map<string, number> | null = null;
  const uploads: { macro: MacroDefinition; packets: ReturnType<typeof buildMacroPackets> }[] = [];
  let nextSlot = 0;

  for (let slot = 0; slot < 18; slot++) {
    const binding = config.buttons[slot] ?? { slotIndex: slot, actionId: 0x00 };
    const def = BUTTON_ACTION_BY_ID.get(binding.actionId);

    let b0 = def ? def.b0 : 0x01;
    let b1 = def ? def.b1 : 0x00;
    let b2 = def ? def.b2 : 0x00;

    if (binding.actionId === 0x10) {
      b0 = 0x11;
      b1 = (binding.customModifierMask ?? 0) & 0x0f;
      b2 = (binding.customKeyCode ?? 0) & 0xff;
    } else if (isMacroAction(binding.actionId)) {
      if (!macrosById || !macroStartSlots) {
        macrosById = new Map(config.macros.map((macro) => [macro.id, macro]));
        macroStartSlots = new Map<string, number>();
      }
      const macro = macrosById.get(binding.macroId ?? '');
      if (!macro) throw new Error('Assign an existing macro to each button set to run a macro.');
      b0 = binding.actionId === 0x19 ? 0x3a : 0x12;
      b1 = 0x00;
      let startSlot = macroStartSlots.get(macro.id);
      if (startSlot === undefined) {
        startSlot = nextSlot;
        const packets = buildMacroPackets(startSlot, macro);
        macroStartSlots.set(macro.id, startSlot);
        uploads.push({ macro, packets });
        nextSlot += packets.length;
      }
      b2 = startSlot;
    }

    const offset = 3 + slot * 3;
    buf[offset] = b0 & 0xff;
    buf[offset + 1] = b1 & 0xff;
    buf[offset + 2] = b2 & 0xff;
  }

  const innerSum = calcSum16(buf, 3, 57);
  buf[57] = (innerSum >> 8) & 0xff;
  buf[58] = innerSum & 0xff;
  return { inner: buf, uploads };
}

const MAX_MACRO_PACKET_STEP_BYTES = 0x62;

function writeMacroStep(target: Uint8Array, cursor: number, step: MacroAction): number {
  const delay = clamp(step.delayMs, 2, MAX_WIRE_MACRO_DELAY_MS);
  const byteLen = delay < 0x80 ? 2 : 4;
  if (cursor + byteLen > MAX_MACRO_PACKET_STEP_BYTES) {
    return 0;
  }

  const dirBit = step.direction === 'down' ? 0x00 : 0x80;
  const code = step.code & 0xff;
  const offset = 9 + cursor;

  if (byteLen === 2) {
    target[offset] = (delay & 0x7f) | dirBit;
    target[offset + 1] = code;
    return 2;
  }

  const rem = delay % 100;
  const modDelay = rem < 2 ? 2 : rem;
  target[offset] = (modDelay & 0x7f) | dirBit;
  target[offset + 1] = code;
  target[offset + 2] = Math.floor(delay / 100);
  target[offset + 3] = 0x03;
  return 4;
}

/**
 * Command 0x09 Macro Upload (111 bytes = 0x6f per packet, split across continuation slots
 * when step bytes exceed 98 bytes, verified against FUN_00415520 & FUN_00414df0).
 */
export function buildMacroPackets(
  startSlotIndex: number,
  macro: MacroDefinition
): { inner: Uint8Array; frames64: [Uint8Array, Uint8Array] }[] {
  const results: { inner: Uint8Array; frames64: [Uint8Array, Uint8Array] }[] = [];
  let stepIdx = 0;
  let slotIdx = startSlotIndex;

  do {
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx > 0xff) {
      throw new Error('The assigned macros exceed the available macro slot addresses.');
    }
    const inner = new Uint8Array(0x6f);
    inner[0] = 0x09;
    inner[1] = 0x6f;
    inner[2] = slotIdx;

    if (stepIdx === 0) {
      inner[3] = clamp(macro.loopMode, 0, 2);
      inner[4] = 0xff;
      inner[5] = 0xff;
      inner[6] = 0xff;
      inner[7] = clamp(macro.loopCount, 1, 255);
    }

    let cursor = 0; // relative to byte 9
    let stepUnits = 0;
    let hasContinuation = false;

    while (stepIdx < macro.steps.length) {
      const written = writeMacroStep(inner, cursor, macro.steps[stepIdx]);
      if (written === 0) {
        inner[9 + cursor] = (slotIdx + 1) & 0xff;
        inner[10 + cursor] = 0xfe;
        hasContinuation = true;
        break;
      }
      cursor += written;
      stepUnits += written >> 1;
      stepIdx++;
    }

    inner[8] = stepUnits & 0xff;
    const sum = calcSum16(inner, 3, 0x6d);
    inner[0x6d] = (sum >> 8) & 0xff;
    inner[0x6e] = sum & 0xff;

    results.push({
      inner,
      frames64: wrapMacroFrames64(inner),
    });

    if (!hasContinuation) {
      break;
    }
    slotIdx++;
  } while (stepIdx < macro.steps.length);

  return results;
}

/**
 * Decodes incoming 0x3C status/notification reports verified against FUN_00413e20 (0x413e20.c)
 * and live Frida RX_WIRELESS captures:
 * Windows ReadFile: [0]=0x03 (Report ID), [1]=0x3c, [2]=type, [3]=val1, [4]=val2.
 * WebHID `inputreport`: `reportId = 0x03`, `data[0] = 0x3c`, `data[1] = type`, `data[2] = val1`, `data[3] = val2`.
 */
export function parseInputReport(reportId: number, data: DataView | Uint8Array): ParsedRxEvent | null {
  const bytes =
    data instanceof Uint8Array
      ? data
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

  // Determine offset depending on whether OS/WebHID kept or stripped Report ID 0x03
  let offset = 0;
  if (reportId === REPORT_ID_RX) {
    offset = 0;
  } else if (reportId === 0 && bytes.length >= 4 && bytes[0] === REPORT_ID_RX) {
    offset = 1;
  } else {
    return null;
  }

  if (bytes.length - offset < 3 || bytes[offset] !== 0x3c) {
    return null;
  }

  const msgType = bytes[offset + 1];
  const val1 = bytes[offset + 2];
  const val2 = bytes[offset + 3] ?? 0;

  if (msgType === 0x10) {
    const stageIdx = val1 - 1;
    if (stageIdx >= 0 && stageIdx < DPI_STAGE_COUNT) {
      return {
        kind: 'dpi',
        activeDpiStage: stageIdx,
        rawCode: msgType,
        summary: `Mouse switched to DPI stage ${stageIdx + 1}`,
      };
    }
  } else if (msgType === 0x20) {
    const hz = CODE_TO_POLLING_RATE[val1];
    if (hz) {
      return {
        kind: 'polling',
        pollingRateHz: hz,
        rawCode: msgType,
        summary: `Mouse reported polling rate ${hz} Hz`,
      };
    }
  } else if (msgType === 0x40) {
    if (val1 === 0x02) {
      return {
        kind: 'battery',
        batteryPercent: 100,
        isCharging: false,
        isFull: true,
        rawCode: msgType,
        summary: 'Battery full (100%)',
      };
    }
    if (val1 === 0x03) {
      return {
        kind: 'battery',
        isCharging: true,
        isFull: false,
        rawCode: msgType,
        summary: 'Mouse charging',
      };
    }
    if (val2 >= 1 && val2 <= 100) {
      return {
        kind: 'battery',
        batteryPercent: val2,
        isCharging: false,
        isFull: false,
        rawCode: msgType,
        summary: `Battery ${val2}%`,
      };
    }
  } else if (msgType === 0x50) {
    const asleep = val1 === 0x00;
    return {
      kind: 'sleep',
      isAsleep: asleep,
      rawCode: msgType,
      summary: asleep ? 'Mouse entered sleep mode' : 'Mouse woke up',
    };
  }

  return {
    kind: 'unknown',
    rawCode: msgType,
    summary: `Unhandled 0x3C subcommand 0x${msgType.toString(16).padStart(2, '0')}`,
  };
}
