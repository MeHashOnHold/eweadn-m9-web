# Eweadn M9 Mini-Ultra web configurator

Eweadn wouldn't do it, so I did it myself. All the recent models ship with web driver but this one got abandoned. So I reverse engineered it with the local driver package.
Open the live configurator at **[https://eweadnm9.pages.dev/](https://eweadnm9.pages.dev/)** in desktop Chrome or Microsoft Edge.

This project is an open-source WebHID configurator for the Eweadn M9 Mini-Ultra gaming mouse, licensed under GNU GPL v3. You can configure DPI stages, polling rate, sensor options, sleep timers, button bindings, and onboard macros directly in the browser without installing the Windows tray utility.

![DPI stages and live battery view](./docs/screenshots/dpi-overview.png)

## Screenshots

| Device tuning | Button remapping |
| --- | --- |
| ![Polling rate, sensor options, debounce, and sleep timers](./docs/screenshots/device-tuning.png) | ![Six physical buttons and action selector](./docs/screenshots/button-remapping.png) |

| Macro studio |
| --- |
| ![Key and mouse event recorder with delay and loop controls](./docs/screenshots/macro-studio.png) |

## What it does

- **Interactive mouse preview and tester.** An original top-down drawing of the mouse highlights all six editable buttons. Switch to Test to count presses, rapid double-click pairs within 250 ms, and wheel ticks, and to measure click intervals and hold durations.
- **Named profiles with manual save.** Create, rename, export, and import profiles stored in browser local storage. Changes stay in the browser until you click an apply button, or you can turn on Auto-Apply Changes in Settings.
- **Performance tuning.** Edit six DPI stages from 50 to 26,000 DPI in 50 DPI steps, polling rate from 125 to 8,000 Hz, 1 mm or 2 mm lift-off distance, Motion Sync, Ripple Control, Angle Snapping, 1 to 50 ms key response time, and 1 to 60 minute idle and deep sleep timers.
- **Button remapping and macro editor.** Click any button on the preview to assign mouse clicks, keyboard shortcuts with Ctrl, Shift, Alt, or Win modifiers, media and browser controls, or multi-step hardware macros. A safety guard keeps Left Click assigned to at least one physical button.
- **Live battery meter.** The battery card below the preview displays the 2.4 GHz battery percentage, charging state, or USB-C power state.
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

## How it was made

The Eweadn M9 Mini-Ultra ships with a 32-bit Windows configuration utility (`Mouse.exe`) and two bundled HID libraries (`hiddriver_4k_1.dll` and `hiddriver_4k_2.dll`). No public USB HID specification existed for this mouse.

To build a clean-room browser driver, I inspected the vendor binary's packet encoders and receive handlers with REA, Ghidra 12.2, and Frida, then verified the wire frames against live USB traffic and Windows HID descriptors on the 2.4 GHz receiver. Every source file, protocol encoder, mouse drawing, and document in this repository was written from scratch under GNU GPL v3. No proprietary images, XML layouts, binaries, or decompiled code were copied from the vendor installer.

### USB HID protocol details

The mouse exposes two vendor-defined HID collections on `0x1D57:0xFA65` and `0x1D57:0xFA7F`:

- **Settings interface (`0xFF01 / 0x0002`).** Accepts 64-byte logical output frames under Report ID `0x04`. Because WebHID `device.sendReport(0x04, payload)` prepends the report ID automatically, the browser strips byte `0` and transmits the remaining 63 bytes.
- **Telemetry interface (`0xFF00 / 0x0001`).** Emits 5-byte input reports under Report ID `0x03` starting with signature byte `0x3C`. Both collections declare zero feature-report bytes in the Windows HID descriptor.

Every standard outbound frame carries an outer big-endian 16-bit checksum across its header and inner payload. Commands `0x04`, `0x05`, and `0x08` also carry an inner big-endian 16-bit checksum over their body bytes.

| Command | Direction | Purpose and encoding details |
| --- | --- | --- |
| `0x0C` | Host to mouse | 10-byte session handshake sent before configuration writes. |
| `0x04` | Host to mouse | Six DPI stages plus lift-off distance, Motion Sync, Angle Snapping, and Ripple Control. Each DPI value encodes `rawStep - 1` from `0` to `519` across two separate low-byte and high-byte tables. |
| `0x05` | Host to mouse | Idle sleep minutes, nibble-split deep sleep minutes across bytes `4` and `5`, and key debounce from `1` to `50 ms` at byte `10`. |
| `0x06` | Host to mouse | Polling rate selection for `125`, `250`, `500`, `1000`, `2000`, `4000`, and `8000 Hz`. |
| `0x08` | Host to mouse | 18-slot button table encoding 3-byte action triplets for physical clicks, scroll directions, keyboard shortcuts, media controls, and macro triggers. |
| `0x09` | Host to mouse | 111-byte macro packets split into two 64-byte chunks with 200 ms inter-chunk and 300 ms inter-slot delays for flash writes. Macros over 98 bytes spill into continuation slots. |
| `0x3C` | Mouse to host | Push telemetry for active DPI stage (`0x10`), polling rate (`0x20`), battery and charging state (`0x40`), and sleep transitions (`0x50`). |

### Why settings are not read back on connect

Static inspection of `Mouse.exe` and a cold-start hardware test on `0x1D57:0xFA65` confirmed that neither the vendor utility nor the browser reads the mouse's saved DPI table back on connect. Switching the mouse from 1600 DPI to 800 DPI while `Mouse.exe` was closed left `Mouse.exe` displaying its old 1600 DPI stage on relaunch. The vendor utility stores profiles locally in `pro.data` and updates stage state only when the mouse pushes a `0x3C` notification. This web app takes the same approach with browser local storage and keeps the battery card focused on live power telemetry.

### Frontend architecture

- **Stack.** React 19, TypeScript 5.8, Vite 6, Vitest 5, and Lucide icons, hosted as a static site on Cloudflare Pages with zero backend servers.
- **Pure protocol layer.** [src/protocol/mouseProtocol.ts](./src/protocol/mouseProtocol.ts) contains pure byte encoders and decoders covered by 25 Vitest tests across [src/protocol/mouseProtocol.test.ts](./src/protocol/mouseProtocol.test.ts) and [src/hooks/workspaceStorage.test.ts](./src/hooks/workspaceStorage.test.ts).
- **Serialized WebHID queue.** [src/hooks/useWebHidMouse.ts](./src/hooks/useWebHidMouse.ts) serializes every `sendReport` call through a session-scoped promise queue so rapid edits or disconnects cannot interleave frames.
- **Local persistence.** Profiles and the Auto-Apply preference persist under `eweadn-m9-web:workspace:v2` in `localStorage`, with JSON export and import in Settings.

## Run locally

```bash
npm install
npm run dev      # Start the Vite dev server at http://localhost:5173
npm test         # Run the Vitest protocol test suite
npm run build    # Run TypeScript checks and build dist/
```

### Connect and save settings

1. Open [https://eweadnm9.pages.dev/](https://eweadnm9.pages.dev/) or `http://localhost:5173/` in Chrome or Edge and click **Connect Mouse**.
2. Edit a profile in the browser. Under Manual Save, edits and JSON imports stay local until you apply them.
3. Click **Apply DPI**, **Apply Sensor Settings**, **Apply Polling Rate**, **Apply Response & Sleep**, or **Save Buttons** to write one group, or click **Apply Full Profile** to write every group. The mouse stores DPI and sensor flags in one report, so the first apply in a session sends both groups and later writes preserve the other group's last-sent values.
4. Open Settings and turn on **Auto-Apply Changes** if you want edits, profile switches, imports, and factory resets to send automatically while connected.

The app includes editable Work, Gaming, and Esports starter profiles. See [preset sources and tradeoffs](./docs/PROFILES.md).

### Report a USB-C issue

Open **USB-C under investigation** in the footer. Unplug the 2.4 GHz receiver, test USB-C wired mode (`0x1D57:0xFA7F`), and click **Report USB-C Test on GitHub** to submit a structured report (or follow the hardware test procedure to investigate and open a pull request). Forks can override the default `MeHashOnHold/eweadn-m9-web` link target with `VITE_GITHUB_REPOSITORY=owner/repository` at build time.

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
