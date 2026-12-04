# Eweadn M9 Mini-Ultra Web Configurator Roadmap

The goal is to replace the vendor settings utility for everyday M9 Mini-Ultra configuration in a desktop browser. The operating system handles regular mouse input. The project needs hardware checks for configuration changes and for settings retained after the browser closes or the mouse power cycles.

## Implemented

| Area | Progress |
| --- | --- |
| Manual Save and profiles | Manual Save is the default, including the one-time migration from older workspaces. Existing profiles stay in place. Settings offers an explicit Auto-Apply preference. Users can apply DPI and sensor settings, polling, response and sleep, buttons and macros, or the full profile. Imports and resets stay local in Manual Save. |
| Write reliability | Edits enter the queue from the updated workspace even when React batches renders. Pending automatic slider and macro writes coalesce and are invalidated by superseding changes, disabling Auto-Apply, or disconnecting. Each write is scoped to its original connection. Configuration writes wait for a successful handshake send. |
| Button and macro safety | Profile imports validate nested settings and reject missing macro references. At least one physical button must retain Left Click. The button map and macro uploads share a slot allocation that reserves continuations. Paced uploads finish before the map activates bindings. Deleting a macro only clears bindings that still use it, and changing profiles stops an active recording. |
| Status and pairing | The connection chooser requests both settings and status interfaces. A companion from the same selection starts listening before the handshake. An explicit **Pair Live Status** action is available for a separate interface. The preview tracks status across tabs and profiles, distinguishes values sent by the browser from reports received from the mouse, and clears session data when the mouse disconnects. |
| Preview and accessibility | An original top-down render based on an overhead M9 reference replaced the 3D model. Six selectable hotspots follow the artwork. Click and scroll feedback works throughout the page. The standalone desktop layout includes light and dark themes, a profile dropdown, and keyboard-accessible DPI towers. Typed DPI snaps to 50 DPI increments, and long profile names stay within the layout. |

## Verification record

On November 30, 2026, 13 protocol and profile regression tests and the production build passed. Isolated Edge checks at 1280 px and 390 px exercised simulated WebHID sessions, including failed handshakes and writes, queue cancellation on reconnect, macro ordering, Manual Save, and reported versus sent status.

The December 3 desktop redesign passed 14 protocol and profile tests and a production build. An isolated Edge run checked all four cards at 320, 390, 768, 960, 1280, and 1440 px, dark and light themes, six-stage migration, the USB-C contribution dialog, and both chooser transports. Simulated devices received the 63-byte Report 04 handshake followed by the DPI apply. Physical transport and persistence results are listed below.

| Capability | USB-C wired (`1D57:FA7F`) | 2.4 GHz dongle (`1D57:FA65`) |
| --- | --- | --- |
| Discovery and connection | Windows enumerated the settings and telemetry collections. Browser connection confirmed on a physical mouse. | Windows enumerated both collections. Existing protocol captures and physical-use reports cover this transport. |
| DPI | Physical DPI-button presses updated the active stage in the browser. A browser-initiated **Apply DPI & Sensor** and its effect on tracking still need a controlled hardware test. | The user reported working DPI changes. Repeat the current Manual Save workflow and record the outcome against the baseline. |
| Polling rate | The user saw no device report. **Last sent** is available after a successful browser send. Actual rate changes and readback still need hardware verification. | Historical captures support the rate code mapping. A live readback and persistence check with the current browser build is open. |
| Battery | The user saw no percentage in wired mode. Charging notifications and percentage readback are open. | A passive Windows capture recorded `03 3c 40 01 64` (100%). |
| Buttons, macros, and persistence | Current sequencing passed in a simulated browser. Physical remaps, continuation playback, interrupted uploads, and power-cycle persistence are open. | Existing wire vectors cover button and macro encoding. Repeat the current browser upload, interruption, and persistence checks on hardware. |

On December 3, 2026, Windows enumerated both transports while the receiver was plugged in. With the receiver removed, the maintainer reported that the mouse charged over USB-C but stopped providing mouse input. The cause is unknown. Regular configurator testing now focuses on the 2.4 GHz receiver. The **Connect Mouse** chooser includes both transports. The footer?s USB-C notice opens a downloadable report form.

The [protocol documentation](PROTOCOL.md) records packet evidence. The [contributor guide](../CONTRIBUTING.md) provides the hardware test procedure.

## Next milestones

1. **Verify receiver settings and status.** Record the vendor utility baseline, exit `Mouse.exe`, and choose the receiver under **Connect Mouse** in Chrome or Edge. In Manual Save, change one reversible DPI or polling setting at a time. Compare **Last sent** and **Mouse report** with observed device behavior, then restore the starting settings.
2. **Complete the receiver test matrix.** Test a button reassignment with a spare pointing device available, a short macro, and a two-macro setup where the first macro uses a continuation slot. Disconnect during an upload and verify that the next connection starts with a fresh handshake. Check settings after closing the page and after a power cycle. For wired mode, collect receiver-unplugged results from contributors before resuming the settings matrix.
3. **Investigate readback without guessing firmware behavior.** Compare vendor-tool startup and known setting changes with raw reports from each transport. Verify any read command with a capture and a regression vector before adding it. Full onboard profile import remains open. The UI already distinguishes local profiles, values sent by the browser, and values reported by the device.
4. **Finish interface and release validation.** Compare the render and hotspot positions with a top-down photo of a physical Mini-Ultra. Recheck keyboard and narrow-screen flows, record hardware and firmware coverage by transport, and publish the known limitations with the supported workflows.
