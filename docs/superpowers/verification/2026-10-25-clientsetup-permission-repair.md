# ClientSetup permission-repair correction — 2026-10-25

The subsequent [clinic client installer design verification](2026-10-25-clinic-client-installer-ui.md) supersedes the installer/client artifact hashes below and preserves these server payloads.

## Cause

A completed LAN installation creates `Program Files\PraxisRX\ClientSetup\PraxisRX-Client-Package.zip`. Opening protected folders through Explorer's Continue action can add a personal FullControl ACE. The installed application directory had exactly one such personal grant, Administrators ownership and the expected service read grant. The generated ClientSetup directory and ZIP inherited that descriptor, and no unrelated contents were present.

The ordinary startup authority validator correctly rejected extra personal access. Its existing repair fallback then failed because the generated ClientSetup directory was missing from the repair path policy. The authority-only collector also did not select the generated ZIP below that directory.

## Correction

- Admit only the exact inherited ClientSetup directory, generated ZIP and numeric `.setup-*.pending` publication files.
- Pin ZIP/pending contents as immutable; they do not become readable retained configuration or release authority.
- Inspect all immediate ClientSetup children before consent, so unrecognized files/directories still fail closed.
- Preserve owner/token binding, exact personal-ACE removal, protected root checks, service maintenance, namespace/identity pins, reparse/hardlink rejection and size bounds.

## Verification and compatible artifacts

- New regressions reproduced the original directory rejection before the fix, then passed with existing permission-repair regressions. They exercise native authority/full inventory, immutable write/rename blocking, ZIP-only grant detection, clean inherited descriptors and foreign-child refusal.
- Independent read-only review found no actionable issues.
- amd64: full `go test ./... -count=1 -timeout=600s` and `go vet ./...` passed.
- 386: `go test ./internal/platform ./internal/setup ./cmd/clinic-setup ./cmd/clinic-client-setup -count=1 -timeout=600s` and matching `go vet` passed.
- Rebuilt both client tools and both host installers from the corrected source. Reused the exact existing server payloads, preserving the server version/hash required by the installed 1.0.0 resume contract. The x64 payload SHA256 matches the installed public release descriptor: `63a5b958669a0d1f5c4cb2831fa53d623f0eddcb2552e9e61ddb00114f5e0740`.
- `deployment/verify-installers.py` passed for all four final artifacts, including current frontend/policies, exact payload allowlists, architecture/manifests, SHA256 sidecars and release metadata.
- `git diff --check` passed.

| Artifact under `bin/installers` | Final SHA256 |
| --- | --- |
| `PraxisRX-Setup-x64.exe` | `5727693d130a002e706c37a11b652e9e385822705b230e89d2eec93d756bd9b4` |
| `PraxisRX-Setup-x86.exe` | `cfe40e981178ca994481949d87b06f3ed7e7b2569aef6555c9acb620bbead702` |
| `client-tools/PraxisRX-Client-Setup-windows-x64.exe` | `e3e0beedcfd9c4373c0e3e70ee30faa2b4e6a985e308451dcc21438cce6f5860` |
| `client-tools/PraxisRX-Client-Setup-windows-x86.exe` | `a0385b65df623d6fa01d828930fa0fc432ed00c8d828c8cca7ce04bed9a61cfe` |

## Existing host and client ZIP

No installed ACLs, configuration or clinical data were modified by this work. The service remained running. The current tool token could not read protected ProgramData/control files or the installed server EXE, so no live privileged repair or GUI acceptance is claimed. The corrected installer retains the normal administrator/repair confirmations and service maintenance workflow.

A byte-identical copy of the installed host's complete public client package is available at `.local/clientsetup-permission-repair-20261025/PraxisRX-Client-Package.zip`, outside the protected installation directory. Verified exactly five allowed public members, public-root DER SHA256 against manifest and both original client executable hashes. ZIP SHA256: `11c521509008c2f82001d9e6d87f4c9b61f6fbb5f335b6c7b531d43f0e835b51`.

Build/test logs, matching server payloads and machine-readable installed-compatibility/copy reports are in `.local/clientsetup-permission-repair-20261025/`.
