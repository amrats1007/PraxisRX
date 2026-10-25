# Clinic client removal recovery — 2026-10-25

The subsequent [volume-root follow-up](2026-10-25-client-removal-volume-root.md) supersedes the recovery bundle below after the clinic retry exposed an additional root-directory permission condition.

## Confirmed cause

The screenshot reference `ERR-A6E86C7257D5` exactly equals the first six bytes of SHA-256 for `retirement parent permits unrelated mutation`. It originates in the clinic client's final receipt-retirement parent validator. Final retirement is reached only after owned effects and network restoration have completed.

The validator rejected the ordinary Windows ProgramData `BUILTIN\Users` specific create/extended-attribute/attribute grant (`0x116`). A read-only regression against the actual Windows KnownFolder ProgramData reproduced the same error before correction, then passed after correction.

The screenshot's earlier network references `ERR-C77EC15B3818` and `ERR-0437BF841CD3` could not establish the underlying PowerShell failure. They are hashes of unknown diagnostic blocks, not structured Windows error codes. No speculative network mutation or retry-policy change was made.

## Correction and authority boundaries

- Resolve the real ProgramData KnownFolder and allow the ordinary specific grant only on that exact path and only for `BUILTIN\Users`.
- Retain trusted ownership and rejection of delete, child deletion, DACL/owner changes and generic write/full-control grants. Other ancestors retain the prior policy.
- Preserve protected marker/receipt DACLs, reparse refusal, exclusive marker creation, authenticated receipt inventory, pinned object identities and interrupted-removal recovery.
- Permission failures now include localized actionable copy plus quoted parent path, SID, access mask and ACE flags.
- Both client error-dialog entry points retain the raw error in a distinct random temporary `.log` file and show its path. Each file is bounded to 256 KiB on UTF-8 boundaries; write/close failures retain the original visible diagnostic, and cancellation creates no file.

The user approved the described limited ProgramData policy correction before it was applied. No installed ACL was changed.

## Verification

- Positive native regression demonstrated RED with the original error, then GREEN.
- Full `internal/clientsetup` tests passed. Descriptor fixtures reject dangerous rights, foreign principals, different/child/prefix-matching folders and untrusted ownership. A native occupied-name regression confirms exclusive marker creation preserves unrelated content.
- Diagnostic localization regressions demonstrated RED, then the full `internal/installertext` suite passed.
- Diagnostic logging regressions demonstrated RED, then focused/full `cmd/clinic-client-setup` suites passed. Coverage includes exact nested error bytes, language/path rendering, separate files, bounded UTF-8, unavailable storage, nil and cancellation.
- Full amd64 `go test ./... -count=1 -timeout=600s` and `go vet ./...` passed, process exit 0.
- 386 tests and vet passed for `internal/clientsetup`, `internal/installertext` and `cmd/clinic-client-setup`; log: `.local/client-uninstall-20261025/verify-386.log`.
- Independent read-only review found no actionable blocker in the scoped parent-validator correction and tests.
- Changed tracked sources pass `git diff --check`.

## Delivered recovery bundle

`bin/installers/client-removal-fix/PraxisRX-Client-Removal-Fix.zip`

SHA-256: `4749156fb4e13dd63aef029f801a538c2bce7151198dce855a356870fe5394c6`.

Contains exactly the x64/x86 corrected client tools, `Remove-PraxisRX-Client.cmd`, bilingual `README.txt`, and `SHA256SUMS.txt`. The launcher selects the architecture and invokes `--uninstall`; the tool retains its administrator-elevation and removal-confirmation prompts. Removal uses the affected computer's existing authenticated receipt and needs no adjacent connection kit.

Both PEs were built from corrected source and independently checked with the production verifier's architecture, GUI-subsystem and elevation/compatibility-manifest validation. ZIP member names, bytes, CRCs and SHA-256 sums were checked. Machine-readable evidence is alongside the ZIP in `package-verification.json`; build/package helpers remain in `.local/client-uninstall-20261025/`.

Executable SHA-256 values:

- x64: `ec2f82d7ea5f5f7a26ae55116990ce949dc3451010ca1e4d7de6c96e84a5b5c3`.
- x86: `68e77fad022549bf3de38ef7ff10c503c140c4f536efdb60acab8c9b706d7f85`.

This standalone recovery bundle contains no clinic manifest or certificate. Existing canonical installers and host-specific ZIPs were not republished. Product version remains 1.0.0. Delivered tools were not run for installation/removal; no real clinic-device acceptance, live network/trust/service/ACL mutation, clinical-data change, commit or push is claimed.
