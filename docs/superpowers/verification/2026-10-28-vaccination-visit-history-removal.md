# Remove previous visits from the clinical vaccination tab

Excluded the vaccine tab from the doctor's shared `ClinicalTabHistory` section. The vaccination schedule, saved-dose details, full vaccination-history reads and duplicate/status matching remain available. Other clinical tabs retain their existing history sections, and the shared vaccination history model remains unchanged for other consumers.

- The updated retention case first failed against the old build because the previous-visits region still existed.
- Frontend and embedded-server builds, formatting and scoped whitespace checks passed. The existing bundle-size warning remains.
- All ten focused Chromium/WebKit cases passed: section absence with exact retained-record equality, historical-page matching/read failures, bilingual registration and saved details, and the complete clinical-tab history loop at desktop width. The loop confirms that other tabs retain their relevant history while vaccination and growth omit the shared section.
- Browser evidence: `web/test-results/vaccination-visit-history-removal-20261028/`.

Activated `.local/vaccination-visit-history-removal-20261028/clinic-server.exe` after consistent snapshots and isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Verified PID 24824, frontend/health HTTP 200, and served `/assets/index-DtooFMDP.js` exactly matching the tested build. Binary SHA-256: `D9A33F379A478953A14BA61918178CB9646C63FA2D8A8B791CD139CA871AEE3E`.

Runtime evidence is under `.local/vaccination-visit-history-removal-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
