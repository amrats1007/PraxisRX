# System and storage health verification

## Delivered behavior

- Dedicated bilingual administration interface replaces the raw JSON presentation.
- Actual Windows capacity for data and backup locations, plus SQLite runtime/journal/page statistics and database/WAL/shared-memory file sizes.
- Server check time, uptime, live update connection count, manual refresh and optional visible/online 60-second refresh.
- Contextual capacity, backup, certificate, storage-protection and remote-service alerts; unavailable measurements and unread settings remain unknown.
- Last successful values remain visible and explicitly stale after a failed refresh. Retained values are scoped to account/access revision.
- Existing authorization governs the read endpoint and shortcuts. No cleanup, checkpoint, database repair or storage-setting writes occur on refresh.

## Backend verification

The initial new checks failed against the old handler because timestamps were absent and a database failure hid all other diagnostics.

Final focused native checks passed:

```powershell
go test ./internal/app ./internal/platform -run 'TestHealth|TestVolumeCapacity|TestUnavailableVolume|TestStorageVolumes|TestStartupRegistersPublicAndPortalRoutes|TestDefaultProductionStorageNeedsNoGuardOrElevatedProvider' -count=1 -timeout=120s
go vet ./internal/app ./internal/platform
```

Results: `internal/app` passed in 7.208s; `internal/platform` passed in 2.922s; vet exited successfully. Coverage includes real file/capacity measurements, threshold boundaries, missing/cancelled diagnostics, independent failures, unknown versus invalid cloud settings and access denial.

Broader package runs are **not claimed as passing**. The sandbox blocked native file publication and loopback sockets; the native full-package attempt reached its 180-second limit during unrelated PDF/restore tests. No unrelated production code was changed to accommodate those runs.

## Frontend and runtime

`npm run build` passed; the existing bundle-size advisory remains. Final assets are `index-BElCxNX4.js` and `index-B_27c_zQ.css`.

`npx playwright test tests/system-health.spec.ts --project=chromium`: **27 passed (51.7s)**. Checks cover bilingual diagnostics, capacity and backup alerts, certificate/development semantics, invalid and unread cloud settings, missing security flags, stale snapshots, manual/automatic refresh and overlap prevention, hidden/offline polling, access revisions, authorization, Cairo timestamps from a New York browser, byte-unit direction, dark mode and 390/1440 px layouts.

The Arabic desktop/mobile screenshots were visually inspected. A separate read-only code review approved the final backend and frontend after the unknown-state corrections. Scoped `git diff --check` passed.

Additional regression command:

```powershell
npx playwright test tests/administration-applications.spec.ts tests/reception-home.spec.ts tests/vaccination-settings.spec.ts --project=chromium --grep 'every directory card|starts at home|vaccination application has a home'
```

Result: **5 passed (28.4s)**, including all administration application entries and the existing reception and Vaccinations homes. Together with the focused suite, 32 browser checks passed.

The backend executable was rebuilt with the final frontend and activated only on the existing loopback development stack. An isolated copy passed protected-data retention checks before the live process was stopped. A consistent SQLite snapshot was created at `.local/system-health-20261025/pre-restart-20261025112749.db`; the runtime key was retained. All 81 protected tables, existing accounts, patients, visits and settings were retained. Integrity returned `ok` and foreign-key errors were zero.

The running process matches `.local/dev/active-development.json`; the embedded page references the final `index-BElCxNX4.js` bundle, the local service is available, and an unauthenticated request to staff diagnostics still returns 401. Both the development frontend and embedded frontend returned 200.

No production deployment or installer rebuild was performed. The rollback of the separate Booking lists application remains intact.
