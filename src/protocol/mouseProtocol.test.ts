import { describe, expect, it } from 'vitest';
import { DEFAULT_MOUSE_CONFIG } from './constants';
import {
  buildButtonMapUpdate,
  buildButtonsInner,
  buildDpiSensorInner,
  buildHandshakeInner,
  buildLightPowerDebounceInner,
  buildMacroPackets,
  buildPollingInner,
  formatHexBytes,
  parseInputReport,
  toWebHidReport04Payload,
  wrapFrame64,
} from './mouseProtocol';
import { parseProfileConfig } from './profileConfig';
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
});
