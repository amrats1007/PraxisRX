# Patient file visit details design

**Intent:** Improve the existing Visit details tab's visual hierarchy and readability in Arabic and English, using the app's teal/navy palette and current React components.

**Approach:** Keep the visit selector beside the selected visit on wide screens and above it on smaller screens. Use distinct visit cards, a concise selected-visit header, and clearly titled sections for registration, complaints/notes, measurements, clinical records, and tests/attachments. A dense table would reduce room for notes; an accordion would add unnecessary steps to reading the selected visit.

**Scope:** Presentation only. Retain visit selection, original patient/visit anchors, API access, pagination, clinical detail actions, and read-only behavior. Preserve all unrelated workspace changes. No commit or runtime/data changes are needed.

## Tasks

- [x] Capture the existing tab with the production-build browser fixture.
- [x] Update `web/src/patient-file-visits.tsx` and add CSS scoped to `.file-visits-layout` for the selector, header, facts, and section hierarchy.
- [x] Build and run existing selected-visit layout checks in both languages, at 320–1487 px, in light/dark themes, plus visit selection, pagination, retry, and original-anchor regressions.
- [x] Inspect desktop and mobile screenshots, review the scoped diff, and run formatting/diff checks.

**Validation:** Existing browser checks already exercise these presentation and selection paths; no additional implementation-mirroring tests are needed for this reversible UI change. Use an isolated build/output directory to avoid stale production assets.

**Review focus:** Long complaints/notes, neutral empty values, long translated status text, older visits outside the first page, and RTL/LTR layout without horizontal overflow.

## Verification evidence

- Initial scoped production build passed; 30 existing Chromium/WebKit checks passed, covering 8 language/viewport/theme combinations per browser and 7 selection, detail, pagination, retry, and booking regressions per browser.
- Independent scoped code review found no actionable regressions.
- Desktop Arabic, 320 px Arabic, and desktop English dark screenshots were reviewed. Final refinements stack field labels above values and use the shared compact empty-state presentation for missing measurements.
- Playwright needed the existing browser cache configured with `PLAYWRIGHT_BROWSERS_PATH=C:\Users\amrat\AppData\Local\ms-playwright`; no browser installation was needed.
- Final production build passed at `web/.local/visit-details-final-build`; all 16 selected-visit responsive checks passed again on Chromium/WebKit after the refinements. Final Arabic desktop and 320 px screenshots were inspected. Prettier and scoped `git diff --check` passed.
- Browser artifacts: `web/.local/visit-details-before`, `web/.local/visit-details-checks`, and `web/.local/visit-details-final-checks`. No persistent test changes, commit, deployment, runtime restart, or clinic-data mutation.
