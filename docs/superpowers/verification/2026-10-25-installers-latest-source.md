# Installer source freshness — 2026-10-25

The current four-installer delivery is recorded in [four installers refreshed from current source — 2026-10-26](2026-10-26-installers-all-current-source.md). It includes the complete current source; the three optional standalone ZIP bundles were removed at the user's request.

The later [installer consistency correction](2026-10-25-installer-consistency-correction.md) supersedes these artifact hashes and records the installed-compatible frontend scope.

This is a historical verification snapshot. The latest artifact hashes and UI verification are in [clinic client installer design verification](2026-10-25-clinic-client-installer-ui.md). The subsequent [ClientSetup permission-repair correction](2026-10-25-clientsetup-permission-repair.md) supersedes the installer/client hashes below while retaining the matching installed server payloads.

Result: all four canonical delivered host/client EXEs match the current working-tree source, including the pending client-package guidance change. The product version remains 1.0.0.

## Evidence

- Current base commit: `7b35fe08f7e9e021b614373b2f9d6af316e2e92f`. Uncommitted runtime changes were included in the comparisons.
- Rebuilt the frontend with `npm.cmd run build`. All 29 output files matched the existing distribution by path, length and SHA256; all 732 frontend input files remained unchanged.
- Rebuilt the x64/x86 client tools, x64/x86 servers and x64/x86 host installers from current source using the production Go build flags and Windows manifests. All six rebuilt executables were byte-for-byte identical to their canonical counterparts.
- For host installer comparison, reused each canonical installer's exact original embedded server ZIP, avoiding generated release timestamps as a source of unrelated byte differences. The ZIP contents were independently checked against the freshly rebuilt servers, current client tools and their hashes.
- Verified every one of the 29 current frontend files inside each host installer's embedded server.
- Source snapshots before and after verification matched for all 1,562 build-input files. The temporary embedded source ZIP used during comparison was restored to its original bytes.
- Fresh `deployment/verify-installers.py` verification passed, including PE architecture/elevation manifests, embedded allowlists, SHA256 sidecars, server/client identities, current policies, schema 1 and update protocol 1.
- `python -m unittest discover -s deployment -p test_verify_installers.py`: all 4 tests passed.
- Independent read-only audit reviewed provenance and verifier coverage. No application-source changes or artifact replacement were needed because all comparisons matched.

Full machine-readable evidence is retained in `.local/installer-freshness-20261025/`, including `freshness-summary.json`, both source snapshots, frontend input/output manifests, client comparison, server/host comparison and final installer payload verification.

## Verified files

| File under `bin/installers` | SHA256 |
| --- | --- |
| `PraxisRX-Setup-x64.exe` | `7aabef05ae19d619b93d56a7195180f11a7390248694c7d499ffd87556d5ad2d` |
| `PraxisRX-Setup-x86.exe` | `5f6aa677ba2841b32715bcb626e97c44aa0f15efaf9c56d570fd8f1b43f6af23` |
| `client-tools/PraxisRX-Client-Setup-windows-x64.exe` | `1293642b0b9ebfec1c9753b80d2415e5cd10a9d695321ef0ce7784070570081a` |
| `client-tools/PraxisRX-Client-Setup-windows-x86.exe` | `df0473d43b5c387721f4466806c0e534de9cb83f61d5b863bf1ea33206585f4f` |

This confirms artifact freshness against the source available during verification, rather than an installed-clinic deployment or an upgrade. Delivered installer EXEs were not launched. Existing frozen-version/fresh-install rules still apply. Other clinic devices require the installed LAN host's complete `PraxisRX-Client-Package.zip`, rather than an individual generic client EXE.
