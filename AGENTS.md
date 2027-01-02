# AGENTS.md

## Project scope
ESPConnect is a browser application with an Electron desktop build for connecting to and monitoring ESP devices. Automated agents are authorized to modify code and assets within this repository.

## ESPStub trial on `espstub-s3`
- Keep integration changes on this branch in the `ESPConnect-espstub-s3` worktree. Check `git status -sb` before editing. Preserve the production navigation, styling and familiar workflows.
- Start with `../ESPStub/HANDOFF.md` and `../ESPStub/AGENTS.md`. Keep the plan and compatibility record in `../ESPStub/docs/espconnect-integration.md` and `../ESPStub/docs/espconnect-compatibility.md`.
- When adding a stub, follow the five requirements in `../ESPStub/ASSEMBLY_DEVELOPMENT.md` under **Five requirements for every new stub**. Verify each supported transport through the trial, including corrupt downloads, cancellation and reset behavior.
- Assembly, ROM transport and generated firmware belong in ESPStub. The trial adapter lives in `tools/espstubTrial.ts`. Keep NVS and filesystem decoding on the host.
- Follow [trial setup](CONTRIBUTING.md#espstub-trial). On this branch, `npm run dev` starts ESPStub on port 5183. `npm run dev:espstub` remains an alias. Version 1.2.0 is unreleased. All web and desktop builds use the sibling ESPStub client. Only the isolated UI test config uses the simulated loader.
- ROM detection selects ESP8266 or classic ESP32 over UART, plus ESP32-S3, H2, C3 and C6 over UART or native USB Serial/JTAG. ESP8266 flash access is read-only here. Keep chip capabilities, transport behavior and individual board quirks separate. A USB bridge ID cannot identify the MCU.
- Preserve English Session Log diagnostics and their privacy checks. UART reader recovery applies only during initial ROM synchronization. Never automatically replay a failed flash change. See [connection diagnostics](CONTRIBUTING.md#connection-diagnostics).
- Run `npm run typecheck:espstub`, `npm run test:espstub:unit` and `npm run test:espstub` for trial changes. The browser tests simulate Web Serial. Check shared changes with the regular build and test suites as well. For real boards confirm the current target and scope before any write. COM numbers can be reused.

## Code modification authority
Agents may create, edit, move, and delete files; refactor code when instructed; and apply migrations or architectural changes. Agents do not need confirmation for normal code changes. Do not modify or exfiltrate secrets, credentials, licenses, signing material, or CI/CD keys.

## Technology constraints
- Vue 3 Composition API only
- TypeScript required
- Vuetify UI
- No Options API
- No direct DOM manipulation
- No MutationObservers or DOM walkers

## Internationalization rules
- All UI text must use Vue I18n
- No hardcoded UI strings
- No DOM-based translation logic
- Serial/device output must never be translated
- Session log entries must remain English-only and must not be translated
- Translation keys must be namespaced (e.g., `common.*`, `serial.*`)
- Keep keys consistent with existing structure
- Preserve formatting/whitespace unless required
- Preserve placeholders exactly (e.g., `{fs}`, `{language}`, `{count}`)
- Do not translate technical terms unless the UI already does so consistently
- When adding a locale, mirror `en.ts`, register it in `src/plugins/i18n.ts`, extend `supportedLocales`, and add the language name in the `language` block

## Serial Monitor rules
- ANSI escape sequences must render as colors
- Raw ANSI codes must never be displayed
- Serial output must be preserved verbatim except for ANSI rendering

## Behavioral rules
- Prefer clarity over cleverness
- Keep diffs minimal and reviewable
- Keep changes focused (one feature/fix at a time)
- Do not introduce breaking changes unless explicitly instructed
- Follow existing project structure and naming

## Error handling philosophy
- Transport/probe failures should be non-fatal where possible
- Prefer graceful degradation over hard failure
- Improve error messages when upstream libraries are vague

## Acceptance criteria
- Changes must build successfully
- Typecheck, unit tests, and E2E tests must pass when applicable
- Existing functionality must not regress
- UI behavior must remain intuitive for end users
