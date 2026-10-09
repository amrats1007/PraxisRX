# Local uninstall implementation plan

> **For agentic workers:** Use focused subagents for independent platform, coordinator and native UI work, with independent review before final verification. Each task carries a failing behavioral test before its implementation.

**Goal:** Provide locally confirmed services-only and full uninstall on the host computer only, in local-only or LAN mode.

**Architecture:** A worker-owned setup proposal binds retained state to native service/file handles. The coordinator persists deletion progress and calls a pinned file inventory; the GUI only handles copied summaries and consent.

**Tech stack:** Go, existing Win32 native UI and Windows APIs; no new target dependencies.

**Spec:** `docs/superpowers/specs/2026-10-09-local-uninstall-design.md`.

## Constraints

- Windows 10/11, amd64/386; no mandatory NTFS/BitLocker. Version 1.0.0; canonical `bin/installers`.
- Run on the host locally; no network-client cleanup, remote orchestration or real host uninstall during development.
- Preserve the current uncommitted scrolling correction and its tests.
- Work in the existing checkout so the prior authorized fixes remain included. No branch reset, cache cleanup or deployment.
- Higher-priority session instructions authorize implementing this requested feature and continuing after scope clarification; do not add repeated implementation-approval gates.
- Cache/temp/logs belong under ignored `.local`; no default `.cache` writes.

## Review focus

1. A changed/missing service after consent must not cause wrong-service deletion or false success.
2. A path replaced with a junction/hardlink or new child during removal must preserve unrelated files.
3. A failure after deleting data must not restart the clinic, and retries must remain attributable.
4. A computer without authenticated host authority must receive no uninstall proposal or effects.
5. Cancel, default Enter, UI failure or UAC relaunch must never begin deletion.

## Task 1: Native pinned inventory

Files: new `internal/platform/uninstall_files_windows.go` and fixture tests, with portable type definitions if needed. No edits to permission-repair behavior.

Interface produced: `UninstallRoot{Path string, Private bool}`, `UninstallEntry{Path string, VolumeSerialNumber, FileIndexHigh, FileIndexLow uint32, Directory bool}`, `PinUninstallFiles(ctx context.Context, roots []UninstallRoot) (*UninstallFiles,error)`. Methods: `Entries() []UninstallEntry`, `ReadFile(ctx,path,maxBytes) ([]byte,error)`, `Verify(ctx) error`, `Delete(ctx,path) error`, `Close()`. Deletion is allowed only for an entry captured by that instance, checked against all surviving children and ancestors. Caller coordinator derives roots from authenticated plans; CLI paths never enter this API directly.

- [x] Write/run failing fixture tests for pinned children-first deletion and refusal of replacement/reparse/hardlinks/new entries.
- [x] Implement native file/ancestor pins, bounded enumeration and reads, live survivor identity checks and handle deletion.
- [x] Test read-only/locked failures and preserved outside files; run focused tests on both architectures.
- [x] Independent read-only review of destructive boundaries.

## Task 2: Authenticated coordinator and local effects

Files: new `internal/setup/uninstall.go`, `uninstall_windows.go`, `uninstall_files_windows.go`, `uninstall_effects_windows.go` and tests; localized errors remain GUI-owned. Existing installation reconciliation re-registers absent authenticated services after services-only removal.

Interfaces produced: `UninstallMode string` with `UninstallServices="services"`, `UninstallFull="full"`; `UninstallOptions{Mode UninstallMode}`; `UninstallSummary{Role string, LAN bool, Mode UninstallMode, Services, DeletePaths, RetainedPaths, Artifacts []string}`; `UninstallResult{Completed, Remaining, Retained []string}`. `InspectUninstall(ctx context.Context, loc Locations, opts UninstallOptions) (*UninstallProposal,error)`, with `Summary() UninstallSummary`, `Apply(ctx context.Context, progress func(string)) (UninstallResult,error)`, `Close()`; platform-specific native discovery supports both Program Files architectures. A generic injected effects seam must cover all irreversible actions without real host mutation in tests.

- [x] Write/run failing controller tests for both modes, no apply before consent, missing/guard-only services, failure ordering, retry and host-only eligibility.
- [x] Authenticate pinned journal/runtime/release and services, maintain private retry receipt, freeze/stop/instance-lock, exact artifact cleanup and ordered pinned local deletion.
- [x] Host authority is mandatory; remove client/browser cleanup, client options and personal trust/shortcut discovery. Preserve authenticated host retry.
- [x] Implement safe retry/partial result, expired exact certificate matching, cloudflared binding or explicit retained unsupported artifact.
- [x] Verify source/environment fixtures for both architectures; independently review coordinator contracts and failure paths.

## Task 3: Native UX and entry

Files: new `cmd/clinic-setup/uninstall_windows.go`, `uninstall_dialog_windows.go`, `uninstall_session_windows.go` and tests; modify `wizard_windows.go`, `localization_windows.go`, optional dialog/snapshot helpers only as needed. Preserve all existing scroll fixes.

Consumes Task 2 proposal interfaces. Supplies GUI `runUninstall` and explicit `--uninstall` route. Actual apply remains on its owning worker OS thread. Add a visible native Uninstall action; retain is the default mode; full requires a separate actual-path summary and explicit action, while cancel/default Enter do not authorize it.

- [x] Write/run failing flow and hidden-native tests for retain/default cancel, full explicit consent, host-only eligibility, client-option rejection, elevation argument preservation and UI/progress failure.
- [x] Implement native selection, copied worker summaries, responsive progress, distinct completion/partial-failure result and no frontend launch.
- [x] Add synthetic previews and check Arabic/English, light/dark, narrow/DPI layouts and destruction cleanup.
- [x] Independent review of consent and thread boundaries.

## Task 4: Integration and delivery

- [x] Resolve interface/ownership conflicts and review the complete change.
- [x] Run appropriate fresh complete Go tests/vet on Windows/amd64 and Windows/386; production frontend checks only if frontend changes.
- [x] Rebuild canonical installers, retaining version 1.0.0; verify PE/GUI manifest, payload, server versions/digests/notices and checksum sidecars.
- [x] Update Arabic installation/deployment/verification guidance with both modes, host-only scope and disposable-host acceptance.
- [x] Return delivered binaries and current verification limitations without performing real uninstall.
