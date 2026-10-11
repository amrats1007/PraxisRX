# Offline installer update implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Update an authenticated clinic host from a newer offline installer with verified backup, durable resume and safe rollback, retaining product version 1.0.0 until the user explicitly requests a new release.

**Architecture:** A pure setup coordinator orders durable native effects. A transaction-bound local archive restore reuses the existing authenticated backup format without replacing recovery authority. A protected maintenance reference and barrier stop client/background writes until an irreversible commit boundary.

**Tech Stack:** Go 1.27.1, SQLite, Windows SCM/DPAPI/native pinned file authority, existing native Arabic/English wizard, PowerShell packaging.

**Spec:** `docs/superpowers/specs/2026-10-11-offline-installer-update-design.md`

## Global constraints

- Product, server, installer, client and real package version remain `1.0.0`; higher versions exist only in synthetic test data. No automatic version bump, including after clinic installation.
- Windows 10/11, x86/x64; optional BitLocker; selected local data and backup volumes retain the flexible filesystem policy.
- Never run an actual installer, update, restore, service, firewall, trust or network mutation on the development or real clinic installation; tests use injected effects and owned temporary fixtures.
- Keep all original accounts/records, selected paths, runtime keys, TLS, recovery package and phrase. A rollback is never allowed to overwrite records entered after either durable commit boundary.
- Offline file input only; no network download, remote client update, downgrade or cross-architecture conversion.

## Review focus

- WAL writes after attempted target startup always require checkpoint restoration on pre-commit rollback.
- Export owns its instance lock; parent reacquires after exit and releases before service startup or directory renaming.
- The legacy server lacks a maintenance gate; record rollbackCommitted before any attempt to restart it.
- A missing/corrupt barrier with an active journal reference blocks both requests and background writers.
- Recovery binding is original immutable authority; changing the current release hash never invalidates the saved phrase.

## Files and shared interfaces

`internal/setup/update.go` owns exported `UpdateRelease`, `UpdateSummary`, `UpdateResult`, `UpdateProposal` and internal `updateManifest`, `updateDependencies`. `UpdateProposal.Summary() UpdateSummary`, `.Apply(context.Context, func(string)) (UpdateResult,error)` and `.Close()` mirror existing uninstall proposal custody. `updateDependencies` supplies `verify`, `save`, `step`, `close`; `step(context.Context,*updateManifest,string) error` must be idempotent and record artifact-level intent/completion through its native persistence helper. The manifest includes version/id/plan/source/target, immutable original journal/runtime/release bytes and recovery binding, owned object evidence, original SCM evidence, archive/stage/restore/failed paths, intent/done maps and commit/rollback boundaries.

Native entry `InspectUpdateNative(context.Context, Locations, []byte, func(context.Context,Plan,[]byte)([]byte,error)) (*UpdateProposal,error)` performs no host mutation and retains mutex/handles until close. `InspectUpdateSummary` is a read-only wizard snapshot. Native publication uses authority-checked original object identities and durable per-file intent, not ordinary recursive pathname replacement.

`platform.UpdateBarrier` has `Version int`, `ID string`, `TargetVersion string`, `TargetSHA256 string`, `Phase string`, `Token string`. It is stored as `ConfigDir/update-state.json` transaction data; `platform.ReadUpdateBarrier(configDir string) (*UpdateBarrier,error)` reads the bounded private active journal reference `activeUpdateID` and matching barrier fields. Native manifest uses these same JSON fields in addition to its own fields. Stable install without an active reference returns nil; a pending reference with absent/malformed/mismatched barrier fails closed. Nonce/token is private readiness authority, not a recovery phrase.

`platform.ReleaseDescriptor` has `Version string`, `Architecture string`, `SchemaVersion int`, `MinSchemaVersion int`, `MaxSchemaVersion int`, `UpdateProtocol int` with lower camel JSON names. Version includes `PraxisRX ` prefix to match existing release metadata. Target protocol is 1 and schema is 1. CLI `release-info` describes the executable without opening clinic state. The current server/version source remains unchanged.

### Task 1: Machine-bound local checkpoint verification and data-only restore

**Owner:** local-restore implementer. **Files:** new `internal/platform/update_restore.go`, tests; focused refactor of `recovery_restore.go` if shared parsing is needed. No setup/app/UI edits.

**Interfaces:** Produce `VerifyLocalUpdateArchive(ctx context.Context, archivePath, originalStateDir string, development bool) error` and `RestoreLocalUpdateArchive(ctx context.Context, archivePath, destination, originalStateDir string, development bool) error`. Unwrap original backup/runtime keys, authenticate recovery tag/archive and compare the archived runtime key to the original. Restore database and blobs only into an empty directory; preserve original wrapped key/package/tag/TLS bytes and reject mismatched keys, invalid archive, populated destination and redirects. Any verification plaintext staging stays inside the protected original-state/checkpoint namespace and is safely cleaned by exact owned identity. Production passes development=false; no inferred downgrade to development wrapping.

- [ ] Write failing behavioral tests using actual encrypted exports and temp directories: manual phrase not supplied, identical original key bytes, complete blob/database restore, wrong original state rejected, tampered/missing object rejected, existing destination retained, cancellation retained.
- [ ] Run affected tests and inspect expected failures before implementation.
- [ ] Implement shared archive validation plus the two transaction-bound helpers; public portable restore semantics remain unchanged.
- [ ] Run platform recovery/backup/update tests and vet. Expected: pass, no real host effects.
- [ ] Report changed files and RED/GREEN evidence for task review; root commits after reviewing staged scoped files.

### Task 2: Release description and maintenance barrier

**Owner:** server implementer. **Files:** new `internal/platform/update_barrier.go`, `release_descriptor.go`, tests; `internal/app/update_maintenance.go`, focused `app.go` hooks/tests; `internal/store/store.go` exported schema constant; `cmd/clinic-server/main.go` release-info dispatch; `deployment/build-installers.ps1` descriptor manifest. No setup/wizard/recovery-restore edits.

**Interfaces:** Produce descriptors/barrier readers above and `GET /api/v1/public/update-readiness` available only to authenticated loopback probes under maintenance. Return expected release/schema and read-only DB/key/recovery/backup readiness; reject all other app routes, streams and static paths while pending. Hook `Background` and any other background writer gate. Load barrier/reference from the runtime config parent (explicit config-directory hook), never an inferred arbitrary data directory. Native coordinator will write `activeUpdateID` into setup journal and matching top-level fields into update-state.json.

- [ ] Write failing tests for no active update, active/missing/corrupt/mismatched barrier, wrong/non-loopback readiness token, requests blocked, background work blocked, release after durable commit, and app Version remains 1.0.0.
- [ ] Run RED checks before implementation.
- [ ] Implement metadata command before config/state access; add schema bounds/protocol 1 and identical packaging metadata without a version bump.
- [ ] Implement maintenance gating and probe with no clinical data or secrets in replies/errors. Target-start initialization permitted by protocol but periodic mutation waits until release.
- [ ] Run affected platform/app/server tests and vet; report RED/GREEN evidence and exact hooks.

### Task 3: Pure eligibility, durable coordinator and recovery binding

**Owner:** root. **Files:** new `internal/setup/update.go`, `update_release.go`, tests; focused `install.go`, `recovery_phrase.go`, existing/journal tests.

**Interfaces:** Produce proposal/manifest/dependencies above, `UpdateRelease` validated from protected source metadata and verified target payload, `CompareUpdateVersions(a,b string)(int,error)`, and optional `journal.RecoveryBinding string`, `journal.ActiveUpdateID string`. Recovery binding falls back to old plan/hash derivation for legacy records; source authority validates it before current digest changes.

- [ ] Write failing tests for semantic numeric/prerelease precedence, target same version/hash open, equal version/different hash refusal, lower/architecture/schema/protocol refusal, incomplete install refusal.
- [ ] Write failing state-machine tests for backup failure preventing publication, per-step save-before-effect, target-start intent causing restore, failed pre-commit target returning rollback outcome, post-commit retry never restoring, legacy rollback restart boundary, cancellation/retry, retained original recovery binding.
- [ ] Run RED then implement coordinator step sequence: stage, freeze-stop, export-checkpoint, maintenance, publish, start-verify, commit, finish; rollback: stop, restore-files/data, rollback-commit, restore-service-state, finish.
- [ ] Run setup tests/vet and independently review manifest parser limits, state invariants and existing resume compatibility.

### Task 4: Native authenticated update effects and ownership integration

**Owner:** native implementer, after Task 3 type declarations are available; run concurrently with isolated Task 1/2 files. **Files:** new `internal/setup/update_*_windows.go` and native fixture tests; narrow guards in `native_windows.go`, `uninstall_windows.go`, `permission_repair_windows.go`, `uninstall_inventory_windows.go`. Do not edit Task 3 core or wizard files.

**Interfaces:** Implement InspectUpdateNative/InspectUpdateSummary and native dependencies for Task 3. Use `platform` local restore and descriptor/barrier interfaces from Tasks 1/2. Retain original SCM evidence via existing strict SCM helpers, record freeze/stop/start and restore exact original start/running state; tolerate absent optional guard, refuse missing clinic registration until matching setup restores it.

- [ ] Write RED native fixtures for private receipt parsing, source executable/manifest/journal binding, substituted file/hardlink/reparse refusal, publication/resume between rename effects, service evidence changes and update namespace ownership.
- [ ] Implement protected stage/checkpoint/history receipt, pinned checked copies/publications and durable artifact evidence. Archive: BackupDir/updates/id/pre-update.zip. History: ConfigDir/updates/id. Old exe: .rollback-id. Restore/failed data: exact sibling names from spec; no recursive delete of a pathname tree.
- [ ] Let old export own data lock; reacquire afterwards. Check staged `release-info` without using caller-writable source. Validate original generated/manual recovery and save stable binding. Recheck SCM and paths before mutation. Set active reference before target launch and maintain until finish.
- [ ] Implement data-only archive restore and exact state preservation including legacy data/state layouts; restore original directory authority/service access and durable rename intents before rollbackCommitted. Target/old start attempts release instance lock; all post-boundary retries cannot restore again.
- [ ] Extend uninstall ownership only by authenticated exact history/object evidence, preserve unknown objects, expose retained failed data in full-removal inspection. Block install/uninstall/repair during pending update; do not weaken existing validators.
- [ ] Run native fixtures for amd64/386, vet, report evidence; root integrates and task reviewer checks source-to-state custody.

### Task 5: Native wizard integration and localized results

**Owner:** root. **Files:** new `cmd/clinic-setup/update_windows.go` and tests; focused wizard startup/action/worker/status and localization files.

- [ ] Write RED fixtures for install/resume/open/update/retry/refusal selection, displaying actual installed/target versions and backup path, no same-version silent update, and worker custody/close cancellation.
- [ ] Add read-only startup eligibility snapshot; retain existing uninstall/open and credential handling. Inspect/confirm/apply/close update lives on one worker OS thread; UI only sees copied summaries/progress and never uses native proposal handles.
- [ ] Wire safe update confirmation, actual progress, completion/rolled-back/incomplete results and reopen recovery after crash. Do not open clinic before completion or after originally stopped state. Keep old versions' visible 1.0.0.
- [ ] Run clinic-setup tests for amd64/386 and existing relevant wizard preview regressions.

### Task 6: Integration review, canonical packages and evidence

**Owner:** root plus independent reviewers. **Files:** affected docs/deployment/verification and plan progress; build outputs in bin/installers (ignored).

- [ ] Review completed task diffs independently, fix material findings with reproducing tests, then run full Go tests and vet on amd64 and affected/full compatible 386 suites. Use repo-local caches and approved execution when sandbox prevents loopback/native synthetic fixtures.
- [ ] Verify current Version and client/OpenAPI/package versions remain 1.0.0; parse deployment scripts; build canonical x86/x64 host/client installers and inspect PE/payload SHA256/version/schema/protocol.
- [ ] Run affected frontend/browser checks only if frontend changes or embedded web rebuild requires them; existing frontend source is not part of this feature.
- [ ] Record successful software evidence separately from unperformed other-PC/physical clinic-host update acceptance; document offline operation, version freeze, update backup and interruption/rollback limitations.
- [ ] Commit scoped source/docs after final independent review; keep attached feature worktree as reviewable result. No push, merge or real installation.
