# AGENTS.md

Contributor and AI coding-agent handbook for **Eweadn M9 Web Configurator** (`eweadn-m9-web`).

## 1. Mission & Non-Negotiable Boundaries

- **Goal:** Provide a clean-slate, zero-install, mass-user **WebHID** browser configurator for the **Eweadn M9 Mini-Ultra** gaming mouse.
- **License (GNU GPL v3):** Read `LICENSE`. Never copy proprietary images, XML layouts, binaries, or decompiled code directly from the vendor `M9Mini-Ultra` installation into this repository. Keep all assets, including the top-view mouse preview, original.
- **Consumer UX Standard:** This app targets everyday mouse owners, not protocol researchers.
  - Keep primary views free of raw hex/byte editors and low-level HID report terminology.
  - Do **not** re-add unimplemented OEM multi-SKU dead UI controls (`Lighting` tab or `Bluetooth LE`) unless verified on real M9 Mini-Ultra hardware firmware — OEM templates mark `ms_1_check_light`, `ms_1_ver_light`, `ms_1_BLE`, `ms_1_combo_light_ble`, and `ms_1_btn_dpi_color_1..4` invisible for this SKU.

## 2. Commands

Run all commands from the repository root:

```bash
npm install      # Install dependencies (Node + npm)
npm test         # Run Vitest protocol golden-vector suite (src/protocol/mouseProtocol.test.ts)
npm run build    # Type-check (tsc -b) and produce production bundle in dist/
npm run dev      # Start Vite dev server (defaults to http://localhost:5173)
npm run preview  # Serve dist/ locally for final verification
```

Every PR or protocol/UI change **must** pass `npm test` and `npm run build` with zero errors or skipped tests.

Use `version : short change` as the entire commit message, for example `1.0.1 : clarify live DPI status`. Group files that implement the same change in one commit. Keep unrelated changes in separate commits with their own specific messages.

## 3. Repository Map

```text
eweadn-m9-web/
├── index.html                        # App entry HTML
├── package.json                      # React 19, TypeScript 5.8, Vite 6, Vitest 5, lucide-react
├── vite.config.ts                    # Vite React configuration
├── LICENSE                           # GNU GPL v3
├── README.md                         # Public overview & quick start
├── AGENTS.md                         # This file (AI-agent & maintainer contract)
├── CONTRIBUTING.md                   # Human/agent workflow, browser & hardware testing guide
├── docs/
│   ├── PROTOCOL.md                   # Byte-for-byte USB HID wire specification & golden vectors
│   ├── ARCHITECTURE.md               # State, WebHID pipeline, mouse preview & profile persistence
│   └── ROADMAP.md                    # Completed milestones, transport coverage, and remaining checks
└── src/
    ├── main.tsx                      # React root mount
    ├── App.tsx                       # Top bar, profile dropdown, mouse preview, configuration cards
    ├── index.css                     # Application styles
    ├── assets/lexend-deca.woff2      # Subset variable UI font (OFL)
    ├── types/mouse.ts                # Core domain types (MouseConfig, MouseProfile, MacroDefinition...)
    ├── protocol/
    │   ├── constants.ts              # VID/PID, HID usage pages, polling codes, 18 slots, button actions, defaults
    │   ├── mouseProtocol.ts          # Pure TX encoders (0x0C, 0x04, 0x05, 0x06, 0x08, 0x09) & RX parser (0x3C)
    │   ├── profileConfig.ts          # Profile validation, DPI normalization, and button safety
    │   └── mouseProtocol.test.ts     # Vitest hardware vectors and protocol/profile regressions
    ├── hooks/
    │   ├── workspaceStorage.ts       # Profile storage migration, deduplication, and debounced persistence
    │   ├── workspaceStorage.test.ts  # Vitest storage migration and debounce persistence suite
    │   ├── useWebHidMouse.ts         # WebHID TX/RX device discovery, serial queue, debounced Auto-Apply
    │   └── useMousePreviewInput.ts   # Live mouse click/wheel input listener and double-click tester
    └── components/
        ├── MouseArtwork.tsx          # Original split static/dynamic top-view vector mouse artwork
        ├── MousePreview.tsx          # Interactive 2D mouse, live click/wheel tester, and battery readout
        ├── BatteryShowcase.tsx       # Animated full-width live power & battery status meter
        ├── PerformancePanel.tsx      # 6 DPI stages (50..26000), polling rate (125..8000 Hz), sensor tuning, sleep, debounce
        ├── ButtonsPanel.tsx          # Physical 6-button + optional 18-slot remapper with Left-Click safety lock
        ├── MacroEditorPanel.tsx      # Keyboard/mouse event recorder, loop modes, delay editor
        ├── SettingsModal.tsx         # Native <dialog> Auto-Apply toggle, JSON export/import, factory reset
        └── ConnectionSupport.tsx     # USB-C issue report and contributor guide dialogs
```

## 4. Critical Engineering Invariants (Do Not Break)

### Protocol & Framing (`src/protocol/mouseProtocol.ts`)
1. **63-byte WebHID Payload Rule:** Vendor drivers write `64`-byte buffers with Report ID `0x04` at byte `[0]`. Browser `device.sendReport(0x04, data)` prepends `0x04` automatically, so **always** pass `toWebHidReport04Payload(frame64)` (`frame64.slice(1)` — **63 bytes**) when output report ID `0x04` is active. Sending all `64` bytes with `0x04` prepended shifts the wire frame by 1 byte.
2. **Checksum Architecture:** Every standard frame carries an **outer BE sum16** from `wrapFrame64` (`calcSum16(frame, 0, 3 + innerLen)`). Preserve the command-specific inner layout, including the **inner BE sum16** used by `0x04`, `0x05`, and `0x08` (`calcSum16(buf, 3, endOffset)`).
3. **`cmd 0x05` Byte Layout Gotchas:**
   - `sleepMinutes` (Deep Sleep, `1..60`) is **nibble-split**: upper nibble (`sleepMin & 0xf0`) in byte `[4]`, lower nibble (`(sleepMin & 0x0f) << 4`) in byte `[5]` high nibble.
   - `lightOffMinutes` (Idle Sleep / "Sleep Time", `1..60`) is byte `[9]`.
   - `keyDebounceMs` (`1..50 ms`) is `cmd 0x05[10]`.
   - `cmd 0x04[4]` is **`rippleControl`**, NOT debounce.
4. **Macro Continuation & Pacing (`cmd 0x09`):**
   - `buildMacroPackets` builds `111`-byte (`0x6f`) inner frames and `wrapMacroFrames64` splits each into **two** `64`-byte chunks (`[chunk0 (header byte1=0x40, byte2=0x00), chunk1 (header byte1=0x39, byte2=0x01)]`).
   - Steps over `98` bytes (`0x62`) spill into continuation hardware slot `slotIdx + 1` linked via `[slotIdx + 1, 0xfe]`.
   - Keep `200 ms` delay between chunk 1 & chunk 2 and `300 ms` after chunk 2 on hardware (`useWebHidMouse.ts`) so MCU flash writes do not drop frames.
5. **RX Report Offset Handling (`parseInputReport`):** WebHID `inputreport` on Collection `0xFF00 / 0x0001` puts `0x03` in `event.reportId` and `0x3c` at `data[0]`. Always preserve compatibility for both `reportId === 0x03` (`offset = 0`) and raw unstripped buffers (`reportId === 0 && bytes[0] === 0x03`, `offset = 1`).
6. **26,000 DPI 16-bit Split Table (`cmd 0x04`):** `rawStep - 1` (`0..519`, step = `50 DPI`) is split across two non-adjacent tables: low byte in `buf[8 + i]`, high byte in `buf[16 + i]`. Byte `49` must remain constant `0x02`. Write only the first six table positions and leave the two unused positions zeroed.

### WebHID & OS Integration (`src/hooks/useWebHidMouse.ts`)
7. **Serialize All Writes:** All `sendReport` calls must go through `enqueue(...)`. Keep each queued job tied to its original session and check its session before sending each frame.
8. **Send `0x0C` Handshake First:** Opening hardware in `connect()` or running `syncAllSettings()` must transmit `buildHandshakeInner()` before config frames.
9. **Left-Click Safety Guard:** Require `actionId === 0x01` (Left Click) on at least one of the physical slots `0`, `1`, `2`, `3`, `5`, or `6`. Enforce it in the button editor, at profile import, and at the button map encoder.
10. **Windows Webview Font Rule (`src/index.css`):** Keep `:root` font stack starting with `'Segoe UI', system-ui, Arial, sans-serif` and `button, input, select, textarea { font-family: inherit; }`. Referencing uninstalled `'Inter'` fonts can trigger Wingdings/symbol font fallback in embedded Windows browsers.
11. **Settings and Status:** Keep Manual Save as the default, with Auto-Apply opt-in. Preserve distinct labels for web profile values, values sent by the browser, and values reported by hardware.

## 5. Common Contribution Workflows

### Adding a New Button Action
1. Verify the wire triplet `(b0, b1, b2)` against hardware/protocol documentation (`docs/PROTOCOL.md`).
2. Add the `ButtonActionDef` entry to `BUTTON_ACTIONS` in `src/protocol/constants.ts`.
3. Add or extend a golden test in `src/protocol/mouseProtocol.test.ts` verifying `buildButtonsInner` encodes `[b0, b1, b2]` at `3 + slot * 3`.
4. Verify `ButtonsPanel.tsx` category filtering automatically surfaces it cleanly.

### Supporting USB-C Wired Testing (`0x1D57:0xFA7F`) or New Firmware Commands
- PID `0xFA7F` is already registered in `MOUSE_PID_WIRED` and `navigator.hid.requestDevice` filters (`useWebHidMouse.ts`).
- When verifying new wired behaviors or untested subcommands (such as `0x3C / 0x50` sleep telemetry or extra button slots `7..15`), add exact wire traces + unit test vectors to `src/protocol/mouseProtocol.test.ts` and document verification status in `docs/PROTOCOL.md`.
- Use the [contributor test procedure](CONTRIBUTING.md#physical-hardware-test-procedure) and update the [roadmap verification record](docs/ROADMAP.md#verification-record) with physical results by transport.

### Local UI Testing Without Hardware
- Launch `npm run dev` and click **Try Demo** in the top bar (or verify UI flows via headless browser) — `enterDemoMode()` enables all sliders, profile switching, and protocol frame generation without requiring a physical mouse attached.
