# Family workspace verification — 2026-11-01

## Authorized scope

The user requested improvement of the entire Family workspace and approved the written design with “اعتمد التطوير الشامل وابدأ التنفيذ”. The user supplied no separate issue priority.

Spec: `docs/superpowers/specs/2026-11-01-family-workspace-design.md`.
Plan: `docs/superpowers/plans/2026-11-01-family-workspace.md`.

## Implemented journey

| Step | Surface | Result |
| --- | --- | --- |
| 1 | Home | Compact welcome, patient-specific document/message actions, pending-only addition requests, balanced service shortcuts. |
| 2 | Linked patients | Separate verified patient cards, pending requests and completed request history; explicit versioned contact editing; independent pagination. |
| 3 | Appointments | Clear slot selection and no-slot/holiday/error states, one patient-pagination control, accessible selected slots, responsive confirmed-booking cards. |
| 4 | Medical records | Shared patient identity, clearer navigation, dated/revisioned records, readable structured results preserving zero/false, empty tests and correct Back-to-empty behavior. |
| 5 | Documents | Shared patient/history context, verified-link checks, issued-document cards, pagination, guarded downloads and visible download errors. |
| 6 | Accounts | Correct patient/history context, balance hierarchy, mobile payment/charge cards, refund empty state, older-payment selection within refund form, patient-specific draft reset. |
| 7 | Messages | Conversation search, patient context, paginated patients/recipients, required-recipient validation, explicit child-loading errors, current-link validation. |
| 8 | Profile | One account/security experience, guardian address editing with cancel, immediate account-name refresh, existing security/policy gates preserved. |

## Isolation and preservation

- Existing dirty checkout preserved. Task baseline copies of pre-existing owning files are in ignored `.local/family-workspace/baseline/`.
- No backend, access-policy, clinic-data, installation, runtime-restart, commit, push or deployment operation was performed by this task.
- Browser checks use the real frontend build with synthetic API responses; no messages or clinical/financial writes were sent to a clinic service.
- Test artifacts use private output directories. Static test assets are served from an isolated build rather than `web/dist`, which other concurrent work can replace.

## Build and source checks

- Baseline `npm run build`: passed before implementation.
- Final full build: `npm run build -- --minify false --outDir ../.local/family-workspace/qa-final` — passed, including application catalog and TypeScript.
- Final build assets: `index-BzUA8Fc-.css`, `index-FQ2QBUUc.js`.
- A minified integrated Vite build also passed earlier. Final isolated verification disables minification to avoid repeated expensive minification during visual fixes; it does not change the source or application semantics.
- Prettier check of task sources/tests: passed; final test-only waiting changes formatted separately.
- `git diff --check` for modified task files: passed.

## Independent review

An independent reviewer checked task-specific source against baseline copies. Two findings were fixed and rechecked:

1. Partial request pages must not claim that no pending requests exist globally. Both request sections now qualify empty partial results and retain continuation controls.
2. Records must clear the selected patient when browser history restores a null workflow context. The guardian synchronization branch now handles explicit null, with a regression case.

Report: ignored `.local/family-workspace/integration-review.md`.

The reviewer also rechecked the late responsive appointment cards, localized patient actions and record metadata; no actionable correctness regression was found.

## Browser evidence

Environment: `PLAYWRIGHT_BROWSERS_PATH=C:\Users\amrat\AppData\Local\ms-playwright` and `PRAXISRX_E2E_BUILD_DIR=C:\MiskTech\PraxisRX-Pediatrics\.local\family-workspace\qa-final`.

Final functional run: **106 checks passed, 0 failed** (53 Chromium + 53 WebKit) in `web/test-results-family-verified/`.

Coverage includes:

- `family-workspace.spec.ts`
- `guardian-children.spec.ts`
- `guardian-services.spec.ts`
- `guardian-chat-profile.spec.ts`
- `guardian-booking-requests.spec.ts`
- `guardian-workspace.spec.ts`
- `guardian-role-permissions.spec.ts`

Separate shared account/security regression run: **15 Chromium checks passed** in `account-profile.spec.ts`, including guardian/staff password rotation, profile error recovery, existing-address preservation and Arabic narrow layouts.

Separate current messaging regression run: **8 Chromium checks passed** in `messaging-access.spec.ts`, including Arabic/English doctor, reception and guardian send flows, draft retention and permission boundaries. All sends were intercepted synthetic requests.

Visual run: **2 language journeys passed, 80 captures saved** for all eight pages at 320, 390, 768 and 1440px, with dark screenshots as well, in `web/test-results-family-visual-verified/`. CSS transitions are disabled only during capture so responsive sidebar motion cannot obscure the image. The final 320px patient actions and dated records were inspected again after the last presentation fixes. Screenshots are synthetic and do not prove full accessibility compliance.

Final source freshness check: none of the 19 owning source/style files changed after the isolated verified build was emitted.

Final total: **131 passing checks** across the 106 Family checks, 15 shared account/security checks, 8 current messaging checks and 2 visual journeys. The visual journeys produced 80 screenshots. Four old staff-redirect tests described below remain outside this passing total.

Reproduction (from `web/`, with the environment variables above):

```powershell
node node_modules/@playwright/test/cli.js test tests/family-workspace.spec.ts tests/guardian-children.spec.ts tests/guardian-services.spec.ts tests/guardian-chat-profile.spec.ts tests/guardian-booking-requests.spec.ts tests/guardian-workspace.spec.ts tests/guardian-role-permissions.spec.ts --project=chromium --project=webkit --workers=1 --grep-invert 'reflow at phone' --output=test-results-family-verified
node node_modules/@playwright/test/cli.js test tests/family-workspace.spec.ts --project=chromium --grep 'reflow at phone' --output=test-results-family-visual-verified
```

## Earlier failures and limits

- Initial sandbox browser lookup failed before tests ran; the installed browser path fixed this.
- One earlier test read `web/dist/index.html` while concurrent work replaced that directory. Final runs use isolated assets.
- New mutation fixtures initially omitted application-access state, making forms correctly read-only. Fixtures were corrected to represent open applications; product access checks were retained.
- Old table/heading/profile-label assertions were updated to the approved card/disclosure/account UI.
- Loading assertions were made event-driven where needed; WebKit verification uses one worker after parallel resource contention.
- Four existing `family-messages.spec.ts` staff-redirect checks failed because they expect old `patient-file`/`reception` destinations or an obsolete `Workspace home` control. Current untouched navigation resolves these scenarios to the workspace dashboard. These checks are documented separately and are not counted as passing Family checks.
- No repository-wide test-suite or full WCAG-compliance claim is made.
