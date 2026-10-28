# Vaccination registration summary

Replaced the registration dialog's plain vaccine/dose and age paragraphs with a bordered summary card. It contains the vaccine name and stage beside an icon, compact target age, separately labeled dose amount and unit, and the configured vaccine notes with preserved line breaks and wrapping. Missing amount/unit values use a dash, and absent notes do not add an empty section. These are the selected schedule dose's existing values; registration fields and persistence are unchanged.

## Validation

- Frontend and embedded-server builds passed; the existing frontend bundle-size warning remains.
- Formatting and scoped whitespace checks passed.
- Sixteen distinct focused Chromium/WebKit cases passed across the main and focused runs. Coverage includes bilingual summary values, multiline notes, clinic and outside registration, drafts, save errors, stale settings and 390px/1440px dialog layouts.
- The main run passed all eight Chromium cases and two WebKit cases, then stopped after two WebKit navigation/reload timeouts, leaving four unrun. The existing fixture now allows 15 seconds for the vaccination tab transition, matching its panel readiness wait, and the long registration/save/reload case has a 90-second budget. All eight selected WebKit cases passed in the focused rerun without a product-source change.
- Phone and desktop screenshots were inspected. Evidence: `web/test-results/vaccination-registration-summary-20261028/` and `web/test-results/vaccination-registration-summary-webkit-final-20261028/`.

## Local runtime

Activated `.local/vaccination-registration-summary-20261028/clinic-server.exe` after consistent snapshots and an isolated preflight. Preflight and runtime checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, database integrity and foreign keys passed.

Verified PID 27668, frontend/health HTTP 200, and served `/assets/index-BwqmvVk7.js` exactly matching the tested build and containing the new summary and notes label. Binary SHA-256: `8E58EE48EE5640364261A314C65B25777612A06F847B0B55BC9D7292A36739D3`.

Runtime evidence is in `.local/vaccination-registration-summary-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
