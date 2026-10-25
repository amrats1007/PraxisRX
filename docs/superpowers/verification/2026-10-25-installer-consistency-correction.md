# Installer network, language and heading correction — 2026-10-25

The later [network control paint correction](2026-10-25-network-control-paint.md) supersedes the artifact hashes below while preserving this release scope.

## Result

The reported host error was the deliberate Public-profile guard, not an implicit profile conversion. Windows classified the selected adapter as Public, while clinic hosting uses Private/Domain firewall profiles. The unchecked consent is preserved. The form now displays the selected-language requirement inline and disables Approve until explicit consent or selection of an eligible adapter. Its final validation and backend guard remain intact. Disabled modal actions now use the established muted palette.

A shared display formatter covers both installers. Known network/native/client causes receive actionable Arabic/English copy. Unknown foreign prose receives a selected-language explanation, stable ERR reference and bounded literal paths/URLs/IPs/identifiers/hashes/error codes. Host private-value redaction precedes evidence extraction. Nested error constructors, ordinary errors/status, startup repair, removal results/items and client missing-package errors use the selected presentation language. Internal raw diagnostic/receipt contracts remain intact. Gateway/profile captions and language tooltips were normalized; Arabic diagnostic prose uses the bundled Arabic font and RTL, while ASCII-only technical details retain Latin/LTR.

Shared native visible-ink measurements remove font-leading gaps without shrinking text. Both main forms, generic dialogs and custom network/removal forms use compact heading groups. Native pixel checks verify a 2–6 logical pixel title/subtitle gap across languages/scales. Subtitle/body widths reserve close-button space, including wrapped lines. Native accessibility, text selection, fonts, scrolling, ownership and cleanup remain intact.

## Verification

- Semantic RED reproductions captured the original enabled Public approval, 29–31px normal-scale title gap, raw nested English error, untranslated removal item, path/prose evidence leak, spaced-path instability, lost HRESULT, Arabic detail font, disabled-button paint and close-gutter overlap before their fixes.
- Final full amd64 and 386 suites passed for both native installer commands. Shared `internal/installertext` and `internal/installerui` full suites passed on both architectures. Full amd64 `go vet ./...` and applicable 386 vet passed.
- Actual native captures and tests cover Public opt-in/revocation/adapter changes, selected-language error constructors, private-value redaction, unknown/wrapped/joined causes and literal evidence, repeat/language-switch stability, hexadecimal codes, bundled font selection, heading pixel gaps, long text/close gutter, disabled action pixels and GDI/native-label cleanup.
- Final synthetic capture matrix passed under `after-final-02/`: Arabic/English, light/dark, host main/network/errors/completion/removal and client lifecycle/confirmation/error states, with representative 200% views. Root and independent visual review found no remaining confirmed issue in inspected final captures.
- 854 native source/resource inputs were unchanged during final tests and build. The temporary embedded source server ZIP was restored exactly. `git diff --check` passed.
- Rebuilt both client tools and both host installers. Explicit matching-release validation passed architecture, PE/elevation manifests, exact embedded ZIP allowlists, executable bytes/hashes, sidecars, release metadata, default policies and notices. The complete public ZIP contains exactly five allowed members, current client tools and unchanged host manifest/root identity.

## Release scope: installed-compatible server

The separate active calendar task changed `web/dist` during this work. The default current-source verifier correctly reports that the retained server frontend is older than that concurrent build. No unrelated frontend changes were reset or repackaged, and no version was invented to replace the installed 1.0.0 release.

These artifacts are explicitly **installer corrections compatible with the installed server**, preserving the exact previously verified server payloads:

- amd64: `63a5b958669a0d1f5c4cb2831fa53d623f0eddcb2552e9e61ddb00114f5e0740`.
- 386: `761bb9883e85015ffd753d2c09eb36d4ae1711a02263cffb2cafe0bdea1c51c1`.

The task-local matching verifier retains every normal check except the frontend comparison basis, which instead requires these exact server hashes and the prior verified 29-file frontend provenance. Its report explicitly states `frontendMatchesCurrentBuild=false`, `serverPayloadsPreserved=true` and the concurrent scope. The production verifier was not changed. Independent read-only review accepted this scoped verification. This does not claim inclusion or acceptance of the newer calendar work.

## Final artifacts

| Artifact | SHA256 |
| --- | --- |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x86.exe` | `e4b6e765587c154802b0c000c07b729283cffea685879f36e5666e502f2e7a98` |
| `bin\installers\client-tools\PraxisRX-Client-Setup-windows-x64.exe` | `0a29c1c55257480ff3b834501c9208ae3b8996036f45fad234b30d52d23a291f` |
| `bin\installers\PraxisRX-Setup-x64.exe` | `10ade7a1572f8a827cbdcf1300efca84d2d32d8e13130c85a6f57d9b980d8c10` |
| `bin\installers\PraxisRX-Setup-x86.exe` | `7c68b868b14c382530b6f80d4c9465d1c09bb55bfdcaabacaf721f542bba2a99` |
| `bin/installers/clinic-client/PraxisRX-Client-Package.zip` | `158e79b2195a08fe7d34dc47179ebd7246245cfd50f826b94522b68ee25dd985` |

The client ZIP is specific to this host: `https://PraxisRX:8443`, IPv4 `192.168.1.7`, public certificate DER SHA256 `0c78c87c1df14dc633ede4f7c6fea22afb4dba48957a3808d594b7cdd1ffc48e`. Copy the whole ZIP and extract all files before running the architecture-matching client tool. Installed public ZIP/trust material was not modified.

## Evidence and limits

Logs, before images, final native captures, source hashes, matching verifier/build helper and machine-readable final verification are under `.local/installer-consistency-20261025/`. The original compatible server payloads and public ZIP copy remain under `.local/clientsetup-permission-repair-20261025/`.

No delivered installer was launched for installation, and no live profile, firewall, trust, ACL, service or clinical-data mutation was performed. No real clinic-device installation/upgrade acceptance is claimed. Changes remain in the existing working tree with earlier installer work and unrelated concurrent web edits preserved; no commit/push was performed.
