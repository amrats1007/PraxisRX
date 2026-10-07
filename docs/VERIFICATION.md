# Historical rc.1 verification and current rc.2 checks

Historical rc.1 verification date: 2026-10-07, Africa/Cairo. The evidence and artifact hash below belong to rc.1; current rc.2 replaces the restrictive deployment policy and adds an automatic installer. Read the current rc.2 entry for new checks. Clinical production acceptance additionally requires the installation checks below. Development fixtures are explicitly synthetic, loopback-only, and stored under ignored `.local` paths; they are never production seed data.

## Current rc.2 automatic installation verification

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
