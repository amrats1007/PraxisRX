# Clinic client installer UI verification — 2026-10-25

The later [installer consistency correction](2026-10-25-installer-consistency-correction.md) supersedes these artifact hashes and records the installed-compatible frontend scope.

The user approved direct implementation of the comprehensive client-installer design treatment. Product version remains 1.0.0. This report supersedes the installer/client artifact hashes in the earlier permission-repair report.

## Delivered behavior

- Canonical host brand assets, area-filtered premultiplied rasterization, gradient badge, bundled Noto Sans Arabic/Inter faces and measured Arabic text slots. Per-thread DPI awareness and window DPI changes preserve input and selection.
- Fresh clients show Install. Authenticated existing receipts show Repair/Remove; interrupted removal shows Continue removal and blocks repair. Receipt failures remain errors. Missing external packages still permit authenticated offline removal.
- Friendly adapter dropdown with GUID binding retained internally. Multiple adapters require an explicit selection for manual configuration. Automatic mode keeps the current DHCP or static configuration and displays a four-line observation summary.
- Manual address fields appear only after explicit selection. Suggestions come only from suitable observed addresses/routes; the host address is never suggested for the client. Gateway is optional; empty manual DNS means automatic DNS. Raw drafts remain per adapter through language/theme/DPI rebuilds. Existing repair uses its exact recorded network plan.
- All application prompts use localized themed dialogs: startup errors, trust/address confirmations, adoption, removal, cleanup and completion. Details remain selectable and scrollable, with no always-visible native scroll arrows. Cancelling trust/address/removal cannot report completion. Declining optional adoption after installation retains the successful core result.
- Escape dismisses an open adapter list, closes an idle main form and cannot invoke removal. Staged tool receipt verification and removal share the same native lock after the installed parent exits.

## Verification

- Full amd64 `go test -buildvcs=false ./... -count=1 -timeout=600s`: all packages passed.
- Full amd64 `go vet -buildvcs=false ./...`: passed after replacing the DPI-message uintptr conversion with the existing native memory-copy API. The final client package regression suite was rerun and passed after this correction.
- 386 `go test -buildvcs=false ./cmd/clinic-client-setup ./internal/clientkit ./internal/clientsetup -count=1 -timeout=300s` and matching vet: passed. Prior native permission-repair verification covers the unchanged platform correction.
- Native tests cover selected font faces/pixels, measured Arabic slots, checkbox/combo keyboard behavior, summary formatting, dialog bounds/long selectable details, Enter/Escape/close, owner state/focus restoration, external destruction and WM_QUIT preservation, receipt-derived actions, per-adapter drafts, cancellation and staged verification locking.
- Optional synthetic captures exercised Arabic/English, light/dark, automatic/manual, existing/removing/offline/multiple-adapter states and representative 200% rendering. Main/dialog images are in `.local/client-installer-design-20261025/after-01/`; the finalized seven-state lifecycle matrix passed separately and is in `after-02-lifecycle/`. Root and independent visual review found no visible clipping/overlap in the inspected captures. These are native HWND/control captures with synthetic data; they never load real receipt recovery or perform installation effects.
- Built both client tools and both compatible host installers. `deployment/verify-installers.py` passed PE architecture, elevation manifests, exact embedded allowlists, hashes/sidecars, release metadata, current frontend bytes and default policies. All four verifier unit tests passed.
- 1,569 source/resource input hashes were identical before and after building. Build base HEAD was `cc44daee`; current uncommitted task changes were included.
- `git diff --check`: passed.

## Artifacts

All paths below are relative to `bin/installers/`.

| Artifact | SHA256 |
| --- | --- |
| `PraxisRX-Setup-x64.exe` | `cbf50eeb249d6a77e6fd25c5bdd006acd27933da683af09c16683b5ba36f55e3` |
| `PraxisRX-Setup-x86.exe` | `a699356d05c65a82d22d5e692c264a2b7137a534e19fba379b39fef5cf95d222` |
| `client-tools/PraxisRX-Client-Setup-windows-x86.exe` | `b313c74ecdcbf823026ba20f030be725e082327efb8efdd4282f48e802a2f865` |
| `client-tools/PraxisRX-Client-Setup-windows-x64.exe` | `63057fe2943d7d01534c980bef998fb074c9b1150251c58d5eef201797fa197d` |
| `clinic-client/PraxisRX-Client-Package.zip` | `20c73143bed8da33b540fca9b728b84c2204a41fefb2c21708edf1b11128067f` |

The host installers retain the exact installed-compatible server payloads:

- amd64: `63a5b958669a0d1f5c4cb2831fa53d623f0eddcb2552e9e61ddb00114f5e0740`.
- 386: `761bb9883e85015ffd753d2c09eb36d4ae1711a02263cffb2cafe0bdea1c51c1`.

## Complete public clinic ZIP

`bin/installers/clinic-client/PraxisRX-Client-Package.zip` was produced with `clientkit.BuildPackage` from the earlier byte-identical copy of this host's public package and the freshly built x86/x64 client tools. Validation confirmed exactly five allowed public members, executable equality with the canonical tools and unchanged manifest/certificate identity. The generated README explains the revised network flow.

- Origin: `https://PraxisRX:8443`.
- Host IPv4: `192.168.1.7`.
- Root certificate DER SHA256: `0c78c87c1df14dc633ede4f7c6fea22afb4dba48957a3808d594b7cdd1ffc48e`.
- Copied original public ZIP SHA256: `11c521509008c2f82001d9e6d87f4c9b61f6fbb5f335b6c7b531d43f0e835b51`.

Copy this new ZIP to the client, extract all files and run the architecture-matching executable from the extracted directory. The complete package is specific to this clinic host; the generic client-tools EXE alone remains insufficient.

## Scope and evidence

No delivered installer EXE was launched, and no live trust, networking, installed ZIP, ACL, service or clinical-data mutation was performed for this design work. Real clinic-device installation/upgrade acceptance is not claimed. The existing receipt-owned executable is not migrated by a repair; client upgrade policy remains unchanged.

Logs, source snapshots, public-package refresh helper and progress ledger are under `.local/client-installer-design-20261025/`. Matching-release packaging uses the preserved payloads and helper under `.local/clientsetup-permission-repair-20261025/`.
