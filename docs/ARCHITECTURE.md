# Frontend & WebHID Architecture

React manages the configurator UI. The WebHID hook owns browser storage, pairing, session status, and the write queue. Protocol encoders, report parsing, and profile validation are independent of browser and React APIs.

---

## 1. High-Level Data Flow

```mermaid
flowchart LR
    UI["UI Layer<br/>App + Panels + MousePreview"] -->|"Profile edits and apply actions"| Hook["useWebHidMouse Hook<br/>Workspace · Session status · Serial queue"]
    Hook -->|"Validate, encode, and decode"| Proto["Pure protocol and profile validation"]
    Hook -->|"sendReport(0x04, 63-byte payload)"| TX["WebHID TX<br/>0xFF01 / 0x0002"]
    RX["WebHID RX<br/>0xFF00 / 0x0001 (Report 0x03)"] -->|"inputreport (0x3C)"| Hook
    Hook -->|"Profile values and device status"| UI
    Hook <-->|"JSON Workspace v2"| Store["localStorage<br/>eweadn-m9-web:workspace:v2"]
```

---

## 2. Module Responsibilities

### 2.1 Pure Protocol & Constants (`src/protocol/`, `src/types/mouse.ts`)
Zero DOM, browser, or React dependencies:
- [`src/types/mouse.ts`](../src/types/mouse.ts) defines profiles, button maps, macros, and hardware session status. `MouseReading` marks a DPI stage or polling value as `sent` or `reported`.
- [`src/protocol/constants.ts`](../src/protocol/constants.ts): USB VID/PIDs, HID collections, polling rate maps, 18 hardware slots (`MOUSE_BUTTON_SLOTS`), action triplets (`BUTTON_ACTIONS`), HID key codes (`HID_KEY_OPTIONS`, `MACRO_MOUSE_ACTIONS`), factory defaults (`DEFAULT_MOUSE_CONFIG`), and starter presets (`DEFAULT_PROFILES`: `Desktop`, `FPS Esports`, `Work & Edit`).
- [`src/protocol/mouseProtocol.ts`](../src/protocol/mouseProtocol.ts) encodes and frames commands, plans button maps and macro uploads together with `buildButtonMapUpdate`, and parses telemetry.
- [`src/protocol/profileConfig.ts`](../src/protocol/profileConfig.ts) validates nested profile records, normalizes DPI increments, and checks for a physical Left Click binding and valid macro references.

### 2.2 Hardware State & WebHID Engine (`src/hooks/useWebHidMouse.ts`)
Encapsulates all side effects behind a single hook consumed by `App`:

1. **Workspace Persistence & Migration**
   - Stores `{ activeProfileId, autoApplyEnabled, profiles }` under the `eweadn-m9-web:workspace:v2` key. Older workspaces retain their profiles and start in Manual Save. The stored `autoApplyEnabled` flag records an explicit opt-in.
   - Migrates legacy `eweadn-m9-web:config:v1` single-profile storage into the first profile. Profile imports validate the settings, stages, button map, and macros before updating the workspace.
2. **Dual-Collection WebHID Pairing**
   - `connect()` requests the configuration and telemetry collections for `0x1D57:0xFA65` (2.4 GHz dongle) and `0x1D57:0xFA7F` (USB-C wired).
   - Attaches telemetry before the handshake when the same chooser selection provides `0xFF00`. Automatic pairing is limited to that selection. **Pair Live Status** offers a separate chooser scoped to the active transport and repeats the handshake after opening the reader. **Refresh Live Status** repeats that established handshake on the existing connection.
   - Sends the `0x0C` session handshake after opening the device. The session accepts configuration writes once the handshake send succeeds.
3. **Serialized Command Queue (`enqueue`) & Debounced Auto-Apply (`patchConfig`)**
   - Serializes writes and checks their originating session before each frame. A disconnect invalidates pending writes and clears live telemetry.
   - `patchConfig(updater, syncKind, debounceMs)`:
     - Updates the workspace in edit order and persists the rendered workspace to `localStorage`.
     - Schedules the matching command for a ready session when Auto-Apply is on. Per-category timers coalesce slider and macro edits. A superseding edit, profile change, manual sync, or disabling Auto-Apply invalidates the affected pending automatic writes.
   - Manual Apply actions send one command group or the full profile. The first DPI or sensor apply sends both because the packet carries both. Later targeted applies preserve the other group’s last successfully sent values in that session. A sensor-only apply preserves the last reported active stage when it is enabled in the last-sent table. The full-profile sequence starts with a handshake, then writes DPI and sensor, response and sleep, polling, and the button-and-macro update.
   - Plans button bindings and macro continuation slots together. It validates that a physical button has Left Click and each macro reference resolves, uploads bound macros with the documented waits, then publishes the button map.
4. **Device Status (`handleInputReport`)**
   - `liveStatus` belongs to the connected session and stays available across tabs and profile switches. A complete disconnect clears it. Losing the separate telemetry device clears its battery data while retaining the most recent DPI and polling readings for the connected settings interface.
   - A successful send records the selected DPI stage and table or the polling rate for that session. A matching earlier report stays displayed. Device reports received during or after the send take precedence. A failed send leaves the previous reading in place.
   - A DPI report can identify a stage before any table is available. After a DPI table is sent, the preview can display the DPI from the sent table for the active stage and labels it **DPI sent**. The report itself contains only the stage index.
   - Profile values stay separate. **Use reported … Hz** copies a received polling rate into the current profile locally. Use a device report or physical check to verify firmware acceptance and persistence.

### 2.3 Configurator UI (`src/App.tsx`, `src/components/`, `src/index.css`)

| Component | Role |
| --- | --- |
| [`App.tsx`](../src/App.tsx) | Connection, demo, full profile writes, profile selection, and settings |
| [`MousePreview.tsx`](../src/components/MousePreview.tsx) | Overhead drawing with six button shapes, hold and wheel feedback, a local input tester, and separate device status |
| [`PerformancePanel.tsx`](../src/components/PerformancePanel.tsx) | Eight keyboard-selectable DPI stages, typed DPI rounded to 50-unit increments, seven polling rates, sensor controls, and manual apply by command group |
| [`ButtonsPanel.tsx`](../src/components/ButtonsPanel.tsx) | 6 physical slot selector (plus optional `Show extra wheel / hidden slots` toggle for all `18` firmware slots), categorized action grid (`Basic`, `DPI`, `Special`, `Media`, `Browser`, `Shortcut`), custom `Ctrl/Shift/Alt/Win + Key` builder, macro linker, and Left-Click lockout guard |
| [`MacroEditorPanel.tsx`](../src/components/MacroEditorPanel.tsx) | Macro playback options, keyboard recording scoped to the active profile, editing for mouse and key events, and delay controls |
| [`SettingsModal.tsx`](../src/components/SettingsModal.tsx) | Auto-Apply preference, keyboard-accessible JSON import and export, and per-profile reset |

---

## 3. UI Design Decisions

- **Protocol diagnostics:** Structured telemetry and `packetLog` are available inside `useWebHidMouse.ts` for troubleshooting.
- **Hidden OEM Multi-SKU Controls Stay Removed:** Vendor resource inspection (`ms_1_page.xml`) showed `ms_1_check_light`, `ms_1_ver_light`, `ms_1_BLE`, `ms_1_combo_light_ble`, and `ms_1_btn_dpi_color_1..4` marked `visible="false"`. Those features are intentionally omitted from the M9 Mini-Ultra UI unless hardware SKU support changes.
- **Safe System Font Stack (`src/index.css`):** Explicitly leads with `'Segoe UI', system-ui, Arial, sans-serif` with `font-family: inherit` on form controls to avoid Windows embedded-webview Wingdings symbol fallback.

## 4. Mouse preview artwork

The [original vector drawing](../src/components/MouseArtwork.tsx) uses the maintainer's overhead reference and 118 × 62.5 mm footprint. The same paths define the button artwork and its glow. The input tester counts browser mouse events in the preview area. Click interval and hold duration come from event timestamps. Browser delay estimates the time from the event timestamp to the test handler. A double-click pair is two presses on the same button within 250 ms.

> Use case: product-mockup. Create a new original photorealistic, straight-down, orthographic product cutout for the Eweadn M9 Mini-Ultra configurator. Input photograph is a geometry reference only. Reconstruct the mouse pictured on the right, without copying the photograph's backdrop, typography, logo, cast shadow or lighting. Preserve its visually distinctive outline and control locations. The leading edge of the left and right clicks slopes down from a short raised central nose to squared shoulders, forming a shallow wedge across the front. The front walls run nearly straight for the upper third, narrow slightly near the middle, and flare gently into a rounded broad palm heel. Maintain a shell width-to-length ratio around 0.53. Match the broad, flat, almost horizontal rear edge of both main click paddles across the midsection, with just the two outside corners rounded. The wheel sits high in a slim pill-shaped recessed center channel. Position the tiny horizontal LED slit AHEAD of the wheel toward the nose as in the reference. Place the short pill-shaped DPI button behind the wheel. The narrow recessed channel ends just beneath that button and a short, thin vertical seam then connects it to the horizontal rear edge of the paddles. Match the two slim left edge thumb buttons, one directly above and one below the horizontal paddle seam. Exactly six controls. Use matte charcoal plastic, a black rubber wheel with fine horizontal treads, and restrained gray edge highlights so seam geometry reads on a dark screen. Nose straight up, centered, tightly framed with even small transparent margins. True transparent alpha around the entire mouse, no floor shadows, no text, no logo, no badge or overlay. Do not give it a domed circular front, a full-length dark channel, or an LED below the DPI button.
