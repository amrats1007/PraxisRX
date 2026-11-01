# Complete previous visit history

> Execute with superpowers:executing-plans, using the existing dirty workspace and preserving unrelated changes.

**Goal:** Every previous visit for the selected patient appears in each existing examination history section, even when the selected section has no saved data for that visit.

**Architecture:** Seed the examination history from patient visits, retain record grouping and revision handling, and follow API pagination automatically. Keep patient-file content grouping unchanged. Empty historical detail dialogs state that the section has no saved data.

**Scope:** User report in this chat. No live medical data mutations, role changes, or backend restart.

- [x] Reproduce with model/browser tests covering empty visits, multi-page data, current/future exclusion, late documentation, and both languages.
- [x] Add opt-in empty visit inclusion to the shared model; enable it for examination history only. Read complete patient visits/orders and historical records using existing `useResource` pagination.
- [x] Show a translated empty message for the selected visit/section; keep detail views read-only and patient-file pagination behavior.
- [x] Run relevant model and browser regressions, build, formatting/diff checks, and verify the reported patient's history in the running development UI.

## Evidence

- Read-only local inspection: reported patient has five visits (one current and four previous); only one previous visit contains a diagnosis record. Existing section model omits empty visits and list resources initially stop at their first page.
- Confirmed RED: ten model cases failed with missing empty visits; Arabic browser case failed expecting four strips and receiving zero.
- Model suite: 32 passed. New Arabic/English browser cases passed after waiting for committed tab transitions and providing isolated paginated orders in the fixture.
- Build passed to `.local/complete-visit-history/final-build` (existing bundle size warning only).
- Live development UI: reported patient's Diagnosis, Medical history, and Medical examination sections now show four previous dates: 31/10, 30/10, 29/10, and 28/10/2026. No clinical data was written. Further UI interaction stopped after the browser debugger detached; fixture coverage continues for all eight existing sections.
- Independent read-only review found no actionable issues in the five changed source/test files.
- History regression run: 70 Chromium/WebKit cases, 64 passed initially. Six test-only failures were investigated: four stale assertions expected posture text instead of its accessible icon; one checked the new patient before the transition committed; one WebKit bootstrap reload aborted requests and produced page errors. Tests now check the accessible icon, wait for committed selection, and finish bootstrap reads before reload. No additional production fixes were needed.
- All affected cases passed fresh against the final build: four measurement rechecks, one WebKit patient transition recheck, and four complete-history tests (Arabic/English × Chromium/WebKit).
- Patient-file regression: four cases passed (both engines), including independent pagination, retries, and unlinked records. Model suite: 32 passed. All 106 distinct targeted cases have passing evidence after the above rechecks; the initial 70-case run was not rerun wholesale.
- Final scoped Prettier and `git diff --check` passed. No commit, backend restart, installer change, deployment, or live clinical data mutation.
