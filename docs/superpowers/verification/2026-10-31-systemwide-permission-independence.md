# System-wide permission independence

The user requested verification across the entire system, beyond patient demographics and patient files. This extends the earlier Doctor/Reception scope work. Verification uses synthetic databases and browser fixtures; saved development roles and patient records are not edited.

## Scope and findings

| Area | Authority checked | Verification |
| --- | --- | --- |
| Doctor and Reception | Each workspace/application's own resource matrix | Existing scope transport, navigation, save/reload, command and replay regressions |
| Clinic, booking and medical settings | Each standalone key or owned field of a shared settings key | Independent command cases and shared-setting read/merge/preservation tests |
| Accounts and roles | Team, administrator and guardian-account owner; same-scope delegation limits | Real account list and identity-update requests, scope delegation and new server `canManage` hint |
| Inventory | Each actual command owner, including affected containers, receipts, movements and reconciliation | Independent owner denial before transactional effects, success and revoked replay; existing read projections |
| Reports and Collections | Specific report resource for read/export | Explicit visible-app owner mapping; Collections uses existing `report-finance` consistently; existing report projections/exports |
| Local/cloud backups, recovery and export | Each backup application's own minimum level | Command tests and browser cases with higher sibling grants; configuration/recovery require their own level 3 |
| Printing and documents | Template authority and record-document authority stay separate | Command cases and existing document suites |
| Notifications, policies and system health | Their own settings/command owners | Independent command cases and existing module suites |
| Family | Separate guardian feature namespace plus patient binding checks | Existing feature, session-revocation and guardian workflow coverage |

Concrete fixes:

- Collections was visible through any shared `reports.read` grant and sent the visits-report context although its actual API requires financial-report authority. Navigation and transport now resolve to `report-finance`, whose visible permission label is **Collections and visits / التحصيل والزيارات**. Stored IDs and levels are preserved.
- Cloud configuration and recovery forms could become enabled at their own level 2 by borrowing a sibling's `backup.manage` grant. Both now require their own level 3; snapshot/upload creation retains its own level 2.
- Administration projection zeroes operational levels. Account controls incorrectly compared target aggregate levels with this page projection. The server now supplies `canManage` from the same complete, scope-specific dominance check used by actual mutations; the frontend uses that hint while retaining its own category-level and self-account restrictions.
- Collections proof reads checked the user's old raw grant list instead of resolved current access. This could reject a valid managed financial-report grant. Proof snapshots now resolve current access and the selected scope; Collections additionally rechecks its exact owner inside the read transaction, preventing stale financial access from borrowing another report's grant.

## Regression evidence

- `TestSystemwideCommandsKeepIndependentApplicationAuthority`: 61 command cases, 219 fresh forbidden attempts and 219 forbidden cached-response attempts, 61 permitted effects and 61 permitted replays. All levels below each required owner minimum are tested while unrelated applications remain at their maximum. Final targeted run passed in 50.140s.
- These command tests use transactional marker effects to isolate authorization and receipt enforcement. They do not send real backups, print jobs or credentials. Actual domain/HTTP behavior is covered separately by module suites.
- `TestAccountManagementHintUsesFullSameScopeAuthority` failed before the server hint existed. After the fix, a permitted administrator can update the synthetic account, while a target exceeding the editor in one scope is refused despite the editor's higher aggregate level in a sibling. Targeted run passed in 0.735s.
- `TestCollectionsReadAndExportUseTheirCurrentIndependentOwner` reproduced a 403 for a valid managed owner. The fix passed both read/export success with all sibling reports denied, sibling-only denial, and stale-snapshot denial after owner revocation. The focused Collections/proof/managed clinic batch passed in 2.696s.

## Existing functional dependencies

- A command that changes several datasets still checks each affected dataset. For example receiving stock affects receipts, containers and movements; refund execution can also affect payments. This does not synchronize saved permission values.
- Family features keep their existing boolean semantics; documents/export requires records access, and all patient data remains subject to verified family bindings. Home/profile and personal session actions keep their existing access rules.
- Some catalog resources have no current visible administration screen. Their server routes and permission boundaries are covered without restoring retired navigation.

## Final checks

- `go test ./... -count=1 -timeout=300s` passed across all packages. Relevant results include auth 131.411s, core 91.554s, clinic 85.533s, documents 114.002s, operations 200.988s, platform 95.380s and app 177.880s.
- The final proof-reader change was made after that broad run had built the clinic/app packages. Both packages were rerun completely against the final source: `go test ./internal/clinic ./internal/app -count=1 -timeout=300s` passed (clinic 53.477s, app 102.950s). The final expanded core matrix also passed its dedicated run above.
- A fresh independent review found no important defects in Collections ownership, proof snapshot resolution, server account-management authority or the staged frontend controls. Review was static and did not duplicate the recorded test suites.
- Private production build/typecheck passed. Final browser batch passed **96/96** in 3.0 minutes: 48 Chromium and 48 WebKit checks. Coverage includes every visible administration application's explicit owner, Collections navigation/export, cloud/recovery own-level checks across layouts, and Arabic/English account allow/deny behavior with configured scopes.
- An earlier 95/96 run exposed a stored-cloud form-readiness assertion timing out before resource hydration; the final batch uses explicit endpoint-value readiness and passed all 96 checks. No product behavior was relaxed for that test.
- Four production frontend files and three test files were integrated after all baselines and staged hashes were checked. Frozen manifest SHA256: `41d2424023f47fb8a07a8046e805b9d1325efbe9cf2561dc515ad4effdec5e23`. The integrated root production build passed, with only the existing large-bundle advisory.
- Final artifacts are under `.local/systemwide-permissions-20261031/test-results-verified`; the isolated build remains under `.local/systemwide-permissions-20261031/dist`.
- Final integrated-source SHA256 checks, `git diff --check`, Go formatting and the development-server build passed.

## Development activation

- The verified previous development executable and its complete argument list were checked immediately before replacement. The new server retains the same loopback address and development data/backup directories; the previous executable remains available for rollback.
- Started at `2026-10-31T15:26:27Z`, PID `28708`, executable `.local/systemwide-permissions-20261031/clinic-server.exe`. Binary SHA256: `efe98db868670254284fc1d7a65976fca50dadb5e052ea757e6829830ce627cc`.
- Startup and a separate follow-up health request both returned `available` at `/api/v1/health`.
- The served frontend references `/assets/index-87-DDHa0.js`; the downloaded asset hash matches the integrated production build exactly. `.local/dev/active-development.json` points to this verified executable.
- Saved role values and patient records were not edited. No commit, push, installer rebuild or clinic-device deployment was performed.
