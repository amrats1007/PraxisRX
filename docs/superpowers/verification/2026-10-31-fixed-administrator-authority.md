# Fixed administrator authority verification

Date: 2026-10-31

## Resulting behavior

- The built-in administrator role derives its levels and operational workspace matrices from the current catalogs on every read. Saved partial grants and scope reductions cannot remove administrator authority. New applications/scopes are included automatically; read-only applications receive their supported maximum of 1, all other applications receive 5.
- Existing administrator account sessions inherit that matrix through the normal shared-role resolver. Startup initializes roles before serving requests. Account activity/password/session checks remain in force.
- Administrator permissions render as a disabled matrix without a CommandForm, edit/save controls, data-lock controls or footer. The linked-account dialog remains available. Other role editors remain intact.
- Role-save HTTP requests, direct persistence and data-lock changes reject the built-in administrator role with `protected_system_role` (403). The command engine rejects these actions before cached replay. Historical locks on that role do not make it closed or advertise close/reopen capabilities.
- The matrices are derived rather than independently configured restrictions. They do not introduce mandatory workspace headers into legacy global reads. The legacy pre-initialization account protocol remains compatible; shared-role initialization applies the fixed matrix before normal application requests.

## Verification

- Observed failing catalog/scope maximum and administrator update checks before implementation. Observed failing Arabic/English UI checks because an Edit button still existed. Updated behavior then passed the focused authority checks.
- Added coverage for every current application and workspace permission, reduced stored grants/scopes, existing authenticated sessions, historical closed state, protected HTTP operations and replay of old mutation receipts.
- Chromium: all 47 role-editor, account-role and application-scope browser cases passed (3.6m), including bilingual administrator maximum values with no edit/close/save controls and continued editing of doctor/reception/guardian/custom roles.
- Frontend production build passed: 1,926 modules; `/assets/index-DmxuY6X-.js`, `/assets/index-CC4ur1s7.css`. Development server executable build passed.
- Initial broad checks exposed old mutable-administrator expectations and a compatibility issue from marking derived scopes as configured restrictions. The scope flag and pre-initialization resolver behavior were corrected; final package results are recorded below. No failed check was bypassed by weakening another role's authority boundaries.
- `git diff --check` passed.

## Final package, review and runtime results

- Full final core and auth packages passed (43.771s / 121.978s), recorded in `.local/fixed-administrator-20261031/go-authority-final.log`.
- The final broad app run reached all cases and reported only the old `TestSystemRoleChangesRefreshEveryOpenRoleConnection/admin` expectation that administrator permissions could be revoked (140.415s). The test now covers editable roles only. Its complete adjusted cases and the real administrator HTTP protection test passed on recheck (5.114s), recorded in `go-app-recheck.log`. The app package was not rerun wholesale after this test-only correction; unrelated packages and additional browser engines were not rerun.
- Independent read-only review reported no important findings.
- Activated `.local/fixed-administrator-20261031/clinic-server.exe`, PID 20016. Preserved `--dev`, loopback `127.0.0.1:8080`, `.local/dev/accounts-20261015/clinic` and sibling backup paths. Previous executable/PID remain in runtime metadata for rollback.
- Runtime checks passed: role endpoint requires login (401), embedded frontend and Vite return 200, and the embedded bundle matches `/assets/index-DmxuY6X-.js`.

No commit, push, installer execution or production installation. Stored historical grants and locks were not purged; the current fixed policy determines their effective authority.
