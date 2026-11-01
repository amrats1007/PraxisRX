# Reception guardian portal verification

Date: 2026-11-01 (Africa/Cairo).

## Delivered behavior

- Reception home has a bilingual Guardian portal application at `/staff/guardian-portal`.
- The role editor and server register independent `reception/guardian-portal` grants for patients, guardians, and visits.
- Four workflows reuse the existing verification, child-request, temporary credential recovery, and clinic account creation APIs.
- Guardian lookup supports server search and additional result pages. Child requests identify the requesting guardian and require an actual attended visit, relationship evidence, and explicit in-person confirmation.
- Guardian account creation/recovery permit only the exact new reception scope, with its freshly checked grants. Staff account administration and other application contexts retain their existing behavior.

## Completed checks

- Application catalog check: 30 current administration applications matched.
- TypeScript `tsc -b`: passed on final source.
- Vite production build: passed, including final person labels; bundle `index-FWqRmTXA.js`. Existing chunk-size advisory remains nonblocking.
- Prettier checks and scoped `git diff --check`: passed.
- Independent source review: no remaining actionable findings. Review fixes include using guardian-authorized attended visits, preserving administration account behavior, and showing the requesting guardian's name/phone.
- Targeted Go portal tests: passed in `internal/core` and `internal/auth`, including operation levels 0/1/2/3, other-context denial, staff-target denial, application/data closure, and grant-revocation retries.
- Existing frontend regression coverage: 48 distinct Chromium cases passed across `application-scopes.spec.ts`, `current-application-catalog.spec.ts`, and `reception-home.spec.ts`. One initial case read `dist/index.html` while Vite was rebuilding; its isolated retry passed after the build completed.
- New portal Chromium coverage: all 10 cases passed, including Arabic/English rendering at 320px, independent navigation, guardian pagination, direct/requested linking, account creation/recovery, and read/create permission boundaries.
- Arabic desktop and Arabic/English phone screenshots reviewed; no clipping or overflow observed, and person selectors use "ولي الأمر" / "Guardian".

## Final runs

- New portal coverage: all 10 distinct cases passed in Chromium and all 10 passed in WebKit. The combined final run returned 19 passes and one WebKit recovery timeout; isolated recovery rerun passed in 7.4 seconds without changing timeouts. Trace inspection confirmed temporary credentials survived refresh; the first run exceeded its overall budget while scrolling/stabilizing the Dismiss button. Outputs: `web/test-results-guardian-portal-final` and `web/test-results-guardian-portal-recovery-recheck`.
- Full `go test ./internal/core ./internal/auth -count=1`: passed, exit 0 (`core` 204.102s, `auth` 320.252s).
- Total frontend coverage: 68 distinct project cases passed across the regression and new-portal runs described above. This is targeted coverage, not a claim about the entire frontend suite.

## Test environment

Browser tests intercept the API and serve the production build through Playwright routes with synthetic data. They use the installed matching browser cache at `C:\Users\amrat\AppData\Local\ms-playwright`. WebKit retains layout/behavior assertions while screenshot capture runs in Chromium because WebKit full-page capture exceeded the test timeout on this host. Go uses the ignored repository-local `.local/guardian-portal-go-cache` warmed from existing local caches.

Clinic data, runtime installations, and existing saved role settings were not changed.
