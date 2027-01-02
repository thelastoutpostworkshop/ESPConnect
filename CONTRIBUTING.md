# Contributing to ESPConnect

Thank you for your interest in contributing to ESPConnect!

## Quick rules
- Please open a Pull Request against `main` (direct pushes to `main` are disabled).
- Keep PRs focused (one feature/fix per PR if possible).
- Make sure typecheck, unit tests, and E2E tests pass.

## Development
Use Node.js **22.22.2 or newer on 22.x**, **24.15.0 or newer on 24.x**, or **26 and up** for the Electron build tools.
```bash
git clone -b codex/espstub-lab https://github.com/thelastoutpostworkshop/ESPStub.git
cd ESPStub
npm ci
cd ..
git clone -b espstub-s3 https://github.com/thelastoutpostworkshop/ESPConnect.git
cd ESPConnect
npm ci
npm run dev
```

Both `npm run typecheck` and `npm run typecheck:espstub` run TypeScript 7 on the TypeScript sources and `vue-tsc` on the Vue project. The `typescript-native` alias selects the native compiler explicitly because both compilers provide a `tsc` executable. Vue tooling still needs the TypeScript 6 JavaScript API, supplied by `@typescript/typescript6`.

For Windows builds, npm runs the approved `electron-winstaller` script to select its bundled 7-Zip files. Review this script again when upgrading that package. The `glob` and `node-gyp` overrides apply only to ASAR 4 and Electron Rebuild 4. The newer node-gyp supports the tar 8 streaming API. Recheck these overrides when upgrading Electron Forge.

### ESPStub trial

On the `espstub-s3` branch, `npm run dev` starts the [ESPStub trial](http://127.0.0.1:5183/). It imports client sources and generated firmware from a sibling [ESPStub](https://github.com/thelastoutpostworkshop/ESPStub) checkout named `../ESPStub` on `codex/espstub-lab`. The previous `npm run dev:espstub` command remains an alias.

Run `npm ci` once in each checkout. In the ESPConnect trial worktree, install Chromium for Playwright if needed and run the following checks. The browser tests simulate Web Serial on port 4183. The last command starts the interactive trial on port 5183.

```sh
npx playwright install chromium
npm run typecheck:espstub
npm run test:espstub:unit
npm run test:espstub
npm run dev
```

#### Working offline

Choose **Open image** or drop files on the welcome screen. Files stay in the browser. The limit is 64 MiB of input and 64 MiB after unpacking, with up to 128 entries. No board is needed for local work.

**Image overview** summarizes the original file and links to available tools. For backups, the expected slot and its integrity describe a predicted application. Check **Image health** for every slot and the bootloader. The space after the application may contain padding or other data.

- **Flash backups and merged images** open in **Partitions**. The inspector uses the first structurally valid ESP-IDF table at a standard discovery offset. It checks for overlaps, out-of-range partitions and a mismatched table checksum. When a partition extends beyond the file, the map distinguishes complete, partial and missing regions. Only complete partitions can be downloaded as volumes. A partial backup cannot be edited.
- **Image health** checks the bootloader and application slots, chip targets and the two OTA records. The expected application follows the highest usable sequence or the default slot when applicable. This is a prediction. A bootloader may fall back or enforce security settings that the file cannot reveal.
- **ESP32 applications and bootloaders** open in **Image details**. The inspector shows target, revision range, flash configuration, segment offsets, entry address and any descriptor. A firmware name inferred from embedded text is a hint. Checks cover padding, XOR and an optional appended SHA-256. Trailing bytes are separate. Checksums alone cannot establish authenticity. ESP8266 v1 and v2 use their own headers and checksum rules, including the v2 outer CRC.
- **Partition tables** in BIN or CSV, standalone NVS and OTA data open directly. OTA records alone cannot identify a slot without a layout. An erased 8 KiB file needs a recognized OTA filename.
- **Standalone filesystems** open directly in the file browser. Supported volumes include SPIFFS, LittleFS 2.0/2.1 and FAT12/16, including supported wear-levelled FAT images. Volumes must be multiples of 4 KiB and at most 16 MiB. **Export modified .bin** saves one staged volume.
- **Hex viewer** shows original bytes, printable strings and 4 KiB block usage. Click a partition or segment offset, search for text or hex and extract a byte range. After a failed open, the viewer can display the original file without interpreting it as firmware.

**Segments** in **Image details** uses the target chip and the full load range for each segment. Colors and totals describe payload bytes in the file. Actual RAM use depends on the firmware and boot configuration. Shared windows have generic names when the address alone cannot distinguish instructions from data. The loading column describes a typical cold boot. Address warnings cover known ranges, overflow, overlaps and selected shared RAM aliases. They are separate from the checksum result. Focus or hover over the map for details, activate a segment to open its original bytes in **Hex viewer**, or download a row to save its payload without the header.

**Contents → Scan contents** searches the original image locally, including unaligned data inside a segment. You can also start a scan after an unsuccessful open. Cancel at any time. The scan checks up to 128 volume candidates and 128 resources. Encrypted, incomplete or compressed data and unusually large objects may be missed.

- Open a verified LittleFS, SPIFFS or FAT12/16 volume to browse, preview and download individual files. This includes supported wear-levelled FAT images. FAT32 has detection only. NVS results cover recognized runs of initialized pages and show namespaces, keys and types. Keep raw downloads private because they can contain secret values.
- Resources include HTML, CSS, JavaScript, SVG, JSON, PNG, JPEG, GIF, gzip, ZIP and PEM certificates. Active web content displays as plain text and downloads with an extra `.txt` extension. ZIP previews list entries. A gzip preview shows decompressed content and its download preserves the original compressed bytes.
- **Verified** means the detected format passed structural checks. It gives no assurance of authenticity or safety. **Probable** indicates that boundaries or contents remain uncertain. You can inspect bounded resources at this level. **Possible** indicates a signature alone and offers no extraction. Only verified volumes can be opened or downloaded from these results.

**Scan for recoverable data** is available when opening a raw image fails, for a partial backup or for firmware with trailing bytes. It checks 4 KiB boundaries for programs, tables, contiguous NVS pages and supported volumes. Results are local. Only regions that pass validation can be exported. The search checks up to 128 candidates with a bounded validation budget and can miss incomplete or unaligned data.

**Compare images** accepts two complete backups, two executables, two layouts, two NVS images or two filesystems. It compares metadata and contents where available, keeping NVS values hidden. **More tools** on a connected board also compares its cached layout with a backup. Only **Read matching partitions** starts a new board read, up to 16 MiB total from complete matching unencrypted partitions.

Use the change map in **Compare images** to explore local file pairs. Navigate differing bytes in the two hex views or open a modified UTF-8 text file to compare its lines. Text previews accept up to 128 KiB and 2,048 lines and stay out of exported reports. NVS and encrypted ranges are masked in the paired hex view. Sector usage counts non-erased sectors, which can include filesystem metadata.

**Rebuild full image** creates a separate copy of an open backup. Edit files or choose an application slot or filesystem and load a replacement. Applications must have a verified descriptor, matching target and fit both the slot and image capacity. The remainder of that slot is filled with 0xFF. OTA selection stays unchanged. Filesystems must match the size, format and detected geometry. Select the drafts to include and choose **Verify and export copy**. ESPConnect reopens the copy, reads each selected volume and checks that every other byte matches. Switching partitions preserves offline drafts. Closing the image clears them. Exporting a copy leaves the drafts available until you discard them.

**Transfer files** starts from the destination backup or filesystem. Open a source image, choose volumes and select files to add or replace. Review space and conflicts, then export the verified copy. Save or discard pending drafts first. The two originals stay unchanged.

**Build flash image** accepts individual ESP32 binaries. Open multiple files, a ZIP, or a set with `flasher_args.json` to start with a component list. Gzip is expanded locally. Supply missing files and review all suggested offsets, target and flash capacity. Export fills gaps with `0xFF`. Layout checks cannot establish bootability.

**Check against board** requests a port for a read-only inspection that may reset the device. For compatible application images **Review in Flash Tools** requests the same board again and repeats compatibility checks before selecting the file and offset. Writing still requires a separate confirmation. Read-only mode disables this handoff.

**Find installed firmware** is a separate read-only check. It reads application headers and OTA selection, then compares exactly the candidate length in each eligible slot. Later slot bytes are excluded. Matching version text alone cannot prove that two builds match. An OTA selection does not prove which application ran.

**Export image data** summarizes original bytes in text or JSON and includes SHA-256 when available. Reports omit filenames, partition labels, free-form descriptor text and NVS values. The partition CSV includes labels. The ZIP contains complete partitions and a manifest, excluding the bootloader, table and gaps. Standalone app exports stop after the checksum or appended digest, before later signatures or padding. Keep all raw binary exports private.

For a complete backup, **Export image data → Prepare a copy for sharing** offers a separate file with selected data partitions filled with 0xFF. Review the retained regions. Even a verified copy may still contain private data and may need initialization or fail to boot. Use a report when binary data is unnecessary.

#### Connection controls and diagnostics

Choose the UART baud rate in the toolbar. **Connect** tries automatic reset first. ESPConnect offers BOOT/RESET instructions only if the initial UART synchronization attempts fail. Native USB uses its own reset sequence.

Use the toolbar padlock to toggle **Read-only mode**. The setting applies to the current window until turned off or reloaded. It blocks programming, erase, filesystem saves and initialization, register tests and serial commands. It still permits local edits and downloads. Reads and monitor startup may reset the board.

**Read speed** reads and discards 128 KiB from offset zero. The time includes connection, transfer and verification. Compare results using the same board, link and port state. The last five measurements remain visible during the connection. **Startup check** and failed connections offer recovery steps when a problem is detected. Choose **Retry connection** to start a new automatic connection attempt.

Unplugging an idle board returns ESPConnect to **Disconnected** without a warning. This also applies while the Serial Monitor is just listening. Save or export filesystem edits before unplugging to avoid losing them. If the connection drops during a connection attempt or device operation, ESPConnect offers recovery steps.

#### Connecting a board

Open [the local trial](http://127.0.0.1:5183/) in a Web Serial browser and choose **Connect**. Close other serial monitors first. Choose the port connected to the target. Connect drives the reset lines and sends ROM commands. All six targets accept UART bridges, including CH340/341/343, CH910x, CP210x, FTDI, [ESP USB Bridge](https://github.com/espressif/esp-usb-bridge#serial-bridge) (`303a:1002`) and adapters with unfamiliar or missing USB IDs. ESP32-S3, ESP32-H2, ESP32-C3 and ESP32-C6 also support native USB Serial/JTAG (`303a:1001`). Other Espressif USB modes and identified Bluetooth ports are excluded. C6 has been tested on hardware over native USB and in simulation over CH343 UART. Use one port at a time on dual-port boards. Both can reset the same MCU. The ROM response selects the inspector automatically, even when two boards use identical USB identifiers. For classic ESP32 the adapter verifies the ROM signature and eFuse security settings before upload. Unsupported chips stop before upload.

**ESP8266 and ESP8285** use UART. Connect checks the two-byte ROM response and the ESP8266 signature before uploading the LX106 inspector. Device Info shows the model, crystal frequency, MAC, flash ID and capacity. Use Flash Tools to download a raw range, compare two full reads for a backup or compute MD5 by offset. Serial Monitor also works with the installed firmware. This trial skips ESP-IDF partition discovery, Apps, OTA, NVS, filesystem tools and ESP32 security fields. It disables programming, erasing, restoration and register access for this family. ESP8266EX has passed a physical browser connection test. ESP8285 identification has simulated coverage.

The simulated browser suite covers each catalogued UART interface and checks identification, baud negotiation and application reads. On a physical S3, the Node adapter repeated the test with the CH343 USB IDs and in-place rate change hidden. All four speeds returned matching identity and partition checksums. Other bridges can differ in reset wiring and reliable speeds. Try 115200 if the faster transfer fails.

If automatic UART entry fails, leave the port open. When prompted, hold **BOOT** if present, tap **RESET** (EN), release **BOOT**, then select **Continue**. On a D1 R32 with only a RESET button, tap RESET and select **Continue**. The trial retries synchronization once on the same port. After assisted entry on **classic ESP32**, leave the cable connected. The trial keeps the UART open and the application paused. At the same baud rate, Apps, OTA, NVS, filesystem reads, backups and checksums reuse the running inspector without another button press or upload.

Register Access, a baud change and programming can switch through the ROM downloader using the classic stub’s software reset. The trial checks the ROM and device identity again before continuing. If the ROM stays silent, assisted entry may be needed again. The writer is separate and is never left running between operations. The trial never repeats a failed flash change automatically.

**Disconnect** releases the port and requests an application reset. Starting **Serial Monitor** releases the inspector and lets the monitor reset the board. If the application does not start, tap RESET with BOOT released. After monitoring, a cancelled operation or a connection failure, the next inspection may require a new BOOT sequence.

On a classic ESP32 with automatic EN reset, a temporary GPIO0-to-GND jumper keeps the board in download mode across repeated connections. Remove the jumper and press **EN/RESET** to run the installed firmware. After a successful inspection at 115200 baud, the Session Log can report a confirmed download-mode banner without sending extra commands. A silent log does not verify application startup.

Cancel or a two-minute timeout releases the port. Serial Monitor and native USB connections skip this prompt. After assisted entry, each fresh UART operation tries automatic entry before offering assistance again. Failures after synchronization never trigger this prompt or repeat a write.

A single USB cable can expose both H2 ports. During a UART inspection or programming operation, the native USB port may disappear briefly. Wait for the operation to finish, then choose **Disconnect** and connect to **USB Serial/JTAG**. After a raw UART reset from Serial Monitor, the USB port may still be listed but unavailable. Connect through **USB Single Serial** once, disconnect and retry **USB Serial/JTAG**. The application keeps running when you stop the monitor.

If a C3, C6 or H2 stays in download mode after a native USB inspection, the Session Log can identify the ROM startup message and suggest a manual reset. Release **BOOT** (GPIO9) and press **EN/RESET**. This check only listens for the message. It never sends a probe or changes registers.

To test immediate port switching on a real H2, run the following from ESPStub. Supply the UART and native USB ports of the same board with a valid partition table. The test resets the board, checks the same device and partition layout at the supported UART rates and repeats the switch after a ROM register read. It leaves flash unchanged.

```sh
node --import tsx ../ESPConnect-espstub-s3/tests/espstub/dual-port.hardware.ts UART_PORT USB_PORT
```

Inspection resets the board, uploads the matching RAM inspector, and collects Device Info. On ESP32 targets it also reads the partition table and probes eligible filesystem signatures in the same session. Except for assisted classic ESP32 connections, the trial then resets to the application and releases the port. **Disconnect** clears the displayed result. A failed inspection stops without switching loaders. Disconnect before swapping boards. Each later session checks the original chip and identity before using target-specific operations.

UART sessions start at 115200 baud for ROM identification, except CH343 (`1a86:55d3`) which synchronizes at the selected speed. The trial limits transfers to **460800** on CH340 and **921600** on CP2102 (`10c4:ea60`). These are connection settings. The CP2102 family shares a USB identifier and the tested board rejected an upload at 1500000. For faster transfers on ESP32 targets, the trial asks the ROM to switch, reopens the same port without another reset and verifies the chip, security and MAC before uploading the assembly stub. On ESP8266 the RAM inspector changes speed after upload. The trial then verifies the MAC, flash ID and chip identity again. The rate change needs no extra button press. At **115200** the original port stays open through the transfer. Register Access uses the ROM entry speed. Disconnect restores any higher preference.

The default UART preference is 921600 baud. Use **Baud rate** before connecting or while idle to select 115200, 460800, 921600, 1500000 or 2000000. The highest setting requires a bridge and driver that support 2000000 baud. The next inspection or Flash Tools operation uses the selected rate. Cached files remain available. If the bridge has trouble connecting or reading, choose a lower rate and retry. On native USB, **Next UART baud rate** lets you set your next UART rate while connected. Changing it leaves the USB session untouched. The selector is locked during active operations and live monitoring. Device Info and read progress show **USB Serial/JTAG**. Web Serial still opens with a nominal 115200 port setting. The next UART connection on this page uses your selected rate.

#### Connection diagnostics

Use **Device Info → Check startup** to read the bootloader header and inspect the application headers and OTA selection on a supported ESP32 with known capacity and disabled flash encryption. Save or undo pending file changes first. The check can reset the board. A matching header alone cannot confirm that an application runs.

**Session Log → Session report** downloads a local JSON summary with connection status, partition offsets, available startup findings and diagnostic counts. It omits MAC addresses, partition names, file contents, raw logs and serial traffic. Review it before sharing.

For a connection failure, collect the browser and OS versions, board model, selected port type and the **Session Log** from port selection through the failure. Look for USB vendor and product IDs, sync and transfer rates, reset method, ROM SYNC attempts, chip detection and the last command. The failure summary includes elapsed time and transmitted and received byte counts. Redact private details before sharing. Keep device identifiers, raw serial output, NVS data and flash contents out of reports and test fixtures.

A UART `FramingError` or `BreakError` during ROM SYNC can invalidate the Web Serial reader. If the browser provides a new stream, ESPStub replaces the reader and retries SYNC on the same port. A subsequent successful SYNC means recovery worked. A framing error after SYNC stops the operation. To reproduce both cases without hardware, run `npm run test:espstub -- --grep "ESP8266 CP2102"`.

#### ESP32 partitions and filesystems

In **Partitions**, select a colored segment to highlight the matching row. Use **Open files**, **Inspect NVS** or **App details** to go to the tool for that offset. The download icon requests a raw partition image.

In **Partitions**, compare **Subtype** with **Detected filesystem**. The subtype comes from the partition table. Connect and subsequent refreshes sample signatures to recognize LittleFS versions, SPIFFS and FAT widths. When all samples are `0xFF`, the row offers **Check if erased**. The inspector checks the entire physical range only when requested. You can cancel and retry. A completed check is remembered for this connection and layout.

**Unformatted** means the full range was erased. **Unknown** means the partition contains unrecognized data. A dash marks a skipped row such as an application or an encrypted partition. These rows stay out of filesystem menus. A formatted volume with no files keeps its detected format. **Flash Tools** can still download raw partition bytes.

**Creating a filesystem**

On an **Unformatted** row, choose **Create filesystem** and select a format compatible with the firmware. This keeps the label, type and subtype intact. The trial builds and decodes the empty image locally. **Download image** is available even on read-only devices. Partitions with the ESP-IDF `readonly` flag also allow downloads only, even on writable chips.

| Format | Geometry |
| --- | --- |
| LittleFS v2.0 or v2.1 | 4 KiB blocks, 64-byte name limit, at least two blocks |
| SPIFFS | 4 KiB blocks, 256-byte pages, length-dependent magic, 3 to 4,095 blocks |
| Raw FAT12 or FAT16 | 512-byte sectors, two FAT copies, no wear levelling. FAT16 requires at least 2 MiB + 16 KiB. |

On supported writable boards, **Backup** downloads the original erased image reconstructed from the verified range. Saving requires this backup once per partition and connection. **Save to Flash** asks for confirmation of the format, destination and sector count. It rechecks the device, layout and entire range, writes only changed sectors and verifies readback. If any original byte changed, repeat the check. On success the new volume appears in the matching filesystem menu without reconnecting.

Open **Apps** to inspect application headers and the recorded OTA selection. The trial verifies the device and partition table, then reads all eligible headers and OTA records together. Returning to **Apps** uses the cached result. Disconnect and reconnect to refresh. The selected slot comes from the OTA records and may differ from the running image.

Opening **NVS Inspector** automatically loads the first eligible partition. Choosing a different partition loads it immediately. The trial checks the device and layout, then reads only that partition. Browsing Keys, Pages or other tabs uses the current result. Choose **Read NVS** to refresh or retry. Changing the partition or disconnecting clears the result.

NVS contents may be sensitive. The host decodes them locally. The trial excludes encrypted partitions and key storage and withholds entries if validation fails. Use synthetic data in screenshots, traces and test fixtures.

Opening **LittleFS Tools**, **FATFS Tools** or **SPIFFS Tools** automatically loads the first matching partition. Choosing another partition starts a new read. ESPStub verifies the device, partition table and format, then finishes reading the entire selected partition in the same session. The TypeScript decoders validate the directory tree and extract all live files into browser memory. The progress dialog shows `LittleFS` or the selected FATFS or SPIFFS partition label, the baud rate and the bytes read out of the full physical partition size.

**LittleFS Tools** can open a LittleFS volume even if the label says `spiffs`. It supports LittleFS v2.0 and v2.1 with 4 KiB blocks. The volume header shows the partition label separately from the detected disk format, along with block size, block count, the filename limit in bytes, capacity, and allocated and free space. A formatted empty volume still uses two blocks for its root directory. LittleFS includes metadata and file pointers in its allocation, so the free space is an upper bound for a new file.

**FATFS Tools** recognizes raw FAT12 and FAT16 volumes and their ESP-IDF v2 wear-levelled variants. The volume header shows the detected type, wear levelling, sector size, cluster size and count, and data capacity. Capacity excludes reserved sectors, the FAT copies, the fixed root directory and wear-levelling overhead. Used space counts allocated and unavailable clusters. A formatted empty volume can report zero used clusters. The table can identify FAT32. Browsing FAT32 and exFAT is unsupported.

**SPIFFS Tools** groups files into virtual folders using their path prefixes. The volume header reports block size and count, page size and pages in use. The page count includes live indexes and file data and excludes lookup pages. Deleted pages may need garbage collection, so this count cannot guarantee how many bytes you could write.

Each filesystem tab offers only matching volumes detected at connection time. A LittleFS volume under a SPIFFS subtype still appears in LittleFS Tools. Each tab remembers its own selection. A recognized mismatch on a later read clears the old listing. Disconnect and reconnect to refresh the detected formats after reformatting a volume.

When a tool can open more than one partition, its grey sidebar badge shows the count. The header lists the partitions by name. Hover over a tab to see its format, size and flash offset. On a narrow screen, open **+N more** to see the remaining partitions. The selected tab stays visible. If there is only one partition, its name appears in the heading.

Opening folders, previewing files, downloading and returning to a loaded tab use the snapshot without further resets. Choose **Read** to refresh it or retry after cancellation or a format error. Starting a refresh or selecting another partition clears that tab’s snapshot. A cancelled or failed read leaves no partial results. Disconnecting clears all snapshots. Use synthetic files in screenshots and tests.

**Editing a filesystem**

The volume header shows the selected partition and its usage. **Partition actions** includes **Storage breakdown**, **Folder ZIP**, **Restore Image** and **Format**. On narrow screens this menu also holds **Backup** and **Technical details**. Storage breakdown ranks files by logical size. It excludes filesystem metadata and unused allocation space.

Click a file name to preview supported text, image or audio files. The preview arrows follow the current sort and filter. Choose **Edit** to change text or **Compare with original** to see the draft alongside the snapshot. The highlighted span runs from the first to the last changed character.

Use **Add files** to stage one or more files, drop a folder anywhere in the explorer, or choose **New file** to create a text file. On phones open **Add**. Right-click a row or use its actions menu to copy, move, rename or delete. Copy and move work within the current partition and require an unused destination. LittleFS and FATFS support real directories. SPIFFS folders group file path prefixes and cannot be empty.

Open the filter menu beside search and choose **Search all folders** to match paths throughout the partition. Results show the parent folder. Multi-select is available when browsing one folder. On a phone, open search first.

An orange dot marks the partition with unsaved edits. The orange sidebar badge counts pending changes. When switching partitions from the explorer or the partition table, **Cancel** keeps your current view and **Review changes** opens the existing draft. **Discard and switch** drops the local edits and reads the selected partition without writing to flash.

The change bar offers **Review changes**, export and the next backup or save step. Each undo or redo operates on one local action, including a batch upload. Review also supports individual file undo and discarding the whole draft. History holds up to 32 steps or 16 MiB of changed sectors per loaded volume. Reading a new snapshot, disconnecting or saving successfully clears its history.

With focus in the explorer, press **/** or **Ctrl+F** to search, **Ctrl+Z** to undo and **Ctrl+Shift+Z** to redo. On macOS use Command in place of Ctrl. Text fields keep native undo and redo. In the editor press **Ctrl+Enter** or **Command+Enter** to stage a valid change.

**Backup** downloads the original partition, including unused bytes, even after edits. Keep this image private. **Restore Image** stages a compatible backup of the same size, format and geometry. **Format** stages an empty filesystem. FAT uses a quick format, so old contents can remain in unallocated clusters. Formatting preserves the LittleFS disk version and filename limit and uses the standard file and attribute limits.

Download a backup once per filesystem partition to enable **Format** and **Save to Flash** for the rest of the connection. Saving, refreshing or switching partitions preserves that status. Disconnecting clears it. Review the destination and changed-sector count, then confirm. The writer rechecks the board, layout and complete original partition in one session before erasing. If the firmware changed the partition, save any staged files locally and choose **Read** to refresh. Only changed 4 KiB sectors are programmed and verified. Keep the device connected. A power loss can interrupt a multi-sector update. After a successful save, **Backup** downloads the verified image.

FAT12, FAT16 and SPIFFS use TypeScript writers. LittleFS loads ESPConnect’s bundled WebAssembly engine on demand for file operations. Its formatter and the shared validation of staged images use TypeScript.

#### Working with files

Select files or directories to download a ZIP or stage a bulk deletion. **Folder ZIP** includes nested files under the current folder. The editor accepts UTF-8 text up to 256 KiB. JSON files must validate before staging. Uploading a replacement lets you compare the incoming and current versions first.

**Backup** downloads the original partition. **Export modified .bin** downloads the staged partition, including pending changes. Neither replaces the original backup. Changes stay pending until explicitly saved or undone. Offline sessions and read-only mode offer local exports only.

#### Flash capacity and backups

The ESP32 targets recognize the 23 flash capacity codes used by ESPConnect v1.1.26. Device Info reports the physical capacity and raw flash ID. The alternate codes `0x20–0x22` and `0x32–0x3A` allow inspection only, except for the qualified ESP32-S3 part `0x3980C2`. The trial checks write support independently of detected size. A full backup requires the entire device to be readable.

On ESP32-S3 the trial uses the ROM chip ID and full flash ID for separate read and programming limits. The 32 MiB parts with raw IDs `0x3980C2`, `0x1940C8` and `0x1970EF` support the full range in Flash Tools, including erase, program, restore and filesystem changes. `0x1940EF` supports 32 MiB reads and backups only. Other larger devices remain limited to reads in the first 16 MiB. The decoder limit for a single application or filesystem image or NVS partition stays at 16 MiB.

The physical Macronix board (`0x3980C2`) passed reads across 16 MiB and at the end of flash through this adapter on native USB and CH343 UART at 921600. Using ESPStub directly over USB, one erased upper sector was programmed, read back and restored. All 32 MiB then matched the verified backup. Full-chip restoration and other 32 MiB IDs have simulated coverage.

Native USB tests on the 32 MiB S3 verified all six partition entries, Apps and OTA, NVS, reads across 16 MiB and checksums through the last byte. Connect took about one second. On request, `IS_ERASED` confirmed all 6.75 MiB at `0x1910000` were erased in 13.38 seconds. The adapter created and validated all five empty images locally. Browser tests use a populated LittleFS image at that offset to check preview and download.

In **Flash Tools**, downloads and checksums use the read-only inspector. The progress dialog and result show the UART rate in use or **USB Serial/JTAG**. Changing the rate later leaves earlier results intact. Keep downloaded binaries private. They may contain credentials.

- **Download Selected Partition** reads one entry. **Download All Partitions** requests a separate file for each listed entry, including the bootloader and partition table, after all reads succeed. Allow multiple downloads in the browser if prompted.
- **Partitions as ZIP** combines individual partition images with a CSV containing offsets, sizes and CRC32 checksums. Use **Download Entire Flash** for a single restore image.
- **Compare image** reads the selected partition and compares it byte for byte with an equally sized local file. **Recent downloads** lists requests in this window. It keeps only metadata and cannot confirm that the browser saved the file.
- **Download used range** covers the span from the first reserved or partition byte through the end of the last partition, including gaps.
- **Download Flash Region** and **Compute MD5** accept decimal or hexadecimal offsets and positive lengths. The inspector computes MD5 on the board. The range must fit within both the detected flash capacity and the inspector's read limit.
- **Download Entire Flash** includes unused space. It compares two full reads in one session before offering a single binary. Progress counts bytes across both passes. Full backups require the entire flash to fit within the inspector's read limit.

On classic ESP32, ESP32-S3, C3, C6 and H2, Flash Tools checks each download packet with a CRC32 covering the requested address, length and contents. The inspector can process the next request while the browser verifies the current reply. After a checksum failure or a missing reply, an automatic session can reconnect once, verify the device and restart the entire download. A full backup restarts both passes. Check **Session Log** for the retry. If verification fails again, no file is saved. A guided or manual classic ESP32 session closes on the first failed packet without retrying or prompting for another reset.

Without a valid partition table, the trial still supports raw regions, full backups and MD5 by offset. **Stop** cancels a pending read or checksum. No partial files are offered. A change in device identity, a changed table for a partition-based request or a failed transfer discards the session.

#### Programming and recovery

The preview and confirmation show the current layout and the proposed byte ranges. Review partial overwrites and erase-first gaps carefully. Preserved bytes may become inaccessible if the partition table changes.

**Save a trusted backup with Download Entire Flash before making changes.** Keep the board connected. A flash operation can remove all data and prevent startup. Programming is available for unrestricted classic ESP32, ESP32-S3, ESP32-H2, ESP32-C3 and ESP32-C6 devices with a supported flash ID and a raw capacity code from `0x10` to `0x18` (up to 16 MiB), plus the three writable S3 IDs above. The writer must successfully read the last byte on a 32 MiB device before the first erase. Every action needs confirmation.

- **Flash Firmware** writes a nonempty `.bin` file at a decimal or hexadecimal byte offset. A partition preset limits the file to the selected partition. On a blank device enter the offset manually. Ordinary writes preserve bytes outside the image, including partial sectors. **Erase entire flash before writing** erases the data outside the image too.
- Select several binaries together for a single review. Check the header, build information, suggested offsets, affected sectors and target for each file. An ambiguous OTA layout requires an explicit app offset. A matching header does not establish bootability. Files cannot share an erase sector. The writer verifies each sector before continuing and stops on failure. A partial batch can leave earlier changes in flash. Never automatically replay it.
- Expand **Erase flash** and choose **Erase Selected Partition**, **Erase Flash Region** or **Erase Entire Flash** as needed. A custom offset and length must both be multiples of 4,096 bytes. Erasing the entire chip removes the installed application.
- To restore, choose a trusted full-chip `.bin` from this board in the same file picker. An exact capacity match locks the offset at zero and changes the button to **Restore Entire Flash**. The writer verifies the bootloader header sector last. The classic ESP32 bootloader preset starts at `0x1000`. The other four writable targets use `0x0`. This works even when the partition table is missing. The trial checks full backup sizes against ESPConnect’s original filenames when available. A raw file cannot prove which board it came from.

For a full restore, a write at offset zero or a write at the start of an application partition, the trial checks the chip ID in a recognizable ESP firmware header. It rejects a conflicting ID before loading the writer. Raw data and files without a recognizable header carry no such check. Always verify the file and destination.

The trial opens the separate writer for the detected chip only after confirmation. It rechecks security, the chip MAC, flash ID, bounds and any previously read table before erasing. Progress counts whole sectors verified by readback. A successful operation starts one new inspection on the same port to rediscover partitions and filesystems. Apps, OTA, NVS, filesystem and checksum results are cleared.

**Stop** lets the active sector finish. Earlier changes remain. On cancellation or failure, reconnect and inspect the device. Use the trusted full backup for recovery if needed. The trial never repeats a failed write or erase automatically.

#### Register diagnostics

Under **Flash Tools → Register Access**, select a register by name or enter its address in decimal or hexadecimal. **Read Register** opens the ROM directly without uploading an inspector. Values reflect ROM download mode. The client checks the connected chip, security settings and MAC before accessing the selected register.

**Test Write** requires a value, a nonzero mask within the displayed allowed mask, and confirmation. For a reversible test, read `GPIO_DATE_REG` and enter a mask of `0x1`. Choose value `1` if the low bit was clear or `0` if it was set. Keep the board connected until the original value has been restored and verified. The result shows all three values. If restoration cannot be verified, reset the board before reconnecting.

The 81 classic ESP32 registers are read-only. The C3 catalog includes 58 registers, the H2 catalog includes 70 and the C6 catalog includes 76. On these three chips, only `GPIO_DATE_REG` allows a test write. After sampling, H2 UART sessions perform the same temporary USB disconnect as the UART inspector when a live native port is detected. The S3 catalog includes 108 registers and also permits selected disabled, unrouted output latches in `GPIO_OUT_REG`. The remaining entries are read only.

#### ESP8266 hardware check

From the sibling ESPStub checkout, specify a UART port and transfer rate for an ESP8266 board with automatic reset. This read-only test uses the trial adapter and reopens the port at the selected rate as Web Serial would. It resets the board several times, checks Device Info, reads the first sector and an unaligned range at the end of flash, and compares both ranges with the inspector’s MD5 results. It releases the port after each operation without writing flash or saving any device data.

```sh
node --import tsx ../ESPConnect-espstub-s3/tests/espstub/esp8266.hardware.ts PORT 460800
```

#### Serial Monitor

After **Connect**, open **Serial Monitor**. For UART, set **Monitor baud rate** to match the installed firmware before starting. It defaults to 115200 and is independent of the Flash Tools rate. Native USB uses USB Serial/JTAG and ignores the UART setting.

**Start** opens the same port and resets the board into its application. **Reset** repeats the pulse without closing the port. **Pause** freezes the display while input continues. **Send** and Enter send UTF-8 text followed by the chosen line ending (LF by default, CR, CRLF or none). Scroll up to hold the current view and choose **Jump to latest** to resume following output. Ctrl+C in the input sends byte `0x03`. These commands go directly to the running firmware.

Use the up and down arrow keys in the input field to recall recent commands. **Save locally** creates a one-click shortcut. Up to 12 shortcuts persist in this browser across boards. Avoid saving secrets. **Timestamps** shows receive times. Separate up to four literal filter terms with a vertical bar. **Plot numbers** graphs up to four numeric columns over the most recent 120 samples. Send one row per line, for example `temp=23.4,humidity=56`. These display options leave incoming bytes unchanged.

For native USB Serial/JTAG, enable **Reconnect to this USB port after reset** before starting or resetting the monitor. A disconnect within two seconds of a reset opens a six-second wait for the original Web Serial port object. The monitor attempts one reopen without another reset or any command replay. If the browser assigns a new port, reconnect manually.

Choose **Record from start** or begin recording during a live session. The optional recording includes incoming bytes, even filtered lines and ANSI sequences, up to 16 MiB. It stops on disconnect. Save the recording before closing or reloading the window. The log can contain private data.

**Stop** releases both streams, retains the terminal history and leaves the application running. The next inspection checks device identity again. If the port is busy, release it and try again. If the board disappears, the selection changes or the port cannot be released, reconnect and inspect again. **Disconnect** clears the monitor.

Browser tests use simulated serial traffic. To run this monitor test on an ESP32 target, use a valid partition table and application startup markers. For a configured board use ESPStub's ignored `boards.local.json`. For a one-off USB or UART board, pass `--boot-marker` with a distinctive startup message from the installed application. For manual RESET, append `--manual-reset` and follow the prompts at 115200 baud. Run the following **from ESPStub** with the ESPConnect trial checkout path and one configured port. The test resets the board several times, compares the partition table and confirms startup without saving output, sending application commands or programming flash.

```sh
node --import tsx ../ESPConnect-espstub-s3/tests/espstub/monitor.hardware.ts PORT
```

For a board whose firmware prints `main_task:` during startup, the alternative command is

```sh
node --import tsx ../ESPConnect-espstub-s3/tests/espstub/monitor.hardware.ts PORT --boot-marker "main_task:"
```

Production builds use the same ESPStub adapter. Run `npm ci` in both checkouts before `npm run build`. Electron packages the compiled `dist` assets and needs no sibling checkout at runtime.

Trusted GitHub Actions builds check out the pinned ESPStub revision with a repository secret named `ESPSTUB_READ_TOKEN`. Grant read-only contents access to ESPStub only. Update the pinned commit in `.github/actions/espstub/action.yml` when upgrading the client. Fork and Dependabot pull requests do not receive the private checkout.

## Typecheck
- Run typecheck: `npm run typecheck`

## Unit tests
- Run all unit tests: `npm run test`
- Run a focused fixture suite: `npm run test:fatfs`
- Unit tests live under `src/` (in-source tests), `src/tests`, and `tests/` (protocol/fixture tests). E2E tests live under `tests/e2e`.

## E2E tests
- Install Playwright browsers (first time only): `npx playwright install`
- Run E2E tests: `npm run test:e2e`
- The E2E runner starts Vite with `VITE_E2E=1` and substitutes `src/services/deviceBackend.mock.ts` for the real backend.
- To use the mock locally, run `npx vite --config vite.e2e.config.js` and open the displayed URL with `?e2e=1`.
- Unit tests use Vitest and live under `src/`, `src/tests`, and `tests/`; keep E2E tests under `tests/e2e`.

## Translations (i18n)
- Keep strings consistent with existing keys.
- Avoid changing formatting/whitespace unless required.
- Please do not translate technical terms unless the UI already does so consistently.
- Session log entries must remain English-only and must not be translated.
- Preserve placeholders exactly (e.g. `{fs}`, `{language}`, `{count}`) so the interpolation tokens remain valid across locales.
- When contributing a new language:
  1. Create a locale file under `src/locales/` (e.g. `fr.ts`) mirroring the structure in `en.ts` and translate each string section (`app`, `navigation`, `deviceInfo`, etc.).
  2. Import and register the new locale within `src/plugins/i18n.ts`, include the corresponding Vuetify bundle under `$vuetify`, and extend `supportedLocales` so it can be selected at runtime.
  3. Add the language mapping to `languageLabelKeys` in `src/App.vue` (e.g., `fr: 'language.french'`).
  4. Ensure the English `language` block (in `src/locales/en.ts`) includes the new language name. Optionally (but recommended), add the language name key to all other existing locale files (fr.ts, tr.ts, zh.ts, etc.) so the language menu displays correctly in every UI language.
