# Apply visit cutoff edits to the current date

The reported 22:45 cutoff was saved in settings, but the active day still used 04:14 next day and retained the new value as pending. The user's correction supersedes the earlier deferred-change behavior.

- [x] Reproduce the current-day mismatch, already-observed pending definitions after restart, and removal from the operational queue at the edited boundary.
- [x] Update only an open active workday when a canonical cutoff changes. Keep its ID, visit date, start and all visit data. Apply a future deadline immediately; an already elapsed new cutoff closes open visits at the reconciliation/save instant, so room exit cannot precede entry. Clear the old pending definition. Preserve already-closed history and legacy-only definitions.
- [x] Retain normal exact-deadline closure and independent last operational status. Existing server clock/background scheduler/live invalidation remain authoritative.
- [x] Update the settings explanation and tests. Run core/operations/app lifecycle checks and isolated browser checks from a fixed build; obtain an independent review.
- [x] Build and refresh the recorded development service after a consistent SQLite snapshot, preserving credentials, settings, financial/clinical contents and runtime key. Verify the intended lifecycle/closure/version changes and the existing notification-index migration separately, then confirm the expired waiting visit is closed and absent from the operational set.

Verification: [current visit cutoff fix](../verification/2026-10-24-current-visit-cutoff-fix.md).
