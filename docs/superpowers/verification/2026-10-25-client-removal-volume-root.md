# Clinic client removal: volume-root follow-up — 2026-10-25

## Clinic evidence and reproduction

The retry screenshot reports a second retirement-parent refusal: path `C:\`, principal `S-1-5-11` (Authenticated Users), access mask `0x1301BF`, ACE flags `0x10`. The first recovery bundle handled ProgramData's ordinary Users grant, but the clinic's volume-root descriptor differs from the development machine's descriptor. The original actual-machine ProgramData test therefore did not reproduce this remaining clinic condition.

A new in-memory descriptor regression reproduced the exact screenshot's refusal before the follow-up change. `0x1301BF` contains specific read/write/execute and DELETE rights on the root itself, but excludes `FILE_DELETE_CHILD`, `WRITE_DAC`, `WRITE_OWNER`, and generic access flags. Inherited flag `0x10` is effective on the directory, rather than inherit-only.

## Limited correction

The user explicitly approved the described volume-root correction before it was applied. No Windows ACL is changed.

The parent validator now opens and retains a read-only root handle and obtains the security descriptor from that same handle. Root treatment requires a directory with no reparse attribute whose `GetFinalPathNameByHandle(VOLUME_NAME_GUID)` result is exactly a volume GUID root. A drive-letter root alone is insufficient: an alias to an ordinary directory cannot receive the exception. Failure to establish root identity cannot enable it.

The allowance applies only to the real root of the ProgramData volume, to Authenticated Users, and to the bounded specific rights represented by `0x1301BF`. Trusted ownership and a non-null DACL remain required. Child deletion, DACL/owner changes, generic write/full control, other principals, unverified roots, other volumes, ProgramData itself and ordinary ancestors retain the prior refusal. Protected receipt/marker descriptors, exclusive creation, pinned identities and interrupted-removal recovery remain intact.

Microsoft's [rename contract](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_rename_information) states that the volume root cannot be renamed. [File rights](https://learn.microsoft.com/en-us/windows/win32/fileio/file-access-rights-constants) distinguish parent `FILE_DELETE_CHILD` from DELETE on the object itself. [File security](https://learn.microsoft.com/en-us/windows/win32/fileio/file-security-and-access-rights) describes separate descriptors for protected child objects. Attribute rights are not treated as harmless on arbitrary ancestors: [reparse creation](https://learn.microsoft.com/en-us/windows-hardware/drivers/ifs/fsctl-set-reparse-point) refuses a nonempty directory, and the strictly checked ProgramData child survives under this root. [Handle-based final names](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getfinalpathnamebyhandlew) provide the actual-root proof.

## Verified regressions

- Exact clinic descriptor demonstrated RED, then passed after the correction.
- Existing ProgramData acceptance and negative permission matrices passed.
- Full `internal/clientsetup` tests passed after adding native handle checks. A real volume root is accepted; ordinary directory/file and invalid handles cannot establish root identity.
- New negative coverage includes unverified roots and null DACLs, alongside child deletion, DACL/owner changes, generic rights, wrong principals/volumes and ordinary ancestors.
- Independent read-only review found no actionable blocker in the implementation or the root/descriptor handle binding.

## Build and 386 verification

- 386 full tests and matching vet passed for `internal/clientsetup`, `cmd/clinic-client-setup`, and `internal/installertext`; both test/vet exit codes are 0. Saved log: `.local/client-uninstall-volume-root-20261025/verify-386.log`.
- Built x64/x86 client executables from corrected source with production trim/GUI flags and source-derived administrator/compatibility manifests.
- All 825 snapshotted Go/module/manifest/client-resource inputs remained identical during the build. Before/after manifests are in `.local/client-uninstall-volume-root-20261025/`.
- Production verifier helpers confirmed PE architecture, GUI subsystem and required administrator/compatibility manifests. ZIP members, bytes, CRCs, sidecar and executable SHA-256 values were verified.
- Changed tracked source passes `git diff --check`.

## Final amd64 result and unrelated test failure

The full `go test ./... -count=1 -timeout=600s` completed with exit 1 because `internal/platform.TestSlowCloudUploadCannotBlockLocalSnapshot` failed its one-second snapshot deadline at `r2_test.go:115`. Every other package passed, including the affected client setup packages and all `internal/setup` tests. This full run is not reported as passing.

The failing test then passed three isolated repetitions: `go test ./internal/platform -run '^TestSlowCloudUploadCannotBlockLocalSnapshot$' -count=3 -timeout=120s`, package time 6.038s, exit 0. Log: `.local/client-uninstall-volume-root-20261025/cloud-test-rerun.log`. Static review confirmed that `UploadR2` releases the snapshot mutex before the HTTP request and that the timeout measures the whole snapshot, rather than measured lock wait. The initial failure's cause remains unconfirmed; broader-run resource timing is plausible. Backup sources and test timeouts were not changed, and the platform package does not depend on clientsetup.

Independent full `go vet ./...` passed, exit 0. The existing fail-fast chained vet step did not run after the full-suite failure, so this was a separate explicit invocation.

The new standalone bundle is `bin/installers/client-removal-fix-v2/PraxisRX-Client-Removal-Fix-v2.zip`, SHA-256 `cd0631a7727b1998f1d43501b702b372edef63a38a3119855242d944f679b59c`. Machine-readable checks are in the adjacent `package-verification.json`.

Executable SHA-256 values:

- x64: `77e18dbf4e11a25261cb9bf795ed7d34d4ad85ee17aefdc0ead5f0a6d654aebc`.
- x86: `aec4e69619ab14cbdb2130dd93a2f34dd5adc686e1e7b06c3751cd4786093681`.

It contains both executables, the architecture-selecting removal launcher, bilingual README and checksums. It includes no clinic connection material. Product version remains 1.0.0. Existing canonical installers and clinic ZIPs were not republished. Real clinic-device acceptance remains outstanding; no delivered executable is launched for installation/removal during verification. No live ACL/network/trust/service/clinical-data changes, commits or push occurred.
