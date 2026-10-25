# System and storage health

**User scope:** Comprehensive improvement of the administration application, including a clear interface, real disk/database measurements and status alerts.

**Approach:** Extend the existing authorized, read-only `/staff/health` response and replace raw JSON rendering with a dedicated bilingual component. Reuse the administration shell. No new dependencies, data migrations, cleanup commands or automatic repairs.

## Data contract

- Preserve the existing response fields (`version`, `development`, `database`, `storage`, `certificate`, `backup`, `sessionsConnected`, `security`, listeners and `tunnel`).
- Add server `checkedAt`, `startedAt` and `uptimeSeconds`.
- Database: actual runtime/journal mode and page statistics, logical size, database/WAL/shared-memory file sizes. Report unavailable metrics explicitly; do not run expensive integrity scans or checkpoints on refresh.
- Add `storage.volumes`: one entry for `data` and `backup`, each with configured path, actual volume, total/available/free/used bytes, status and a sanitized error code on failure. Query native Windows capacity without recursive directory scans.
- Capacity status: critical below 1 GiB available or 5%; warning below 5 GiB or 10%; normal otherwise. Zero/unavailable/inconsistent measurements remain unavailable.

## Interface

- A summary with server check time, manual refresh and optional 60-second refresh while visible and online.
- Readable sections for system/database, two storage locations, backups, certificate and access/tunnel status.
- Bilingual status labels and contextual alerts. Missing data stays unknown, development-only protection checks remain explicit, and a running tunnel service does not imply verified external connectivity.
- Existing backups/security application shortcuts appear only when authorized.
- Retain the last successful snapshot after a failed refresh and clearly mark it as stale.
- Responsive layouts, keyboard-accessible controls and labeled disk usage meters.

## Work and validation

- [x] Add backend contract and capacity tests, then implement the bounded diagnostics.
- [x] Add frontend workflow/error/status tests and the new component/model/styles.
- [x] Build the frontend; run focused Go tests, vet and browser checks.
- [x] Review code and desktop/mobile screenshots.
- [x] Activate the verified executable only in the existing loopback development stack, preserving its data and a recoverable pre-restart snapshot.
