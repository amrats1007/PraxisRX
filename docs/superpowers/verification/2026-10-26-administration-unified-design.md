# Administration workspace unification — verification

Date: 2026-10-26

تم تطوير تطبيقات مساحة الإدارة الحالية على أساس تصميم مشترك، يشمل المحتوى الداخلي والقوائم والتفاصيل والنماذج والجداول والحالات والحوارات والإجراءات. التغطية النهائية تشمل **43 تطبيقًا في ثماني مجموعات**، مع أقسامها الداخلية. كان العدد 44 عند بداية العمل؛ إزالة تطبيق مسببات الحساسية المستقل حدثت كتعديل متزامن منفصل وتم الحفاظ عليها.

## Implemented system

- `administration-design.tsx` supplies a presentation context and reusable toolbar, summary, list/details layout, section and status components. The context follows React portals and applies administration classes to shared Card, Rows, CommandForm actions and Modal surfaces.
- `administration-design.css` defines common content spacing, panels, table chrome, section navigation, action areas, selection/focus treatment, status colors and responsive layouts using existing fonts, theme colors and sizing tokens.
- Catalog, clinic/access/workflow, operations/reports, backup, printing and health screens use these common pieces. Specialist paper previews, clinical definition editors, account matrices, reference tables and status meters retain their own necessary content structures.
- All administration applications inherit the context from `AdministrationApplication`; future applications using the shared UI primitives receive the common treatment. Further refinements should extend these components rather than introduce a separate visual system per application.

The approved design and complete current application inventory are in [the specification](../specs/2026-10-26-administration-unified-design.md). The execution record is in [the plan](../plans/2026-10-26-administration-unified-design.md).

## Verified results

| Check | Result |
| --- | --- |
| Current live-source TypeScript/Vite production build | Passed |
| Distinct Chromium scenarios, merging the main sweep with later affected reruns | **306 passed**, no remaining failed scenario |
| WebKit regressions for full-width stock forms, catalog typing/preservation and narrow/desktop account-role selection | **4 passed** |
| Firefox regressions | **3 passed**; the desktop account/role case repeatedly timed out during browser-context teardown |
| Complete application/child route matrix | **240 surface checks passed**: 43 application roots + 17 child sections in four scenarios |
| Print-template/prescription formatting, preview, readiness and publication regressions | **12 passed** within the Chromium total |
| Formatting and scoped whitespace checks | Passed for 33 owned source files and six test files |
| Independent source and visual reviews | Approved after the recorded fixes; no remaining actionable task finding |

The Chromium total counts each `(project, file, scenario title)` once, using its latest result. It does not add duplicate reruns together. The first broad run produced 269 passes and 13 failures; all 13 were resolved or reproduced as stale test expectations/data and passed their affected reruns. The later 58-case affected sweep, eight-case regression sweep, five-case visual-polish/deletion sweep and three-case final-label/deletion sweep passed. The all-route matrix and printing sweep passed separately.

The Firefox limitation is not reported as a full Firefox pass. Its failing case reached browser cleanup and emitted Windows headless graphics/compositor errors; an isolated retry again timed out closing the context. Chromium and WebKit passed the corresponding user-facing selection checks. The initial sandbox also denied Firefox launch; an authorized unsandboxed local test run launched it successfully, exposing the separate cleanup issue.

## Route and visual coverage

Each matrix scenario visited all 43 canonical application roots and 17 current child sections, checked document containment, collected browser exceptions, and asserted that merely visiting the screens issued no mutation requests.

| Language | Width | Theme | Surfaces |
| --- | ---: | --- | ---: |
| Arabic / RTL | 1440 px | Light | 60 |
| English / LTR | 1440 px | Dark | 60 |
| Arabic / RTL | 390 px | Dark | 60 |
| English / LTR | 320 px | Light | 60 |

Existing focused suites also covered 768 px layouts, long catalog names, populated account matrices, reference tables, notifications, health/certificate dialogs, saved-setting preservation, offline/closed/read-only state and granular permissions.

The visual reviewer inspected all 60 desktop surfaces in both desktop scenarios through exact screenshot contact sheets, and the top 910 pixels of all 60 surfaces in both mobile scenarios. Full-size specialist and narrow-screen screenshots supplemented that review. This is not a claim that every pixel of every long mobile screenshot was manually inspected.

All 16 replacement screenshots for the final Vitals/visit-type/Products polish were reviewed. The implementer additionally inspected final Arabic 390 dark and English 320 light screenshots showing the visible localized `حذف` / `Remove` label, full-width visit-type inputs and readable follow-up controls. These final captures supersede the earlier remove-symbol caveat.

## Findings fixed during verification

1. Simple catalog search hid a new or edited row mid-keystroke when its name stopped matching the query. A failing regression demonstrated `Fresh diagnosis` being saved as `F`. New, focused and edited rows now stay visible until cancellation or the authoritative save remount; filtered records, IDs, versions, unknown fields and sibling catalogs remain in the payload.
2. Accounts and roles now share bounded list/details composition, explicit selection and a no-selection prompt. A follow-up header-class collision was removed, and distinct English account names remain visible alongside the original name and username.
3. Notification rule CSS no longer overrides the existing mobile grid breakpoints with a forced wide grid.
4. Isolated stock product/receipt forms use their available width. The starting product form measured 56.51% of its content region; the regression now requires more than 90% and passes. Empty administration Products views no longer render a blank summary bar.
5. The shared list/editor layout now stacks on narrow screens even when reused without the administration shell, fixing the standalone medication catalog's narrow and long-name regressions.
6. Vitals Edit/Save actions follow the same logical reading edge as other forms. The old RTL gap measured 1181.9 px; reading-edge checks now pass for both sections in Arabic/English desktop/mobile variants.
7. Repeated settings collection fields stack on phones. English visit-type names and follow-up labels remain readable at 320 px, and remove controls have explicit localized visible and accessible labels.

## Test fixture repairs and preserved behavior

The following repairs changed tests rather than production authorization, validation or business rules:

- Operation tests now serve the selected production build locally instead of relying on a potentially stale running server. Their application-access response now matches the actual API contract; receipt creation explicitly grants `stock.create`. Existing resource-isolation, waste endpoint, version, quantity and reason assertions remain.
- Report fixtures use the existing saved/finished vocabulary rather than retired signed/finalized states.
- Item lock assertions target the existing scoped `Close Medicine` / `Reopen Medicine` accessible names. Closed source settings are asserted readable with disabled fields, no Edit action and no writes.
- The official-reference copy test previously wrote P50 `3.5` into a neonatal height row whose P10 is `47.458088`. Baseline computation reproduced the validation error before the redesign. The test now uses valid P50 `50.5`, retaining its copy, isolation, version and persistence assertions. Growth data, calculation and validation sources were not changed.
- Bilingual-name assertions target the visible English text within the accepted compact list instead of requiring a separate table cell.

The passing suites exercise clinic/schedule hidden-field preservation, optimistic versions, independent settings scopes, shared Vitals drafts, medication order and item/catalog locks, account/role matrices, notification drafts/conflicts, financial request isolation, stock commands, report/export options, print formatting/readiness and health/certificate behavior. No production endpoint, database schema, monetary conversion, inventory calculation, clinical calculation or command payload was intentionally changed.

## Reproducibility and evidence

Evidence root: `.local/verification/administration-unified-20261026/`.

- `baseline-src/` and `baseline-tests/`: starting dirty source/test snapshots.
- `aggregate-results.json`: latest distinct scenario outcomes; `summarize_results.py` performs the merge.
- `route-coverage.json`: each visited canonical route, application ID and measured document/viewport width.
- `*-final-results.json`: individual Playwright report sets, including the original broad failures and their reruns.
- `verified-source-manifest.json`: SHA-256 equality of all 33 owned live/frozen source files. The shared shell, typography/theme globals, navigation/access modules and current catalog also matched the tested snapshot.
- `shared-settings-review.md`, `catalogs-operations-review.md`, `final-integration-review.md`: independent source reviews and fix verdicts.
- `visual-review.md` and `visual-boards/`: exact visual-review scope and original/replacement findings.
- `stock-fixture-audit.md`, `growth-copy-audit.md`: baseline evidence for fixture repairs.
- `live-build-final.log`: final live-source build; `diff-check-warnings.log`: informational line-ending warnings from the whitespace check.

The final live-source assets are `index-Db15hWAq.css` and `index-GRcqZVZl.js`, built to `.local/verification/administration-unified-20261026/live-verified-dist/`. The existing bundle-size warning remains informational.

Snapshot test workspace: `web/.local/verification/administration-unified-frozen/`. Screenshots and traces are under `web/.local/verification/administration-unified-{core,affected,regressions,matrix-final,printing,polish,label-final,webkit,firefox,firefox-recheck}/`.

Concurrent changes to the retired allergen route, patient-edit presentation in `operations.tsx` and measurement comparison row sizing were preserved and excluded from attribution to this task. Immutable build/test snapshots avoided mixed-asset failures while those other local changes were being made.

## Scope limits

Verification used synthetic browser fixtures. No real clinic/account/settings mutation, backup, recovery, certificate renewal, physical printer or clinic-device acceptance operation was performed. The actual renderer/physical paper output and installer packages were not rebuilt or accepted by these UI checks. No commit or push was made.
