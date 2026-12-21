# Contributing to ESPConnect

Thank you for your interest in contributing to ESPConnect!

## Quick rules
- Please open a Pull Request against `main` (direct pushes to `main` are disabled).
- Keep PRs focused (one feature/fix per PR if possible).
- Make sure typecheck, unit tests, and E2E tests pass.

## Development
>Prerequisite: Node.js **>= 22.17.0**.
```bash
git clone https://github.com/thelastoutpostworkshop/ESPConnect.git
cd ESPConnect
npm install
npm run dev
```

### ESP32-S3 read-only trial

Keep an [ESPStub](https://github.com/thelastoutpostworkshop/ESPStub) checkout named `ESPStub` next to this directory. Use ESPStub revision `9da994f` or a compatible revision with filesystem signature detection, SPIFFS page counts and `includeSpiffsFiles`. Run `npm ci` once in each checkout, then run the following in ESPConnect.

```sh
npm run typecheck:espstub
npm run test:espstub
npm run dev:espstub
```

Open [the local trial](http://127.0.0.1:5183/) in a Web Serial browser and choose **Connect**. Close other serial monitors first. The trial supports ESP32-S3 native USB Serial/JTAG and CH343 UART at 115200. Inspection resets the board, uploads the RAM inspector, collects Device Info and Partitions, probes eligible filesystem signatures in the same session, resets to the application and releases the port. **Disconnect** clears the displayed result. A failed inspection stops without switching loaders.

In **Partitions**, compare **Subtype** with **Detected filesystem**. The subtype comes from the partition table. The detected format comes from the volume itself. The trial displays the LittleFS disk version or FAT width when known. **Unknown** means the probe found no reliable match, including erased data. A dash marks a skipped row, such as an application or encrypted partition. Detection leaves directory validation to **Read**.

Open **Apps** to inspect application headers and the recorded OTA selection. This reopens the same port, checks the MAC, flash ID and partition table, and reads all eligible headers and OTA records in one additional reset cycle. Returning to **Apps** uses the cached result. Disconnect and reconnect to refresh. The selected slot comes from the OTA records and may differ from the running image.

In **NVS Inspector**, select a partition and choose **Read NVS**. The trial checks the device and layout, reads only that partition, resets to the installed application and releases the port. Browsing Keys, Pages or other tabs uses the current result. Choose **Read NVS** again to refresh. Changing the partition or disconnecting clears the result.

NVS contents may be sensitive. The host decodes them locally. The trial excludes encrypted partitions and key storage and withholds entries if validation fails. Use synthetic data in screenshots, traces and test fixtures.

In **LittleFS Tools**, select a partition and choose **Read**. A partition labelled `spiffs` may contain LittleFS. ESPStub reads up to two 4 KiB blocks from the selected partition to check the format on the host. It supports LittleFS v2.0 and v2.1 with 4 KiB blocks. The Files card shows the partition label separately from the detected disk format, along with block size, block count, the filename limit in bytes, capacity, and allocated and free space. A formatted empty volume still uses two blocks for its root directory. LittleFS includes metadata and file pointers in its allocation, so the free space is an upper bound for a new file.

In **FATFS Tools**, select a partition and choose **Read**. The trial recognizes raw FAT12 and FAT16 volumes and their ESP-IDF v2 wear-levelled variants. The Files card shows the detected type, wear levelling, sector size, cluster size and count, and data capacity. Capacity excludes reserved sectors, the FAT copies, the fixed root directory and wear-levelling overhead. Used space counts allocated and unavailable clusters. A formatted empty volume can report zero used clusters. The table can identify FAT32. Browsing FAT32 and exFAT is unsupported.

In **SPIFFS Tools**, select a partition and choose **Read**. ESPStub reads the entire selected partition once and validates the file index. The trial groups files into folders using their path prefixes. It keeps all live files in memory, so previews and downloads need no further connection. The Files card reports block size and count, page size and pages in use. The page count includes live indexes and file data and excludes lookup pages. Deleted pages may need garbage collection, so this count cannot guarantee how many bytes you could write.

Each filesystem tab offers only matching volumes detected at connection time. A LittleFS volume under a SPIFFS subtype still appears in LittleFS Tools. Each tab remembers its own selection. A recognized mismatch on a later read clears the old listing. Disconnect and reconnect to refresh the detected formats after reformatting a volume.

Each new device read resets the board. LittleFS Tools and FATFS Tools list directories first and fetch individual files on demand. Browsing folders, filtering and downloading the last previewed file use cached data. Choose **Read** again to refresh after the firmware changes files. Changing partitions or disconnecting clears the cache. Use synthetic files in screenshots and tests.

The trial disables programming, monitoring and other unsupported actions. Its browser tests use the real adapter with simulated serial traffic. Normal `npm run dev` and production builds keep the existing backend and work without ESPStub.

## Typecheck
- Run typecheck: `npm run typecheck`

## Unit tests
- Run all unit tests: `npm run test`
- Run a focused fixture suite: `npm run test:fatfs`
- Unit tests live under `src/` (in-source tests), `src/tests`, and `tests/` (protocol/fixture tests). E2E tests live under `tests/e2e`.

## E2E tests
- Install Playwright browsers (first time only): `npx playwright install`
- Run E2E tests: `npm run test:e2e`
- The E2E runner starts Vite with `VITE_E2E=1` and aliases the WebSerial service layer to a mock (`src/services/esptoolClient.mock.ts`).
- You can also open the app with `?e2e=1` to force the E2E path locally when running `npm run dev`.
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
