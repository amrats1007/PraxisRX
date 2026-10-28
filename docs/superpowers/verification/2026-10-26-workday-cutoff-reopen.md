# Restore attendance after extending a closed day's cutoff

Date: 2026-10-26. Scope: workday reconciliation and its Go regressions.

## Cause and correction

A same-day 14:52 cutoff correctly closed the day's visits and advanced the saved operational date to tomorrow. A later cutoff edit used that future date, so both direct registration and booked attendance continued returning `attendance_day_mismatch`. The live development database also had the new definition/version already consumed with no pending edit, so another settings-version check alone could not repair it.

Reconciliation now restores today's date on the empty future active interval when today's deadline under the effective definition is still in the future. The saved interval start remains unchanged. An interval with any assigned visit or an existing closure is never relabeled. Previously closed intervals, visit lifecycle/status/version, and room exits remain unchanged. The same repair applies to the already-consumed future-date state at startup, without another settings edit.

The repair deliberately requires a date ahead of the current Cairo calendar date. After midnight an old incorrect extension and a legitimate empty current-date extension can have identical saved state; rolling that date backward without reliable provenance would change valid behavior. A regression preserves legitimate current-date edits across repeated synchronization and engine restart.

No frontend change is required: reception attendance uses the authoritative server date/deadline, and settings events already refresh reception, appointment and holiday availability resources.

## Verification

- Before the fix, both current-date extension cases and the already-consumed restart case failed with tomorrow's date/deadline. All nine HTTP arrival cases failed on the first postextension command with `409 attendance_day_mismatch`.
- After the fix, four core cases and nine HTTP cases passed. Coverage includes same-day 18:00, next-day 14:52 and next-day 06:00; direct arrivals; daily and timed bookings; after-midnight attendance; original-date metadata; retained closed history; arrivals before the deadline; closure exactly at the new deadline; repeated synchronization; and engine restart.
- The daily-booking fixture omits the optional appointment version because attending the first booking legitimately renumbers the second booking.
- Independent static review found no actionable correctness issue. It confirmed the conservative calendar guard and the existing holiday projection's use of the repaired saved interval.
- `go build -buildvcs=false -o .local/verification/workday-cutoff-reopen/clinic-server.exe ./cmd/clinic-server` passed. Binary SHA-256: `F84803F47B9E5FBC3A779FEFEC66FB78155D75CC781E13CD2B509B994653D7C1`.
- `git diff --check` passed; Git emitted existing LF/CRLF conversion warnings.

Focused commands:

```powershell
go test ./internal/core ./internal/operations -run 'TestExtendedCutoff|TestExtendingCutoff' -count=1 -timeout=120s
go test ./internal/core -run 'TestExtendedCutoff' -count=1 -timeout=90s
```

The first green attempt found stale appointment-version fixture conflicts on the second daily attendance, which were corrected as described above. The final isolated operations regression command passed all nine cases; the final core command passed all four cases.

After the broad parallel run, the complete operations suite was rerun in isolation:

```powershell
go test -p 1 ./internal/operations -count=1 -timeout=300s
go test -p 1 ./internal/app ./internal/auth -run 'Workday|Cutoff|Attendance' -count=1 -timeout=120s
```

Both commands passed: full operations in 203.801s, focused app in 2.787s, focused auth in 4.147s. Logs: `operations-suite.log` and `app-auth-workday.log` in the same evidence directory. The affected operations suite is therefore green in isolation despite its earlier broad-run package timeout.

## Broad-suite limits

`go test ./... -count=1 -timeout=120s` completed with exit 1. Full core, config, store, workday and several other packages passed. The run is not evidence of a green repository suite. The following packages exhausted the imposed two-minute package budget; the test active at timeout is listed, not asserted to be an independently hanging test:

- `cmd/clinic-setup`: `TestNetworkComboDropdownSelectedRowKeepsHighlight`.
- `internal/app`: `TestResultAttachmentAfterTextSaveNeedsNoReasonAndRetainsPrivateSource`.
- `internal/auth`: `TestRoleUpdateLiveEffectsRevokesSessionsAndHonorsOverrides`.
- `internal/clinic`: `TestVaccinationRecordReadProjectsProductNameWithoutChangingBody`.
- `internal/documents`: `TestPrescriptionFlowLongArabicInstructionsPreserveTextInPortraitAndLandscape`.
- `internal/operations`: `TestCancelledBookingEditKeepsInactivePositionAndRestoresAtTail/timed=false`.
- `internal/platform`: `TestPortableBackupRestoresEncryptedCAAndDBReferenceWithoutTLSFiles`.
- `internal/setup`: `TestNetworkNativeScriptDoesNotHideOtherQueryErrors/Get-NetIPAddress/NetworkFixtureAccessDenied/PermissionDenied`.

Two additional timed assertions failed: `internal/clientsetup/TestTLSProbeUsesKitIPOriginHostnameAndOnlySuppliedCA/PraxisRX` (TLS context deadline) and `internal/platform/TestSlowCloudUploadCannotBlockLocalSnapshot`. Full output: `.local/verification/workday-cutoff-reopen/go-suite.log`.

## Development runtime

The initial activation attempt stopped at the original service's five-second setup health check before taking snapshots, starting a probe, stopping the service, or changing live data. A later clone preflight passed, but the first original-path startup returned SQLite `storage_unavailable`; the script automatically recovered the previous executable. The same unchanged new binary then passed a fresh clone preflight and guarded activation. No SQL data correction or journal-file deletion was performed.

The updated loopback development process is PID 14584, recorded in `.local/dev/active-development.json`, serving the executable above on the original data and backup directories. The active date is now `2026-10-26`, the start remains `2026-10-26T11:52:00Z`, and its deadline is `2026-10-27T00:52:00Z` (03:52 Cairo on 27 October), matching the existing saved setting. No new settings save was needed.

The isolated clone and original runtime both passed retention checks: 80 protected tables and eight protected files unchanged, every historical workday/closed lifecycle/room exit retained, two accounts, seven patients and eight visits retained, settings retained, SQLite integrity `ok`, zero foreign-key errors. The existing visits remain closed; new arrivals can use the restored current date. Evidence: `.local/verification/workday-cutoff-reopen/{preflight-retention.json,runtime-retention.json,activate-runtime.ps1,prepare-runtime.py,verify-retention.py}` and the consistent snapshots.

No installer build, commit, push or clinic-host deployment is part of this correction. Existing unrelated workspace edits remain preserved.
