# Four installers refreshed from current source — 2026-10-26

## Result and release scope

The delivery contains only the **four host/client installers** (x64/x86), rebuilt and published from current runtime source `0dfe507f74a8b005f61c60b8dccc62c44d269ed5`. The optional `clinic-client`, `client-removal-fix` and `client-removal-fix-v2` ZIP bundle directories and their sidecars/reports were deleted from `bin/installers/` and the active staging directory at the user's request. No delivery ZIP remains.

Product version remains **1.0.0**, schema **1**, update protocol **1**. These host packages are for **fresh installations**. Same-version replacement with different server bytes remains refused; updating an existing installed 1.0.0 host requires an explicitly requested newer release.

## Verification

- Rechecked the exact source inventory, HEAD and all **1,622 build-input hashes** against the preceding verified build. No runtime source changed. Before/after snapshots for this rebuild also match.
- Rebuilt the TypeScript/Vite frontend, both client installers, both embedded servers and both host installers using the pinned Go 1.27.1 toolchain and unchanged production packaging flags/manifests.
- Reused the source-bound native verification evidence after its guard revalidated source/HEAD, actual exit statuses and exact log/build-script hashes. All **24 packages per architecture** have passing/no-test results across the full runs and complete setup-package retries; full `go vet ./...` passed on both architectures. These results apply to the unchanged runtime source in this artifact-only update.
- Ran the unchanged production installer verifier through `verify_current.py` on staging and on the final canonical files. Architecture, GUI/elevation/compatibility manifests, embedded payload allowlists, server/client identities, SHA256 sidecars, metadata, current policies and notices passed.
- Verified **all 29 current frontend files** inside both embedded servers. `frontendMatchesCurrentBuild=true`, `defaultPoliciesMatchSource=true`, and `allFrontendFilesEmbedded=true`.
- Published and re-read all **19 required installer/support files**. Canonical bytes exactly match verified staging; pre-publication hashes detect concurrent changes. Exactly four named installer deliverables remain, with zero standalone delivery ZIPs. Internal embedded build payloads and required server/manifests/notices remain intact.

## Native test evidence scope

The preceding original full commands returned exit **1** when workspace temporary-directory authority denied native fixture security restoration. Their two setup failures were `TestUpdateNativeRestorePublisherResumesBothPublicationCuts` and `TestUpdateNativeTransactionRestoresCheckpointAfterFailedTargetWrites`. A diagnostic overlay exposed `Access is denied` without editing original sources/assertions. The original focused tests and then the entire original `internal/setup` suite passed in normal Windows TEMP (amd64 278.965s; 386 194.904s), with no ACL changes. Every other package passed in its original full architecture run.

The retained evidence truthfully records `fullSuitePassed=false` for those initial commands and `combinedCoveragePassed=true` for complete final package coverage. This four-installer rebuild used that unchanged-source coverage; it does not invent a new successful full-command run. The verifier's four Python unit tests passed during the preceding unchanged-source verification.

## Delivered SHA256 values

| File | SHA256 |
| --- | --- |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x86.exe` | `db7a500d71b95b619f4bb0ada65ea6a3f73d3ea8a6e0543e852495027a4f780c` |
| `bin/installers/client-tools/PraxisRX-Client-Setup-windows-x64.exe` | `63d53d68f1f3ca5494115128d451c5da2d0cd925a18cd7caab01f41f80d4f5df` |
| `bin/installers/PraxisRX-Setup-x64.exe` | `79a2082421e2463c5e3c31a1363e79adbd0fd2b16189a28184df21a8950647ed` |
| `bin/installers/PraxisRX-Setup-x86.exe` | `acf65fa6c0fc6a3db4064b8aa5573e45f7349dc0358067e061401a7802e42865` |

Embedded server SHA256 values:

- x64: `20c73e58dfde032db865517cde5dc3127c25368dde0fa710971d38fd9a9ce63e`.
- x86: `edfeef9f1726ebdc6cb9dbc734b80bb61d20f7f02ca1db165102f609850d42dc`.

## Evidence and practical limits

Current removal inventory, source snapshots, packaging log, four-installer publication and final verification are under `.local/installer-four-only-20261026/`. Original source-bound package/vet logs and packaging derivation remain under `.local/installer-refresh-all-20261025/` as historical evidence, outside the delivery folder.

No delivered installer was launched for installation/removal. Packaging ran only read-only server `version`/`release-info` commands. No live clinic service, network, trust, ACL or clinical data was changed. Real clinic-device installation/upgrade acceptance remains outside this verification.
