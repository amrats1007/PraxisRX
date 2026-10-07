# Current rc.5 and historical verification

Verification date: 2026-10-07, Africa/Cairo. The latest rc.5 entry covers bilingual installer presentation, light/dark themes and product-logo removal in the installer and application. Prior entries retain their historical source/artifact evidence; the old restrictive deployment rules are superseded. Clinical production acceptance additionally requires the installation checks below. Development fixtures are explicitly synthetic and stored under ignored `.local` paths; they are never production seed data.

## Current rc.5 bilingual installer and application branding verification

The native installer supports immediate Arabic/English and light/dark switching using the application's actual palettes and embedded Noto Sans Arabic/Inter fonts. Arabic shows the Arabic product name on the right; English shows PraxisRX on the left. The product mark, installation subtitle and Windows/architecture footer caption are removed. The application also uses a localized text-only product name; uploaded clinic logos remain supported. These presentation changes preserve selected folders, operation mode, protection choice and private values.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after the production frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` for Windows/amd64 and Windows/386. The final frontend assets are `index-DJd3ed-2.js` and `index-CshKgFuO.css`. A subsequent bounded fix preserved the status scroll position when switching only the theme; fresh complete installer-package tests and vet passed for both architectures, and both GUI installers were rebuilt around the unchanged, already verified server payloads.
- Native regression checks cover four presentation variants, mirrored layouts, actual bundled Arabic font selection, overlapping private-value redaction and translated redaction markers, readonly path visibility, retained input/private state, radio click/Space/arrow behavior, focus and resource cleanup. Independent review exposed a radio group that reached the following path field and an Arabic brand font fallback; failing native regressions reproduced both issues before their fixes.
- The conditional vertical scrollbar follows the actual native multiline EDIT's wrapped lines and first visible line. Native keyboard, thumb, wheel and partial wheel-delta behavior are verified on both architectures. The bar hides when all text fits and appears on the left in Arabic or the right in English. Readonly path fields remain selectable and use the current palette during running/completed states.
- **28 captures from the exact delivered setup executables** cover all four presentation variants in initial/running/completed states, compact 78-DPI and larger 120-DPI initial layouts, and x86 initial/completed states. All eight equivalent x86/x64 PNG pairs are byte-identical. The captures use fictional paths and masked dummy credentials in an owned offscreen window; no desktop capture or actual installation occurs. Evidence is under `.local/installer-bilingual-review/`; fresh application Arabic-light and English-dark captures are under `.local/app-brand-review/`. [Design QA](../design-qa.md) records the seven requested acceptance rows and the final review.
- Both final GUI binaries ran read-only version and local/LAN/optional-BitLocker plans successfully. Binary inspection verified architecture, GUI subsystem, exact UAC/compatibility/DPI manifests, the exact three-file embedded payload, rc.5 version, server digest and notices. Selected same-drive folders, `https://PraxisRx:8443`, alias SANs and optional protection remain intact; plans create no selected folders.
- Chromium completed all eight journeys against the exact final standalone amd64 server, **8/8 passed in 32.6 seconds**, using fresh isolated synthetic data. Actual application language/theme preferences and text-only product headers were also inspected. Earlier Firefox/WebKit results remain historical; those engines were not rerun for this change.
- Final deployment security regressions passed; all eight deployment/notice PowerShell scripts parsed and `git diff --check` passed. Independent rc.5 design/source QA passed with no unresolved P1/P2 finding.

Current local artifacts replace the prior files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 26,044,928 | `ACC83483346F0B2AD6D297D8C83392BA5B0A6DD22F2C5161A4AA66803BDC5C33` |
| `PraxisRX-Setup-x86.exe` | 25,107,968 | `49343FBC4090C805060CA72584423AB15585E27EBC60CB7225702064B0F29334` |

Embedded `PraxisRX 1.0.0-rc.5` server SHA256: amd64 `7FE81CE5DA5DA14373C5CB87432D2B677E1309174367E93F1A7601CAC5AE8369`; 386 `C1C38351100676F61129DBE8CC1BCD5357CD4CC6A63B7ACC54ED804BE3E0A512`. Matching manifests and `.sha256` files are beside the installers. Generated artifacts, captures, synthetic stores and logs remain ignored in Git.

The 386 tests and executables ran through Windows compatibility support on the development host. Physical Windows 10 installation, live Administrator/UAC installation and real clinic hardware, service/LAN/storage/print/accessibility acceptance remain unverified. No actual system hosts, certificate store, firewall, services, router or clipboard were modified for this presentation task. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) before patient use.

## Historical rc.4 installer design verification

The Windows installer now uses the actual application's teal/navy/light palette, white rounded cards, Noto Sans Arabic and Inter families, and exact Lucide HeartPulse header mark. Full static fonts are privately registered from embedded bytes, with preserved Arabic shaping tables and complete license texts. The installer does not require a target-machine font installation, browser engine or new runtime. Native edit controls, auto-radio/checkbox state, Tab/Space input and separate masked recovery/setup-token actions remain intact; Enter is explicitly routed for owner-drawn actions. Window fitting reserves the real Windows frame and taskbar work area.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after a production frontend build, complete `go test ./... -count=1 -timeout=180s` and `go vet ./...` for Windows/amd64 and Windows/386, followed by both bundled GUI installers. The existing frontend remains `index-Bm7hWoqo.js`; no browser or clinical workflow source changed for this UI correction. Browser journeys were not rerun for rc.4; the rc.3 results below remain historical.
- Native regression checks cover real palette/focus/disabled pixels, exact bundled face selection, resource cleanup, x86/x64 Win32 structure layouts, required input styles, small-screen/frame fitting, safe preview output, native path/password glyph ink and private result masking. Asset probes verified actual 400/600 weights in 32-bit and 64-bit GDI and Arabic contextual shaping through Uniscribe.
- Captures came from the **exact delivered setup executables**, using only fictional preview paths and masked dummy credentials in an owned offscreen, nonactivating tool window. Initial/running/complete states at 96 DPI, initial/complete at 120 DPI, compact 90/78-DPI initial states, and x86 initial/complete states were inspected. Initial and complete x86/x64 PNG bytes match exactly. Source-app and final installer comparisons are under `.local/installer-design-review/`; [design QA](../design-qa.md) records findings and acceptable native rendering differences.
- Early blank/black single-line EDIT captures were rejected. A bounded glyph/background regression exposed the capture defect; native single-line controls require visible ancestry, so the corrected preview prints the real controls from an offscreen window without activation, taskbar entry or desktop capture. The header subtitle/mark overlap was corrected before final artifact captures. No simulated field-text drawing was substituted for native rendering.
- Both final GUI binaries ran read-only version and local/LAN/optional-BitLocker plans successfully. Same-drive selected folders, `https://PraxisRx:8443`, matching alias SANs and optional protection remain unchanged. Plans created no selected directories. Binary inspection verified architecture, GUI subsystem, exact UAC/compatibility manifest, three-file embedded payload, rc.4 version, server digest and complete installer asset notices.
- Deployment security regressions passed; all eight deployment/notice PowerShell scripts parsed. Independent production-source review found no actionable issue. `git diff --check` passed.

Current local artifacts replace the prior files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 25,989,120 | `23113EC942FC356CF0EB9FEA8C4D6D54EAB7ADEDE9A42E54B008192DFDD1F523` |
| `PraxisRX-Setup-x86.exe` | 25,059,840 | `7DFA6AB6265F27D0B99A7FCCCF990A69FD73B89AE094BD09D8EF956369831E41` |

Embedded `PraxisRX 1.0.0-rc.4` server SHA256: amd64 `8AFE13A4F3B5E3656B50BF2D61AFD29E8AAE7F3BAB9119EF39773D99663E46C2`; 386 `134FD08BFF66996A4E48FAD907A2CB1C2563708701E224462EF2F74964322F79`. Matching release manifests and `.sha256` files are beside the installers. Binaries, preview captures, synthetic stores and logs remain ignored in Git.

The 386 binaries ran under Windows compatibility support on the development host. Physical Windows 10 installation, live Administrator/UAC installation, real clinic hardware/display/accessibility acceptance and the remaining service/LAN/storage/print checks are still unverified. No actual system hosts, certificate store, firewall, services, router or clipboard were modified for this visual task. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) before patient use.

## Historical rc.3 alias and generated recovery verification

The user requested `PraxisRx` instead of the detected Windows hostname for the LAN link and installer-generated recovery phrases. New LAN plans use `https://PraxisRx:8443` with matching certificate SANs and a managed loopback hosts entry on the installed computer only. Other devices still require their own name resolution to the real host IP and public-root trust. The change does not rename Windows or configure router/IP/DNS settings. Legacy owned plans keep their original origin.

The installer generates a 160-bit random recovery phrase, displays it privately with separate copy/show controls, and never asks for typed confirmation. It persists only a machine-DPAPI protected, plan/release-bound envelope in private config; its staged leaf is Administrator/SYSTEM-only and protected before ciphertext writes. Resume verifies the retained phrase against the actual recovery package; old manual packages are not replaced. Rejected private results are cleared from the GUI. Final recovery validation occurs before completion and rollback decisions.

Fresh final verification:

- `deployment/build-installers.ps1` exited 0 after a production frontend build and complete `go test ./... -count=1 -timeout=180s` plus `go vet ./...` for Windows/amd64 and Windows/386, then built both bundled GUI installers. Toolchain Go 1.27.1, CGO disabled. The 386 executables/tests ran through Windows compatibility support on the development host, not a physical 32-bit Windows 10 installation.
- Regression tests cover case-normalized browser origins without authorizing other hosts/ports/Unicode lookalikes, real authenticated SQLite session mutation, private phrase generation/custody/retry/legacy compatibility, competing-stash refusal, package/binding/authority rejection, no phrase serialization/log/error exposure, rejected GUI-result clearing, and late verification rollback. Important independent review findings about stale GUI phrase reuse and verification after rollback were reproduced as failing tests and repaired. Safe cancellation error identity was also preserved with a failing-then-passing regression.
- Real DPAPI and descriptor checks passed. Hosts-file tests used disposable files and exercised byte/encoding preservation, exclusive writers, trusted system owners, nonadmin-write refusal, bounded retries, conflict refusal and owned-line cleanup. No actual Windows hosts file, certificate store, firewall or service was changed by these tests.
- Both delivered setup executables ran read-only version and local/LAN/optional-BitLocker plans successfully. LAN origin and certificate SAN were `PraxisRx`, same-drive selected folders remained allowed, and BitLocker remained disabled by default. Independent binary inspection confirmed architecture, GUI subsystem, exact UAC/compatibility manifest, exact three-file ZIP payload, version, server digest and notices.
- Deployment security regression checks passed and all seven deployment PowerShell scripts parsed. `git diff --check` passed. Updated installation/recovery instructions received an independent consistency review.
- Chromium completed all eight journeys against the exact final standalone amd64 server, **8/8 passed in 26.2 seconds**; its SHA256 matches the final embedded server below. An initial custom-port run had 7/8 passes because the existing print journey hardcodes port 8080; rerunning on the standard port with fresh isolated synthetic data passed. The earlier rc.2 Firefox/WebKit results remain historical; those engines were not rerun for this bounded installation change. Browser fixtures never accessed production data.

Final local artifacts replace the earlier files under `bin/installers`:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `PraxisRX-Setup-x64.exe` | 24,699,904 | `117AE4076FE6CA083195F651DB32F72D45E3B24EF692A21060D691CCA78DDE44` |
| `PraxisRX-Setup-x86.exe` | 23,785,472 | `8F87D31D89FD14F6F3D3771F1AD0E72433C6BEFD1770079427F25F0557264FEA` |

Embedded `PraxisRX 1.0.0-rc.3` server SHA256: amd64 `66427892E1F550F39198287BF0D2B4C1216DF0CAD2D0239C3DDA2CF5B3BB7EF0`; 386 `F81391A33FAA60F7514B8D61A793A3A2B332EC13229B1C734DE3BCB7A468F8BD`. The matching release manifests and `.sha256` files are beside the installers. Generated binaries, synthetic stores and test logs remain ignored in Git.

Physical Windows 10 installation, real Administrator/UAC setup, actual system hosts publication, LAN-client name resolution/trust, non-ACL volumes, cold boot, replacement physical host and print acceptance remain unverified. Use the [acceptance worksheet](INSTALLATION-ACCEPTANCE.md). The new friendly link is not automatic network-wide DNS registration, and the local encrypted phrase envelope does not replace separate operator custody for disaster recovery.

## Historical rc.2 automatic installation verification

Fresh checks on 2026-10-07, Windows/amd64 development host, Go 1.27.1, `CGO_ENABLED=0`:

- `deployment/build-installers.ps1` completed successfully. It built the embedded frontend (`index-Bm7hWoqo.js`), ran `go test ./... -count=1 -timeout=180s` and `go vet ./...` for both Windows/amd64 and Windows/386, then emitted both bundled installers. The 386 binaries and tests actually executed under Windows compatibility support on this host; this is not evidence of installation on a physical 32-bit Windows 10 computer.
- Both setup executables ran read-only `--version` and `--plan` successfully. Local/LAN plans verified selected same-drive folders, separated protected state, BitLocker disabled by default and explicit protection opt-in. These commands do not install services or change the host.
- Independent binary inspection verified x64/x86 PE machine types, GUI subsystem, exact embedded UAC/Windows compatibility manifest, the three-file ZIP whitelist, payload version/architecture, matching server SHA256 and third-party notices. Each installer contains its matching standalone server and requires no target-machine Go, Node or SQL Server installation.
- Native regression tests cover Home/Pro and Windows 10/11 policy without edition/build expiry, same-device backup, filesystem capability checks without an NTFS-name requirement, optional encryption and guard lifecycle, protected-state separation, old/new recovery and TLS interruption reconciliation. Real Windows file/directory handle tests verify bounded publication retries, no competing-file overwrite and retained prior data. Five consecutive 386 installer-package runs and five consecutive recovery/TLS publication runs passed after the transient-handle fixes.
- Independent review findings about untrusted setup-journal adoption, interrupted TLS publication and overly broad same-name firewall rules were fixed and covered by regression tests. Native authority checks reject untrusted existing files before privileged adoption/publication.
- Deployment security regressions passed; seven PowerShell deployment scripts parsed successfully. `git diff --check` found no whitespace errors.
- Current rc.2 browser verification: eight journeys passed in each of Chromium, Firefox and Windows WebKit, **24 successful journeys total** against the standalone embedded server and separate data/state directories. Firefox reported 1.3 minutes and WebKit 1.2 minutes. A first aggregate attempt exceeded the unchanged per-IP authentication limit while sharing one loopback backend; Firefox and WebKit were rerun with fresh isolated synthetic backends. No limiter or security setting was weakened. This evidence is separate engine runs, not a successful consolidated 24-test run.

Final local release artifacts:

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| `bin/installers/PraxisRX-Setup-x64.exe` | 24,568,320 | `5542F441D2822967AED158034C14128E3A6617F8B7BA15E375252B51353E1676` |
| `bin/installers/PraxisRX-Setup-x86.exe` | 23,672,320 | `94215552D83F0277053EC2E07A824EDF21491030A4905E1C14F55DFEC480A9E5` |

Embedded `PraxisRX 1.0.0-rc.2` server SHA256: amd64 `823784C3019875E6285AC3B51BE352AF272588DBF58CA928518A72B708800819`; 386 `0766708E38192B6C5FB9F32F004E1CF0D89A7F849D776816EEDB66F413D2870E`. Matching `.sha256`, architecture `release.json` files and `installers.json` are delivered alongside the artifacts. Generated binaries/logs/synthetic stores stay ignored in Git.

Administrator-only installation tests skip when elevation is unavailable. No real service installation, certificate-store trust, firewall mutation, interactive UAC approval, physical Windows 10 installation, real FAT/exFAT volume, cold boot, replacement physical host or printer acceptance was performed. Those checks remain on the [installation acceptance worksheet](INSTALLATION-ACCEPTANCE.md). Ordinary and dedicated computer deployment, same-disk backups, non-NTFS selected data/backup storage and optional BitLocker are the current supported application policy; physical acceptance is still required before patient use.

The remaining implementation, browser, performance and document measurements describe the historical rc.1 artifact; the acceptance checklist at the end follows the current flexible requirements. The previous benchmark and document render checks were not rerun as part of this installation change.

## Native implementation and contracts

The native test suite uses real SQLite transactions and authenticated HTTP handlers. `go test ./... -count=1 -timeout=180s` and `go vet ./...` pass on Windows/amd64 with Go 1.27.1 and `CGO_ENABLED=0`. The executable's bundled SQLite reports 3.53.4, with WAL, foreign keys and synchronous FULL enabled. The published OpenAPI 3.1 contract contains 184 operations; an integration test checks each operation against the actual registered Go route.

The tests cover:

- Separate authentication/session pipelines, CSRF, password/session races, temporary credential expiry and single use, current policy acknowledgement, delegation limits and last-administrator protection.
- Exact in-person guardian bindings, revocation, relationship isolation, signed clinical visibility, restriction ancestry, reviewed results, authorized attachments, and patient-scoped live invalidation without protected item identifiers.
- Transaction-time authorization before mutations and cached command replay; optimistic versions, idempotency, atomic audit/outbox writes, and actionable localized errors.
- Duplicate review and traceable merges, complete booking intervals, concurrent booking/room-entry attempts, Cairo date boundaries, cancellation, staff-recorded no-show, late attendance, required observations and distinct room entry/exit/finalization/task completion.
- Structured longitudinal history, signed records and amendments, physician-entered prescriptions, linked result review, follow-up/task retries, stock administration/consumption, quarantine/waste/adjustments and explicit discrepancies.
- Attendance charging once, optional advances, receipt verification, immutable allocations and releases, complete ledger summaries, approval-controlled refunds and over-refund refusal.
- Bounded pagination while preserving complete operational counts, active room context, financial totals and historical provenance; registry-only dashboard responses omit financial queries and all financial aggregate fields.
- Encrypted vault tampering, missing-key refusal, authenticated consistent snapshots, interruption/corruption handling, portable recovery, replacement key wrapping, instance locking, certificate-root preservation and slow-cloud/local-backup independence.
- Real SQLite capacity failure: safe storage-capacity error, preserved prior clinical data, and no partial domain/audit write.
- Genuine bilingual PDF/SVG, DOCX and XLSX output, immutable issued documents, bounded semantic PDF upload validation, growth-domain selection and independently validated reference-pack activation.

Administrator-only service/storage installation tests explicitly skip when the current Windows token cannot perform those operations. Unit tests of native service code and storage policy do not imply that clinic hardware has been installed or accepted.

## Browser workflows

Playwright runs against the compiled Go executable and embedded frontend, without a Vite proxy or mocked APIs. Chromium, Firefox and Windows WebKit execute eight journeys each: guardian registration/mobile keyboard access; clinical/room/task/cash/refund workflow across independent staff sessions; Arabic/English and independent theme preferences; registry and disabled offline commands; verified guardian visibility/live restriction/upload/download; the actual SVG/PWA/CSP integration; temporary-password/current-policy gates; and older clinical-history pagination.

The suite checks automatic physician patient/visit context after room entry and live assistant-task delivery after room exit, retaining the two-second visibility assertions. A consolidated Windows WebKit run exposed throttling of the client event-batching timer in a background tab; event invalidation now uses microtask batching with a stopped-workspace guard. Test timing attachments record the actual socket and task-fetch events. Clinical content and drafts remain memory-only; the service worker caches the public/static shell, excludes API requests, and supplies no offline clinical write queue. The tests refuse a backend that is not explicitly in development mode.

Final consolidated run: **24/24 passed**, eight each in Chromium, Firefox and Windows WebKit, with Playwright-reported elapsed time **3.8 minutes**. The tested executable has the final `322C3057...` SHA256 below and embeds `index-Bm7hWoqo.js`; no production source changes followed this run. Screenshots, timing attachments and retained traces remain local verification artifacts under ignored `web/test-results`; they contain synthetic fixtures. Arabic light, English dark, guardian mobile, doctor and secretary screens were visually reviewed.

## Performance

`go test ./internal/operations -run '^$' -bench BenchmarkClinicSearchSave100000Visits10Clients -benchtime=200x -count=1 -v` passed against 20,000 synthetic patients, 100,000 completed visits and 100,000 exited room sessions. Ten separately authenticated HTTP clients issued 200 search/save pairs with CSRF, resource versions and fresh idempotency keys.

Reference host: Windows/amd64, AMD Ryzen 5 7520U, eight logical CPUs, Go 1.27.1, SQLite 3.53.4, WAL/FULL. Search p95 was **58.41 ms**; observation-save p95 was **23.10 ms**. Aggregate concurrent pair time was 5.232259 ms. Sampled heap peak was 2.843 MiB; working set was 74.04 MiB and lifetime peak 127.8 MiB. Every measured request succeeded. See [benchmark method](operations-api.md#measured-searchsave-benchmark).

This measures local HTTP clients on the development host. Repeat on the actual clinic reference host with ten physical LAN HTTPS clients, and verify committed push propagation, before accepting the installation's performance target.

## Documents and standalone runtime

The Go PDF engine produced real A5 portrait and landscape files. Poppler rendered the pages; pdfplumber extracted exact logical Arabic and Latin text. Pypdf retained both scripts but its bidi heuristic reverses Arabic extraction order, so it is not a logical-string oracle. Unicode ActualText and shaped glyph outlines are preserved. This evidence supports digital rendering/search; manual Adobe/Chrome selection/search and physical A5 alignment remain acceptance gates.

The build embeds the React assets, local fonts, timezone data, API contract and third-party notices into `clinic-server.exe`. The native executable was built with `CGO_ENABLED=0`, `-trimpath` and stripped symbols. Its version command runs with Go and Node absent from PATH. The complete browser journeys exercise that standalone executable. Clean-Windows cold boot without development tooling remains a separate hardware acceptance check.

The final `PraxisRX 1.0.0-rc.1` binary is 31,372,288 bytes and embeds `index-Bm7hWoqo.js`. Its SHA256 is `322C3057D2CF460EC90C3423532404BF7EB47A9175B9310118E65D0BEAD22109`. The binary and SHA256 manifest are local artifacts in ignored `bin/`; a repeatable release build is provided by `deployment/build.ps1`. Source, dependency lockfiles and deployment scripts are preserved in Git; clinical databases, keys, recovery packages, development credentials, generated build output and browser traces are excluded.

## Installation acceptance still required

The software fails closed when required production configuration/protection is missing. Building this repository does not supply clinic branding, treatment references or infrastructure credentials. Before real patient use, the authorized installer must verify:

1. Actual bilingual clinic/physician identity and logo, fees, schedules/types/priorities/durations, policy versions, receiving channels, urgent-contact guidance and recovery custody.
2. The chosen Windows 10/11 computer and matching x86/x64 setup, selected writable data/backup directories (same disk allowed; NTFS and BitLocker optional), restricted dedicated service SID behavior, startup before sign-in and restart after failure/power loss. Check the SYSTEM storage guard only when required BitLocker protection is explicitly enabled.
3. Trusted LAN hostname/HTTPS on supported devices, native PWA installation, real wired-client responsiveness, WAN/tunnel loss and reconnection.
4. Initial encrypted snapshot, retention, disk-full/interruption drills, portable recovery on a replacement physical host, and upgrade/rollback with preserved data paths and keys.
5. Separate actual Cloudflare staff/guardian public origins and native tunnel service when enabled; real R2 credentials/restore when optionally enabled. R2 remains Disabled by default. Running SCM status alone does not prove tunnel connectivity.
6. Authentic versioned WHO/CDC packs with provenance, checksums and independent validation fixtures before growth activation. Unsupported/unvalidated calculations remain disabled.
7. Installed Word/Excel interoperability, manual PDF-reader search/selection, and a physical 100% A5 test print before a prescription template is published.

See [deployment](deployment.md), [backup/recovery](backup.md), [document/growth contracts](documents-api.md) and the [implementation ledger](IMPLEMENTATION.md). No production host installation, external provisioning, real patient import or physical print approval was performed in this development session.
