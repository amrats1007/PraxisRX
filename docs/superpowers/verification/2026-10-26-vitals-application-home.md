# Vitals administration application home — 2026-10-26

Added the existing administration home pattern to the complaint, measurements and vital signs application. The home contains two section cards and the standard Home/Complaint/Measurements navigation. Complaint uses ClipboardList; measurements use HeartPulse. The measurement title is «القياسات والعلامات الحيوية» / «Measurements & vital signs».

Canonical routes:

- `/staff/admin/vitals`
- `/staff/admin/vitals?section=complaint`
- `/staff/admin/vitals?section=measurements`

The home does not load the settings editor. Both editor routes share one versioned vitals settings document and React editor instance, preserving unsaved fields, selected measurement, edit mode and room-entry policies across section changes. Validation navigates to an incomplete field's section. Whole-document saves, permission checks and data locks are retained. Standalone consumers keep internal tabs, with the same icons and measurement title.

Verification:

- Watched the new Arabic/English home tests fail before adding section metadata.
- Watched hidden-field validation tests fail before adding routed section-change handling, then pass afterward.
- `npm run build` passed on final source.
- 21 focused navigation scenarios covered all three browsers: Arabic/English home, icons, canonical sections, direct links/reload/back, shared edits and whole-document save, invalid hidden-field navigation, every directory application's canonical route, and retired route redirects. The initial concurrent run passed 20; one Firefox test timed out in initial `page.goto` before exercising the application. The same case passed unchanged in an isolated rerun (5.8s).
- 37 Chromium regression scenarios covered existing/new measurement saving, assigned identities, cancellation, room-entry policies, linked fields, fixed definitions, height posture, application closing/reopening, read-only/create-only/edit-only/delete-only authority, definition order and first-save behavior. Five fixed-card cases initially used the former internal tabpanel locator; after adapting that locator to the routed form, all five passed on rerun. The other 32 passed in the initial run.
- Inspected Arabic and English mobile home screenshots. Existing fixed-card cases also checked 1440px, 390px and 320px, including light and dark themes and detail dialogs.
- Independent scoped review found no significant issues. `git diff --check` passed, apart from line-ending warnings.

Evidence is under `.local/verification/vitals-home/`. Tests use synthetic data; no live settings were saved. This request changed frontend source/build only: no backend restart, installer rebuild, version change, commit or push.
