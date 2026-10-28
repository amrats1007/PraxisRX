# Previous-visit table overlap — verification

The reported overlap was reproduced with two previous visits containing multiline notes and measurements. The first table's last cells extended to y=792.34 while the next table began at y=767.25, reproducing the screenshot's measurement/next-visit collision.

The history list is a grid inside a bounded scrolling flex region. Its automatic tracks could shrink below the tables' painted content. Added `grid-auto-rows: max-content` to the existing scoped `.doctor-patients .patient-directory-visit-list` rule. Each visit table and separator now takes its intrinsic content height; the existing scrolling area handles the extra content.

## Verified

- Observed the focused Arabic reception desktop regression fail against the prior build before the CSS change.
- Current TypeScript/Vite build passed to `.local/patient-visit-overlap-20261027/dist/`: `index-SNRuP71r.css` and `index-CaEysjgh.js`.
- Chromium: **15 passed**. Eight new geometry scenarios cover Arabic/English, doctor/reception and 390/1440 widths. Seven existing scenarios cover stable patient-panel sizing, omitted values, zero/no measurements and registry-reader access.
- WebKit: **8 distinct scenarios passed**. The initial run had seven passes and one patient-list loading timeout before the table was opened. That unchanged scenario passed on an isolated rerun in 7.5 seconds. No timeout or application code was changed to obtain the rerun pass.
- Geometry assertions require every visit's cells to fit inside their own table and end at least 8 px before the following table. Notes retain their exact multiline text and no synthetic writes occur.
- Visually inspected the reproduced overlap and final Arabic desktop/mobile table boundaries. The measurements now finish above the separator and next visit.
- Scoped formatting/whitespace checks passed. The development server serves the updated CSS with HTTP 200.

## Evidence and scope

Source/test baselines and build: `.local/patient-visit-overlap-20261027/`. Browser results/screenshots: `web/.local/patient-visit-overlap-20261027/{red,chromium,webkit,webkit-recheck}/`. The clean final screenshot is `.local/patient-visit-overlap-20261027/preview-ar.png`.

The product change is one CSS declaration. Visit rendering, measurements, permissions and data remain unchanged. Verification uses synthetic fixtures; no clinic records, backend process, installer or version were changed. Other dirty workspace changes were preserved.
