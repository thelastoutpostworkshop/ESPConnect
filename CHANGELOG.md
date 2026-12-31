# Changelog

## 1.2.0 (Unreleased)
### Interface and diagnostics
- Navigate from the partition map to the selected volume, NVS data or application. Smaller windows now use a collapsible sidebar. Connection status distinguishes native USB, UART and retained inspector sessions.
- Flash Tools can compare partition images, download partition archives with a CSV and CRC32 checksums, and show affected areas before confirming a write or erase.
- ESPStub file managers show pending edits, per-file undo and the last read time. Device Info offers a read-only startup check for supported ESP32 boards.
- Serial Monitor adds selectable line endings, optional local recording and a jump to the latest output. Session Log can export a diagnostic summary without raw logs or serial data.

### Development tooling
- On `espstub-s3`, `npm run dev` now starts the [ESPStub trial](CONTRIBUTING.md#espstub-trial) on port 5183. `npm run dev:espstub` remains an alias. Use `npm run dev:legacy` for the previous backend. Production builds are unchanged.
- The trial detects classic ESP32 over UART and ESP32-S3, H2 and C6 over UART or native USB Serial/JTAG. It supports Device Info, Partitions, Apps, OTA, NVS Inspector, LittleFS Tools, FATFS Tools, SPIFFS Tools, Flash Tools and Serial Monitor.
- Added ESP8266 and ESP8285 detection over UART for Device Info, raw reads, verified backups, MD5 and Serial Monitor. This family has read-only flash access in the trial and skips ESP-IDF partition discovery.
- **Session Log** reports connection settings, ROM synchronization attempts and the last command on failure. A framing or break error during UART synchronization can now recover with a fresh Web Serial reader. Assisted classic ESP32 connections reuse the inspector between reads at the same speed.
- **Serial Monitor** uses the selected port directly in the trial. Start resets the board and Stop leaves the application running. UART monitoring defaults to 115200 baud and keeps a separate rate from Flash Tools. Busy ports and interrupted sessions now offer a retry or reconnect.
- **Register Access** reads listed ESP32 registers in ROM download mode. **Test Write** can temporarily change allowed bits in `GPIO_DATE_REG` on S3, H2 and C6 or disabled, unrouted output latches in `GPIO_OUT_REG` on S3. It verifies and displays the original, test and restored values. Classic ESP32 registers are read-only. Corrected the GPIO0 routing and UART0 raw interrupt presets.
- **Flash Firmware** now programs binary images at the selected offset. The ESPStub trial also supports partition, region and full erases. Choosing a full-size backup switches the action to **Restore Entire Flash**.
- The writer verifies every changed sector, then reloads the partition table and clears cached results. **Stop** finishes the active sector. The board may need a restore after an interruption.
- Flash Tools shows the active UART rate during downloads, MD5 checks, programming, erasing and restoration. On native USB the trial shows USB Serial/JTAG.
- Flash Tools in the trial downloads selected partitions, all partitions in one session, the used range or a custom region. **Download Entire Flash** compares two full reads before saving. **Compute MD5** runs on the device. Both operations support cancellation. Selected 32 MiB ESP32-S3 flash parts now support reads above 16 MiB. Programming requires a separately qualified flash ID.
- The trial defaults to a preferred UART rate of 921600 baud with bridge-specific limits. Change the rate before connecting or between reads without losing cached files. On native USB you can now change your preferred UART rate while connected. Device Info and download progress show USB Serial/JTAG.
- The trial detects filesystem formats during Connect. Partitions shows the detected format alongside the declared subtype. Each filesystem tool lists only matching volumes.
- NVS Inspector and the filesystem tabs automatically load the selected partition. The progress dialog shows the transport and byte counts. The trial decodes files locally in TypeScript. You can preview and download files without another board reset.
- **Check if erased** scans an entire candidate partition on request. **Create filesystem** prepares an empty image for a verified erased partition. On supported ESP32 targets you can edit files locally, back up once per partition per connection and confirm changes to write and verify the affected sectors.
- SPIFFS Tools groups files into virtual folders and reports block size and count, page size and pages in use.
- FATFS Tools in the trial can browse, preview and download files from FAT12 and FAT16 volumes. It reports wear levelling, sector and cluster sizes, data capacity and usage.
- LittleFS Tools in the trial now shows the detected format, partition label, block size and count, filename limit, capacity and storage usage.

## 1.1.26
### Improvement
- Selecting [Maker Tools](https://thelastoutpostworkshop.github.io/makertools/) under Resources now opens the website in a new tab or window, keeping your current ESPConnect view active.

### Internal runtime
- Updated Electron to 45.8.2, Vue to 3.5.48, vue-i18n to 11.5.2, and Vuetify to 4.4.1.

### Development tooling
- Updated Electron Forge to 8.1.2, Vite to 8.4.4, @vitejs/plugin-vue to 6.1.2, and Sass to 1.109.0.
- Updated Vitest to 5.1.2, Playwright to 1.66.1, vue-tsc to 3.4.3, and @types/node to 26.6.12.

## 1.1.25
This desktop release includes the ESPImageServer Maker Tool and device connection fixes documented in the [1.1.24 changelog](https://github.com/thelastoutpostworkshop/ESPConnect/blob/v1.1.24/CHANGELOG.md#1124).

### Improvement
- Added ESPImageServer to Maker Tools with a preview, a link to its repository, and a video tutorial.

### Fixed
- Extended ESP synchronization errors now show manual boot-mode guidance during connection and return to maintenance mode ([issue #178](https://github.com/thelastoutpostworkshop/ESPConnect/issues/178)).
- Verify device communication before reporting "Connected" or "Ready to flash", preventing false success after communication or recovery failures while allowing responsive boards with blank flash or partition-read errors to connect ([issue #178](https://github.com/thelastoutpostworkshop/ESPConnect/issues/178)).
- Restored Linux RPM packaging by building the Linux release artifacts on Ubuntu 24.04.

### Internal runtime
- Updated Electron to 43.8.12, Vue to 3.5.46, vue-i18n to 11.4.23, and Vuetify to 4.3.4.
- Declared the browser `buffer` dependency used by partition CSV exports.

### Development tooling
- Upgraded Electron Forge to 8.0.1 and switched to its official fuses plugin. Building ESPConnect now requires Node.js 22.17.0 or newer.
- Updated Vite to 8.3.8, Vitest to 5.1.1, and Playwright to 1.65.1.

### Documentation
- Updated the troubleshooting guide to recommend selecting 115200 baud before connecting when connections or flash reads time out, with manual BOOT/RESET steps if needed.

## 1.1.23
### Fixed
- Corrected crystal-frequency detection at higher connection baud rates for ESP32, ESP8266, ESP32-C2, and ESP32-C5 by using the active baud rate ([issue #179](https://github.com/thelastoutpostworkshop/ESPConnect/issues/179)).

## 1.1.22
### Improvement
- Added Vietnamese translations. Thanks to ngantrandev for the contribution ([PR #176](https://github.com/thelastoutpostworkshop/ESPConnect/pull/176)).

### Fixed
- Backported ESP32-P4 revision 3.2 flash power initialization and updated flasher stub, with one UnixTight reset retry on stub failure for external USB-serial connections ([issue #175](https://github.com/thelastoutpostworkshop/ESPConnect/issues/175)).
- Added ESP32-S31 compatibility support to tasmota-webserial-esptool v7.3.10, including the S31 stub and corrected flash-register addresses ([issue #172](https://github.com/thelastoutpostworkshop/ESPConnect/issues/172)).
- Session log now identifies the active ESP32-S31 and ESP32-P4 revision 3.2 compatibility patches.

## 1.1.21
### Improvement
- Added Spanish translations. Thanks to Cayetano97 for the contribution ([PR #171](https://github.com/thelastoutpostworkshop/ESPConnect/pull/171)).

## 1.1.20
### Improvement
- Added a PayPal donation link to Resources.

## 1.1.19
### Improvement
- Added ESP Pinout Explorer to Maker Tools, with a local preview image plus links to the explorer, its tutorial, and its source repository.

## 1.1.18
### Improvement
- Device Information now shows ESP32-P4 silicon capabilities, correctly identifies its package and revision fields, and lets users expand long capability lists ([issue #167](https://github.com/thelastoutpostworkshop/ESPConnect/issues/167)).

### Internal runtime
- Bump Electron from 42.7.1 to 43.2.0.

## 1.1.17
### Fixed
- Device Information documentation links now use official Chinese Espressif docs when the UI language is Chinese, with English fallback when localized docs are unavailable ([issue #166](https://github.com/thelastoutpostworkshop/ESPConnect/issues/166)).

## 1.1.16
### Fixed
- Maker Tools now follows the selected light theme instead of keeping dark cards in light mode.

## 1.1.15
### Improvement
- Added a Maker Tools page under Resources with links, tutorials, and thumbnails for companion maker utilities.

### Internal runtime
- Bump tasmota-webserial-esptool from 7.3.7 to 7.3.10.
- Bump Electron from 42.2.0 to 42.5.0.
- Bump Vue from 3.5.34 to 3.5.38, vue-i18n from 11.4.4 to 11.4.6, and Vuetify from 4.0.7 to 4.1.2.

### Development tooling
- Bump Vite from 8.0.14 to 8.1.0, Vitest from 4.1.7 to 4.1.9, Playwright from 1.60.0 to 1.61.1, vue-tsc from 3.3.2 to 3.3.5, and Sass from 1.100.0 to 1.101.0.
- Updated esptool contract test transcripts for the ESP32-S3 handshake sequence used by tasmota-webserial-esptool 7.3.10.

## 1.1.14
### Improvement
- Added Czech translations. Thanks to macikm for the contribution ([PR #161](https://github.com/thelastoutpostworkshop/ESPConnect/pull/161)).

### Fixed
- Kept Czech session log diagnostic entries in English to match the app localization rules.

## 1.1.13
### Fixed
- Electron serial port selection now uses a bounded, scrollable in-app picker so systems with many ports remain easy to use ([issue #160](https://github.com/thelastoutpostworkshop/ESPConnect/issues/160)).

## 1.1.12
### Improvement
- NVS Inspector now shows used NVS entry storage in bytes compared with the selected NVS partition size ([issue #157](https://github.com/thelastoutpostworkshop/ESPConnect/issues/157)).
- Added a scalable SVG favicon while keeping the existing ICO fallback ([PR #158](https://github.com/thelastoutpostworkshop/ESPConnect/pull/158)).

### Fixed
- Partition table read failures now show a clear UI error instead of appearing as an empty partition/app list ([issue #159](https://github.com/thelastoutpostworkshop/ESPConnect/issues/159)).

## 1.1.10
- Added German translations. Thanks to flxcraft for the contribution ([PR #141](https://github.com/thelastoutpostworkshop/ESPConnect/pull/141)).

## 1.1.9
### Improvement
- Partitions tools now auto-detect non-standard partition table offsets (for example custom bootloaders/secure-boot layouts) while keeping the UI simple. Thanks to grene78 for the contribution ([PR #137](https://github.com/thelastoutpostworkshop/ESPConnect/pull/137)).
- Added Turkish translations. Thanks to HamzaYslmn for the contribution ([PR #138](https://github.com/thelastoutpostworkshop/ESPConnect/pull/138)).

## 1.1.8
### Improvement
- Fixed LittleFS not detected ([issue #132](https://github.com/thelastoutpostworkshop/ESPConnect/issues/132)).
- Implemented an Electron-only serial-port chooser ([issue #128](https://github.com/thelastoutpostworkshop/ESPConnect/issues/128)).
- Session log now records chip pkgVersion/chipRevision/chip ID values.

### Documentation
- Clarified i18n rules: session log entries must remain English-only.

### Internal runtime
- Bump tasmota-webserial-esptool 7.3.4 to 7.3.7

## 1.1.7
### Fixed
- Serial Monitor now appends a newline to every command sent.

### Internal runtime
- Bump electron from 39.2.7 to 40.0.0
- Bump vue from from 3.5.11 to 3.5.27
- Bump vuetify from 3.11.6 to 3.11.7

## 1.1.6
### Improvement
- Serial Monitor now lets you send text input, including Ctrl+C, suggest by ator1811 ([issue #90](https://github.com/thelastoutpostworkshop/ESPConnect/issues/90)).
- Flash tools can erase a selected partition or a custom flash region without wiping the entire chip ([issue #109](https://github.com/thelastoutpostworkshop/ESPConnect/issues/109)).

### Fixed
- Flash tools now refresh the partition table after full erase or firmware flashes so the partitions view stays accurate ([issue #104](https://github.com/thelastoutpostworkshop/ESPConnect/issues/104)).
- Partitions empty state now distinguishes between disconnected devices and connected ESP32s with no partition table ([issue #104](https://github.com/thelastoutpostworkshop/ESPConnect/issues/104)).
- OTA Apps tab now reads both OTADATA sectors so the active slot indicator updates correctly after OTA swaps ([issue #108](https://github.com/thelastoutpostworkshop/ESPConnect/issues/108)).

### Internal runtime
- Bump tasmota-webserial-esptool 7.3.3 to 7.3.4
- Bump @types/node from 25.0.5 to 25.0.6 

### Development tooling
- Bump vite from 7.3.0 to 7.3.1

## 1.1.5
### Improvement
- Serial Monitor now renders ANSI color/style escape sequences in the output.
- Serial Monitor adds a copy-to-clipboard action.
- Show a progress dialog while erasing the entire flash.
- Filesystem tools now probe partition contents to detect LittleFS/FAT/SPIFFS before mounting ([issue #102](https://github.com/thelastoutpostworkshop/ESPConnect/issues/102)).
- Filesystem tools now treat `.py` files as text for previews.

### Internal
- Removed the decorateLoader shim since it's no longer needed with tasmota-webserial-esptool
- Added Playwright E2E scaffolding with a mocked WebSerial/esptool client
- Added Vitest for tasmota-webserial-esptool
- Added filesystem probe tests, including MicroPython LittleFS fixture coverage
- Bump tasmota-webserial-esptool 7.2.3 to 7.3.3
- Bump vue-i18n 11.2.7 to 11.2.8
- Bump vuetify 3.1.15 to 3.1.16
- Bump @types/node from 22.19.3 to 25.0.3
- Bump sass from 1.97.1 to 1.97.2
- Bump vue-tsc from 3.2.1 to 3.2.2

## 1.1.4
### Improvement
- Fat filesystem now supports folders
- Automatically detect the browser language: On the first visit, it automatically matches the supported language (en, fr, zh) based on the browser settings by MeatSuger
 ([PR #96](https://github.com/thelastoutpostworkshop/ESPConnect/pull/96)).
- Serial monitor start button now shows a loading indicator while the monitor is being initialized
- Delay removed for the connection dialog
- Connect dialog now displays localized status updates while the bootloader workflow runs
### Fixed 
- Fixed error in the Serial Monitor component when clearing the filter output
### Internal
- Added Vitest to fatfs fixture
- Added Vitest to littlefs fixture
- Added Vitest to spiffs fixture
### New Contributors
- [MeatSuger](https://github.com/MeatSuger) made their first contribution in ([PR #96](https://github.com/thelastoutpostworkshop/ESPConnect/pull/96))
## 1.1.3
### Improvement
- Session log now shows the version of tasmota-webserial-esptool package along with a timestamp
- Failed detection of flashid is now non-fatal

### Fixed 
- FATFS is now using 4096 bytes for logical sectors ([issue #92](https://github.com/thelastoutpostworkshop/ESPConnect/issues/92)).
- Replaced the custom TypeScript SPIFFS image handling with a WebAssembly-based implementation for full ESP32 SPIFFS compatibility and reliability.
  ([issue #77](https://github.com/thelastoutpostworkshop/ESPConnect/issues/77)).

### Internal
- Serial Monitor start now use native tasmota-webserial-esptool hardreset(false) to enter user firmware
- Extracted deterministic helpers and added unit tests
- Bumps tasmota-webserial-esptool from 7.2.2 to 7.2.3
- Bumps vuetify from 3.11.4 to 3.11.5
- Bumps vue-i18n from 9.14.5 to 11.2.7. 

## 1.1.2
### Improvement
- Internationalization: Migrated UI translations to the standard Vue I18n + Vuetify integration.
This replaces the previous DOM-based translation shim with a fully reactive, maintainable solution.
- Added French (fr) support by Patriboom
 ([PR #85](https://github.com/thelastoutpostworkshop/ESPConnect/pull/85)).
- Added reconnect after flashing operations so the ROM has time to finalize
- In partitions tools, opening the ESP32Paritionbuilder application url, now passes the partition information
- Partitions tab now reports total flash consumed (excludes bootloader and partition table)
- File systems restore now show the filename in the confirmation dialog
- Append app version + timestamp to every log entry  

### Internal
- Remove unused legacy code that was needed for esptool-js
- CI now zips the built dist/ directory, uploads it, and includes it in release downloads so the static web bundle can be grab directly
- npm run build now do a typecheck

### New Contributors
- [Patriboom](https://github.com/Patriboom) made their first contribution in ([PR #85](https://github.com/thelastoutpostworkshop/ESPConnect/pull/85))

## 1.1.1

### Fixed
- LittleFS uploads now use `client.getUsage()`
- Serial Monitor: stopping the monitor now returns to maintenance mode (ROM bootloader + stub); use Disconnect to fully close the port.
- Fix when lowering the baudrate automatically in the serial monitor for Native USB (0x1001) 

### Internal
- Refactor components to TypeScript
- Enable `strict` TypeScript settings and add `vue-tsc` typecheck script
- Fix strict-mode issues across App.vue, filesystem/flash tabs, and composables
- Add missing i18n module declaration for TS resolution
- Move SPIFFS utilities from `src/utils` to `src/lib`
- Build: upgrade `@electron/fuses` to v2.0.0 (requires Node.js >= 22.12.0) and update Forge fuses integration for ESM compatibility
- CI/Docker: bump Node to 22.12.0+ for builds


## 1.1.0
- New Feature : NVS Inspector
- Filesystem backups now reuse the last partition read (avoids re-downloading the same flash region twice) ([issue #51](https://github.com/thelastoutpostworkshop/ESPConnect/issues/51)).
- Added Chinese i18n support by iKalyes ([PR #67](https://github.com/thelastoutpostworkshop/ESPConnect/pull/67)).
- Moved WASM modules from public/ to src/ to ensure proper Vite module handling and eliminate dev/build import errors.
- Renamed "Download used flash" to "Download flash backup" in Flash Tools.
- Added a responsible disclosure policy (SECURITY.md). 
- Added a contributing file (CONTRIBUTING.md).

## 1.0.11
- Added standalone electron app in release assets by Jason2866 ([PR #56](https://github.com/thelastoutpostworkshop/ESPConnect/pull/56)).
- Fixed filesystem image flashing to pass an `ArrayBuffer` into `flashData` (avoids `ArrayBufferLike` / `SharedArrayBuffer` TypeScript warnings).
- Use tasmota-webserial-esptool v7.2.2
- Refactor to be better aligned with tasmota-webserial-esptool
- Fixed LittleFS update to support disk version by Jason2866 ([PR #61](https://github.com/thelastoutpostworkshop/ESPConnect/pull/61)).

## 1.0.9
- Fixed issues on flash size determination ([issue #8](https://github.com/thelastoutpostworkshop/ESPConnect/issues/8)).
- Removed duplicate detectFlashSize().
- Add ESP32-S0WD-OEM and ESP32-D0WD-OEM to chip descriptions by Jason2866 ([PR #55](https://github.com/thelastoutpostworkshop/ESPConnect/pull/55)).
- Clear message in partitions that ESP8266 is not supported
- Updated the LittleFS component so audio files show proper icon

## 1.0.8
- Connection Tips asking to put the ESP32 into bootloader mode relies on WebSerial_ESPTool error message : "Couldn't sync to ESP. Try resetting."
- Added Espressif documentation links (HW reference, datasheet, TRM, errata, design guides) to Device Info, with clickable URLs.
- Automatically lower baud to 460,800 when a CH340 USB bridge is detected and notify the user ([issue #47](https://github.com/thelastoutpostworkshop/ESPConnect/issues/47)).
- Fixed the restauration of baud rate after stopping the serial monitor
- Added a pause/resume control to the Serial Monitor to temporarily freeze log output.
- Added more usb bridge information detection
- Added more info from sevetal MCUs (ESP8266, ESP32, ESP32-P4, ESP32-H2, ESP32-C61, ESP32-C5, ESP32-C2 and ESP32-C6)

## 1.0.7
- Switched flashing to use [WebSerial_ESPTool](https://github.com/Jason2866/WebSerial_ESPTool/tree/development) by Jason2866
- Added higher baud rate selection, proposed in ([issue #46](https://github.com/thelastoutpostworkshop/ESPConnect/issues/46)).

## 1.0.6
- Replaced esptool.js for [WebSerial_ESPTool](https://github.com/Jason2866/WebSerial_ESPTool/tree/development) by Jason2866
- LittleFS now supports folder and navigation, proposed in ([issue #31](https://github.com/thelastoutpostworkshop/ESPConnect/issues/31)).
- Fixed Peripherals section under Device Info has overlapping text ([issue #32](https://github.com/thelastoutpostworkshop/ESPConnect/issues/32)).

## 1.0.5
- Added PWM/LEDC capabilities to Device Info with tooltip context; values are based on chip family lookups. Proposed in ([issue #16](https://github.com/thelastoutpostworkshop/ESPConnect/issues/16)).
- Flush serial input before handshake and partition reads to avoid stale data when swapping boards.
- Added a Dockerfile proposed in ([issue #30](https://github.com/thelastoutpostworkshop/ESPConnect/issues/30)).
- Partition map now falls back to parsing the flash size label to show unused space when byte size isn’t available.

## 1.0.4
- Serial monitor now supports filtering output live via a search box ([issue #12](https://github.com/thelastoutpostworkshop/ESPConnect/issues/12)).
- Partition map keeps very small partitions visible with normalized minimum widths ([issue #20](https://github.com/thelastoutpostworkshop/ESPConnect/issues/20)).
- Device info fact cards now use a packed grid layout to remove excessive gaps.

## 1.0.3
- Added a port-busy warning dialog when the serial device is in use, instead of showing bootloader tips.
- Skipping partition table read for ESP8266 (not supported).
- Improved flash size detection and messaging: when detection fails, the UI now shows "Flash size not detected" instead of "Unknown".
- esptool-js is now embedded directly in the ESPConnect codebase, providing tighter integration, better control over the bootloader workflow, and easier maintenance.

## 1.0.2
- Fix LittleFS not detected ([issue #10](https://github.com/thelastoutpostworkshop/ESPConnect/issues/10)). Many thanks to Jason2866 for the PR.
- Add delayed connection progress dialog (shows after 1s during connect) to improve user feedback.

## 1.0.1
- Fix octal flash size detection (map 0x30-0x3F RDID capacity codes when OCTAL feature present).
