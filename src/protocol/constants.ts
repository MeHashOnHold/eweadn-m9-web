import type { LightMode, MouseConfig, MouseProfile, PollingRateHz } from '../types/mouse';

export const MOUSE_VID = 0x1d57;
export const MOUSE_PID_DONGLE = 0xfa65;
export const MOUSE_PID_WIRED = 0xfa7f;

export const BLE_DEVICE_HINT = {
  vid: 0x045e,
  pid: 0x003c,
  gattCharacteristicUuid: 0xfee3,
} as const;

export const HID_COLLECTIONS = {
  configUsagePage: 0xff01,
  configUsage: 0x0002,
  eventUsagePage: 0xff00,
  eventUsage: 0x0001,
} as const;

export const REPORT_ID_TX = 0x04;
export const REPORT_ID_RX = 0x03;
export const PACKET_SIZE_BYTES = 64;
export const WEB_HID_PAYLOAD_BYTES = 63;

export const POLLING_RATE_CODES: Record<PollingRateHz, number> = {
  125: 0x20,
  250: 0x10,
  500: 0x08,
  1000: 0x04,
  2000: 0x02,
  4000: 0x01,
  8000: 0x40,
};

export const CODE_TO_POLLING_RATE: Record<number, PollingRateHz> = {
  0x20: 125,
  0x10: 250,
  0x08: 500,
  0x04: 1000,
  0x02: 2000,
  0x01: 4000,
  0x40: 8000,
};

export interface LightModeDef {
  id: LightMode;
  label: string;
  usesBrightness: boolean;
  usesColor: boolean;
  usesSpeed: boolean;
  visibleInStandardUi: boolean;
}

export const LIGHT_MODES: LightModeDef[] = [
  { id: 0, label: 'LED Off', usesBrightness: false, usesColor: false, usesSpeed: false, visibleInStandardUi: true },
  { id: 1, label: 'Static', usesBrightness: true, usesColor: true, usesSpeed: false, visibleInStandardUi: true },
  { id: 2, label: 'Breathing', usesBrightness: false, usesColor: true, usesSpeed: true, visibleInStandardUi: true },
  { id: 3, label: 'Neon', usesBrightness: false, usesColor: false, usesSpeed: true, visibleInStandardUi: true },
  { id: 4, label: 'Color Breathing', usesBrightness: false, usesColor: true, usesSpeed: true, visibleInStandardUi: true },
  { id: 5, label: 'Color Static', usesBrightness: true, usesColor: true, usesSpeed: false, visibleInStandardUi: true },
  { id: 6, label: 'Mixed Breathing', usesBrightness: false, usesColor: false, usesSpeed: true, visibleInStandardUi: true },
  { id: 7, label: 'Rainbow Wave', usesBrightness: false, usesColor: false, usesSpeed: true, visibleInStandardUi: false },
  { id: 8, label: 'Lightning', usesBrightness: false, usesColor: true, usesSpeed: true, visibleInStandardUi: false },
  { id: 9, label: 'Static Mixed Color', usesBrightness: false, usesColor: false, usesSpeed: false, visibleInStandardUi: false },
  { id: 10, label: 'Marquee', usesBrightness: false, usesColor: true, usesSpeed: true, visibleInStandardUi: false },
  { id: 11, label: 'Marquee 2', usesBrightness: false, usesColor: true, usesSpeed: true, visibleInStandardUi: false },
];

export interface ButtonActionDef {
  actionId: number;
  label: string;
  category: 'Basic' | 'DPI' | 'Media' | 'Browser' | 'Shortcut' | 'Special';
  b0: number;
  b1: number;
  b2: number;
}

/**
 * Decoded from Mouse.exe .rdata lookup table at 0x41e460..0x41e978
 * and UI command dispatcher FUN_00413340.
 */
export const BUTTON_ACTIONS: ButtonActionDef[] = [
  { actionId: 0x01, label: 'Left Click', category: 'Basic', b0: 0x02, b1: 0x00, b2: 0x00 },
  { actionId: 0x02, label: 'Right Click', category: 'Basic', b0: 0x03, b1: 0x00, b2: 0x00 },
  { actionId: 0x03, label: 'Middle Click', category: 'Basic', b0: 0x04, b1: 0x00, b2: 0x00 },
  { actionId: 0x04, label: 'Forward', category: 'Basic', b0: 0x06, b1: 0x00, b2: 0x00 },
  { actionId: 0x05, label: 'Backward', category: 'Basic', b0: 0x05, b1: 0x00, b2: 0x00 },
  { actionId: 0x09, label: 'Double Click', category: 'Basic', b0: 0x07, b1: 0x00, b2: 0x00 },
  { actionId: 0x0a, label: 'Fire Button', category: 'Basic', b0: 0x08, b1: 0x00, b2: 0x00 },
  { actionId: 0x0b, label: 'Scroll Up', category: 'Basic', b0: 0x09, b1: 0x00, b2: 0x00 },
  { actionId: 0x0c, label: 'Scroll Down', category: 'Basic', b0: 0x0a, b1: 0x00, b2: 0x00 },
  { actionId: 0x0d, label: 'Scroll to Left', category: 'Basic', b0: 0x0b, b1: 0x00, b2: 0x00 },
  { actionId: 0x0e, label: 'Scroll to Right', category: 'Basic', b0: 0x0c, b1: 0x00, b2: 0x00 },
  { actionId: 0x00, label: 'Button Off', category: 'Basic', b0: 0x01, b1: 0x00, b2: 0x00 },

  { actionId: 0x06, label: 'DPI Cycle', category: 'DPI', b0: 0x0d, b1: 0x00, b2: 0x00 },
  { actionId: 0x07, label: 'DPI +', category: 'DPI', b0: 0x0e, b1: 0x00, b2: 0x00 },
  { actionId: 0x08, label: 'DPI -', category: 'DPI', b0: 0x0f, b1: 0x00, b2: 0x00 },

  { actionId: 0x10, label: 'Custom Shortcut Key', category: 'Special', b0: 0x11, b1: 0x00, b2: 0x00 },
  { actionId: 0x11, label: 'Macro (Play N Times / Key Stop)', category: 'Special', b0: 0x12, b1: 0x00, b2: 0x00 },
  { actionId: 0x19, label: 'Macro (Hold / Toggle)', category: 'Special', b0: 0x3a, b1: 0x00, b2: 0x00 },
  { actionId: 0x16, label: 'Easy Aim', category: 'Special', b0: 0x10, b1: 0x00, b2: 0x03 },
  { actionId: 0x17, label: 'LED Loop', category: 'Special', b0: 0x29, b1: 0x00, b2: 0x03 },
  { actionId: 0x18, label: 'Hardware Slot 5 Default', category: 'Special', b0: 0x28, b1: 0x00, b2: 0x00 },
  { actionId: 0x34, label: 'Hardware Slot 9 Default', category: 'Special', b0: 0x3c, b1: 0x00, b2: 0x00 },

  { actionId: 0x40, label: 'Media Player', category: 'Media', b0: 0x15, b1: 0x00, b2: 0x00 },
  { actionId: 0x41, label: 'Play / Pause', category: 'Media', b0: 0x18, b1: 0x00, b2: 0x00 },
  { actionId: 0x42, label: 'Media Stop', category: 'Media', b0: 0x19, b1: 0x00, b2: 0x00 },
  { actionId: 0x43, label: 'Previous Track', category: 'Media', b0: 0x16, b1: 0x00, b2: 0x00 },
  { actionId: 0x44, label: 'Next Track', category: 'Media', b0: 0x17, b1: 0x00, b2: 0x00 },
  { actionId: 0x45, label: 'Volume +', category: 'Media', b0: 0x1b, b1: 0x00, b2: 0x00 },
  { actionId: 0x46, label: 'Volume -', category: 'Media', b0: 0x1c, b1: 0x00, b2: 0x00 },
  { actionId: 0x47, label: 'Mute', category: 'Media', b0: 0x1a, b1: 0x00, b2: 0x00 },

  { actionId: 0x50, label: 'Browser Home', category: 'Browser', b0: 0x25, b1: 0x00, b2: 0x00 },
  { actionId: 0x51, label: 'Browser Favorites', category: 'Browser', b0: 0x11, b1: 0x03, b2: 0x12 },
  { actionId: 0x52, label: 'Browser Forward', category: 'Browser', b0: 0x20, b1: 0x00, b2: 0x00 },
  { actionId: 0x53, label: 'Browser Backward', category: 'Browser', b0: 0x21, b1: 0x00, b2: 0x00 },
  { actionId: 0x54, label: 'Browser Stop', category: 'Browser', b0: 0x22, b1: 0x00, b2: 0x00 },
  { actionId: 0x55, label: 'Browser Refresh', category: 'Browser', b0: 0x24, b1: 0x00, b2: 0x00 },
  { actionId: 0x56, label: 'Browser Search', category: 'Browser', b0: 0x26, b1: 0x00, b2: 0x00 },
  { actionId: 0x57, label: 'Calculator', category: 'Browser', b0: 0x1e, b1: 0x00, b2: 0x00 },
  { actionId: 0x58, label: 'Email', category: 'Browser', b0: 0x1d, b1: 0x00, b2: 0x00 },
  { actionId: 0x59, label: 'My Computer', category: 'Browser', b0: 0x23, b1: 0x00, b2: 0x00 },

  { actionId: 0x20, label: 'Cut (Ctrl+X)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x1b },
  { actionId: 0x21, label: 'Copy (Ctrl+C)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x06 },
  { actionId: 0x22, label: 'Paste (Ctrl+V)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x19 },
  { actionId: 0x23, label: 'Open (Ctrl+O)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x12 },
  { actionId: 0x24, label: 'Save (Ctrl+S)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x16 },
  { actionId: 0x25, label: 'Find (Ctrl+F)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x09 },
  { actionId: 0x26, label: 'Redo (Ctrl+Y)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x1c },
  { actionId: 0x27, label: 'Undo (Ctrl+Z)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x1d },
  { actionId: 0x28, label: 'Select All (Ctrl+A)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x04 },
  { actionId: 0x29, label: 'Print (Ctrl+P)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x13 },
  { actionId: 0x2a, label: 'Close Window (Alt+F4)', category: 'Shortcut', b0: 0x11, b1: 0x04, b2: 0x3d },
  { actionId: 0x2b, label: 'Swap Windows (Alt+Tab)', category: 'Shortcut', b0: 0x11, b1: 0x04, b2: 0x2b },
  { actionId: 0x2c, label: 'Show Desktop (Win+D)', category: 'Shortcut', b0: 0x11, b1: 0x08, b2: 0x07 },
  { actionId: 0x2d, label: 'Run Command (Win+R)', category: 'Shortcut', b0: 0x11, b1: 0x08, b2: 0x15 },
  { actionId: 0x2e, label: 'Lock PC (Win+L)', category: 'Shortcut', b0: 0x11, b1: 0x08, b2: 0x0f },
  { actionId: 0x2f, label: 'Paste Plain / N', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x11 },
  { actionId: 0x30, label: 'Zoom - (Ctrl+,-)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x2e },
  { actionId: 0x31, label: 'Zoom + (Ctrl+=)', category: 'Shortcut', b0: 0x11, b1: 0x01, b2: 0x2d },
  { actionId: 0x32, label: 'Screen Capture (Win+Shift+S)', category: 'Shortcut', b0: 0x11, b1: 0x0a, b2: 0x16 },
];

export const BUTTON_ACTION_BY_ID: ReadonlyMap<number, ButtonActionDef> = new Map(
  BUTTON_ACTIONS.map((action) => [action.actionId, action])
);

export interface ButtonSlotDef {
  slotIndex: number;
  label: string;
  physicalVisible: boolean;
  defaultActionId: number;
}

/**
 * 18 hardware button slots from 0x41e9c0..0x41ea04 and ms_1_page.xml.
 * Slots 0,1,2,5,6,3 correspond to physical buttons 1,2,3,6,7,4 shown in UI.
 */
export const MOUSE_BUTTON_SLOTS: ButtonSlotDef[] = [
  { slotIndex: 0, label: '1 · Left Click', physicalVisible: true, defaultActionId: 0x01 },
  { slotIndex: 1, label: '2 · Right Click', physicalVisible: true, defaultActionId: 0x02 },
  { slotIndex: 2, label: '3 · Middle Click', physicalVisible: true, defaultActionId: 0x03 },
  { slotIndex: 3, label: '6 · DPI Button', physicalVisible: true, defaultActionId: 0x06 },
  { slotIndex: 4, label: '5 · Hardware Mode Slot', physicalVisible: false, defaultActionId: 0x18 },
  { slotIndex: 5, label: '4 · Side Forward', physicalVisible: true, defaultActionId: 0x04 },
  { slotIndex: 6, label: '5 · Side Backward', physicalVisible: true, defaultActionId: 0x05 },
  { slotIndex: 7, label: '8 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 8, label: '9 · Hardware Aux Slot', physicalVisible: false, defaultActionId: 0x34 },
  { slotIndex: 9, label: '10 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 10, label: '11 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 11, label: '12 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 12, label: '13 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 13, label: '14 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 14, label: '15 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 15, label: '16 · Spare Slot', physicalVisible: false, defaultActionId: 0x00 },
  { slotIndex: 16, label: '17 · Scroll Wheel Up', physicalVisible: false, defaultActionId: 0x0b },
  { slotIndex: 17, label: '18 · Scroll Wheel Down', physicalVisible: false, defaultActionId: 0x0c },
];

export const PHYSICAL_BUTTON_SLOTS: readonly ButtonSlotDef[] = MOUSE_BUTTON_SLOTS.filter(
  (slot) => slot.physicalVisible
);

export interface HidKeyOption {
  code: number;
  label: string;
}

export const HID_KEY_OPTIONS: HidKeyOption[] = [
  ...Array.from({ length: 26 }, (_, i) => ({
    code: 0x04 + i,
    label: String.fromCharCode(65 + i),
  })),
  { code: 0x1e, label: '1' },
  { code: 0x1f, label: '2' },
  { code: 0x20, label: '3' },
  { code: 0x21, label: '4' },
  { code: 0x22, label: '5' },
  { code: 0x23, label: '6' },
  { code: 0x24, label: '7' },
  { code: 0x25, label: '8' },
  { code: 0x26, label: '9' },
  { code: 0x27, label: '0' },
  { code: 0x28, label: 'Enter' },
  { code: 0x29, label: 'Esc' },
  { code: 0x2a, label: 'BackSpace' },
  { code: 0x2b, label: 'Tab' },
  { code: 0x2c, label: 'Space' },
  { code: 0x2d, label: '-' },
  { code: 0x2e, label: '=' },
  { code: 0x2f, label: '[' },
  { code: 0x30, label: ']' },
  { code: 0x31, label: '\\' },
  { code: 0x33, label: ';' },
  { code: 0x34, label: "'" },
  { code: 0x35, label: '`' },
  { code: 0x36, label: ',' },
  { code: 0x37, label: '.' },
  { code: 0x38, label: '/' },
  { code: 0x39, label: 'CapsLock' },
  ...Array.from({ length: 12 }, (_, i) => ({
    code: 0x3a + i,
    label: `F${i + 1}`,
  })),
  { code: 0x49, label: 'Insert' },
  { code: 0x4a, label: 'Home' },
  { code: 0x4b, label: 'Page Up' },
  { code: 0x4c, label: 'Delete' },
  { code: 0x4d, label: 'End' },
  { code: 0x4e, label: 'Page Down' },
  { code: 0x4f, label: 'Right' },
  { code: 0x50, label: 'Left' },
  { code: 0x51, label: 'Down' },
  { code: 0x52, label: 'Up' },
];

export const MACRO_MOUSE_ACTIONS: HidKeyOption[] = [
  { code: 0xf1, label: 'Left Button' },
  { code: 0xf2, label: 'Right Button' },
  { code: 0xf3, label: 'Middle Button' },
  { code: 0xf5, label: 'Forward Button' },
  { code: 0xf4, label: 'Backward Button' },
];

export const DPI_STAGE_COUNT = 6;
export const MIN_DPI = 50;
export const MAX_DPI = 26000;
export const MAX_PROFILES = 32;
export const MAX_MACROS = 64;
export const MAX_MACRO_STEPS = 512;
export const MAX_MACRO_DELAY_MS = 25000;
export const MAX_WIRE_MACRO_DELAY_MS = 25599;
export const MAX_TEXT_LENGTH = 128;

/**
 * Adapts factory default initialization in FUN_004172e0 & 0x41e9c0.
 */
export const DEFAULT_MOUSE_CONFIG: MouseConfig = {
  activeDpiStage: 1,
  dpiStages: [
    { id: 0, enabled: true, dpi: 400, color: '#ff0000' },
    { id: 1, enabled: true, dpi: 800, color: '#ff4000' },
    { id: 2, enabled: true, dpi: 1200, color: '#0000ff' },
    { id: 3, enabled: true, dpi: 1600, color: '#ff00ff' },
    { id: 4, enabled: true, dpi: 3200, color: '#ffff00' },
    { id: 5, enabled: true, dpi: 6400, color: '#ffffff' },
  ],
  pollingRateHz: 8000,
  lodMm: 1,
  rippleControl: true,
  angleSnapping: false,
  motionSync: true,
  keyDebounceMs: 3,
  lightMode: 0,
  lightBrightness: 8,
  lightSpeed: 6,
  lightColor: '#0000ff',
  lightOffMinutes: 2,
  sleepMinutes: 10,
  buttons: MOUSE_BUTTON_SLOTS.map((slot) => ({
    slotIndex: slot.slotIndex,
    actionId: slot.defaultActionId,
  })),
  macros: [
    {
      id: 'macro-sample-burst',
      name: 'Quick E-Tap Sample',
      loopMode: 0,
      loopCount: 1,
      steps: [
        { kind: 'key', code: 0x08, label: 'E', direction: 'down', delayMs: 25 },
        { kind: 'key', code: 0x08, label: 'E', direction: 'up', delayMs: 25 },
      ],
    },
  ],
};

export const DEFAULT_PROFILES: MouseProfile[] = [
  {
    id: 'preset-work',
    name: 'Work',
    config: { ...structuredClone(DEFAULT_MOUSE_CONFIG), activeDpiStage: 2, pollingRateHz: 500 },
  },
  {
    id: 'preset-gaming',
    name: 'Gaming',
    config: { ...structuredClone(DEFAULT_MOUSE_CONFIG), activeDpiStage: 3, pollingRateHz: 1000 },
  },
  {
    id: 'preset-esports',
    name: 'Esports',
    config: { ...structuredClone(DEFAULT_MOUSE_CONFIG), activeDpiStage: 1, pollingRateHz: 2000 },
  },
];
