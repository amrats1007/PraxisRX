# Notification installation defaults verification — 2026-11-01

New installations now persist one everyone/all-event rule with `enabled`, `bell`, `popup`, `sound`, and `includeOwn` explicitly false. This matches the five Off selections in the supplied screenshot. General inherited settings remain available for later customization, and initialization preserves saved policy revisions and settings.

## Passed

- The new installation regression failed before the production change because the initial policy had no all-event rule. It passed after the change.
- `TestNotificationInstallationDefaultsDisableAllEventTypes` verifies the settings API and stored snapshot, checks suppression across every catalog event for staff/guardians and own/other operations, and verifies prospective opt-in for a specific event.
- `TestNotificationInitializationPreservesSavedPolicy` verifies that repeated initialization preserves the saved policy, settings snapshot, and revision count.
- Final complete application and notification package run: `go test ./internal/app ./internal/notifications -p 1 -count=1 -timeout=10m` passed. Package durations were 94.316s and 1.982s. This run used the existing workspace Go cache and temporary directory, outside the sandbox to allow temporary loopback HTTP servers.
- `gofmt` and the scoped `git diff --check` passed.

## Broader run limitations

An earlier sandboxed `go test ./... -count=1 -timeout=180s` did not pass. The complete repository suite is not claimed green.

The following notification delivery fixtures assumed that new installations enabled notifications. They now explicitly opt in, and passed in the final complete application run:

- `TestGuardianReceivesSanitizedClinicalVisibilityInvalidations` (record restriction, restricted ancestor, typed result revision, document result revision, and result restriction subtests).
- `TestLabAttachmentNotifiesResultCaptureStaffAndBoundGuardian`.
- `TestReadAllNotificationBatchRollsBackAfterFailure` (also failed in an intermediate focused run).

`TestManagedUnreadTotalsRemainExactAcrossPagesRevocationAndRestoration` also explicitly opts in before checking delivery totals.

`TestGuardianPolicyReadReturnsPromptlyAfterTemporaryPasswordReplacement` failed because the sandbox denied a loopback TCP connection. `TestGuardianPortalRechecksDisableBeforeInflightCommand` was active when the application package reached the broad run's three-minute timeout. Both passed in the final application run.

Other packages reached that same three-minute package timeout while these tests were active:

- `internal/auth`: `TestClinicSetupRetainsMultipleVisitTypesAndPublishesEnabledTypes`.
- `internal/documents`: `TestPrescriptionItemOverridesMixedWidthPaginationMatchesPDF`.
- `internal/operations`: `TestNationalIDSurvivesMergedPatientIdentity`.
- `internal/platform`: `TestSlowCloudUploadCannotBlockLocalSnapshot`.
- `internal/setup`: `TestNetworkNativeIdentifyingOtherProfileErrorsNeverRetryOrChangeIPv4`, including `MI_RESULT_7,Other-Command`.

`internal/platform/TestEncryptedR2ConfigRealSignedPUTAndDisabledState` also failed with `cloud transport failed`. These packages were not rerun; their failures were not attributed to a confirmed baseline comparison.

Detailed local logs are under `.local/notification-install-defaults-20261101/`: `go-test.log`, `notification-tests.log`, and `app-notifications-final.log`.
