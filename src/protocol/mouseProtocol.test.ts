import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOUSE_CONFIG,
  MAX_DPI,
  MAX_MACROS,
  MAX_MACRO_STEPS,
  MAX_TEXT_LENGTH,
  MAX_WIRE_MACRO_DELAY_MS,
  MIN_DPI,
} from './constants';
import {
  buildButtonMapUpdate,
  buildButtonsInner,
  buildDpiSensorInner,
  buildHandshakeInner,
  buildLightPowerDebounceInner,
  buildMacroPackets,
  buildPollingInner,
  clamp,
  formatHexBytes,
  parseHexRgb,
  parseInputReport,
  toWebHidReport04Payload,
  wrapFrame64,
} from './mouseProtocol';
import { parseProfileConfig, snapDpi } from './profileConfig';
import type { MouseConfig } from '../types/mouse';

function hexToBytes(hex: string): number[] {
  return hex
    .trim()
    .split(/\s+/)
    .map((h) => parseInt(h, 16));
}

function cloneDefault(): MouseConfig {
  return structuredClone(DEFAULT_MOUSE_CONFIG);
}

describe('Eweadn M9 Mini-Ultra Protocol — Live Frida Golden Vectors', () => {
  it('encodes 0x0C handshake and 64-byte outer frame identically to Frida capture', () => {
    const inner = buildHandshakeInner();
    expect(formatHexBytes(inner)).toBe('0c 0a 01 fe 01 fe 00 00 00 00');

    const frame = wrapFrame64(inner);
    expect(frame.length).toBe(64);
    expect(formatHexBytes(frame.slice(0, 16))).toBe(
      '04 0f 00 0c 0a 01 fe 01 fe 00 00 00 00 02 27 00'
    );
    expect(toWebHidReport04Payload(frame).length).toBe(63);
  });

  it('preserves the captured DPI frame layout with unused table positions zeroed', () => {
    const cfg = cloneDefault();
    cfg.activeDpiStage = 3; // 1600 DPI (stage 4, raw 04)
    cfg.rippleControl = true;
    cfg.motionSync = true;
    cfg.dpiStages[0].enabled = false;
    cfg.dpiStages[1].enabled = true;
    cfg.dpiStages[2].enabled = true;
    cfg.dpiStages[3].enabled = true;
    cfg.dpiStages[4].enabled = false;
    cfg.dpiStages[5].enabled = false;
    cfg.dpiStages[5].dpi = 5000; // Match the captured configuration.
    // Matches Frida TX: dpiEnabledMask = 0x0e (stages 1,2,3 -> bits 1,2,3), ripple=1, motion=1
    const inner = buildDpiSensorInner(cfg);
    expect(formatHexBytes(inner)).toBe(
      '04 38 01 00 01 0e 00 01 07 0f 17 1f 3f 63 00 00 00 00 00 00 00 00 00 00 04 ff 00 00 ff 40 00 00 00 ff ff 00 ff ff ff 00 ff ff ff 00 00 00 00 00 00 02 0b 3a 00 00 00 00'
    );

    const frame = wrapFrame64(inner);
    expect(formatHexBytes(frame)).toBe(
      '04 3d 00 04 38 01 00 01 0e 00 01 07 0f 17 1f 3f 63 00 00 00 00 00 00 00 00 00 00 04 ff 00 00 ff 40 00 00 00 ff ff 00 ff ff ff 00 ff ff ff 00 00 00 00 00 00 02 0b 3a 00 00 00 00 0b fd 00 00 00'
    );
  });

  it('encodes 26000 DPI (step 520 -> 519 = 0x0207) across low and high byte tables', () => {
    const cfg = cloneDefault();
    cfg.dpiStages[0].dpi = 26000;
    const inner = buildDpiSensorInner(cfg);
    expect(inner[8]).toBe(0x07);
    expect(inner[16]).toBe(0x02);
  });

  it('encodes 0x05 Lighting, Nibble-Split Sleep Timer, and Key Debounce matching Frida captures', () => {
    const cfg = cloneDefault();
    cfg.lightMode = 0;
    cfg.sleepMinutes = 10;
    cfg.lightOffMinutes = 2;
    cfg.keyDebounceMs = 1;

    let inner = buildLightPowerDebounceInner(cfg);
    expect(formatHexBytes(inner)).toBe('05 0f 01 00 03 a8 00 00 ff 02 01 01 ad 00 00');
    expect(formatHexBytes(wrapFrame64(inner).slice(0, 20))).toBe(
      '04 14 00 05 0f 01 00 03 a8 00 00 ff 02 01 01 ad 00 00 02 88'
    );

    // Debounce 1ms -> 3ms
    cfg.keyDebounceMs = 3;
    inner = buildLightPowerDebounceInner(cfg);
    expect(formatHexBytes(inner)).toBe('05 0f 01 00 03 a8 00 00 ff 02 03 01 af 00 00');
    expect(formatHexBytes(wrapFrame64(inner).slice(0, 20))).toBe(
      '04 14 00 05 0f 01 00 03 a8 00 00 ff 02 03 01 af 00 00 02 8c'
    );

    // Sleep timer 10 min -> 11 min
    cfg.sleepMinutes = 11;
    inner = buildLightPowerDebounceInner(cfg);
    expect(formatHexBytes(inner)).toBe('05 0f 01 00 03 b8 00 00 ff 02 03 01 bf 00 00');

    // Sleep timer 35 min (0x23) split across [4] high nibble (0x20) and [5] high nibble (0x30) + Static brightness 5
    cfg.lightMode = 1;
    cfg.sleepMinutes = 35;
    cfg.lightBrightness = 5;
    cfg.lightSpeed = 6; // 9 - 6 = 3
    inner = buildLightPowerDebounceInner(cfg);
    expect(inner[3]).toBe(0x10);
    expect(inner[4]).toBe(0x23);
    expect(inner[5]).toBe(0x35);
  });

  it('encodes 0x06 Polling Rates (125..8000 Hz) matching live Frida captures', () => {
    expect(formatHexBytes(wrapFrame64(buildPollingInner(1000)).slice(0, 14))).toBe(
      '04 0e 00 06 09 01 04 fb 00 00 00 00 01 21'
    );
    expect(formatHexBytes(wrapFrame64(buildPollingInner(2000)).slice(0, 14))).toBe(
      '04 0e 00 06 09 01 02 fd 00 00 00 00 01 21'
    );
    expect(formatHexBytes(wrapFrame64(buildPollingInner(4000)).slice(0, 14))).toBe(
      '04 0e 00 06 09 01 01 fe 00 00 00 00 01 21'
    );
    expect(formatHexBytes(wrapFrame64(buildPollingInner(8000)).slice(0, 14))).toBe(
      '04 0e 00 06 09 01 40 bf 00 00 00 00 01 21'
    );
  });

  it('encodes 0x08 18-button map matching live Frida capture & custom shortcut/macro slots', () => {
    const cfg = cloneDefault();
    const inner = buildButtonsInner(cfg);
    expect(formatHexBytes(wrapFrame64(inner))).toBe(
      '04 40 00 08 3b 01 02 00 00 03 00 00 04 00 00 0d 00 00 28 00 00 06 00 00 05 00 00 01 00 00 3c 00 00 01 00 00 01 00 00 01 00 00 01 00 00 01 00 00 01 00 00 01 00 00 09 00 00 0a 00 00 00 a0 01 c8'
    );

    // Assign Left Shift + K (0x0e) to slot 5, Macro to slot 6
    cfg.buttons[5] = { slotIndex: 5, actionId: 0x10, customModifierMask: 0x02, customKeyCode: 0x0e };
    cfg.buttons[6] = { slotIndex: 6, actionId: 0x11, macroId: cfg.macros[0].id };
    const edited = buildButtonsInner(cfg);
    expect([...edited.slice(3 + 5 * 3, 3 + 6 * 3)]).toEqual([0x11, 0x02, 0x0e]);
    expect([...edited.slice(3 + 6 * 3, 3 + 7 * 3)]).toEqual([0x12, 0x00, 0x00]);
  });

  it('encodes 0x09 macro payload with >128ms delay split and two 64-byte chunks', () => {
    const packets = buildMacroPackets(0, {
      id: 'm1',
      name: 'Test',
      loopMode: 0,
      loopCount: 3,
      steps: [
        { kind: 'key', code: 0x04, label: 'A', direction: 'down', delayMs: 250 },
        { kind: 'key', code: 0x04, label: 'A', direction: 'up', delayMs: 15 },
      ],
    });
    expect(packets).toHaveLength(1);
    const { inner, frames64 } = packets[0];
    expect(inner[0]).toBe(0x09);
    expect(inner[1]).toBe(0x6f);
    expect(inner[7]).toBe(3); // loopCount
    expect(inner[8]).toBe(3); // 2 units for 250ms step + 1 unit for 15ms step
    // 250ms = 50 + 2 * 100ms -> [50, 0x04, 2, 0x03], then 15ms UP -> [0x80 | 15, 0x04]
    expect([...inner.slice(9, 15)]).toEqual([50, 0x04, 2, 0x03, 0x8f, 0x04]);
    expect(frames64[0][0]).toBe(0x04);
    expect(frames64[0][1]).toBe(0x40);
    expect(frames64[0][2]).toBe(0x00);
    expect(frames64[1][0]).toBe(0x04);
    expect(frames64[1][1]).toBe(0x39);
    expect(frames64[1][2]).toBe(0x01);
  });

  it('reserves a macro continuation slot before allocating the next button binding', () => {
    const cfg = cloneDefault();
    const first = cfg.macros[0];
    first.steps = Array.from({ length: 25 }, () => first.steps).flat();
    const second = { ...first, id: 'second', steps: first.steps.slice(0, 2) };
    cfg.macros.push(second);
    cfg.buttons[1] = { slotIndex: 1, actionId: 0x11, macroId: first.id };
    cfg.buttons[5] = { slotIndex: 5, actionId: 0x19, macroId: second.id };
    cfg.buttons[6] = { slotIndex: 6, actionId: 0x11, macroId: first.id };

    const { inner, uploads } = buildButtonMapUpdate(cfg);
    expect(uploads.map(({ packets }) => packets.map((p) => p.inner[2]))).toEqual([[0, 1], [2]]);
    expect([...uploads[0].packets[0].inner.slice(107, 109)]).toEqual([1, 0xfe]);
    expect([...inner.slice(6, 9)]).toEqual([0x12, 0x00, 0x00]);
    expect([...inner.slice(18, 21)]).toEqual([0x3a, 0x00, 0x02]);
    expect([...inner.slice(21, 24)]).toEqual([0x12, 0x00, 0x00]);
  });

  it('rejects button maps with Left Click on hidden slots only', () => {
    const cfg = cloneDefault();
    cfg.buttons[0].actionId = 0x00;
    cfg.buttons[7].actionId = 0x01;
    expect(() => buildButtonsInner(cfg)).toThrow('physical mouse button');
  });

  it('rejects missing macro references instead of pointing to slot zero', () => {
    const cfg = cloneDefault();
    cfg.buttons[5] = { slotIndex: 5, actionId: 0x11 };
    expect(() => buildButtonsInner(cfg)).toThrow('existing macro');
    cfg.buttons[5].macroId = 'missing';
    expect(() => buildButtonsInner(cfg)).toThrow('existing macro');
  });

  it('rejects malformed nested profile records and normalizes legacy DPI values', () => {
    const cfg = cloneDefault();
    const dpiStages = [...cfg.dpiStages];
    expect(() => parseProfileConfig({ ...cfg, dpiStages: [null, ...dpiStages.slice(1)] })).toThrow('DPI stage 1');
    expect(() => parseProfileConfig({ ...cfg, buttons: [null, ...cfg.buttons.slice(1)] })).toThrow('button assignment');
    expect(() => parseProfileConfig({ ...cfg, macros: [{ ...cfg.macros[0], steps: [null] }] })).toThrow('Invalid step');
    dpiStages[0] = { ...dpiStages[0], dpi: 825 };
    expect(parseProfileConfig({ ...cfg, dpiStages }).dpiStages[0].dpi).toBe(850);
  });

  it('migrates old DPI tables to six stages and recovers a valid active stage', () => {
    const cfg = cloneDefault();
    cfg.dpiStages.push({ id: 6, dpi: 9000, enabled: true, color: '#ffffff' },
      { id: 7, dpi: 12000, enabled: true, color: '#ffffff' });
    cfg.activeDpiStage = 7;
    const migrated = parseProfileConfig(cfg);
    expect(migrated.dpiStages).toHaveLength(6);
    expect(migrated.activeDpiStage).toBe(5);
    expect(migrated.dpiStages[5].dpi).toBe(6400);
    expect(buildDpiSensorInner(cfg)[5]).toBe(0x3f);

    cfg.dpiStages.forEach((stage) => { stage.enabled = false; });
    const recovered = parseProfileConfig(cfg);
    expect(recovered.activeDpiStage).toBe(0);
    expect(recovered.dpiStages.filter((stage) => stage.enabled)).toHaveLength(1);
  });

  it('decodes live Frida RX_WIRELESS reports (Report ID 0x03 stripped or raw)', () => {
    // WebHID strips Report ID 0x03 into event.reportId and leaves 0x3c at data[0]
    const batteryRaw = new Uint8Array(hexToBytes('3c 40 01 39 00 00 00'));
    expect(parseInputReport(0x03, batteryRaw)).toMatchObject({
      kind: 'battery',
      batteryPercent: 57,
      isCharging: false,
    });

    const dpiRaw = new Uint8Array(hexToBytes('3c 10 04 00 00 00 00'));
    expect(parseInputReport(0x03, dpiRaw)).toMatchObject({
      kind: 'dpi',
      activeDpiStage: 3, // 0-based index for stage 4
    });

    const pollingRaw = new Uint8Array(hexToBytes('3c 20 02 00 00'));
    expect(parseInputReport(0x03, pollingRaw)).toMatchObject({
      kind: 'polling',
      pollingRateHz: 2000,
    });

    // Also support full buffer with Report ID 0 at index 0
    const unstripped = new Uint8Array(hexToBytes('03 3c 40 03 00 00'));
    expect(parseInputReport(0x00, unstripped)).toMatchObject({
      kind: 'battery',
      isCharging: true,
    });
  });

  it('decodes the 100% battery byte in the captured Windows receiver input report', () => {
    const report = new Uint8Array([0x03, 0x3c, 0x40, 0x01, 0x64]);
    expect(parseInputReport(0x00, report)).toMatchObject({
      kind: 'battery',
      batteryPercent: 100,
      isCharging: false,
    });
  });

  it('guards clamp, snapDpi, and parseHexRgb against NaN, Infinity, whitespace, and invalid inputs', () => {
    expect(clamp(Number.NaN, 5, 10)).toBe(5);
    expect(clamp(-Infinity, 5, 10)).toBe(5);
    expect(clamp(Infinity, 5, 10)).toBe(10);
    expect(clamp(7.6, 5, 10)).toBe(8);

    expect(snapDpi(Number.NaN)).toBe(MIN_DPI);
    expect(snapDpi(Infinity)).toBe(MIN_DPI);
    expect(snapDpi(-Infinity)).toBe(MIN_DPI);
    expect(snapDpi(-100)).toBe(MIN_DPI);
    expect(snapDpi(99999)).toBe(MAX_DPI);
    expect(snapDpi(824)).toBe(800);
    expect(snapDpi(825)).toBe(850);

    expect(parseHexRgb('  #1a2B3c \t')).toEqual([0x1a, 0x2b, 0x3c]);
    expect(parseHexRgb('00ff80')).toEqual([0x00, 0xff, 0x80]);
    expect(parseHexRgb('#ABCDEF')).toEqual([0xab, 0xcd, 0xef]);
    expect(parseHexRgb('#123')).toEqual([0xff, 0x00, 0x00]);
    expect(parseHexRgb('##112233')).toEqual([0xff, 0x00, 0x00]);
    expect(parseHexRgb('#12345g')).toEqual([0xff, 0x00, 0x00]);
    expect(parseHexRgb('\x00112233')).toEqual([0xff, 0x00, 0x00]);
    expect(parseHexRgb('')).toEqual([0xff, 0x00, 0x00]);
  });

  it('saturates macro delays monotonically at MAX_WIRE_MACRO_DELAY_MS (25599 ms) without wrapping', () => {
    const packets = buildMacroPackets(0, {
      id: 'm-sat',
      name: 'Saturation',
      loopMode: 0,
      loopCount: 1,
      steps: [
        { kind: 'key', code: 0x04, label: 'A', direction: 'down', delayMs: 25599 },
        { kind: 'key', code: 0x04, label: 'A', direction: 'up', delayMs: 25600 },
        { kind: 'key', code: 0x05, label: 'B', direction: 'down', delayMs: 1_000_000 },
        { kind: 'key', code: 0x06, label: 'C', direction: 'up', delayMs: Number.NaN },
      ],
    });
    expect(packets).toHaveLength(1);
    const { inner } = packets[0];
    expect(inner[8]).toBe(7); // 2 + 2 + 2 + 1 logical units
    expect([...inner.slice(9, 13)]).toEqual([99, 0x04, 255, 0x03]);
    expect([...inner.slice(13, 17)]).toEqual([99 | 0x80, 0x04, 255, 0x03]);
    expect([...inner.slice(17, 21)]).toEqual([99, 0x05, 255, 0x03]);
    expect([...inner.slice(21, 23)]).toEqual([2 | 0x80, 0x06]);
  });

  it('handles exact 98-byte fit, 96+4-byte spill, and continuation slot-256 overflow', () => {
    const shortStep = { kind: 'key' as const, code: 0x04, label: 'A', direction: 'down' as const, delayMs: 10 };
    const longStep = { kind: 'key' as const, code: 0x05, label: 'B', direction: 'up' as const, delayMs: 250 };

    // Exact 98-byte fit: 49 * 2 = 98 bytes, single packet without continuation marker.
    const exactFit = buildMacroPackets(0, {
      id: 'm-98',
      name: 'Exact 98',
      loopMode: 0,
      loopCount: 1,
      steps: Array.from({ length: 49 }, () => shortStep),
    });
    expect(exactFit).toHaveLength(1);
    expect(exactFit[0].inner[8]).toBe(49);
    expect([...exactFit[0].inner.slice(107, 109)]).toEqual([0x00, 0x00]);

    // 96 + 4-byte spill: 48 short steps (96 bytes) + 1 long step (4 bytes) -> continuation at 9 + 96 = 105.
    const spill = buildMacroPackets(0, {
      id: 'm-96-4',
      name: 'Spill 96+4',
      loopMode: 0,
      loopCount: 1,
      steps: [...Array.from({ length: 48 }, () => shortStep), longStep],
    });
    expect(spill).toHaveLength(2);
    expect(spill[0].inner[2]).toBe(0);
    expect(spill[0].inner[8]).toBe(48);
    expect([...spill[0].inner.slice(105, 107)]).toEqual([1, 0xfe]);
    expect(spill[1].inner[2]).toBe(1);
    expect(spill[1].inner[8]).toBe(2);
    expect([...spill[1].inner.slice(9, 13)]).toEqual([50 | 0x80, 0x05, 2, 0x03]);

    // Continuation slot-256 overflow from startSlotIndex = 255.
    expect(() =>
      buildMacroPackets(255, {
        id: 'm-overflow',
        name: 'Overflow',
        loopMode: 0,
        loopCount: 1,
        steps: [...Array.from({ length: 48 }, () => shortStep), longStep],
      })
    ).toThrow('available macro slot addresses');
  });

  it('enforces button safety, caps, __proto__ safety, non-shared defaults, and readBinding normalization in parseProfileConfig', () => {
    const cfg = cloneDefault();

    // Left-Click safety inside parseProfileConfig.
    const noLeftClick = cloneDefault();
    noLeftClick.buttons[0].actionId = 0x00;
    noLeftClick.buttons[7].actionId = 0x01;
    expect(() => parseProfileConfig(noLeftClick)).toThrow('physical mouse button');

    // Missing macro reference inside parseProfileConfig.
    const badMacroRef = cloneDefault();
    badMacroRef.buttons[5] = { slotIndex: 5, actionId: 0x11, macroId: 'does-not-exist' };
    expect(() => parseProfileConfig(badMacroRef)).toThrow('existing macro');

    // Bounded caps: macros count, steps count, delay bounds/rounding, text lengths.
    const tooManyMacros = cloneDefault();
    tooManyMacros.macros = Array.from({ length: MAX_MACROS + 1 }, (_, i) => ({
      id: `m-${i}`,
      name: `Macro ${i}`,
      loopMode: 0,
      loopCount: 1,
      steps: [],
    }));
    expect(() => parseProfileConfig(tooManyMacros)).toThrow('button map or macro list');

    const tooManySteps = cloneDefault();
    tooManySteps.macros[0].steps = Array.from({ length: MAX_MACRO_STEPS + 1 }, () => ({
      kind: 'key' as const,
      code: 0x04,
      label: 'A',
      direction: 'down' as const,
      delayMs: 10,
    }));
    expect(() => parseProfileConfig(tooManySteps)).toThrow('Invalid macro 1');

    const overMaxDelay = cloneDefault();
    overMaxDelay.macros[0].steps[0].delayMs = MAX_WIRE_MACRO_DELAY_MS + 1;
    expect(() => parseProfileConfig(overMaxDelay)).toThrow('Invalid step 1');

    const longId = cloneDefault();
    longId.macros[0].id = 'x'.repeat(MAX_TEXT_LENGTH + 1);
    expect(() => parseProfileConfig(longId)).toThrow('Invalid macro 1');

    const longName = cloneDefault();
    longName.macros[0].name = 'n'.repeat(MAX_TEXT_LENGTH + 1);
    expect(() => parseProfileConfig(longName)).toThrow('Invalid macro 1');

    const longStepLabel = cloneDefault();
    longStepLabel.macros[0].steps[0].label = 'L'.repeat(33);
    expect(() => parseProfileConfig(longStepLabel)).toThrow('Invalid step 1');

    const fractionalDelay = cloneDefault();
    fractionalDelay.macros[0].steps[0].delayMs = 25.6;
    expect(parseProfileConfig(fractionalDelay).macros[0].steps[0].delayMs).toBe(26);

    // __proto__ payload safety and inherited property rejection.
    const protoPayload = JSON.parse(
      JSON.stringify({
        dpiStages: cfg.dpiStages,
        pollingRateHz: 1000,
      }).replace('}', ',"__proto__":{"polluted":true,"pollingRateHz":125}}')
    ) as Record<string, unknown>;
    const parsedProto = parseProfileConfig(protoPayload);
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.hasOwn(parsedProto, 'polluted')).toBe(false);
    expect(parsedProto.pollingRateHz).toBe(1000);

    // Omitted optional arrays do not share references with DEFAULT_MOUSE_CONFIG.
    expect(parsedProto.buttons).not.toBe(DEFAULT_MOUSE_CONFIG.buttons);
    expect(parsedProto.buttons[0]).not.toBe(DEFAULT_MOUSE_CONFIG.buttons[0]);
    expect(parsedProto.macros).not.toBe(DEFAULT_MOUSE_CONFIG.macros);
    expect(parsedProto.macros[0]).not.toBe(DEFAULT_MOUSE_CONFIG.macros[0]);

    // readBinding normalization: strip stale custom shortcut fields and default missing customKeyCode.
    const bindingNorm = cloneDefault();
    bindingNorm.buttons[1] = {
      slotIndex: 1,
      actionId: 0x02,
      customKeyCode: 0x0e,
      customModifierMask: 0x03,
    };
    bindingNorm.buttons[5] = { slotIndex: 5, actionId: 0x10 };
    bindingNorm.buttons[6] = { slotIndex: 6, actionId: 0x10, customModifierMask: 0x04 };
    const normalized = parseProfileConfig(bindingNorm);
    expect(normalized.buttons[1].customKeyCode).toBeUndefined();
    expect(normalized.buttons[1].customModifierMask).toBeUndefined();
    expect(normalized.buttons[5]).toMatchObject({
      slotIndex: 5,
      actionId: 0x10,
      customKeyCode: 0x04,
      customModifierMask: 0,
    });
    expect(normalized.buttons[6]).toMatchObject({
      slotIndex: 6,
      actionId: 0x10,
      customKeyCode: 0x04,
      customModifierMask: 0x04,
    });
  });

  it('handles RX edge cases: sleep/wake, full/invalid battery, out-of-range DPI, short buffers, and offset DataView', () => {
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x50, 0x00]))).toMatchObject({
      kind: 'sleep',
      isAsleep: true,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x50, 0x01]))).toMatchObject({
      kind: 'sleep',
      isAsleep: false,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x40, 0x02, 0x00]))).toMatchObject({
      kind: 'battery',
      batteryPercent: 100,
      isFull: true,
      isCharging: false,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x40, 0x01, 0x00]))).toMatchObject({
      kind: 'unknown',
      rawCode: 0x40,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x40, 0x01, 0x65]))).toMatchObject({
      kind: 'unknown',
      rawCode: 0x40,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x10, 0x00]))).toMatchObject({
      kind: 'unknown',
      rawCode: 0x10,
    });
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x10, 0x07]))).toMatchObject({
      kind: 'unknown',
      rawCode: 0x10,
    });

    // Short buffers and unexpected report IDs return null.
    expect(parseInputReport(0x03, new Uint8Array([0x3c, 0x10]))).toBeNull();
    expect(parseInputReport(0x00, new Uint8Array([0x03, 0x3c, 0x10]))).toBeNull();
    expect(parseInputReport(0x04, new Uint8Array([0x3c, 0x10, 0x01]))).toBeNull();

    // Offset DataView inside a larger backing ArrayBuffer.
    const backing = new Uint8Array([0xaa, 0xbb, 0x3c, 0x10, 0x03, 0x00, 0xff]);
    const view = new DataView(backing.buffer, 2, 4);
    expect(parseInputReport(0x03, view)).toMatchObject({
      kind: 'dpi',
      activeDpiStage: 2,
    });
  });
});
