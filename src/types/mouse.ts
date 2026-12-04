export type ConnectionMode = 'disconnected' | 'dongle' | 'wired' | 'demo';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

export type PollingRateHz = 125 | 250 | 500 | 1000 | 2000 | 4000 | 8000;

export type LodMm = 1 | 2;

export type LightMode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export interface DpiStage {
  id: number;
  enabled: boolean;
  dpi: number; // 50..26000 in steps of 50
  color: string; // #rrggbb
}

export type MacroLoopMode = 0 | 1 | 2;

export interface MacroAction {
  kind: 'key' | 'mouse';
  code: number; // HID usage ID (0x04..0x65) for key, or 0xf1..0xf5 for mouse
  label: string;
  direction: 'down' | 'up';
  delayMs: number;
}

export interface MacroDefinition {
  id: string;
  name: string;
  loopMode: MacroLoopMode;
  loopCount: number;
  steps: MacroAction[];
}

export interface ButtonBinding {
  slotIndex: number; // 0..17
  actionId: number; // matches Action ID in Mouse.exe .rdata table (0x41e460)
  customKeyCode?: number; // HID Usage ID when actionId === 0x10
  customModifierMask?: number; // bit0=Ctrl, bit1=Shift, bit2=Alt, bit3=Win when actionId === 0x10
  macroId?: string; // macro reference when actionId === 0x11 or 0x19
}

export interface MouseConfig {
  activeDpiStage: number; // 0..5
  dpiStages: DpiStage[]; // Six stages
  pollingRateHz: PollingRateHz;
  lodMm: LodMm;
  rippleControl: boolean;
  angleSnapping: boolean;
  motionSync: boolean;
  keyDebounceMs: number; // 1..50
  lightMode: LightMode;
  lightBrightness: number; // 1..8
  lightSpeed: number; // 1..8 (note protocol encodes 9 - lightSpeed)
  lightColor: string; // #rrggbb
  lightOffMinutes: number; // 1..60
  sleepMinutes: number; // 1..60
  buttons: ButtonBinding[]; // 18 slots
  macros: MacroDefinition[];
}

export interface MouseProfile {
  id: string;
  name: string;
  config: MouseConfig;
}

export interface MouseReading<T> {
  value: T;
  source: 'reported' | 'sent';
}

export interface MouseLiveStatus {
  batteryPercent: number | null;
  isCharging: boolean;
  isFull: boolean;
  isAsleep: boolean;
  dpiStage: MouseReading<number> | null;
  dpiTableSent: DpiStage[] | null;
  pollingRate: MouseReading<PollingRateHz> | null;
  lastRxAt: number | null;
}

export interface PacketLogEntry {
  id: number;
  timestamp: string;
  direction: 'TX' | 'RX';
  command: string;
  reportId: number;
  raw64: number[];
  summary: string;
  checksumValid?: boolean;
}

export interface HidDeviceSummary {
  productName: string;
  vendorId: number;
  productId: number;
  opened: boolean;
  collections: {
    usagePage: number;
    usage: number;
    inputReportIds: number[];
    outputReportIds: number[];
    featureReportIds: number[];
  }[];
}
