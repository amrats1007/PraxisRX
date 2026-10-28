# Allergy and chronic-condition administration application retirement

Removed the allergy/chronic-condition application from the administration directory, settings route, active permission catalog and role editors. Old deep links return to administration home. Stored role grants and overrides remain in the database but no longer affect effective access or delegation. The retired field owner remains reserved so general medical-history settings saves preserve assessment definitions. Clinical assessment forms and existing patient records remain available.

- Before implementation, the core retirement test and Chromium deep-link case failed because the application still existed/opened.
- Frontend and embedded-server builds passed. The existing frontend bundle-size warning remains. Formatting and scoped whitespace checks passed.
- All 22 focused Chromium/WebKit cases passed: Arabic/English retired links, directory contents/search, general medical-history editing with retained sibling definitions, and 390px/768px/1440px layouts.
- Focused Go tests passed in `internal/core`, `internal/auth`, `internal/clinic` and `internal/store`. Coverage includes inert retained grants, role assignment/editing, removed application access, settings projection/merge, implicit defaults and ordering. The ten configured/independent clinical-history cases passed separately to verify patient assessment workflows.
- Updated obsolete tests for editing the retired application; retained and expanded coverage for preserving its definitions through general-history changes.
- Browser evidence: `web/test-results/allergy-conditions-retired-20261028/`, `web/test-results/allergy-conditions-directory-20261028/`, and the deliberate baseline failure in `web/test-results/allergy-conditions-retired-red-20261028/`.

Activated `.local/allergy-conditions-retired-20261028/clinic-server.exe`, PID 23888, after consistent snapshots and isolated preflight. Both retention checks verified unchanged schema and all 82 protected tables, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Health/frontend returned HTTP 200 and served assets matched the tested build: `/assets/index-DZlkIFK9.js` and `/assets/index-Ct85mWZj.css`. Binary SHA-256: `62966771FF7B2F64114764DD240534C0D38E67C1EB30B4BE22BF0648B91092C4`.

Runtime evidence is under `.local/allergy-conditions-retired-20261028/`. No existing clinical data was edited for testing. No installer, production service, commit or push changed.
