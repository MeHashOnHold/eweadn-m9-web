# Eweadn M9 Mini-Ultra USB HID Protocol Specification

This document describes the USB HID wire protocol implemented by the configurator. The regression suite includes hardware captures and cases for profile safety, high DPI, and macro continuation. [Protocol implementation](../src/protocol/mouseProtocol.ts) · [Regression vectors](../src/protocol/mouseProtocol.test.ts)

---

## 1. USB / HID Device Identifiers & Interfaces

| Transport | Vendor ID | Product ID | Support Status |
| --- | --- | --- | --- |
| 2.4 GHz Wireless Dongle | `0x1D57` | `0xFA65` | Historical wire captures and a passive Windows battery capture |
| USB-C Wired Mode | `0x1D57` | `0xFA7F` | Browser connection and physical DPI-stage reporting confirmed. Writes, polling readback, and battery reports under verification. |
| Bluetooth LE OEM Hint (`0xFEE3`) | `0x045E` | `0x003C` | Not exposed in UI (`visible="false"` in OEM template) |

### HID Usage Pages & Report IDs

| Pipe | Usage Page | Usage | Report ID | Size | Notes |
| --- | --- | --- | --- | --- | --- |
| Configuration (TX) | `0xFF01` | `0x0002` | `0x04` (`REPORT_ID_TX`) | 64 bytes logical (63 bytes in WebHID `sendReport`) | WebHID prepends `0x04` on the wire |
| Telemetry Events (RX) | `0xFF00` | `0x0001` | `0x03` (`REPORT_ID_RX`) | 5 bytes including report ID on the captured Windows receiver | Notifications start with signature `0x3C` |

> **WebHID Payload Length Rule:** Native OS `WriteFile` passes all `64` bytes with `0x04` at byte `[0]`. Browser `device.sendReport(0x04, data)` prepends `reportId` automatically, so callers use `toWebHidReport04Payload(frame64)` (`frame64.slice(1)`, **63 bytes**).

---

## 2. Checksums & Outer Framing

### 2.1 `calcSum16`
All checksums are unsigned 16-bit byte sums truncated modulo `65536` (`0xffff`) and stored **big-endian** (`[highByte, lowByte]`):

```text
sum = (sum(bytes[start .. end - 1])) & 0xffff
bytes[out]     = (sum >> 8) & 0xff
bytes[out + 1] = sum & 0xff
```

The standard outer frame carries a sum16. DPI (`0x04`), power (`0x05`), and button mapping (`0x08`) also carry an inner sum16. The handshake uses a fixed payload, and polling uses a rate byte with its bitwise complement.

For standard commands that use both sums:
1. An **inner checksum** computed over the command body inside the payload.
2. An **outer checksum** computed by `wrapFrame64` over the 64-byte HID frame.

### 2.2 Standard Outer 64-Byte Frame (`wrapFrame64`)

Accepts an inner payload up to **59 bytes**:

| Offset | Length | Value | Description |
| --- | --- | --- | --- |
| `0` | 1 | `0x04` | TX Report ID |
| `1` | 1 | `(inner.length + 5) & 0xff` | Framed packet length including header & outer checksum |
| `2` | 1 | `0x00` | Fixed sub-header |
| `3` | `N` (`<= 59`) | `innerPayload` | Command inner payload |
| `3 + N` | 2 | `BE sum16(frame[0 .. 3 + N))` | Outer big-endian checksum |
| `5 + N .. 63` | padding | `0x00` | Zero-padded to 64 bytes |

### 2.3 Macro Split Outer Frames (`wrapMacroFrames64`)

Macro inner frames are `111` bytes (`0x6f`), so they split across **two** `64`-byte HID reports:

| Frame | Byte `0` | Byte `1` | Byte `2` | Payload Slice (`bytes 3..`) | Outer Checksum |
| --- | --- | --- | --- | --- | --- |
| Chunk 0 | `0x04` | `0x40` | `0x00` | `inner[0 .. 58]` (59 bytes at `[3..61]`) | `[62..63] = BE sum16(chunk0[0..62))` |
| Chunk 1 | `0x04` | `0x39` | `0x01` | `inner[59 .. 110]` (52 bytes at `[3..54]`) | `[55..56] = BE sum16(chunk1[0..55))` (bytes `57..63` = `0x00`) |

---

## 3. Outbound Commands (Host → Mouse)

### 3.1 `0x0C` — Session Handshake (`buildHandshakeInner`, 10 bytes)

Sent after opening the device and before a full-profile write:

```text
Inner (10 B): 0c 0a 01 fe 01 fe 00 00 00 00
Frame (first 16 B): 04 0f 00 0c 0a 01 fe 01 fe 00 00 00 00 02 27 00
```

---

### 3.2 `0x04` — DPI Stages & Sensor Tuning (`buildDpiSensorInner`, `56` bytes / `0x38`)

| Offset | Field | Encoding |
| --- | --- | --- |
| `0..2` | Header | `04 38 01` |
| `3` | Lift-Off Distance (`lodMm`) | `0x00` = `1 mm`, `0x01` = `2 mm` |
| `4` | Ripple Control (`rippleControl`) | `0x00` = Off, `0x01` = On |
| `5` | Enabled Stage Mask | Bitmask `bit i = dpiStages[i].enabled` (`i = 0..7`) |
| `6` | Angle Snapping (`angleSnapping`) | `0x00` = Off, `0x01` = On |
| `7` | Motion Sync (`motionSync`) | `0x00` = Off, `0x01` = On |
| `8..15` | Stage `0..7` DPI low bytes | For `dpi > 0`: `rawStep = clamp(round(dpi / 50), 1, 520)`, `encoded = rawStep - 1`, stored `(encoded & 0xff)`. `0x00` if `dpi <= 0`. |
| `16..23` | Stage `0..7` DPI high bytes | `(encoded >> 8) & 0xff` (`0x00` if `dpi <= 0`) |
| `24` | Active DPI Stage | `clamp(activeDpiStage, 0, 5) + 1` (`1..6`) |
| `25..48` | Stage `0..7` LED Colors | 8 × `[R, G, B]` triplets (`base = 25 + i * 3`) |
| `49` | Sensor Mode Constant | `0x02` |
| `50..51` | Inner Checksum | `BE sum16(buf[3..50))` |
| `52..55` | Padding | `00 00 00 00` |

The configurator uses the first six positions in each wire table. The remaining two positions and their color bytes are zeroed. Old profile backups are read into a six-stage table.

**Verified DPI Example (`26,000 DPI`):** `rawStep = 520`, `encoded = 519 = 0x0207` → low byte `buf[8] = 0x07`, high byte `buf[16] = 0x02`.

---

### 3.3 `0x05` — Power Timers, Key Debounce & Lighting (`buildLightPowerDebounceInner`, `15` bytes / `0x0f`)

> Note: Although lighting UI is hidden for this hardware SKU, firmware expects the full `0x05` layout including the nibble-packed `sleepMinutes` field.

| Offset | Field | Encoding |
| --- | --- | --- |
| `0..2` | Header | `05 0f 01` |
| `3` | Light Mode | `(clamp(lightMode, 0, 11) & 0x0f) << 4` |
| `4` | Deep Sleep High Nibble + Speed | `(sleepMin & 0xf0) \| ((9 - clamp(lightSpeed, 1, 8)) & 0x0f)` |
| `5` | Deep Sleep Low Nibble + Brightness | `((sleepMin & 0x0f) << 4) \| (mode === 1 \|\| mode === 5 ? clamp(brightness, 1, 8) & 0x0f : 8)` |
| `6..8` | Light RGB | `[R, G, B]` |
| `9` | Idle Sleep Time (`lightOffMinutes`) | `clamp(lightOffMinutes, 1, 60)` |
| `10` | Key Response / Debounce (`keyDebounceMs`) | `clamp(keyDebounceMs, 1, 50)` (ms) |
| `11..12` | Inner Checksum | `BE sum16(buf[3..11))` |
| `13..14` | Padding | `00 00` |

**Verified Examples:**
- `lightMode=0, sleepMinutes=10, lightOffMinutes=2, keyDebounceMs=1` → `05 0f 01 00 03 a8 00 00 ff 02 01 01 ad 00 00`
- Changing `keyDebounceMs=3` → `[10]=0x03`, inner checksum `[11..12]=01 af`, outer `[0..19] = 04 14 00 05 0f 01 00 03 a8 00 00 ff 02 03 01 af 00 00 02 8c`
- Setting `sleepMinutes=35 (0x23), lightMode=1, lightBrightness=5, lightSpeed=6` → `[3]=0x10, [4]=0x23, [5]=0x35`

---

### 3.4 `0x06` — Polling Rate (`buildPollingInner`, `9` bytes / `0x09`)

```text
buf = [0x06, 0x09, 0x01, code, (~code) & 0xff, 0x00, 0x00, 0x00, 0x00]
```

| Polling Rate | `code` | Inverted `[4]` | Full Wire Prefix (`frame[0..13]`) |
| --- | --- | --- | --- |
| `125 Hz` | `0x20` | `0xdf` | `04 0e 00 06 09 01 20 df 00 00 00 00 01 21` |
| `250 Hz` | `0x10` | `0xef` | `04 0e 00 06 09 01 10 ef 00 00 00 00 01 21` |
| `500 Hz` | `0x08` | `0xf7` | `04 0e 00 06 09 01 08 f7 00 00 00 00 01 21` |
| `1000 Hz` | `0x04` | `0xfb` | `04 0e 00 06 09 01 04 fb 00 00 00 00 01 21` |
| `2000 Hz` | `0x02` | `0xfd` | `04 0e 00 06 09 01 02 fd 00 00 00 00 01 21` |
| `4000 Hz` | `0x01` | `0xfe` | `04 0e 00 06 09 01 01 fe 00 00 00 00 01 21` |
| `8000 Hz` | `0x40` | `0xbf` | `04 0e 00 06 09 01 40 bf 00 00 00 00 01 21` |

---

### 3.5 `0x08` — 18-Slot Button Keymap (`buildButtonsInner`, `59` bytes / `0x3b`)

| Offset | Length | Field |
| --- | --- | --- |
| `0..2` | 3 | `08 3b 01` |
| `3..56` | 54 (`18 × 3`) | 3-byte action triplet `[b0, b1, b2]` per slot `0..17` (`offset = 3 + slot * 3`) |
| `57..58` | 2 | `BE sum16(buf[3..57))` |

#### Hardware Slot Map (`MOUSE_BUTTON_SLOTS`)

| Slot Index | Role | Shown in Mouse Preview | Default `actionId` | Default Triplet |
| --- | --- | --- | --- | --- |
| `0` | `1 · Left Click` | Yes | `0x01` | `02 00 00` |
| `1` | `2 · Right Click` | Yes | `0x02` | `03 00 00` |
| `2` | `3 · Middle Click` | Yes | `0x03` | `04 00 00` |
| `3` | `6 · DPI Button` (top button) | Yes | `0x06` | `0d 00 00` |
| `4` | Hardware Mode Slot | Hidden (`showAll18`) | `0x18` | `28 00 00` |
| `5` | `4 · Side Forward` | Yes | `0x04` | `06 00 00` |
| `6` | `5 · Side Backward` | Yes | `0x05` | `05 00 00` |
| `7` | Spare Slot | Hidden | `0x00` | `01 00 00` |
| `8` | Hardware Aux Slot | Hidden | `0x34` | `3c 00 00` |
| `9..15` | Spare Slots | Hidden | `0x00` | `01 00 00` |
| `16` | Scroll Wheel Up | Hidden (`showAll18`) | `0x0b` | `09 00 00` |
| `17` | Scroll Wheel Down | Hidden (`showAll18`) | `0x0c` | `0a 00 00` |

#### Special Dynamic Triplets
- **Custom Shortcut (`actionId = 0x10`):** `[0x11, modifierMask & 0x0f, hidUsageId]`
  - Modifier bits: `bit0 = Ctrl`, `bit1 = Shift`, `bit2 = Alt`, `bit3 = Win`
- **Macro Play N Times / Key Stop (`actionId = 0x11`):** `[0x12, 0x00, macroSlotIndex]`
- **Macro Hold / Toggle (`actionId = 0x19`):** `[0x3a, 0x00, macroSlotIndex]`

Static presets (`Basic`, `DPI`, `Special`, `Media`, `Browser`, `Shortcut`) are enumerated in `BUTTON_ACTIONS` in [`src/protocol/constants.ts`](../src/protocol/constants.ts).

The host validates that at least one of the physical slots `0`, `1`, `2`, `3`, `5`, or `6` maps to Left Click and that every macro binding resolves to a defined macro before encoding the map.

---

### 3.6 `0x09` — Macro Upload (`buildMacroPackets`, `111` bytes / `0x6f` per packet)

The button map and uploads share a slot plan that starts at `0` in order of bound buttons. If encoded events exceed `98` bytes (`0x62`), they spill into continuation slots (`slotIdx + 1`) linked at the end of the event buffer via `[nextSlotIdx, 0xfe]`. The plan reserves these slots before allocating the next macro. The host completes the paced macro uploads before publishing the button map.

| Offset | Field | Notes |
| --- | --- | --- |
| `0..2` | Header | `09 6f <slotIdx>` |
| `3` | Loop Mode | `0..2` (populated on first packet only) |
| `4..6` | Reserved Marker | `ff ff ff` (populated on first packet only) |
| `7` | Loop Count | `1..255` (populated on first packet only) |
| `8` | Step Units | Logical event units (`stepUnits & 0xff`: `1` per short step, `2` per long-delay step) |
| `9..106` | Encoded Events (`<= 98` B) | Packed sequence of 2-byte or 4-byte events, followed immediately by `[nextSlot, 0xfe]` when another event requires a continuation |
| `107..108` | Reserved or continuation link | `00 00` unless the events occupy all 98 bytes and the continuation link starts here |
| `109..110` (`0x6d..0x6e`) | Inner Checksum | `BE sum16(inner[3..0x6d))` |

#### Event Step Encoding (`encodeMacroStepBytes`)
- `delay = max(2, round(delayMs))`
- Mouse event codes: Left `0xf1`, Right `0xf2`, Middle `0xf3`, Back `0xf4`, Forward `0xf5`; keyboard keys use USB HID Usage IDs (`0x04..0x52`).
- Direction bit: `up` sets bit 7 (`| 0x80`) on byte `0`; `down` leaves bit 7 clear.
- **Short Delay (`delay < 128 ms`):** 2 bytes → `[dirBit | (delay & 0x7f), code]` (`1` step unit).
- **Long Delay (`delay >= 128 ms`):** 4 bytes → `[dirBit | (modDelay & 0x7f), code, clamp(floor(delay / 100), 1, 255), 0x03]` (`2` step units), where `modDelay = max(2, delay % 100)` if `< 2` else `delay % 100`.
- **Hardware Inter-Packet Timing:** Wait `200 ms` between Chunk 0 and Chunk 1, and `300 ms` after Chunk 1 before sending the next macro slot.

---

## 4. Inbound Telemetry Reports (Mouse → Host, `parseInputReport`)

Reports arrive on Collection `0xFF00 / 0x0001` with Report ID `0x03` and leading signature byte `0x3C`:

- Stripped by WebHID: `event.reportId === 0x03`, `bytes = [0x3c, msgType, val1, val2, ...]` (`offset = 0`)
- Unstripped raw buffer: `event.reportId === 0x00`, `bytes = [0x03, 0x3c, msgType, val1, val2, ...]` (`offset = 1`)

| `msgType` | Meaning | Payload Decoding |
| --- | --- | --- |
| `0x10` | Active DPI Stage Changed | `stageIdx = val1 - 1` (`0..5` when `1 <= val1 <= 6`) |
| `0x20` | Polling Rate Changed | `val1` mapped via `CODE_TO_POLLING_RATE` |
| `0x40` | Battery / Charging Status | `val1 === 0x02` → 100% Full; `val1 === 0x03` → Charging; else `1 <= val2 <= 100` → `batteryPercent = val2` |
| `0x50` | Sleep / Wake Transition | `val1 === 0x00` → asleep (`isAsleep = true`), else awake |

The DPI report contains a stage index. The polling report contains a rate code. These notifications update browser status when received. After separately pairing the telemetry collection or clicking **Refresh Live Status**, the browser repeats the existing connection handshake. There is no verified guarantee that the handshake returns either notification. Full onboard profile readback requires a verified request and response.

## 5. Hardware evidence and open questions

| Evidence | Transport | Observation |
| --- | --- | --- |
| Windows enumeration | USB-C and 2.4 GHz | Both declare settings (`FF01/0002`) and telemetry (`FF00/0001`) collections. |
| Passive Windows HID capture | 2.4 GHz `FA65` | `FF00/0001` returned `03 3c 40 01 64`, decoded as 100% battery. The descriptor exposes a 5-byte input report and zero output or feature bytes on this collection. |
| Windows HID descriptor | 2.4 GHz `FA65` | `FF01/0002` reports 64-byte input and output sizes, with zero feature bytes. The meaning of that input interface remains unverified. |
| Physical browser observation | USB-C `FA7F` | Pairing and DPI-stage updates after a physical DPI-button press worked. The user saw no polling or battery reading in the browser. |

The app treats a resolved `sendReport` as a completed host write. It labels polling and DPI values from this path as sent. Firmware acceptance and persistence require a report or a physical check. USB-C polling and battery support still need wired captures. See the [verification roadmap](ROADMAP.md#next-milestones) for the remaining capture and persistence work.

### Vendor utility readback investigation

REA 6.10.1 and Ghidra 12.2 examined the installed 32-bit `Mouse.exe` (SHA-256 prefix `33ac65c18a32`) and both bundled `hiddriver_4k` libraries. The receiver notification handler at `0x4141D0` indexes the vendor utility’s in-memory profile table on a `0x3C / 0x10` notification. It does not decode a numerical DPI from the report. The same handler updates the selected polling preset on a `0x3C / 0x20` notification. The utility has separate local profile-file load and save paths.

The libraries export ordinary USB read/write and feature-report helpers. The `GetFeature` name references examined in `Mouse.exe` resolve the entry points during initialization. They do not establish a feature-report request for saved settings. The captured receiver descriptors expose zero feature-report bytes on both configurator collections. The traced outgoing settings path sends the known handshake and settings writes. A short passive Frida observation of the already-running utility confirmed both libraries were loaded but observed no calls to the three inspected report helpers during that idle window.

The investigation found no verified onboard profile read command. A physical cold-start check on the 2.4 GHz receiver (`FA65`) confirmed this behavior: switching the mouse from 1600 DPI to 800 DPI while `Mouse.exe` was closed and then reopening `Mouse.exe` left the vendor utility displaying its old locally saved 1600 DPI stage. Keep session stage reports, prior browser writes, locally remembered last-saved state, and confirmed onboard values distinct.
