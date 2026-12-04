# Contributing to Eweadn M9 Web Configurator

Thank you for contributing — whether you are a mouse owner improving ergonomics, a reverse engineer validating USB-C wired behavior, or an AI coding agent submitting a PR.

If you are an AI agent, also read [`AGENTS.md`](./AGENTS.md) first for codebase invariants and strict safety rules.

---

## 1. Prerequisites & Environment

- **Node.js** 20+ and **npm**
- **Browser for real hardware testing:** Desktop Chrome, Edge, or Opera (WebHID API is required; Safari, Firefox, and mobile browsers do not support WebHID)
- **HTTPS / localhost:** Browser WebHID only activates on `http://localhost` or over `https://`

### Windows Hardware Note
The official M9 Mini-Ultra utility (`Mouse.exe`) can hold the configuration interface open on Windows. Exit it from the system tray before connecting in the browser.

---

## 2. Local Development Setup

```bash
git clone https://github.com/<your-org-or-user>/eweadn-m9-web.git
cd eweadn-m9-web
npm install
npm run dev
```

Open `http://localhost:5173/` in desktop Chrome or Edge.

### Developing Without Physical Hardware (**Demo Mode**)
You do not need an Eweadn M9 mouse connected to work on UI, profiles, macros, or protocol encoding:
1. Click **Try Demo** in the header.
2. Adjust DPI stages, polling rate, button mappings, macro sequences, and profile switching.
3. Inspect serialized TX/RX packets via unit tests or hook `packetLog` in dev tools.

---

## 3. Code & Design Standards

1. **GNU GPL v3 Clean-Room Rule**
   - This repository is licensed under **GNU GPL v3** (`LICENSE`).
   - Keep application code, documentation, and preview artwork original. Do **not** commit vendor binaries, proprietary assets, or decompiled vendor code from `M9Mini-Ultra`.
2. **Pure Protocol Layer Separation**
   - Keep `src/protocol/mouseProtocol.ts` and `src/protocol/constants.ts` 100% DOM-free and side-effect-free so all packet encoders/decoders run directly under Node/Vitest without browser polyfills.
   - Keep hardware transport, async queuing, debouncing, and `localStorage` persistence encapsulated inside `src/hooks/useWebHidMouse.ts`.
3. **Consumer-First UI**
   - Keep controls intuitive for mass users (human-readable labels like `Key Response Time`, `Deep Sleep`, `DPI Stages`, and visual feedback in the mouse preview).
   - Avoid exposing raw hex editors or HID framing internals in primary screens.
   - Keep Left Click on at least one physical button. Check this invariant in the editor, during import, and before encoding a hardware button map.
4. **Minimal Dependencies**
   - Avoid adding heavy third-party state libraries or UI kits when clean React 19 state + CSS variables (`src/index.css`) suffice.

---

## 4. Verification Checklist Before Opening a PR

Run these two commands and confirm zero errors or skipped tests:

```bash
npm test
npm run build
```

When changing:
- **`src/protocol/**`**: Add or update unit tests in `src/protocol/mouseProtocol.test.ts` with expected byte vectors and run `npm test`.
- **`src/components/**` or `src/index.css`**: Verify desktop (`1280×800`+) and narrow/mobile responsive layouts in a real browser with zero console errors, zero horizontal page overflow, and readable typography.
- **WebHID / Device Handling (`src/hooks/useWebHidMouse.ts`)**: Record which checks used a physical USB-C mouse, a physical 2.4 GHz receiver, a simulated HID device, or Demo Mode. Provide separate results for each transport you tested.

### Physical hardware test procedure

Run the sequence separately for USB-C (`1D57:FA7F`) and the 2.4 GHz receiver (`1D57:FA65`).

Use **Connect Mouse** and choose the interface for the transport under test. For wired testing, unplug the receiver and confirm that the mouse moves and clicks over USB-C before testing settings. **USB-C under investigation** in the footer opens the report form and contribution guidance.

1. Record current DPI stages, polling rate, and any button assignments you plan to change. Exit `Mouse.exe` and keep a second pointing device available for button-map tests.
2. Connect in Chrome or Edge with Manual Save selected. Record whether the browser connects and whether **Pair Live Status** is needed. Observe initial telemetry and press the physical DPI button. Record which readings arrive and when.
3. Change one reversible setting and use its apply button. Confirm the mouse responds or verify the setting in the vendor utility after closing the browser connection. A **Last sent** label records a completed browser write. Use a device report or a physical check to verify the result.
4. Test a simple button binding and a short macro. Test a second macro after one that spans a continuation slot, then disconnect during an upload and reconnect. Verify that the new session begins with a handshake. Restore the original button map after testing.
5. Check the chosen settings after closing the browser tab and after a mouse power cycle. Test Auto-Apply separately after the Manual Save baseline. Restore the starting settings when finished.

Record the OS, browser version, firmware version if available, transport, and observed outcome. Attach the relevant bytes for new report behavior, add a regression vector, and update the [protocol evidence](docs/PROTOCOL.md#5-hardware-evidence-and-open-questions) and [verification record](docs/ROADMAP.md#verification-record).

---

## 5. High-Value Areas for Contributions

- **USB-C hardware verification:** Confirm DPI and polling writes, capture polling and battery or charging reports, and verify that settings persist after power cycling.
- **Additional Telemetry Vectors:** Verify edge cases for `0x3C / 0x40` charging transitions and `0x3C / 0x50` sleep/wake events.
- **Accessibility & Keyboard Navigation:** Improve focus rings, ARIA labels, and keyboard usability across the mouse preview hotspots and macro timeline.
- **Cross-Platform Testing:** Verify WebHID permission behavior on macOS and Linux (`udev` rules for `1d57:fa65` and `1d57:fa7f`).

---

## 6. Submitting Changes

1. Keep commits focused (protocol fixes separate from UI styling refactors when possible).
2. Reference exact files and verified checks in your PR summary.
3. For protocol changes, cite how wire bytes were verified (hardware test, packet capture, or protocol test vector — never guess firmware behavior).
