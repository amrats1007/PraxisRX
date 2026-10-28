# Stable layout while saving

The shared `State` loading component rendered an empty `.state` element before its delayed indicator appeared, and whenever a page/dialog presenter owned the loading feedback. That element inherited 45 px vertical padding on each side. Diagnosis saves remount the editor and reload its catalog; the resulting temporary 90 px block displaced the form. A centered dialog moved its sibling field by 45 px.

`web/src/ui.tsx` now hides that empty placeholder with `display: none`. When inline feedback is presented, the existing fixed-position loading indicator remains visible outside document flow. The loading hooks, 200 ms feedback delay, background-read policy and error/retry branch are retained. No scroll restoration or record/remount behavior was added.

## Measured verification

- Before the production change, five focused Chromium regressions failed: the Arabic desktop diagnosis-save field moved 90 px, both 75/450 ms standalone loading cases moved the editor 90 px, and both centered-dialog cases moved it 45 px.
- After the change, **eight Chromium and eight WebKit stability tests passed**. Each engine tested Arabic/English diagnosis create and update saves at 390/1440 px, with 550 ms catalog reads after writes, plus page/dialog loading at 75/450 ms. Exact saved multiline text and runtime errors were checked.
- Every rendered frame was sampled around the action. Across 24 recorded phases (1,503 frames), maximum document-scroll displacement and maximum sampled field/action displacement were **0 px** in both engines. Chromium recorded 775 frames; WebKit recorded 728. The sampled fields were present in every recorded frame. Results are in `.local/save-layout-stability-20261027/measurements.json` and the per-test JSON attachments.
- Inspected the final Arabic desktop/mobile diagnosis screenshots. No layout distortion was found. Screenshots and frame data are under `web/test-results/save-layout-stability-chromium/` and `web/test-results/save-layout-stability-webkit/`. Frozen original/final frontend builds and original source snapshots are under `.local/save-layout-stability-20261027/`.
- `npm run build`, scoped Prettier checks and `git diff --check` passed. Final frontend assets: `index-BjHutmmM.css`, `index-mCCIeL-U.js`. The development frontend serves the fixed component at `http://localhost:5173/src/ui.tsx` with HTTP 200.

## Existing regression checks

- Seventeen Chromium cases from `data-loading.spec.ts`, `loading-feedback.spec.ts` and `form-record-actions.spec.ts` completed without failure. These cover concurrent reads, periodic background refresh with a modal draft/focus, fast/slow command feedback, read errors and retries, pagination, record switching and Save/Edit/Close/Cancel states.
- The same command then reached outdated `save-feedback.spec.ts` fixtures whose synthetic actor lacked application access levels; their controls were disabled before submission. After three such failures the run was stopped. The fixture now explicitly grants level 3 for `intake` and `chat`; no product permission logic changed. A focused run of all six Arabic/English intake/message/conversation uncertain-result and idempotent-retry cases passed. The original combined command was not a clean 23-pass run.
- The WebKit clinical regression command completed with 12 passes and one Arabic draft-restoration failure during patient switching. Both Arabic/English draft/catalog cases passed in a subsequent focused final-build run; the Arabic case also passed against the frozen baseline. This is **13 distinct passing clinical scenarios across runs**, rather than a clean 13-pass aggregate. The initial transient failure remains recorded in `web/test-results/save-layout-clinical-regressions-webkit/`; no claim is made that its underlying timing sensitivity was fixed by this layout change.
- Clinical coverage includes diagnosis description save/clear, saved catalog choices, examination/diagnosis drafts, patient-selection geometry, loading scroll retention and all ten clinical tabs in both languages at 390/1440 px. The sixteen new stability cases passed in their original final-build runs in both engines.

## Scope and limits

Reviewed shared loading presenters, toast positioning, save actions and catalog/editor remounts. Other loading presenters already use fixed-position feedback; no additional production change was needed. The shared fix applies wherever `State` is used, including status/catalog placeholders before forms. Error and empty-state geometry is intentionally retained.

Browser evidence uses synthetic fixtures and covers the listed flows, rather than every application screen or clinic-host acceptance. No backend restart, stored-data/key update, installer generation or version change was required. Unrelated workspace edits were preserved.
