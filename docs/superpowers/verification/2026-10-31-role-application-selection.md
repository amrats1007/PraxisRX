# Role application selection verification

The user confirmed that Administrator and Guardian keep every application at their fixed maximum. Doctor, Reception and custom clinic-team roles now have native application checkboxes. Operational checkboxes clear every resource in only their canonical workspace/application scope; administration checkboxes clear only their application level. The existing backend persists and enforces zero levels. Reselecting during one edit restores preceding values within the editor's delegation ceiling; enabling a previously saved disabled application begins at read access. Messaging remains intrinsic and absent from role controls.

## Evidence

- The three new browser scenarios first failed because selection controls did not exist.
- A named checkbox nested in the application heading duplicated accessible region names. The final implementation places a compact, named checkbox beside a plain heading; title/disclosure clicks and checkbox selection remain independent.
- Frontend production build passed, including TypeScript and the check matching 30 current administration applications (1,926 modules).
- Targeted Go core/auth tests passed: `go test ./internal/core ./internal/auth -count=1 -p 2 -timeout 5m -run 'Test(SystemRoleScope|ScopeDelegation|ScopedRole|ApplicationScope|FixedAdministrator|FixedGuardian)'`. This covers saved zeroes, independent application scopes, same-scope transaction revocation, delegation and fixed authority.
- The corrected Chromium application-selection scenarios all passed (3 tests, 40.5 seconds): bilingual selection/save/reload/cancel and keyboard interaction, mobile overflow, independent sibling scopes, administration selection and custom-role creation/editing with scope ceilings. Cancellation remounts disclosures closed; the initial two tests were corrected to reopen their workspace before checking the restored selection.
- The broader Chromium role-editor/scoped-navigation run passed 26 of 28 cases in 6.5 minutes; its only two failures were those initial cancellation-disclosure assertions, subsequently corrected and passed in the focused rerun. This is evidence for 28 distinct passing Chromium cases across the runs, rather than a single all-green suite invocation.
- Focused WebKit selection passed Arabic and custom-role cases. English reached the expected saved payload but initially exceeded the integration timeout waiting for the page's complete `load` event on reload; waiting for DOM readiness followed by application UI assertions resolved that test wait, and the isolated English rerun passed (33.0 seconds). All three distinct selection scenarios therefore passed in WebKit across the final runs.
- Prettier and `git diff --check` passed. Desktop Arabic and 390-pixel mobile screenshots were inspected; checkboxes, headings and controls remain contained.
- Independent review found no remaining concrete issues after separating the checkbox from the heading.

## Local runtime

Built `.local/role-application-selection-20261031/clinic-server.exe` and activated only the existing isolated `--dev` server using exact executable/data/loopback guards and automatic rollback.

- PID: 29032.
- Embedded bundle: `/assets/index-CkSDLKsx.js`.
- Embedded frontend and Vite frontend returned 200; unauthenticated role endpoint correctly returned 401.
- Existing development data and backup directories were retained; no live role grants or patient records were edited by verification.
- Previous executable: `.local/fixed-guardian-20261031/clinic-server.exe`.

No commit, push, production deployment or installer change.
