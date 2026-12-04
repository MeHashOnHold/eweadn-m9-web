# Eweadn M9 Mini-Ultra web configurator

This project is an open-source WebHID configurator for the Eweadn M9 Mini-Ultra gaming mouse, licensed under GNU GPL v3. You can configure DPI stages, polling rate, sensor options, sleep timers, button bindings, and onboard macros in desktop Chrome or Edge without installing the Windows tray utility.

## What it does

- **Interactive mouse preview and tester.** An original top-down drawing of the mouse highlights all six editable buttons. Switch to Test to count presses, rapid double-click pairs within 100 ms, and wheel ticks, and to measure click intervals and hold durations.
- **Named profiles with manual save.** Create, rename, export, and import profiles stored in browser local storage. Changes stay in the browser until you click an apply button, or you can turn on Auto-Apply Changes in Settings.
- **Performance tuning.** Edit six DPI stages from 50 to 26,000 DPI in 50 DPI steps, polling rate from 125 to 8,000 Hz, 1 mm or 2 mm lift-off distance, Motion Sync, Ripple Control, Angle Snapping, 1 to 50 ms key response time, and 1 to 60 minute idle and deep sleep timers.
- **Button remapping and macro editor.** Click any button on the preview to assign mouse clicks, keyboard shortcuts with Ctrl, Shift, Alt, or Win modifiers, media and browser controls, or multi-step hardware macros.
- **Live battery meter.** The status card below the preview displays the 2.4 GHz battery percentage, charging state, or USB-C power state.
- **Demo mode.** Click Try Demo to test every panel, profile action, and macro editor without connecting hardware.

## Hardware and browser support

| Connection mode | USB ID | Current status |
| --- | --- | --- |
| 2.4 GHz wireless receiver | `0x1D57:0xFA65` | DPI writes confirmed on hardware. Battery reports captured on Windows. |
| USB-C wired cable | `0x1D57:0xFA7F` | Under investigation. One tested unit charged over USB-C but stopped sending cursor input with the receiver unplugged. Use the 2.4 GHz receiver for daily use. |
| Virtual demo mode | None | Runs in the browser without hardware. |

### Requirements

- Use desktop Chrome or Microsoft Edge over HTTPS or `http://localhost`. WebHID is unavailable in Firefox, Safari, and insecure HTTP origins.
- On Windows, exit the official `Mouse.exe` tray application before connecting in the browser. Windows may block browser access while the tray utility holds the HID interface.
- Read the [hardware verification record](./docs/ROADMAP.md#verification-record) for transport coverage and open tests.

## Quick start

```bash
npm install
npm run dev      # Start the Vite dev server at http://localhost:5173
npm test         # Run the Vitest protocol test suite
npm run build    # Run TypeScript checks and build dist/
```

### Connect and save settings

1. Open `http://localhost:5173/` in Chrome or Edge and click **Connect Mouse**. Select the 2.4 GHz receiver or USB-C interface in the browser chooser.
2. Edit a profile in the browser. Under Manual Save, edits and JSON imports stay local until you apply them.
3. Click **Apply DPI**, **Apply Sensor Settings**, **Apply Polling Rate**, **Apply Response & Sleep**, or **Save Buttons** to write one group, or click **Apply Full Profile** to write every group. The mouse stores DPI and sensor flags in one report. The first write in a connection sends both groups, and later writes preserve the other group's last-sent values for that session. In the macro editor, **Save & Upload** writes the button map and every bound macro.
4. Open Settings and turn on **Auto-Apply Changes** if you want edits, profile switches, imports, and factory resets to send automatically while connected.

The app ships with editable Work, Gaming, and Esports starter profiles. See [preset sources and tradeoffs](./docs/PROFILES.md).

### Battery status card

The battery card below the mouse preview reports power state from the mouse's `0xFF00 / 0x0001` telemetry collection.

| State | Meaning |
| --- | --- |
| Percentage (`1%` to `100%`) | The 2.4 GHz receiver sent a live battery report in this session. |
| Charging | The mouse reported active charging over USB. |
| USB Power | The mouse is connected over USB-C and has not sent a numeric battery level in this session. |
| Waiting | The 2.4 GHz receiver is connected and the browser is waiting for the next battery report. Click **Pair Live Status** if the telemetry interface is not paired yet, or click **Refresh** to repeat the connection handshake. |

Neither the browser nor the official Windows `Mouse.exe` utility reads saved DPI tables or polling rates back from the mouse on connect. See the [readback investigation](./docs/PROTOCOL.md#vendor-utility-readback-investigation) for the evidence.

### Report a USB-C issue

Open **USB-C under investigation** in the footer. Unplug the 2.4 GHz receiver, try **Connect Mouse** over USB-C, and note whether the mouse charges, moves, clicks, or appears in the browser chooser. You can download a report draft or open a GitHub issue when `VITE_GITHUB_REPOSITORY` is set to `owner/repository` at build time.

## Documentation

| Document | Audience | Contents |
| --- | --- | --- |
| [`AGENTS.md`](./AGENTS.md) | Maintainers and coding agents | Repository map, commands, commit format, and HID protocol invariants. |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Contributors | Local setup, clean-room rules, hardware test steps, and PR checklist. |
| [`docs/PROTOCOL.md`](./docs/PROTOCOL.md) | Protocol developers | Byte-level USB HID specification for commands `0x0C`, `0x04`, `0x05`, `0x06`, `0x08`, `0x09`, and RX `0x3C`. |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Frontend developers | Module structure, WebHID write queue, local storage v2 schema, and UI layout. |
| [`docs/PROFILES.md`](./docs/PROFILES.md) | Users and maintainers | Defaults and tradeoffs for the Work, Gaming, and Esports profiles. |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Maintainers | Completed milestones, transport test matrix, and open work. |

## License

This project is licensed under the GNU General Public License v3.0. All source code, artwork, and documentation in this repository are original. See [LICENSE](./LICENSE).
