# Shared investigation categories

The investigation catalog replaces its optional code/category text inputs with a category selector and an Add category dialog. New categories are saved with the versioned catalog and reused by clinical test requests and external-result category selectors. Selecting an investigation fills its configured category; clinicians can choose another category, including a custom category, before saving. Native form reset clears the selected request category. Existing investigation codes remain stored and searchable; legacy categories remain selectable.

Custom category names are stored as a shared `investigationCategories` list in `clinicalMasterData`. The existing built-in category values and translations remain available. Backend validation rejects blank/duplicate/oversized names and oversized lists. Shared-key projection and command scopes assign this list to the investigations application. No schema migration is needed.

- Before implementation, the backend category save/validation tests failed on the unsupported setting and the Chromium admin case failed because the old code field remained.
- Frontend and embedded-server builds passed. The existing frontend bundle-size warning remains. Formatting and scoped whitespace checks passed.
- All 20 Chromium/WebKit cases passed: Arabic/English category creation, duplicate handling, save/reload, retained codes and sibling catalogs, automatic category selection, manual custom-category selection in submitted orders, form reset, result capture and responsive 390px/1440px layouts. Inspected the Arabic mobile catalog screenshot.
- Focused Go tests passed in `internal/app`, `internal/auth` and `internal/core`. New integration coverage verifies catalog persistence/projection and investigation-only read/write scope while retaining other settings; validation covers malformed category names/lists.
- Browser evidence: `web/test-results/investigation-categories-20261028/`. Deliberate baseline failure: `web/test-results/investigation-categories-red-20261028/`.

Activated `.local/investigation-categories-20261028/clinic-server.exe`, PID 15260, after consistent snapshots and isolated preflight. Both retention checks verified unchanged schema and all 82 protected tables, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Health/frontend returned HTTP 200 and served assets matched the tested build: `/assets/index-BMjbDIVq.js` and `/assets/index-D_jRx6O_.css`. Binary SHA-256: `11E6478D40892DE9BB32DA93398BB265CEA7C3FBCE3F9A08A05A14746000D699`.

Runtime evidence is under `.local/investigation-categories-20261028/`. Existing clinical data was not edited for testing. No installer, production service, commit or push changed.
