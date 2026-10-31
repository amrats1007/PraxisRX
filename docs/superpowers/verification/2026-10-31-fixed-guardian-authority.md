# Fixed guardian authority verification

Date: 2026-10-31

## Behavior

- Administrator and guardian are classified as fixed built-in roles. The guardian receives every current family-portal feature at level 1, the supported maximum, on every canonical role/session read. Historical missing/zero grants cannot remove these features.
- Guardian accounts receive no staff permissions or workspace scopes. Account status, password/session validation, portal enablement, policy acknowledgement, verified patient bindings and clinical record visibility remain enforced.
- The guardian role matrix is disabled and has no edit/save/close controls or data-lock request. Linked-account viewing remains available. Messaging stays intrinsic and has no permission row, as previously requested.
- HTTP saves, direct role persistence and role data-lock changes reject both fixed roles. Historical fixed-role locks are ineffective. Commands cannot replay historical updates/deletions or close/reopen receipts for either role.
- Other clinic staff/custom roles remain independently editable.

## Evidence

- RED: the new core check observed six historical guardian feature reductions and an effective closed role. A second RED check replayed an old guardian update receipt successfully before the guard was extended.
- GREEN: focused guardian and administrator authority/replay checks passed (2.315s). Full core package passed (19.354s), logged at `.local/fixed-guardian-20261031/go-core-final.log`.
- Both bilingual immutable-guardian UI checks failed against the prior bundle because Edit was still present. Updated tests preserve doctor/reception/custom editing and the intrinsic messaging rule.
- Frontend production build passed: 1,926 modules; `/assets/index-Bv3p9wDl.js`, `/assets/index-DP9ndRxy.css`.
- Independent read-only review reported no important findings; it confirmed guardian authority remains within the family portal and privacy/account gates remain in place.
- `git diff --check` passed.

## Final integration and runtime

- Full auth/app run completed (186.093s / 289.755s), each with one test-fixture failure. The new guardian propagation fixture omitted clinic route registration (`TestFixedGuardianRoleAppliesToEveryExistingAndFutureSession`); its corrected full test passed, package 3.211s. The existing external-upload replay test needed a current record restriction after role grants became immutable (`TestExternalResultEventsAndCachedUploadUseCurrentAuthority`); it now separately verifies corrupt-link download denial, restricted replay denial and revoked-binding denial, and passed, package 0.951s. Every other full-run case passed. Logs: `go-auth-app-final.log`, `go-auth-guardian-propagation-final.log`, `go-app-external-replay-final.log` under `.local/fixed-guardian-20261031/`. These were test-only corrections; the full packages were not rerun wholesale afterward.
- Chromium: 76/77 cases passed in the five-suite run (6.0m). The sole `account-access.spec.ts` failure was an existing fixture missing the minimal delegatable role-options endpoint. The corrected fixture exposes doctor/reception identities only; its targeted case passed (19.5s). All 77 distinct selected cases were validated across the run and recheck, including guardian/admin Arabic/English immutable-role checks. No additional browser engines were run.
- Development executable build passed. Activated `.local/fixed-guardian-20261031/clinic-server.exe`, PID 22248, preserving the existing `--dev`, loopback listener, `.local/dev/accounts-20261015/clinic` data and sibling backups. Prior executable/PID remain in runtime metadata for rollback.
- Readiness passed: protected role endpoint 401 without login, embedded frontend and Vite 200, exact embedded bundle `/assets/index-Bv3p9wDl.js`.

No commit, push, installer execution, production installation, portal enablement change or patient-data deletion. Historical grant/lock rows remain inert rather than being purged.
