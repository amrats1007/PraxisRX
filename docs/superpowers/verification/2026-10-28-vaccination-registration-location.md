# Vaccination registration location verification

The clinical vaccination table now uses **تسجيل / Register**, opening **تسجيل التطعيم / Register vaccination**. The dialog requires an explicit clinic/outside choice. Only the clinic choice exposes required vaccine type/trade name and lot number, plus optional notes. Switching choices and closing/reopening preserve dose-specific drafts, while an outside save excludes hidden clinic details.

Clinic records retain their administration timestamp and record kind. Outside records are canonical vaccination history with a saved location and schedule snapshot, without an invented administration date. Shared duplicate checks prevent a second registration across either kind. Existing administration requests and corrections remain compatible. Details and schedule printing include the location.

## Verification

- New API tests first failed for missing outside support and missing location validation; the new browser case first failed against the old Register label.
- Focused scheduled/visit vaccination tests passed. The complete `internal/clinic` suite passed in 46.949 seconds.
- Frontend production and embedded-server builds passed. The frontend retains the existing bundle-size warning. The sandbox server build printed a module stat-cache permission warning but completed with exit 0.
- Formatting, Go formatting and scoped whitespace checks passed.
- **All 34 final Chromium/WebKit cases passed**, covering Arabic/English clinic and outside saves, required selection, hidden-field exclusion, draft switching/reopening, saved-record readback, error retention, stale settings, history pagination/read guards, next-dose summaries, printing guards and 390px/1440px layouts.
- The first combined browser run passed 27 cases and encountered three WebKit navigation/fixture failures, with four cases skipped after the failure limit. Trace evidence showed the mocked HTTP fixture still connecting to the real development event socket, receiving 401 responses and triggering session reads. The fixture now intercepts that socket, following the existing clinical fixture pattern. The complete selected 34-case run then passed without product-source changes.
- Initial and clinic-selected dialog screenshots were inspected at phone and desktop widths. Final browser evidence: `web/test-results/vaccination-location-verified-20261028/`.
- Independent read-only review found no important issues.

## Local runtime

Activated `.local/vaccination-registration-location-20261028/clinic-server.exe` after consistent snapshots and an isolated preflight. Both preflight and running-service checks retained all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key retention, database integrity and foreign keys passed.

Verified PID 24296, frontend/health HTTP 200, and served `/assets/index-uYkDUgO_.js` exactly matching the tested build and containing the new title/location. Binary SHA-256: `ED28764C99325093F9C0186181CB9F85BF1F88733E5B6632B5A8A644C7A39312`.

Snapshots, activation/rollback scripts, retention reports and served-asset verification are under `.local/vaccination-registration-location-20261028/`. No existing clinical record was edited for testing. No installer, production service, commit or push is part of this change.
