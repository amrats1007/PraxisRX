# Reception lists — final acceptance of selected concepts 1 and 2 — 2026-10-16

final result: passed

The final production build is `index-B_jXFsaD.js` / `index-g9ddqvpj.css`. Concept 1 supplies the compact horizontal lists; concept 2 supplies the stacked ledger. Both retain the existing white/teal product tokens and independent waiting/booking workflows. The layout controls persist the employee's selection.

## Final visual comparison

The selected concepts and final actual list regions were physically combined and inspected in `.local/reception-lists-qa/critical-final-split-1440-comparison.png` and `critical-final-stacked-1440-comparison.png`; native-size final captures were also inspected for readable text. The manifest `critical-final-manifest.json` records source dimensions, capture paths, viewports, crops and matching 1920px boards. The source concepts are 1586 × 992 raster references without a specified CSS viewport; final desktop captures use 1440 × 1080 and 1920 × 1080 CSS viewports, DPR 1, synthetic APIs and blocked service workers. Fixture record counts and long example names differ intentionally.

No actionable P0/P1/P2 remains. Each desktop visit uses two text bands. Patient names remain on one line with full accessible titles, identity remains on the second line, and row actions stay alongside those bands. Capsule colors/icons retain the reference idea within normal product typography. The ledger's named column budgets and nonshrinking urgency badge preserve full status, time, priority, fee and preparation text. Preparation uses concise state words under its own column heading while keeping full accessible labels. Neutral long source text uses contained ellipsis with a full title. There are no required raster assets inside these list panels; existing standard icons remain crisp.

The earlier full-width cell and overflow-menu spacing P1 findings are resolved. The later source-bleed and critical-label truncation P2 findings are also resolved; the historical blocked review below describes the preceding build, not the accepted current state. The small final English Normal priority pill padding overflow was corrected by increasing the priority column from 80px to 90px.

## Verification and limits

Final affected checks passed: Chromium 4/4 Arabic/English at 1440/1920, Firefox Arabic1440 1/1 and WebKit Arabic1440 1/1. All 84 critical inner spans are unclipped, ledger capsule overflow is 0px, compact cells fill their table width and the minimum desktop name width is 142.59px. Reports are `.local/reception-list-design-critical-{final,firefox,webkit}.json`; each matching `.last-run.json` is passed. The production build, focused source formatting and `git diff --check` pass. Earlier behavior checks cover saved layout/retry, explicit attendance, permissions and row actions; the final width change does not alter those handlers. Backend preference version/idempotency integration tests passed separately.

The earlier 390px responsive check passed; phone rows may wrap to preserve readable controls. This final acceptance concerns the changed light-mode list surfaces and synthetic/local evidence, not installer freshness, clinic-device acceptance or real patient data. No new dark-mode or physical printing acceptance is claimed.

Final actual user-facing screenshots: `.local/reception-lists-qa/final-horizontal.png` and `.local/reception-lists-qa/final-vertical.png`.

---

# Reception lists — previous critical-width review (superseded) — 2026-10-16

final result: blocked

The user selected both the compact side-by-side lists (concept 1) and the stacked ledger (concept 2), with a switch between them. This review covers the waiting/booking panels and their rows, not the unchanged system header, fixture population or surrounding workspaces. Earlier QA reports remain below as historical evidence.

## Current findings

- **[P2, open] Ledger clipping now hides the meaning of preparation, arrival time and urgency.** In the final 1440px stacked screenshot, the broad capsule width cap correctly contains the long source label but also renders preparation as `التجهيز…`, clips arrival time, and compresses the urgent badge to partial text. The complete/incomplete distinction must remain visible in the list. Location: ledger fixed-column widths and capsule flex sizing in `web/src/reception-list-design.css`. Evidence: `.local/reception-list-design-final-verified/reception-list-design-ar-1-b0f9a-g-patient-rows-in-two-bands-chromium/lists-stacked-1440.png`; selected concept 2 displays complete preparation/state labels and times. Fix: budget widths for critical state/time columns and prevent urgency badge flex shrink; reserve ellipsis for neutral descriptive metadata such as a long custom source. Rebuild and recapture this same state before passing.

The compact view's earlier P1 is resolved: both panels now use their full widths, patient names retain useful visible space, critical payment/preparation capsules are visible before optional metadata, and the action rail occupies the two text bands without introducing a third row. Mobile retains both independent panels with readable wrapping cards and reachable actions. There is no remaining source bleed between ledger cells; the open issue above is loss of critical meaning through excessive truncation.

## Selected visual truth and rendered state

Both selected generated references are 1586 × 992 pixels:

- Compact: `C:/MiskTech/PraxisRX-Pediatrics/.local/reception-list-concepts-20261016/option-1.png`, list crop `(34,326,1552,882)`.
- Ledger: `C:/MiskTech/PraxisRX-Pediatrics/.local/reception-list-concepts-20261016/option-2.png`, list crop `(28,150,1559,925)`.

These raster concepts have no independently specified CSS viewport or DPR. They contain four sample rows per panel; the actual fixture contains two deliberately long names and source values. Row counts, fixture names, date values and the existing system shell are not fidelity defects. The source lists are normalized proportionally to 1100px width for combined comparison. The rendered panel crops are independently normalized to the same width without stretching.

Actual screenshots use the production build `index-DbTMcFTl.js` / `index-BY31Jlv1.css`, Arabic/light, mocked synthetic APIs, blocked service workers and default DPR 1. CSS viewports are 1440 × 1080 and 1920 × 1080; stacked full-page images are 1090px high due the surrounding page/footer. Wide captures:

- `.local/reception-list-design-final-verified/reception-list-design-ar-1-b0f9a-g-patient-rows-in-two-bands-chromium/lists-split-1440.png` — 1440 × 1080.
- `.local/reception-list-design-final-verified/reception-list-design-ar-1-b0f9a-g-patient-rows-in-two-bands-chromium/lists-stacked-1440.png` — 1440 × 1090.
- `.local/reception-list-design-final-verified/reception-list-design-ar-1-0bbac-g-patient-rows-in-two-bands-chromium/lists-split-1920.png` — 1920 × 1080.
- `.local/reception-list-design-final-verified/reception-list-design-ar-1-0bbac-g-patient-rows-in-two-bands-chromium/lists-stacked-1920.png` — 1920 × 1090.
- Mobile same-build evidence: `.local/reception-list-design-final/reception-list-design-390p-9f27f-wport-and-actions-reachable-chromium/lists-mobile-390.png` — 390 × 2135 full page, CSS viewport 390 × 844. There is no mobile source reference; this is a responsive adaptation rather than an invented exact mobile target.

For panel-region comparison, actual 1440px captures use `(34,374,1406,675)` compact / `(34,374,1406,1008)` ledger; 1920px uses `(194,374,1726,675)` / `(194,374,1726,1008)`. The product content max width explains the larger 1920px gutters. Exact source/capture/crop records are in `.local/reception-lists-qa/final-manifest.json`. Source and actual are physically combined, opened and inspected in `final-split-1440-comparison.png`, `final-split-1920-comparison.png`, `final-stacked-1440-comparison.png`, and `final-stacked-1920-comparison.png` under `.local/reception-lists-qa/`. The earlier `width-fixed-*` boards preserve the preceding iteration. Native-size captures supplement the overview boards for readable labels and the reported clipping.

## Required fidelity surfaces

- **Fonts/typography:** Existing bundled Noto Sans Arabic and Inter, normal navy headings and compact 11–14px row text retain the product's established typography. Long patient names occupy one line with ellipsis and a full accessible title; the reference's short names do not imply fixed record strings. Identity occupies the second line. The open P2 concerns critical token truncation, not a font-family mismatch.
- **Spacing/layout:** Both panels remain independent and visible. Compact rows use a rank cell, two content bands and a separate icon rail; the old full-width action band is gone. Ledger restores aligned headers and patient identity in two lines. The selected references' larger mock icons and decorative density are normalized to the existing product controls. Mobile permits additional metadata wrapping and 44px actions instead of enforcing the desktop two-line constraint at phone width.
- **Colors/tokens:** Shared white, pale gray, navy and teal tokens are retained. Neutral icon capsules, teal confirmed/settled states, blue operational states, amber pending states and restrained red urgency are coherent with the supplied label references. Icon and text accompany color. Booking confirmation is not styled as recorded attendance or visit readiness.
- **Image quality/assets:** No raster imagery is required inside these panels. Existing standard Lucide icons remain crisp; no CSS art, custom-drawn SVG, emoji or fake image asset replaces a reference asset. The surrounding product brand remains unchanged and outside this scoped list comparison.
- **Copy/content:** Normal list titles and action semantics remain. The two layout controls show `أفقي` and `رأسي`. Compact payment labels are concise while the full meaning remains in accessible labels/titles. Optional long source text can scroll in the compact metadata band and has its full title. Actual visits alone receive authorized visit fee/preparation badges. The open P2 must be fixed before critical ledger state labels can be considered faithful to the selected target.

## Comparison history

1. **[P1, resolved] Compact record cells inherited `td { max-width:310px }`.** Despite a much wider panel, the record grid was limited to 310px; root measurements found only about 68px available for content. Names became effectively unreadable. The scoped compact record cell now has `max-width:none`; current full-width captures and browser geometry checks confirm useful name width and full table coverage.
2. **[P1, resolved] Overflow menus inherited generic details spacing.** Generic `margin-top:12px` and `padding:17px 0` inflated the action menu and row, creating a false third band. The scoped menu now resets margin, padding, border and background. Current screenshots show actions centered alongside the two content bands. Name/status/slot occupy the first band; identity and critical readiness lead the second, followed by optional facts.
3. **[P2, resolved] Long custom source labels bled into ledger fee/preparation cells.** Earlier width-fixed captures showed the source capsule running across neighboring columns. Ledger facts/capsules are now bounded to the cell, and text ellipsis/full titles prevent this bleed. Current capture confirms cell containment. The broad cap revealed the separate open P2: equal narrow critical columns now truncate meaningful state/time text, which needs a width/flex correction and recapture.

## Interaction/semantic evidence and limits

This is saved-render visual QA. Separate focused browser tests cover layout switching, persisted preferences/version behavior, wide two-band geometry, long-name accessible titles, page/panel overflow, compact critical readiness visibility, optional metadata scrolling, full source titles and ledger fact bounds. Those geometry assertions do not establish that a truncated state label remains meaningful; visual inspection identified the open P2 despite geometric containment passing. Backend/permission/attendance semantics are verified separately by the integration owner. This report does not establish installer freshness, clinic-device acceptance, real patient/financial data, physical printing or a separately inspected dark-mode state.

## Remaining implementation checklist

- Preserve full readable preparation state, arrival/slot time and urgency in the 1440px ledger.
- Keep long neutral source ellipsis/full titles and compact two-band behavior.
- Rebuild and capture the same final desktop/mobile states.
- Open selected concept plus revised rendering together, then update this current result to passed only when no P0/P1/P2 remains.

---

# Registration workflow refinements QA — 2026-10-16

final result: passed

This current pass compares the user's annotated production screenshots with the actual updated registration dialogs. The target is the same chosen white/teal design with the user's requested copy, removals, open contacts, split clinical sections and booking complaint. It is not an additional design proposal. Earlier reports are preserved below as historical evidence; their statements about retained copy/results describe those earlier iterations only.

## Current findings

No actionable P0/P1/P2 visual differences remain after the patient-heading correction. Desktop and mobile comparisons show no overlapping labels, clipped controls or horizontal overflow inside the modal. The fixed save footer remains visible while the form content scrolls. Contacts are open by default and use compact soft-background cards, clear row titles, a small remove action, white inputs and a teal add action. The lookup spans the available width with no New child action, and the selected-patient card remains in its existing compact area beneath it.

The revised subtitle is `بيانات المريض وتفاصيل الزيارة والحجز`. The visible new-patient heading is gone. The lookup label is `البحث عن المريض`, and source/test inspection confirms the exact placeholder `اسم الطفل، رقم المريض، الهاتف أو العنوان`; the selected screenshots contain a query so do not themselves display the placeholder. Mode controls read `تسجيل زيارة` and `حجز زيارة`, with `حفظ` as their normal save action. The arrival capture shows separate `الشكوى` and `القياسات` disclosures, weight/temperature first and height/posture second. Booking retains the complaint section without measurement controls. Results/attachments and both requested explanatory notes are absent. Normal incomplete-booking validation still explains the disabled save state through the required date/time inputs.

## Current source visual truth

| Target region | Exact user source | Source pixels |
| --- | --- | --- |
| New patient heading, subtitle and mode copy | `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-28b24a3a-7044-481a-b516-074a089ca82e.png` | 1102 × 828 |
| Family/contact design | `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-b2b969ef-a665-4116-aacd-9ff1e9b782c0.png` | 1055 × 409 |
| Complaint/measurement split and field swap | `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-30bb4be9-e11b-4823-9102-0a93621136de.png` | 1075 × 804 |
| Selected lookup, modes and save copy | `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-cac75811-d08a-4b0a-a1c3-7c962717cee3.png` | 1091 × 874 |

The annotations and written request define intentional changes to the source images. Old copy, closed contact state, combined clinical content and removed actions are not fidelity requirements. The source screenshots are desktop crops with unknown original CSS viewport/DPR. They provide no mobile reference; the 390px captures are reviewed as a responsive adaptation, not as a pixel-identical mobile reconstruction.

## Current implementation evidence and normalization

Production build inspected in `web/dist/index.html`: `index-Cjm0kfCM.js` and `index-uO7iAMiC.css`. Captures use actual `web/dist` rendering, synthetic APIs, Arabic/light, blocked service workers, and the Playwright default `deviceScaleFactor: 1`. CSS viewports are 1440 × 1024 and 390 × 844. The source images are proportionally normalized to 880px width for the comparison boards. Desktop implementation modal crops remain 880 × 992; mobile remains 370 × 824 at native captured density. No implementation screenshot has been stretched to a desktop shape.

| State | Exact desktop implementation path | Exact mobile implementation path |
| --- | --- | --- |
| New patient, no visible heading, date mode, contacts initially open | `.local/registration-workflow-final-affected/reception-registration-wor-5d381-essible-add-remove-controls-chromium/new-patient-1440.png` | `.local/registration-workflow-final-affected/reception-registration-wor-32354-essible-add-remove-controls-chromium/new-patient-390.png` |
| Open contacts with all fields and add/remove controls | `.local/registration-workflow-final-affected/reception-registration-wor-5d381-essible-add-remove-controls-chromium/contacts-1440.png` | `.local/registration-workflow-final-affected/reception-registration-wor-32354-essible-add-remove-controls-chromium/contacts-390.png` |
| Selected patient, persistent full-width lookup, arrival mode | `.local/registration-workflow-final-chromium/reception-registration-wor-57637-able-in-arrival-and-booking-chromium/selected-patient-1440.png` | `.local/registration-workflow-final-chromium/reception-registration-wor-0f812-able-in-arrival-and-booking-chromium/selected-patient-390.png` |
| Arrival, both clinical disclosures expanded, bottom content and footer | `.local/registration-workflow-final-chromium/reception-registration-wor-57637-able-in-arrival-and-booking-chromium/arrival-sections-1440.png` | `.local/registration-workflow-final-chromium/reception-registration-wor-0f812-able-in-arrival-and-booking-chromium/arrival-sections-390.png` |
| Booking, complaint expanded, required time still empty | `.local/registration-workflow-final-chromium/reception-registration-wor-57637-able-in-arrival-and-booking-chromium/booking-complaint-1440.png` | `.local/registration-workflow-final-chromium/reception-registration-wor-0f812-able-in-arrival-and-booking-chromium/booking-complaint-390.png` |

Modal-only implementation captures are 880 × 992 / 370 × 824. Full-page desktop captures are 1440 × 1024 and are cropped to `(280,16,1160,1008)` for comparison. Full-page mobile contacts are 390 × 1360, and clinical/booking captures are 390 × 1410 because the page behind the fixed dialog is taller than the viewport; they are cropped to `(10,10,380,834)` so the background is not counted as dialog overflow. The complete per-image paths, pixels and crops are in `.local/registration-workflow-qa/manifest.json`.

## Combined comparison inspection

The source and final implementation are physically combined in each board and were opened together for this review. All boards are in `.local/registration-workflow-qa/`:

- Full modal comparisons: `new-patient-1440-comparison.png`, `new-patient-390-comparison.png`, `contacts-1440-comparison.png`, `contacts-390-comparison.png`, `selected-patient-1440-comparison.png`, `selected-patient-390-comparison.png`, `arrival-sections-1440-comparison.png`, `arrival-sections-390-comparison.png`, `booking-complaint-1440-comparison.png`, and `booking-complaint-390-comparison.png`.
- Readable focused controls: `contacts-focused-comparison.png` compares the former ungrouped contacts with the final card/title/inputs/actions. `legend-correction-history.png` compares the pre-fix replacement patient heading against the corrected same-viewport form.
- Board construction: `compare.py` uses Pillow for QA contact sheets only. The underlying browser-rendered screenshots remain unchanged. There is no generated-image substitution for implementation evidence.

## Required fidelity surfaces — current pass

- **Fonts and typography:** Existing bundled Noto Sans Arabic/Inter, navy headings and readable medium-weight field labels remain consistent with the selected design. Desktop title/body hierarchy and 16px mobile form controls are readable in the combined and focused boards. Arabic shaping, label wrapping, unit notation, contact row titles and selected-patient values show no collision or truncation. The intentionally removed patient heading no longer leaves a redundant title row.
- **Spacing and layout rhythm:** The existing 880px modal, modest gutters, thin dividers and fixed footer are retained. Contact cards group the four inputs without the former full-width delete row; desktop uses two columns and mobile a single column. The user explicitly requested open contacts, so the first view contains more family fields and later visit details scroll lower. This is expected information exposure, not unintended density drift. Clinical disclosures are independently bounded, and the changed temperature/height order is clear in both widths.
- **Colors and tokens:** Existing white surface, pale background, navy text and normal teal tokens are retained. The active visit mode, outlined add action, enabled and disabled save states remain distinct. Existing amber optional-completion hints still identify deferred preparation; no extra warning palette, gradient or decorative surface was added.
- **Image quality and assets:** These form interiors contain no required raster artwork. Existing Lucide icons remain sharp, consistently sized and appropriate for search, person, contacts, calendar, add, remove and save. The small white person icon tile is the existing selected-identity treatment. No logo, image asset or icon was substituted with custom CSS art, hand-drawn SVG, text glyphs or generated placeholders.
- **Copy and content:** The exact requested terms, removals and separate complaint/measurement headings are visible where the captured state exposes them. Subtitle and save copy are shorter and coherent independently of the prompt. Synthetic names, zero test fee and sample query differ from the user's records and do not imply production patient data or fee acceptance. Pinned attendance/edit recovery retains contextual actions outside the two renamed normal save flows.

## Current comparison history

1. **[P2, resolved] A visible replacement patient heading remained after the requested heading removal.** The first capture in `.local/registration-workflow-final-chromium/.../new-patient-1440.png` still displayed `بيانات المريض` in place of the removed `بيانات المريض الجديد`, adding an unwanted title row. The implementation owner removed the legend and kept the fieldset's accessible name via `aria-label`. Final evidence is the two `.local/registration-workflow-final-affected/.../new-patient-*.png` captures. `legend-correction-history.png` and the final new-patient comparison boards show no visible replacement heading, on desktop or mobile. No other visual fix was needed after this recapture.
2. **[P2 workflow, resolved in source] Untouched rescheduling could erase an approved guardian's complaint.** Independent backend review found that an absent private complaint was initially projected as an empty string, which the new edit field could submit as an intentional clear. The backend now reads the original approved guardian submission when no staff override exists, omits an absent complaint, and preserves explicit private empty overrides. Added regressions cover untouched schedule edit then attendance, staff replacement/clear precedence and original provenance. This is a functional review finding, not a screenshot claim; the integration owner reports execution separately.

## Current interaction evidence and limits

The capture/spec source exercises lookup selection, switches arrival/booking, opens complaint/measurement disclosures, enters a complaint, exposes the contact fields and captures reachable save actions. Source review confirms the unedited virtual contact row is not persisted, partial contact details require name and relationship, booking submits only complaint, and arrival submits complaint plus the named measurements. The workflow tests separately assert one correct endpoint and refreshed desk panel for each save mode; screenshots alone cannot prove server queue membership or complaint persistence. Runtime test totals and final backend results are intentionally left to the integration verification record instead of inventing a new combined pass count here.

This visual pass covers saved Chromium Arabic/light desktop and mobile captures. It does not independently claim a dark-mode, browser-console, clinic-device, installer, production-data or physical-printing acceptance check. The final frontend assets match the integration owner's latest stated build; subsequent backend-only corrections do not alter these pixels. No unresolved visual decision or P3 polish item is required for this annotated iteration.

## Current implementation checklist

- Annotated source and actual final browser screenshots opened together in combined inputs.
- Desktop and mobile modal regions normalized without stretching responsive layouts.
- Header removal, exact copy, full-width lookup, absent new-child action and compact selected card checked.
- Open contact cards, clear add/remove controls and all four mobile fields checked.
- Separate complaint/measurement sections, temperature/height swap, booking complaint and removed results/notes checked.
- Enabled/disabled save states and persistent reachable footer inspected.
- Earlier visual finding documented, fixed and compared again; no actionable P0/P1/P2 visual issue remains.

---

# Registration dialog design QA — 2026-10-16

final result: passed

This review covers the user's selected designs **1, 4, and 7** and their subsequent requests: compact age units inside the inputs; a compact selected-patient card replacing the empty state beneath the persistent patient lookup; no similar-records block in patient creation; and no edit action inside that compact card. The historical reviews below are preserved unchanged.

## Findings

No actionable P0/P1/P2 issues remain in the compared captures. The final mobile age capture visibly separates the segmented age/date selector from all three age inputs. The selected-patient capture preserves the lookup row, replaces its empty-state region with a compact read-only identity, and keeps every identity detail readable.

The implementation preserves existing product copy, permission-dependent sections, shared tokens and responsive form behavior. It is an implementation of the selected visual directions in the existing product rather than a replacement of its registration workflow.

## Workflow integrity follow-up

The final review identified a P2 introduced by leaving the lookup visible: a staff member could switch the selected patient while clinical data, files, or command state still belonged to the previous patient. A shared guard now preserves the patient, draft, files and recovery markers in that condition, including the New child action. Clean changes with neutral booking options and same-patient reselection remain available. Recovery adoption checks the guarded selection before clearing its marker.

The new regressions first produced three expected failures and one clean-switch pass. After the fix, all 12 unique browser cases passed across Chromium, Firefox and WebKit in separate runs, plus 18 existing Chromium selection, pinned identity, retry, recovery-adoption and patient-only cases. Firefox required an approved retry after a sandbox browser-launch denial; the retry passed. The final source build passed with `index-Bj7pWg-c.js` and unchanged visual CSS `index-zcJAxkHo.css`. The guard changes no normal-state visual layout, so the compared screenshots remain applicable.

## Source visual truth and normalization

All three generated references are 1487 × 1058 pixels. Their browser backdrops and synthetic surrounding pages are excluded from this comparison. Approximate modal crops are recorded as `(left, top, right, bottom)`:

| Selection | Exact source path | Modal crop | Cropped pixels |
| --- | --- | --- | --- |
| 1, new patient plus visit | `C:/Users/amrat/.codex/generated_images/01a14476-9185-7c23-b36f-b8d717546d8f/exec-7874feb2-8d9f-4682-97f4-ee366757ba9a.png` | `(292,17,1195,1040)` | 903 × 1023 |
| 4, patient lookup plus visit | `C:/Users/amrat/.codex/generated_images/01a1447c-0bdd-7301-9dfd-6bf536bef2e4/exec-c46610e6-6e47-4a30-a99a-4201f164fdc7.png` | `(317,49,1170,1031)` | 853 × 982 |
| 7, patient-only creation | `C:/Users/amrat/.codex/generated_images/01a1447c-20e5-7471-a7f2-4d3730de4e04/exec-43f43db1-5d34-4963-aac6-c7ce7e77d97c.png` | `(320,147,1169,955)` | 849 × 808 |

The sources are raster design concepts with no independently specified CSS viewport or DPR. Source modal crops and rendered modal captures were placed together in each comparison input, normalized to equal modal width with the aspect ratio preserved. Full desktop boards use 760-pixel columns; mobile boards use 370-pixel columns. Focused boards normalize the source to the implementation's modal width before extracting the compared control region. This avoids treating generated backdrop proportions or image density as UI defects.

Rendered evidence comes from the actual production `web/dist` build with mocked, synthetic API responses and blocked service workers. Desktop CSS viewport: **1440 × 1024**, default **deviceScaleFactor 1**. Mobile CSS viewport: **390 × 844**, default **deviceScaleFactor 1**. Full-page mobile screenshots can be 390 × 1360 because the page behind the dialog is taller than the viewport; modal-only captures remain 370 × 824, except the shorter patient-only capture at 370 × 816. The modal regions, rather than the full-page backdrop, are the fidelity evidence.

Current rebuilt asset references were inspected in `web/dist/index.html`: `index-Bj7pWg-c.js` and `index-zcJAxkHo.css`.

## Rendered evidence and state

All paths in this section are relative to `.local/registration-design-20261016/evidence/`.

| State | Desktop modal pixels / path | Mobile modal pixels / path |
| --- | --- | --- |
| Design 1, Arabic/light, new-patient form with visit, date mode, filled synthetic fields | 880 × 992, `design1-new-patient-1440-modal.png` | 370 × 824, `design1-new-patient-390-modal.png` |
| Design 4, Arabic/light, no selected patient, empty lookup state, arrival mode, save disabled | 880 × 972, `design4-search-1440-modal.png` | 370 × 824, `design4-search-390-modal.png` |
| Design 7, Arabic/light, patient-only form, date mode, female selection, filled synthetic fields | 760 × 616, `design7-patient-only-1440-modal.png` | 370 × 816, `design7-patient-only-390-modal.png` |
| Subsequent user request, Arabic/light, selected read-only patient under persistent lookup | 880 × 988, `design4-selected-patient-1440-modal.png` | 370 × 824, `design4-selected-patient-390-modal.png` |
| Subsequent user request, Arabic/light, compact age mode and aligned name | 880 × 992, `age-after.png` | 370 × 824, `age-mobile-after.png` |

The evidence manifest is `manifest.json`. Capture scripts are `.local/registration-design-20261016/capture.mjs` and `age-capture.mjs`; comparison construction is `compare-evidence.py`. The scripts serve the production build and synthetic fixtures, not a separate visual recreation.

### Full-view comparisons opened and inspected together

- `comparison-design1-desktop.png` and `comparison-design1-mobile.png` pair the selected reference with the rendered combined creation form.
- `comparison-design4-desktop.png` and `comparison-design4-mobile.png` pair the selected reference with the rendered lookup/empty state.
- `comparison-design7-desktop.png` and `comparison-design7-mobile.png` pair the selected reference with the rendered patient-only form.
- `comparison-selected-desktop.png` and `comparison-selected-mobile.png` pair the earlier selected-patient layout with the final compact replacement.
- `comparison-age-desktop.png` and `comparison-age-mobile.png` pair the earlier age layout with the corrected layout.

### Focused comparisons opened and inspected together

`comparison-design1-focused.png`, `comparison-design4-focused.png`, and `comparison-design7-focused.png` show the reference and implementation controls, Arabic type hierarchy, segmented choices, native date fields, label rhythm and selected states at a readable scale. `comparison-age-mobile-focused.png` shows the earlier mobile selector/input collision next to the final clear separation. These focused views supplement the full-modal inspection; the report does not rely on tiny full-view text alone.

## Required fidelity surfaces

- **Fonts and typography:** Existing bundled Noto Sans Arabic and Inter are retained. Arabic shapes, numerals, medium-weight labels and bold titles are clear in the focused comparisons. Production hierarchy uses 20px desktop/18px mobile dialog titles, 14px body and 12–13px labels, with 16px mobile text inputs. The production typography is deliberately calmer and denser than some oversized generated reference glyphs; it remains consistent with the rest of PraxisRX. Selected-patient details retain readable labels/values and wrap on mobile. No text collision or clipped field value was observed. Native date formatting follows the browser rather than a painted `dd/mm/yyyy` placeholder.
- **Spacing and layout rhythm:** Modal widths are 880px combined and 760px patient-only, with 22px desktop content gutters, compact section separators and restrained rounded corners. Design 1 preserves the two-column patient grid; design 7 preserves the full-width name and the gender/date grouping. Visit fields use the shared production grid and become single-column at narrow widths. The lookup row and empty/selected content occupy one consistent region. The footer is outside the content scroll region and remains visible in every mobile capture. Additional permitted preparation content scrolls normally. The final age fields are aligned on desktop and have a visible 8px mobile clearance below the selector.
- **Colors and visual tokens:** White `--surface`, pale `--bg`, navy text, shared `--teal`/`--teal-soft`, muted secondary labels and existing border tokens carry the chosen references' white/teal direction. Active choices, primary actions and radio selections are visibly distinct. Optional preparation hints retain the product's existing semantic warning token. No new palette, decorative gradient or background artwork was added. This pixel review covers light mode; broader dark-mode behavior is supported by the existing shared variable contract and automated checks rather than being claimed as a separately inspected dark capture here.
- **Image quality and asset fidelity:** These modal interiors need no raster artwork. Existing standard Lucide icons remain sharp at the captured density and appropriate to the controls. Patient/registration icons use the product's current icon family; the generated baby and gender symbols are not required visual assets for these native form controls. No custom SVG drawing, CSS artwork, emoji illustration, generated placeholder image, or reconstructed logo was introduced. The backdrop product logo is outside the compared modal region.
- **Copy and content:** Original Arabic titles and workflow labels are retained, including `تسجيل/حجز زيارة` for the generic lookup path, despite the generated design 4 title saying `حجز وتسجيل`. Required asterisks and optional field hints reflect the real product contract. The age units appear as requested inside the empty fields; visible redundant labels/helper copy are suppressed while accessible names remain. The compact selected-patient state retains name, age, date of birth, gender, phone, patient reference and address, without an edit action. Similar-record creation UI is absent according to the user's subsequent request. Dynamic sample names, queue values and monetary values differ between the generated mock and fixture captures; they are synthetic fixture data, not hardcoded product copy or a fee calculation acceptance claim. Permission-dependent results sections remain governed by the existing product permissions.

## Interaction and accessibility evidence

The production-rendered capture setup opens all three entry paths and the selected-patient path, fills the new-patient fields, changes the gender radio, focuses the heading, waits for bundled fonts, and resets the modal content scroll to its top. Related browser checks cover the persistent lookup, selection, disabled save state, read-only identity, safe close/reopen, exact uncertain replay, the age/date radio group, compact unit placeholders with accessible labels, payload preservation and no selector/input overlap. Native inputs and radios, their focus styling and the fixed footer remain in use. The root's separate in-app browser review inspected the working local preview and its controls; this report's visual comparisons are based on the saved browser-rendered production-build captures above.

Automated verification reported for this iteration: the larger 57-case run initially had 51 passes and 6 mobile age-overlap failures; after the targeted CSS correction, all **15/15 age checks** passed across Chromium, Firefox and WebKit, including all six previously failing cases. The separate existing-flow regression owner reported **7/7** selected-patient cases and **8/8** registration/removal/edit-guard cases in Chromium. Earlier baseline counts belong to their own runs and are not added into a new single-suite total. Browser console status is not independently reasserted by this screenshot-only review; no runtime console capture was generated by the comparison script.

## Comparison history

1. **[P2, resolved] Age mode broke the desktop first-row alignment.** Before: the name input started at y=196.578125px and the age inputs at y=224.578125px, a 28px difference. The original visible unit labels/helper expanded the age group. Fix: retain semantic labels, present the units as placeholders, suppress redundant visible age labels/helper in the compact registration presentation and align the age row. After: the name input starts at y=196.578125px and all age inputs at y=197.140625px, a 0.5625px difference. Visual evidence: `comparison-age-desktop.png`; measured evidence: `.local/registration-design-20261016/age-before.log` and `age-after.log`.
2. **[P2, resolved] Selected identity occupied excessive space and displaced the lookup.** Earlier desktop identity height measured by the implementation owner was approximately 251.7px. Fix: render the selected identity in the same region that held the empty placeholder, retain the lookup row, reduce the identity to a 110px desktop target, remove the edit action, and use compact inline label/value rows. After: the saved desktop capture shows the compact card beneath the retained lookup and all six details. Mobile grows naturally to retain readable details. Visual evidence: `comparison-selected-desktop.png` and `comparison-selected-mobile.png`; no fixed clipping height is applied to long content.
3. **[P2, resolved] Mobile compact age inputs touched/overlapped the segmented selector.** The first compact-age mobile capture placed the input top at y=265.953125px while the later measured selector bottom was y=269.953125px. Fix: apply the mobile compact-age row padding below the absolutely positioned selector. After: selector bottom y=269.953125px; all three input tops y=277.953125px; clearance 8px. Visual evidence: `comparison-age-mobile.png` and `comparison-age-mobile-focused.png`; measured evidence: `.local/registration-design-20261016/age-mobile-before.log` and `age-mobile-after.log`. The post-fix 15-case cross-browser check covers the overlap regression.

The final comparison found no further P0/P1/P2 issue and triggered no additional production changes from this QA pass.

## Open questions and practical limits

No visual decision remains open for these selected designs and the user's later adjustments. The generated references do not provide mobile layouts, so mobile evidence validates a readable responsive adaptation, not a fictional pixel-identical mobile reference. Desktop mock 4 uses two visit columns and a solid selected tab while the production family uses a consistent three-column desktop visit grid and soft teal selected choices, as requested for the implementation. Native semantics, existing Arabic titles and permission-controlled content take precedence over generated decorative details.

This is local visual/workflow evidence against synthetic data. It does not establish clinic-device installation, data retention, production patient records, financial acceptance, LAN trust, physical printing or installer freshness.

## Implementation checklist

- Selected source paths resolved and inspected against the actual modal captures in combined inputs.
- Desktop and mobile full-modal views and readable focused control regions inspected.
- Typography, layout rhythm, colors, assets and product copy checked explicitly.
- Compact age baseline, mobile selector clearance and compact selected identity verified after fixes.
- Persistent lookup, one placeholder/card region and read-only selected state checked.
- Required footer remains visible while the modal content scrolls.
- No actionable P0/P1/P2 finding remains; no further production CSS/source change was made during this final review.

Follow-up polish: none required for acceptance. Larger placeholder copy may be shortened editorially in a separate request if desired; single-line search inputs naturally clip long placeholders at narrow widths while their persistent labels remain readable.

final result: passed

---

# Installer design QA — PraxisRX 1.0.0 and historical revisions

Latest review date: 2026-10-13. The latest review covers public header/footer alignment, Arabic time-period placement, the footer release and native Chrome installation eligibility. Product version remains 1.0.0 and canonical installer output remains `bin/installers`. Following sections preserve historical screenshot/artifact evidence. The chosen monogram remains beside the exact name `PraxisRX`; browser tabs use the system symbol, while the native titlebar policy remains unchanged.

## Current public alignment, footer release and Arabic periods

Public header brand/preferences and footer identity/policy links align with the homepage's shared 1120px content bounds. Arabic and English landing/setup/login layouts passed 24 captures at 1920/1366/390/320px with equal edges and no horizontal overflow. Setup retains its existing maximum and non-overlapping outline/form columns; login retains its existing maximum. Representative desktop/mobile captures were opened and inspected under `.local/public-shell-corrections-20261013/alignment/`.

The compact footer logo stays physically left of `PraxisRX`; release text moves below the name/slogan and reads exactly `v1.0.0`. Arabic hours use leading zeroes and place `ص`/`م` physically left of each numeric endpoint; English AM/PM remains unchanged. Separate desktop/mobile Arabic/English hours captures and glyph-position checks confirm the requested placement.

Actual production Google Chrome 154 accepts the 192px/512px installation icons derived from the selected light symbol and naturally sends a trusted installation event. The button calls Chrome's original `prompt()` during a trusted click without opening fallback instructions. This isolated headless check did not display a native popup or confirm an installation on the clinic device. Product name, selected monogram and 1.0.0 version remain the current identity.

Worker migration now precaches the current JS/CSS before dropping v4, preserving a usable shell when the fixture server is stopped and HTTP caching is disabled. All six worker cases pass in Chromium/Firefox/WebKit without skips. Together with 78 public UI and 24 install-control checks, 108 relevant browser cases are verified. Final Google Chrome confirms active v5 holds the current compiled bundles. Final TypeScript/Vite compilation, canonical package rebuild and exact embedded frontend/PWA asset verification passed; unchanged native code retains its preceding full test/vet evidence. Current package hashes are recorded in `docs/VERIFICATION.md`. Existing clinic-device installation remains unverified.

## Previous logo, name and version order

The native system header now draws the logo on the left of the Latin `PraxisRX` wordmark and the release on its right in both languages. The entire group retains Arabic right anchoring and English left anchoring. Slogan alignment follows the measured name bounds. The web shared identity group also has a fixed left-to-right interior in public/setup/login headers and the sidebar; the footer uses a compact shared logo/name with its existing release label to the right. Current framed symbol, two-color name, language controls and surrounding reading flow are retained.

The native rendered-pixel regression covers 72/96/144/240 DPI, both languages and both themes; old Arabic ordering failed before implementation and corrected ordering passed. Fourteen captures from the delivered executables under `.local/system-brand-order-20261013/` include initial/completed/release-error owner states and compact/enlarged DPI. Four x64/x86 initial pairs match exactly. Arabic/light, English/dark, completed Arabic and compact Arabic captures were opened and inspected with no clipping or spacing concerns. Seven web capture scenarios verified physical logo-left/release-right ordering, correct light/dark symbol and no overflow; Arabic desktop, mobile dark footer/sidebar and English footer images were inspected.

All 93 relevant browser cases are verified: 92 passed in the combined run, and all 15 app-install cases passed after fixing an early synthetic-event fixture race. Full native tests/vet and production frontend compilation passed. An x86 resource commit failed once, succeeded on exact-step retry, and canonical checksum/metadata publication finished. Exact current embedded-frontend and PE/payload inspection passed for both 1.0.0 host packages. Existing clinic-host installation remains a separate acceptance step.

## Current benefit icons beside their text

All three guardian-benefit cards now put the icon on the right of both title and paragraph in Arabic, and on the left in English. Their existing mobile grid is applied at every width; text retains a flexible column while the 44px icon keeps its own column. Card colors, icon artwork and localized copy remain the current design.

Independent baseline/final captures under `.local/benefit-icon-row-20261013/` cover Arabic/English at 1366px, 960px, 390px and 320px. All 24 final card checks passed with a 15px gap and no horizontal overflow. Arabic/English desktop, English 960px and Arabic 320px captures were opened and inspected: the icon sits beside the text block, with natural title/body wrapping at narrow widths. Existing browser regressions passed all 60 checks across Chromium, Firefox and WebKit. Final production compilation, canonical packaging steps and exact embedded-frontend inspection passed for both 1.0.0 host packages, reusing previously completed native tests/vet for unchanged native code. Existing clinic-host installation remains a separate acceptance step.

## Previous 12-hour clinic opening hours

The homepage hours badges show `4:17 م – 10:17 م` for the requested afternoon range, with English AM/PM equivalents. Arabic period markers and the separator retain their correct positions through independently isolated endpoint spans. Midnight, noon, morning-to-afternoon transitions, one-digit legacy hours and closed days are covered by public UI checks. This is local wall-clock formatting without a date/timezone conversion or scheduling-data change.

Arabic/English desktop captures and Arabic 390px/320px captures under `.local/clinic-hours-12h-20261013/` confirm readable, correctly ordered badges and no horizontal overflow. Desktop Arabic/English and 320px images were opened and inspected. The combined homepage/presentation suite passed 60 checks across Chromium, Firefox and WebKit; all 21 presentation checks passed again after the final legacy-parser correction. Full native tests/vet passed before the frontend-only correction; final production compilation and canonical packaging steps produced both 1.0.0 host packages. Exact embedded-frontend inspection passed. Existing clinic-host installation remains a separate acceptance step.

## Current map action opposite the address

The homepage map action shares the address row above phones, at the opposing edge in Arabic and English. Desktop captures `.local/clinic-map-row-20261013/contact-ar.png` and `contact-en.png` were opened and inspected: both address/button boxes overlap vertically by 44px. The 390px Arabic capture wraps the button after the address, before the separator and phones, with scroll width exactly 390px. The action retains its existing teal appearance and HTTPS link behavior. Existing browser regressions passed 54 checks; both canonical 1.0.0 packages passed full native tests/vet and current embedded-frontend inspection.

## Current clinic welcome, slogan and identity

The welcome stands alone, followed by the selected-language clinic slogan. The uploaded logo is beside the clinic name, with multiline specialty/qualifications below the name. The previous physician line is replaced by the optional slogan configured during setup or through clinic settings. The unchanged description is divided into two desktop lines, with normal responsive wrapping on mobile. The original white/teal palette, restrained pediatric accents, logo containment/fallback, contacts, hours and portal actions remain.

Arabic and English desktop hero captures `.local/clinic-slogan-20261013/hero-ar.png` and `hero-en.png`, plus the Arabic mobile capture, were opened and inspected with synthetic clinic data. The clinic name and specialty align beside the logo in each reading direction; the welcome and slogan have independent rows. Desktop description checks, mobile overflow checks and setup/settings save/edit/clear checks passed in Chromium, Firefox and WebKit. The canonical 1.0.0 host packages passed full native tests/vet and exact embedded-frontend inspection. Existing clinic-host installation remains a separate acceptance step.

## Current English product name in both languages

The web header, sidebar, footer attribution and unnamed-clinic fallbacks display `PraxisRX` in Arabic and English. The split navy `Praxis` and teal `RX` wordmark uses English language metadata and left-to-right direction. Native setup, update, uninstall, completion and error titles also use `PraxisRX`; its header retains Arabic placement while drawing adjacent Latin spans with the bundled Inter face. Arabic titles and surrounding controls retain their bundled Arabic font.

Arabic and English setup/footer screenshots under `.local/english-system-name-20261013/` were opened and inspected. Existing browser checks cover setup, login, authenticated sidebar, language switching, attribution and preserved configured clinic names. Native render checks cover both architectures, both languages/themes and DPI 72/96/144/240, including a pixel assertion that navy `Praxis` precedes teal `RX`.

The canonical 1.0.0 build completed with full Windows amd64/386 tests and vet. Eight offscreen initial screenshots from the delivered host installers cover both languages/themes, with four identical x86/x64 pairs. Arabic/light and English/dark delivered images were opened and inspected: the English name remains readable and ordered correctly beside the symbol and version. Exact embedded-frontend and installer-file verification passed; this was local build/preview verification without a clinic-host installation.

## Current preference icon parity

The installer now uses the same pinned Lucide Globe, Moon and Sun paths as the web application, with stroke width 2 and matching logical sizes: Globe 18px and Moon/Sun 19px. Native button targets, accessible action names, tooltips and DPI scaling remain. Recovery action icons retain their existing 20px size. The obsolete Languages mask was removed and the source/SVG/PNG provenance regenerated from the web library.

Actual offscreen native preview builds under `.local/preference-icon-review/` were inspected in Arabic/light, English/dark and Arabic/dark at 144 DPI. All four language/theme combinations rendered successfully at 96 DPI, and equivalent Arabic/light and English/dark x86/x64 images were byte-identical. Full amd64 installer tests, affected x86 icon/dialog tests, and native static checks on both architectures passed. Chromium, Firefox and WebKit verified the current web bundle's exact library paths, icon sizes and preserved language/theme switching. These preview runs did not perform an installation.

## Previous canonical name and framed symbol

The web symbol sits in a 44px rounded tile (40px on compact mobile layouts) with light/dark backgrounds, border, inset bevel and outer shadow. The native symbol keeps its existing 44px DPI-scaled layout box and adds rounded background, tinted border, inner highlight and lower shadow. Both retain the selected PNG bytes, bilingual live name, reading order and monogram direction.

Final x64 installer screenshots `.local/branding-20261010/installer-en-light.png`, `installer-en-dark.png` and `installer-ar-light.png` were opened and inspected. English PraxisRX, Arabic alignment, frame/background and unchanged name/version spacing fit without clipping. Native rendering tests pass across DPI 72/96/144/240, both languages and both themes, including repeated-paint GDI ownership. The full canonical amd64/386 build and delivered-artifact inspection pass; physical clinic installation remains unverified.

## Earlier detailed shortcut-folder diagnostic

The latest screenshot reports a folder guard failure on another test computer. Native temporary Programs/Start Menu inheritance reproduces that guard; the new folder-chain proof and directory-handle identity/locking checks are documented in `docs/VERIFICATION.md`. The popup now carries the precise path, known reason, owner/trustee mask/flags where relevant, and setup SID, with translated headings/reason labels and intact technical values. Private credentials remain centrally redacted. This supplies target evidence for any remaining owner or broader-permission refusal, without silently granting trust or modifying Windows ACLs.

All twelve exact executable captures in `.local/installer-folder-authority-review/` have requested dimensions and four equivalent architecture pairs match exactly. Arabic/light, English/dark and compact Arabic/light detailed errors were opened at original pixels: the path and technical values remain readable/selectable, the body scrolls when necessary, labels follow the language, and header/controls use the existing palette. Two local completion captures retain the branded address and completion popup. Full setup/GUI tests and vet, new successful/rejected directory inheritance and real pin/identity regressions, and exact executable validation passed on both architectures. Independent source review passed; no actual target-host installation or ACL changes occurred.

Current setup hashes: x64 `76BA148CE5B334F82223C077034CA64BAEDF72655300E3C11065D35700862B3F` (26,290,688 bytes), x86 `AD04600FBF6B4641F9E23FC9D0E7D0E65E9E1098A1B18106979219839E549960` (25,336,832 bytes), superseding the earlier controller/GUI builds. Embedded verified server hashes and product version 1.0.0 remain unchanged.

## Earlier shortcut-permission diagnostic

The user's resume/error screenshots showed an English native-controller diagnostic inside the Arabic themed popup. A native temporary shortcut fixture reproduced the permission rejection, and the scoped inherited-delete fix is recorded in `docs/VERIFICATION.md`. The known shortcut and folder permission failures now show plain localized copy; unknown diagnostics remain intact. The popup retains current fonts, palette, rounded controls, selectable readonly text and keyboard dismissal. This is a functional resume correction plus localized diagnostic, with no redesign or new actual installation.

All twelve actual executable captures in `.local/installer-shortcut-permissions-review/` have requested dimensions; four equivalent x64/x86 error pairs match exactly. Arabic/light and English/dark error views and Arabic/light local completion were opened at original pixels. The translated message fits without clipping, the new two-color brand and v1.0.0 remain, and completion still uses `https://PraxisRX:8443` with the status card removed. Compact 78-DPI views and both languages/themes are included. Full setup/installer tests and vet, protected inheritance/retained-file regressions and exact artifact validation passed on both architectures; no actual clinic host settings were changed.

Current installer hashes: x64 `6808E7C465C32EA90FCAE4B4B1C0EFDFA6D03CE9E5E6552A8EF001EFAD853DF8` (26,271,744 bytes), x86 `211E02FF8C7A3178345FC9AD967DB5B543E92EB93A1FB1BA6070BAFCD745F47A` (25,319,424 bytes), superseding earlier controller/GUI builds. Embedded 1.0.0 server hashes are unchanged.

## Earlier brand color matching

The user's six installer/application reference screenshots show that the application colors the `RX` / `أر إكس` span separately. Source confirms `.brand` uses `--navy` and its nested span uses `--teal`. The native installer formerly painted the whole localized brand with Navy. It now uses the same two spans and exact existing palette: light `#17334e` + `#087778`, dark `#e1eaf1` + `#6ed3c5`. Arabic base/space/suffix positions preserve right alignment; English has no added space. The muted v1.0.0 label remains beside the combined measured name. Existing fonts, header height, slogan, icons and completion popup are retained.

All eighteen actual executable captures under `.local/installer-brand-color-review/` have the requested dimensions and visible exact application Navy/Teal ink. All four equivalent x64/x86 initial pairs are identical. Four regular Arabic/English light/dark variants were opened at original pixels: the correct suffix is accented with no visible clipping/overlap or unwanted English space. Compact 78-DPI and larger 120-DPI initial views and all four completion-popup variants cover the new brand rendering. Full installer tests/vet passed on both architectures, and exact PE/manifest/payload/version/server/checksum/notices validation passed. Current setup SHA256: x64 `0556B3A696A2E48CBA3F760857FAC9098DB279F417B4E22D62EFA92DC2907C22` (26,267,136 bytes), x86 `F263E24EDFECB439CB7FFBCABEF3337206868D296E90A821AFCAD2E66ED436DA` (25,314,816 bytes), superseding prior GUI digests. The verified 1.0.0 servers and host settings are unchanged.

## Earlier completion popup and collapsed completed status

User reference: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-25781834-7435-4faf-9908-fbfbeee51789.png`. The marked bottom status region should be shown before/during installation and replaced with a popup on completion. The native status EDIT/SCROLLBAR and its soft-teal card are hidden after success. Footer controls move up by 88 logical pixels and the form shrinks from 900 × 720 to 900 × 632, retaining the data/recovery cards and masked private controls. Failed/retry setup keeps its status and themed error popup because setup has not completed.

The completion popup shares the current language, Inter/Noto fonts, light/dark palette, rounded region and native controls with the error popup, with distinct success copy. It contains the branded URL, recovery-package/public-certificate paths, SHA256 fingerprint and existing next-step instructions, including LAN client guidance only in LAN mode. Its real multiline readonly EDIT preserves selection and all text; the conditional scrollbar exposes longer handoff instructions. OK, X, Enter and Escape dismiss it without closing the installer. Setup information can reopen it after dismissal or after changing language/theme. Automatic browser launch follows initial dismissal so it cannot hide the popup first.

Actual binary evidence: all 36 requested captures in `.local/installer-completion-popup-final-review/` have the requested dimensions and all twelve x64/x86 pairs are identical. Arabic/light completion, dismissed completion, English/dark completion, Arabic/light compact completion and Arabic/light running views were opened at original pixels. Initial/running status cards remain; completed/dismissed forms show no status card or empty gap. The header version/slogan, private-field rows and mirrored footer controls remain readable. Compact 78-DPI and enlarged 120-DPI captures and Arabic/English light/dark combinations cover the new popup and action.

Native tests verify status visibility through preparation/progress/retry, hidden scrollbar persistence after text/font/presentation changes, collapsed client size, repeat popup creation, full public handoff and credential redaction, masked private controls, keyboard/modal/focus restoration and selectable long scrolling. Full installer tests/vet, exact payload/PE/manifest/checksum/version/license validation passed on amd64 and 386. Current GUI hashes are x64 `32D72EC4740FFE8E2CF8B4DD28F77930A83687A30529196B51957E576221D2D7` (26,266,624 bytes) and x86 `EC839C6C4028530F7C3F40250868EC51CB8C7FE69C84D245DE234BDEC55A1EE1` (25,313,792 bytes), superseding the historical GUI hashes below. Embedded verified 1.0.0 servers are unchanged.

Independent review checked source lifecycle/privacy and completion/dismissal/compact variants. It found one footer-button corner brush mismatch; the information action now uses the same form-background corner brush as the other footer actions. Fresh full tests/vet, rebuild, binary validation and final captures passed after that correction.

No production installation, desktop capture, service/network/trust/clipboard change or actual clinic data was involved. These checks cover native installer UI and release artifacts; physical deployment acceptance remains separate.

## Historical icon and inline-action review

**Findings**

No actionable P0, P1 or P2 findings remain in the reviewed visual and source scope. The five requested changes pass. The review found and resolved a stale reveal tooltip, a native keyboard-focus regression, and cropped offscreen evidence before accepting the final captures. These corrections and their evidence are recorded below.

**Acceptance against the user's request**

| Requested change | Evidence and result |
| --- | --- |
| Slogan below the product name | Passed. Current Arabic shows “رعاية منظّمة، وسجل آمن.” below the name on the right; English shows “Organized care, a secure record.” below the name on the left. The earlier “لكل طفل” wording and its English equivalent are absent. The copy follows the user's latest wording request; current capture evidence is recorded in the slogan revision below. |
| Language and light/dark buttons become icons without visible text | Passed. Final headers use the actual Lucide Languages icon and Moon/Sun destination icons. They remain native buttons with localized action names and explanatory tooltips. Both languages and themes were opened in initial/completed views. |
| Phrase copy and show buttons become inline icons | Passed. Copy and Eye icons sit beside the masked phrase field in the same row, mirrored appropriately for each language. Native bounds tests verify no overlap. Reveal changes only that field, changes the action to Hide/EyeOff, updates its tooltip, and restores masking when toggled again. |
| Setup-token copy becomes an inline icon instead of a footer action | Passed. A separate Copy icon sits beside the token field. The visible “Setup token” label identifies the row even before the token is available. The old footer copy button is absent; phrase and token copy IDs remain distinct. |
| Remove dotted outlines after pointer selection | Passed in native input/rendering tests. Mouse/touch selection hides keyboard cues without discarding native focus or selection. Keyboard navigation reveals a continuous solid palette-colored ring rather than the dotted Windows frame. The policy covers push buttons, radio/checkbox controls, field borders and the native status scrollbar. |

**Source truth and normalization**

- User reference: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-8707f612-dc29-470b-9985-11977eb1a9ea.png`, 915 × 767 pixels, including the Windows frame, desktop edges and red annotations.
- Matching reference client crop: source rectangle (8, 40, 908, 760), producing 900 × 720 pixels. This removes the frame for the client-area comparison without resampling. A small frame-edge difference is not scored as a product defect.
- Final implementation: `bin/installers/rc6/PraxisRX-Setup-x64.exe` and `PraxisRX-Setup-x86.exe`. Evidence uses their production native window, actual EDIT/BUTTON/SCROLLBAR controls and GDI rendering, with fictional paths and masked dummy credentials. It is not an HTML mockup or a clinic installation.
- Native client: 900 × 720 logical pixels. CSS viewport/deviceScaleFactor do not apply. Captures use the specified native DPI with integer rounding; no scaling was applied to the accepted source/final comparison crops.
- Reference and final initial state differ intentionally in selected BitLocker setting and displayed storage paths: the user reference has BitLocker checked and real default paths; isolated previews use unchecked optional protection and fixed fictional paths. These are state/content differences, not UI regressions.
- The user requested changes to the marked header, private-action card and footer. Their annotations are instructions about those regions, not visual elements to reproduce. Unmarked cards, form hierarchy, radio styling, palettes and existing deployment behavior are preserved.

**Combined comparison inputs actually opened**

All paths in this section are under `.local/installer-icon-review/`.

| Comparison input | Purpose |
| --- | --- |
| `final-before-after.png` | Original framed user reference and exact final Arabic/light client together. |
| `final-reference-client-comparison.png` | Matched 900 × 720 reference/final client crops together, at their original pixels. |
| `final-reference-header-comparison.png` | Focused original-pixel header comparison: icon buttons, Arabic name, shortened slogan and removal of visible toggle captions. |
| `final-reference-private-actions-comparison.png` | Focused phrase and token rows: icons beside their matching fields, labels and preserved card boundaries. |
| `final-reference-footer-comparison.png` | Focused removal of the old setup-token footer action, with Open/Install retained. |
| `final-initial-four-variants.png` | Arabic/English and light/dark initial views together. Each constituent final image was also opened individually at its original dimensions. |
| `final-complete-four-variants.png` | All four completed views together; each constituent image was also opened individually. |

Focused comparisons were required because the 20-pixel action icons and row alignment are too small to assess confidently from a downscaled full-window sheet. The report does not treat separate image views as a combined comparison.

**Exact capture coverage**

| Evidence group | Coverage | Dimensions and density |
| --- | --- | --- |
| `final-x64-{ar,en}-{light,dark}-{initial,running,complete}-96dpi.png` | Four language/theme combinations in three states; all initial/completed views opened, plus Arabic/dark and English/light running views | 900 × 720; 96 DPI / 1× |
| `final-x64-{ar,en}-{light,dark}-initial-78dpi.png` | All four compact views opened | 731 × 585; 78 DPI / 0.8125× |
| `final-x64-{ar,en}-{light,dark}-initial-120dpi.png` | All four captured; Arabic/light and English/dark opened | 1125 × 900; 120 DPI / 1.25× |
| `final-x86-{ar,en}-{light,dark}-{initial,complete}-96dpi.png` | Four combinations in two states; Arabic/dark completed and English/light initial opened independently | 900 × 720; 96 DPI / 1× |

The reviewer independently checked the dimensions of all 28 exact-bundle PNGs and verified byte equality for all eight equivalent x86/x64 initial/completion pairs. Each inspected compact/larger view retains the slogan, both private-action rows, labels and footer controls without overlap or relevant text clipping. The native screenshot tests additionally exercise larger 180-DPI output to exceed this monitor's tracking limit.

**Required fidelity surfaces**

- Fonts and typography: the existing private Noto Sans Arabic regular/semibold and Inter regular/semibold faces remain. Arabic name/body copy and English name/body copy use their corresponding bundled fonts. The slogan has a quieter weight/color below the name, while card headings and primary actions retain their hierarchy. The inspected initial, completed, running, compact and larger views show no relevant caption truncation. Long masked private values are handled by actual single-line native EDIT controls with horizontal scrolling; a partial last mask glyph does not indicate loss of the underlying value.
- Spacing and layout rhythm: existing 24-pixel logical outer margins, rounded cards, thin borders and section gaps remain. Five icon buttons use 42 × 42 logical targets with 20-pixel centered icons. Phrase copy/reveal share the phrase row; token copy shares the token row. Arabic/English mirror the action positions and header flow. The footer has only the existing primary and Open actions, with comfortable empty space where token copy previously appeared. Header content fits the unchanged 88-pixel band.
- Colors and tokens: light mode retains background `#f4f7fa`, white surface, text `#23354a`, muted `#5f7085`, border `#e3e9ef`, teal `#087778` and soft `#e7f5f2`. Dark mode retains background `#14212e`, surface `#1b2c3b`, text `#e1eaf1`, muted `#a0afbf`, border `#314556`, teal `#6ed3c5` and soft `#24433f`. Icons tint with enabled/disabled theme text colors. Fixed paths remain readable and selectable while readonly. Initial/private actions are visibly disabled until their corresponding values exist; completed copy/reveal actions are enabled.
- Image quality and asset fidelity: action icons are the actual pinned `lucide-react` 0.468.0 Languages, Moon, Sun, Copy, Eye and EyeOff paths, recorded with source/SVG/PNG hashes and ISC license. Transparent 128-pixel masks are area-filtered, tinted and composited through premultiplied BGRA AlphaBlend. Final inspected icons have consistent stroke weight, centering and clean backgrounds in both themes/scales. No product logo, medical illustration, text-glyph substitute or handcrafted replacement icon was added. GDI resource tests verify temporary bitmap/DC cleanup.
- Copy and content: the final slogan matches the user's shortened scope in both languages. Recovery generation instructions remain, the token row gains a visible label, and unavailable-value placeholders are concise. Icon pixels contain no visible action text, but native action names/tooltips remain. Public completion text retains the URL and recovery/certificate instructions without either private value. Existing removal of the Windows caption and clinic-installation subtitle remains intact.

**Source and interaction corrections**

1. [P2, resolved] Reveal changed the native Show caption and eye icon but initially left the tooltip on Show. The reviewer reproduced this with a fresh native tooltip test, which failed at the real caption comparison. `togglePhraseVisibility` now refreshes after changing the mask/caption. The same test passes after the fix on amd64 and 386, including caption retrieval after GC and language/theme changes. Token masking remains unchanged during phrase reveal.
2. [P2, resolved] Native radio keyboard activation synthesizes mouse messages inside BM_CLICK. Treating those messages as real pointer input hid the keyboard ring after an arrow selection. A nested native-click guard now preserves keyboard cues through native automatic radio selection. Actual IsDialogMessage arrow and Tab tests confirm selected-state navigation and continuous solid focus rendering; returning to pointer input hides the ring without clearing focus.
3. [P2 evidence blocker, resolved] A development 120-DPI capture was silently cropped to 1125 × 845 instead of 1125 × 900. The reviewer reproduced the cause in its own offscreen native window: the DPI-unaware process saw a 1536 × 864 screen and a maximum tracking height of 884; CreateWindow constrained the outer window before ShowWindow. A preview-only SetWindowPos call suppresses WM_WINDOWPOSCHANGING tracking validation, keeps the window offscreen/nonactivating, and checks exact client dimensions. Production work-area fitting is unchanged. Fresh 120/180-DPI tests and all final 78/96/120-DPI PNG checks pass. The rejected development capture is not final evidence. The native mechanism is documented by [Microsoft](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-windowposchanging).
4. Compatibility correction: default Windows common-control activation rejected the full V3 tooltip cbSize. The native TOOLINFOW allocation retains correct 48-byte x86 / 72-byte x64 pointer layouts, while cbSize uses the compatible V2 prefix (44 / 64 bytes). Real registration, GET→SET updates, retained UTF-16 buffers, ownership, fonts, colors and reading-direction flags are tested on both architectures. Tooltip strings contain action names only.
5. Final content steering: the user requested removal of “آمن لكل طفل” from the initially proposed slogan. Final source and exact executable captures use the shorter Arabic/English copy recorded above. Earlier longer-slogan development images are not accepted as final.

**Verification and release identity**

- Independent reviewer tests passed on amd64 for tooltip/focus/private-action behavior (1.366 seconds) and exact native preview dimensions (2.762 seconds), and on 386 for those behaviors plus requested-DPI previews (4.160 seconds). These are actual owned native controls and renderers, not mirror-only tests of layout constants.
- The coordinator reported a successful full versioned rc.6 build, `go test ./...` and `go vet ./...` on amd64 and 386, and final installer-package tests after the slogan change. It also reported exact PE/GUI manifest/payload/license validation and six read-only installation-plan cases. The reviewer inspected the completed build log and independently recomputed setup and server digests.
- Reviewed current metadata: `bin/installers/rc6/installers.json`, version `PraxisRX 1.0.0-rc.6`. x64 setup SHA256 `D5008142D00E2A3A175C6374B699C0D7D05BE443A5FE9CF582C1741561562F91`; x86 setup `EC32F242AA02E7CD8A81E3E266DC54B858CC665F55A822BB7A8DDF3A35EE6326`. Standalone server SHA256: amd64 `A15A21BB4F087A9A2EE048ABCFCC3885D9C03401141E808E71E0A437AFCDF34A`; 386 `BF0C690876821BB72B06D3E04BA9196F366D552C306ABABD8A915816C3CED8E6`.
- No web application source changed for this request. Browser journeys were not rerun for rc.6; prior rc.5 results remain historical evidence and are not described as a fresh rc.6 browser pass.

**Residual limits and open questions**

No unresolved design question blocks these five changes. Native tooltip content/font/palette/direction and pointer-versus-keyboard focus were verified through owned controls and rendering tests; an actual tooltip popup hover walkthrough and complete screen-reader assessment were not performed. These checks do not establish full accessibility compliance.

No actual clinic installation, UAC approval, service/firewall/hosts/certificate modification, router action, clipboard copy or patient-data change was performed. Physical Windows 10/11 installation, mixed-DPI monitor movement and clinic deployment acceptance remain separate checks. Current evidence covers the native installer; the application's unchanged browser UI was not recaptured. There is no native browser console to inspect.

**Implementation checklist**

- [x] Compare the latest user reference and exact final client together.
- [x] Open focused header/private-row/footer comparisons at original pixels.
- [x] Verify the five requested changes and final shortened slogan.
- [x] Inspect all four initial/completed language/theme variants.
- [x] Inspect all four compact views, larger representatives, running states and x86 representatives.
- [x] Independently verify all 28 capture dimensions and eight equivalent architecture pairs.
- [x] Check tooltip/reveal, native keyboard-focus and preview-sizing corrections.
- [x] Check fonts, spacing, colors, image assets and copy.
- [x] Match setup/server hashes to current rc.6 metadata.
- [ ] Perform physical deployment and complete accessibility acceptance on clinic hardware.

Prior icon/slogan revision result: passed. Its setup digests above are historical; the current version-label revision identity follows.

## Version beside product name — current rc.6 revision

The reviewer opened the four exact final 96-DPI initial views and their combined contact sheet under `.local/installer-version-review/`, plus Arabic/dark at 78 DPI and English/light at 120 DPI. `v1.0.0-rc.6` is legible beside the name: left of the Arabic name and right of the English name, with a consistent gap and muted Inter text. The slogan, icon controls and form layout remain clear and do not overlap. The prior rc.6 Arabic/light image was also opened for comparison; independent pixel comparisons across all four initial language/theme pairs found changes only in the version-label row (y=24..36).

Source review confirms that the label reads the embedded server release metadata, with BOM support, a 4096-byte limit and rejection of duplicate or unsafe values; it invents no development version. Actual native font measurements place the explicit LTR version run. The reviewer independently checked all 28 capture dimensions and eight byte-identical x64/x86 initial/completed pairs, and recomputed the setup/server digests. The coordinator reported successful fresh installer-package tests and vet on both architectures. Backend version and server hashes remain unchanged; this display-only revision preserves the installation/recovery release binding. No physical installation or browser rerun was performed for this change.

Current delivered identity in `bin/installers/rc6/installers.json` (supersedes the previous setup digests):

- x64 setup: 26,108,928 bytes; SHA256 `BF7497C012C38C871A548AEFDFD0169C6B124D49BCCA31083E6A04A361DF6996`.
- x86 setup: 25,170,944 bytes; SHA256 `34FF778D4AB7C1301CBF593DC8B9AED13E25A5CBCE7BC8A3EAF0D230704A4808`.
- Unchanged amd64 server SHA256: `A15A21BB4F087A9A2EE048ABCFCC3885D9C03401141E808E71E0A437AFCDF34A`.
- Unchanged 386 server SHA256: `BF0C690876821BB72B06D3E04BA9196F366D552C306ABABD8A915816C3CED8E6`.

No unresolved finding blocks the requested version label.

Version-label revision result: passed. Its setup digests are superseded by the ready-status revision below.

## Ready-status sentence break — earlier rc.6 revision

The reviewer checked the explicit CRLF before the requested recovery/token sentence in Arabic and its English equivalent, then opened the fresh four-variant 96-DPI initial contact sheet and all four compact 78-DPI initial views under `.local/installer-status-line-review/`. Both sentences appear as two complete lines, with the recovery/token sentence starting the second line, no clipping and no unnecessary initial scrollbar in either language or theme. Independent checks passed for all 28 capture dimensions and eight equivalent architecture pairs; all four initial pixel differences from the prior version-label revision are confined to the status card.

That revision's setup hashes were independently recomputed: x64 `615A0A7EDAF4399BC0CF27844DD234771BC4881C03907B0A197ED3FB5CD21198` (26,108,928 bytes), x86 `1361DD1772B53FE02350096716F678DFD967551392F8E92FE6FF5FDF1CB4D242` (25,170,944 bytes). These are superseded by the slogan revision below. Backend hashes remained unchanged; the coordinator reported fresh installer-package tests and vet passing on both architectures. No physical installation or browser rerun was performed for this copy-only revision.

final result: passed

## Slogan wording — earlier rc.6 revision

The user specified **رعاية منظّمة، وسجل آمن.**; the corresponding English is **Organized care, a secure record.** Both source strings and current installation documentation match. Independent review opened all four Arabic/English light/dark 96-DPI captures and compact Arabic dark at 78 DPI under `.local/installer-slogan-review/`. The slogan is fully visible and aligned below the product name, the actual version remains legible beside it, and the recovery/token status sentence still starts on line two. Ten captures have exact requested dimensions; all four equivalent architecture pairs match byte-for-byte.

Fresh installer-package tests and vet passed on both architectures, followed by GUI rebuilds and exact executable/payload/manifest/checksum validation. Current GUI hashes are x64 `4FA20E4A7A8862F8219C2656554A9A13D9D8247CB9465DE53ABE31F5C2CE88BC` (26,108,928 bytes) and x86 `2227C73B923C845DD6CFA99196F640C86A9591C260E280BB548D25A44AA9C188` (25,170,944 bytes), superseding earlier GUI digests. Generic aliases match. The embedded verified backend, release identity and installation/recovery binding are unchanged.

Final result: passed. No actionable finding remains within this installer wording scope.

## Fixed version and canonical folder — earlier 1.0.0 revision

The product version is now exactly **1.0.0** in the source, server release metadata and embedded installer header. Ordinary edits and rebuilds retain this value until the user explicitly requests a new version. `bin/installers` is the canonical output; setup executables are directly inside it, with architecture-specific server inputs under `x64`/`x86`. The duplicate `rc6` folder was removed only after validating the replacement artifacts and checking the resolved cleanup path and generated-content whitelist.

Exact native captures under `.local/installer-current-review/` retain the Arabic/English directions, light/dark palettes, inline icons, requested slogan and ready-message line break. Header views show `v1.0.0` fully beside the product name. All 28 captures have the requested dimensions and eight equivalent architecture pairs match byte-for-byte. Fresh complete native tests and vet passed on both architectures; frontend and installer builds, exact payload/manifest/license validation and deployment security checks passed.

Current installer SHA256: x64 `D22B6BBE4E469AEF42F6563D8CD98D4EFD047AF10F2360F317EAE652516EA452` (26,108,416 bytes); x86 `80E262741ADDD63DEC5CD895DD866862B844C5AE19AC24F3F6B396DA7B6FCE7F` (25,170,432 bytes). These supersede all earlier artifacts in this report. The fixed displayed version does not bypass existing digest-based installation, update or recovery checks.

Final result: passed for the requested version/output change. Physical clinic-host installation remains outside this verification.

## Themed error popup — earlier 1.0.0 revision

The user's screenshot showed a default Windows message box with an untranslated folder diagnostic. The replacement owned popup uses the selected Arabic/English direction, bundled fonts, light/dark palette, rounded surfaces and teal dismiss action. Its heading/details are native accessible STATIC labels; diagnostic text is a selectable readonly EDIT with a conditional themed scrollbar. The known folder error now gives localized instructions and preserves its path on a separate line. Unknown diagnostics and backend protections are retained; private recovery/setup values are redacted before every error display.

Independent review opened both four-variant normal/long-error contact sheets and compact Arabic light/dark views under `.local/installer-error-review/`. Headings, complete messages and paths are readable without clipping or overlap. The normal dialog does not show an unnecessary scrollbar; long text scrolls on the left in Arabic and right in English. Captures preserve the actual native rounded window region. All 32 requested dimensions and twelve equivalent x64/x86 pairs passed; the unchanged initial header still shows v1.0.0 and the requested slogan.

Native tests verify keyboard dismissal, external destruction, owner enabled/focus restoration, retained main message loop, native accessible labels, complete/selectable/scrollable diagnostics, startup resource cleanup, nonactivating previews and redaction. Final package tests/vet and exact executable/payload/manifest/license validation passed on both architectures. Current GUI hashes are x64 `4D9F3DDB1E6856FFA922A1A4E1146CD3F872D2EF2B99D4E3F58F7E6C261DF2B7` (26,197,504 bytes) and x86 `8535CA3DBB4FF8AA01F12B72D4FB63F977B3F56DB96AD713E83A3AA70F22E59B` (25,252,352 bytes), superseding earlier GUI hashes. The verified 1.0.0 backend and its authority bindings are unchanged; `bin/installers` has no rc6 duplicate.

Final result: passed. No actionable finding remains within the requested error-dialog scope.

## Shared PraxisRX address — current 1.0.0 revision

The user's completion screenshot selected local-only mode but displayed localhost. Their explicit reply requested PraxisRX in both modes. Actual fresh-plan defaults, local-name provisioning and legacy-local migration now support `https://PraxisRX:8443`; local-only remains loopback-bound and creates no LAN firewall rule. The GUI reloads the authenticated effective plan after an interrupted migration so its Retry action uses the retained settings.

Current exact executable captures under `.local/installer-both-mode-alias-review/` include local/LAN completion in both languages and themes, compact local views and larger Arabic local views. The URL is fully visible beside the correct local/LAN radio selection; the header shows v1.0.0 and private recovery/setup fields stay masked. All 22 dimensions and eight equivalent architecture pairs passed. Existing fonts, palette, layout, controls, slogan and themed error dialog are retained.

Full setup/GUI native tests and vet passed on both architectures, including unchanged-release TLS and native shortcut/ACL contracts; current GUI builds and exact payload/manifest/checksum validation passed. Current setup hashes are x64 `B2F35A171067F0A6CB2B7A6FC3515368C239528E4BFFA2723D6807BACFBC33EF` (26,259,968 bytes) and x86 `F34FF0212BD638EBD9D34FB4432A16FEF2257F5236F5963E71ABC9EEF96B5F3E` (25,308,160 bytes), superseding prior GUI digests. The embedded 1.0.0 server and recovery-authority bindings remain unchanged; clinical data are retained, while TLS maintenance can append audit metadata.

Final result: passed for the requested shared-address change. Host installation and physical acceptance remain operator actions.

## Selected system symbol — 2026-10-09

The selected first P/R symbol is used directly as transparent theme PNGs beside the live name, including RTL without mirroring. CUA reviewed the public header, authenticated sidebar and 360px mobile view. A discovered Arabic mobile close-button overlap was fixed; final measured clearance is 9.59px, with no horizontal overflow. The symbol remains clear on dark backgrounds. Ten native captures cover both languages/themes, 72/96/240 DPI, completion and the localized failure popup. Corresponding x64/x86 views match exactly. The original image, colors, slogan and version spacing remain clear.

Evidence is under `.local/system-brand-review-20261009/`, including `final-web-*` screenshots and `native-*` captures. Full Go tests/vet and exact installer validation passed on both architectures; presentation tests passed in three browser engines. Offline-theme behavior passed in Chromium and Firefox after adding both images to the static shell cache. Windows WebKit offline emulation demonstrably also breaks local PNG blob decoding; its narrowly documented test skip is recorded with diagnostic evidence in the verification report. No unresolved product finding remains in this branding scope. Physical installation was not performed.

## Independent administration applications — 2026-10-13

**Approved direction and scope**

The user approved the separate administration surface and then the expanded directory: 39 permission-controlled tools in eight groups, without a sidebar. Each tool opens its own application; applications with child sections have their own homepage and header navigation. The implemented surface retains PraxisRX branding, Arabic RTL and English LTR, existing theme preferences, account controls and explicit return to the previous work surface where the account is authorized to use it. The product version remains 1.0.0.

**Reference and rendered evidence**

The selected generated references are preserved under `.local/administration-applications/`: `reference-directory.png` (935 × 1683), `reference-clinic.png` and `reference-contact.png` (both 1487 × 1058). The reviewed final Chromium full-page Arabic captures are `ar-1440-directory.png` (1440 × 2914), `ar-1440-clinic.png` (1440 × 1001), and `ar-1440-clinic-contact.png` (1440 × 1659), captured from a 1440 × 900 viewport. Mobile Arabic captures use a 390 × 900 viewport and measure 390 × 5868, 390 × 1375 and 390 × 1982 respectively. English captures at 1440 × 900 are also retained for all three surfaces. The responsive tests additionally cover both directions at 768px.

All three reference/render pairs were opened together through `comparison-directory.png`, `comparison-clinic.png` and `comparison-contact.png`; the directory header, hero, search and initial cards were also inspected in `comparison-directory-focus.png`. The comparison helper normalizes each full image to 720px wide with its aspect ratio intact and places them side by side. Full-page heights differ because the production interface retains real controls and complete fields. The focused directory sheet is explicitly a crop, not full-page evidence.

**Fidelity review and corrections**

- Structure and navigation: full-width administration header, no sidebar/overlay/mobile menu, eight titled directory groups and 39 actionable cards. Application breadcrumb, back action and local section navigation match the approved flow. Other workspaces keep their established navigation.
- Typography and spacing: the first review found small directory copy. Final card titles are 16px, descriptions 13px, group titles 18px, section navigation 14px and child-home titles 30px. The RTL hierarchy, line wrapping, card gutters, form action spacing and mobile header were recaptured and checked.
- Color and imagery: the administration purple accent and pale hero surfaces distinguish this space while retaining the existing PraxisRX symbol, local fonts, theme behavior and shared controls. Clinic child cards received distinct identity/services/contact icons after the initial repeated-icon review.
- Content and controls: the production clinic form retains bilingual addresses, phone descriptions/types, logo controls, validation, save/cancel, notification/preferences controls, footer and the synthetic development banner. These are intentional functional additions to the simplified generated contact reference. No invented clinical or business capabilities were added to populate the directory.
- States and behavior: search and empty results, permission filtering, denied deep links, local application sections, legacy bookmarks, reload and browser back/forward were verified. An actual preview exposed retained scroll position after opening a bottom directory card; administration route changes now start at the top of the application, with a passing three-engine regression. Contact Cancel returns without a write and restores stored data on reopening.
- Data preservation: isolated saves retain hidden settings and opaque phone metadata. Independent review identified removed visit types retaining daily/portal capacity references; only references to the deleted type are now pruned, with retained limits and metadata covered by regression tests.

The final embedded frontend was also opened through the in-app browser against the actual Go development server with a separate synthetic store. It showed 39 cards, zero sidebar elements, the current `/assets/index-vhp6ptUj.js` module, and no captured JavaScript error logs. The directory and clinic/contact journey were visually inspected, and the directory preview was left open for the user.

**Verification and remaining observations**

The production frontend build, scoped three-engine suites, broader workspace regressions, final navigation/scroll/responsive checks and three real-backend settings/printing journeys passed; detailed results and artifact identity are recorded in `docs/VERIFICATION.md`. No unresolved P1/P2 design finding remains. A P3 observation remains: the contact section heading and form card title repeat the same label; it does not impair navigation, readability or functionality and was retained to preserve the existing form hierarchy.

This visual review covers the local source and synthetic preview. At the initial UI sign-off the canonical installers had not been rebuilt, and an installed clinic host was not used for acceptance.

The subsequent installer request was completed on 2026-10-13: both canonical 1.0.0 host packages now embed the exact frontend bytes reviewed here. The full native build/tests/static checks, staged and canonical file-only payload validation, independent artifact review and six read-only plans passed. Current package identities and the retained previous-artifact snapshot are recorded in `docs/VERIFICATION.md`. This packaging follow-up changed no visual source and does not establish physical clinic-host acceptance.

final result: passed

## Shared system header and normal administration colors — 2026-10-13

The user explicitly changed the approved palette direction: administration must use the same colors as the rest of PraxisRX, and the administration global header must be adopted on every system page. The earlier generated directory reference was opened together with the final 39-card directory capture. Its layout/hierarchy remains the visual reference; purple is intentionally replaced by the existing system teal tokens at the user's request.

`SystemHeader` now renders once above the full page on both unauthenticated and authenticated surfaces. The reviewed scope includes landing, initial setup, staff/guardian login and guardian registration, work, guardian and administration, plus existing password/policy gates. The old sidebar logo/logout duplication is consolidated into the header, while operational/guardian navigation remains below it. Local application section headers and form content are retained.

Twenty screenshots are preserved under `.local/shared-header-review`. The 390 × 900 and 1440 × 900 Chromium viewport matrix captures seven surfaces in Arabic, plus English public/work/admin at 1440px. Additional wildcard captures show all 39 administration cards in both themes, and a dark work capture covers 390px. Limited-grant administration captures intentionally show 19 allowed tools, preserving visible permission filtering.

The reviewer opened the reference and final directory together, then actual Arabic public/work/admin and mobile work/guardian images, English work and dark 39-card administration. Representative full-page dimensions are: `ar-1440-work.png` 1440 × 1123, `ar-1440-public.png` 1440 × 1369, `ar-1440-admin-all.png` and its dark counterpart 1440 × 2914, `ar-390-work.png` 390 × 1691, and `ar-390-guardian.png` 390 × 2027. Images retain their native aspect ratios; no simulated product pixels or reconstructed screenshots were used.

The header identity, 74px desktop minimum height, 2px teal divider, action grouping, RTL/LTR brand direction, typography, spacing, muted text and rounded controls were compared across the actual surfaces. The shared light/dark surface/text/teal palette is consistent. Mobile wrapping keeps all controls visible at 44px touch size, and the measured header height moves the sidebar/drawer beneath it. The logo is not mirrored; long synthetic clinic/account names wrap or truncate deliberately without overlapping controls. Content/footer layouts and print output retain their established hierarchy.

The 63 scoped header checks passed in all three engines, including primary-action/header color comparisons in both themes and account/menu/switch/preference behavior. The broader suite had 254 passes and one Firefox context-teardown timeout; its unchanged case passed in the isolated rerun. Source review, formatting, frontend build, both full native build/test/vet passes, independent/staged/canonical package validation and six read-only plans passed. Detailed evidence and latest hashes are in `docs/VERIFICATION.md`.

The exact embedded x64 frontend was also inspected in the actual in-app synthetic development preview: one shared header, all 39 admin cards, normal teal colors, successful return to the work surface with its retained sidebar, the current module filename and no captured JavaScript error logs. The updated preview remains open for the user. This does not establish deployed-clinic acceptance.

No actionable design finding remains within this header/palette scope. The earlier contact-title P3 observation is unchanged and outside this visual change.

final result: passed

## Complete reception concept implementation — 2026-10-14

The implemented scope covers all six approved applications, their pending counters and real workflows: booking/registration desk, guardian booking requests, assistant tasks, patient files, patient merge and family messages. The approved interactive source is `C:/Users/amrat/.codex/visualizations/2026/10/13/01a136d8-a114-7833-9b7a-02aa1d6c678b/reception-desk-concept.html`, SHA256 `2fc7c9a5d5acb949d82050a6e9b9354d139c95aff0b8419011f1490dc28cdbd5`.

Source and actual screenshots were compared at identical 1024 × 900 and 390 × 900 viewports in light and dark modes. The 14 states comprise six tabs and eight dialog states: new patient, today registration, future booking, preparation, original appointment arrival, guardian review, doctor followup and booking edit. All 56 combinations have full-page and focused captures; internally scrolling dialogs additionally have bottom captures. The source and implementation were inspected together, including all field groups and lower actions. Evidence, dimension/DOM/error metadata, all 56 comparison pairs and an actual six-tab screenshot overview are in `.local/reception-complete-visual-qa/`; reference and implementation images are in the adjacent `reception-complete-reference` and `reception-complete-implementation` directories.

The desk has full-width patient search, localized identity/age, four direct view buttons, independently controlled queue/booking cards and functional arrival/review/cancellation actions. The default split layout stacks both panels on mobile; explicit single-panel selections remain available. Legacy layout/save settings are inside customization and closed advanced filters use compact spacing. Request/task counters read authorized pending APIs and refresh after successful commands; list counters use actual loaded rows and indicate more results rather than hard-coded reference counts.

New registration keeps identity, visit/booking fields, fee/payment choice, optional intake and doctor/external results with multiple attachments in one dialog, using actual guarded staged commands. Preparation shows registration and queue fields, folds financial administration and places the original owned intake form's primary save in the footer, with room entry/exit as secondary actions. Guardian approval and doctor followup preserve released source, original versions and atomic command contracts. The cancellation window records a required reason and safely resumes the same unresolved request.

Review corrections included amber expected/pending states, the authorized guardian approval label, removal of duplicate task pagination, removal of duplicate desk layout controls, visible preparation registration fields, folded cash administration, the guarded primary preparation footer and localized source selection. The source selector preserves stored and dirty custom source values. All reported P2 findings were recaptured and closed. No outstanding P0/P1/P2 finding, captured JavaScript error or horizontal overflow remains.

Existing PraxisRX assets, Arabic/English fonts, teal tokens and the shared header/footer remain. The established navy dark base is retained while action/identity and amber pending hierarchy follow the concept. Real permissions, filtering/pagination, identity completeness/gender/family contacts, audit reasons, released context, cash-register/receipt operations and detailed patient-file tabs remain available. Synthetic IDs, ages, rosters, dates and room occupancy differ, so this is a structure/state/behavior comparison rather than a pixel-equality claim.

Local browser verification includes 41 desk/layout cases, 37 other-tab cases, 95 dialog/preparation/results/state cases and two additional doctor-result regressions, with passing evidence across retained runs and narrow reruns. The coverage ledger explicitly does not claim a single clean 95-case run. All 16 new concept behavior cases and all 56 capture cases have passing evidence across coordinated waves; focused repairs passed 21/21 and final source localization 5/5. The 16 concept behaviors passed in both Firefox and WebKit (32 executions), and the final preparation hierarchy passed in all three engines. Required staged registration, multiple files, permission revocation, unresolved command continuation, original versions/idempotency and guarded room entry were checked. Independent review found and repaired doctor-result recapture after a partial upload and stale unrelated-patient order selection; focused regressions prove one capture across resumed upload and preserve authorized pre-merge/previous-visit provenance.

The in-app browser also inspected the built synthetic desk and new-patient dialog. Installer payload identity is recorded separately in `docs/VERIFICATION.md`. These checks use isolated synthetic data and do not establish clinic-host installation acceptance.

final result: passed


---

# Reception application cards — 2026-10-15

final result: passed

Source visual truth: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-97b2125a-f535-41c6-a97e-964506dc3493.png`, preserved as `.local/reception-app-cards-20261015/source-reference.png` (624 × 194 pixels).

Implementation: `http://localhost:5173/staff/reception`, synthetic development data only. Final Arabic desktop capture: `.local/reception-app-cards-20261015/10-min-height-ar-final.jpg`. The reference describes card styling; the subsequent explicit requests require all six applications in one wide-screen row and minimum height.

## Comparison and normalization

The initial source-size implementation was captured at 652 × 1000 CSS pixels, devicePixelRatio 1; the browser returned 637 × 977 pixels. It was normalized to the CSS viewport before extracting the first four cards. `.local/reception-app-cards-20261015/reference-comparison.png` places the unchanged source on the left and that implementation on the right. Both were opened together and inspected. The full implementation capture is `04-cards-ar-reference-size.jpg`.

The final compact variant was inspected after both follow-up requests at 1440 px. All six cards share one y coordinate 132.140625px; each is 217.83 px wide and 49.578125 px high. No card or page horizontal overflow was found. The earlier 1280 px English inspection also verified six columns, one row and no overflow; subsequent height changes retain that grid. Earlier 320 px Arabic/English and 652 px Arabic captures establish the unchanged 1/2-column breakpoints. Final presentation differences from the original reference are intentional: compact 13 px / 11 px text, single-line title/description, and six columns at widths >= 1280 px.

## Required fidelity surfaces

- Fonts and typography: existing Noto Sans Arabic/Inter families; 13 px / 700 title and 11 px muted description; 1.4 line heights. Full names/descriptions remain in tooltips and original title aria-labels. Ellipsis prevents compact rows from expanding.
- Spacing and layout: 14 px reference radius and 1 px border; 6 px vertical/ 10 px horizontal padding; 20 px primary icons and 14 px arrows. Wide six-column gap 10 px; narrower 3/2/1 columns retained. Measured final height 49.58 px, exceeding the existing 44 px touch minimum.
- Colors and tokens: shared surface/background/border/text/muted/teal variables. Current application retains its existing subtle selected state; the source showed unselected cards. Light/dark captures inspected; no new palette introduced.
- Image quality and assets: existing Lucide application icons and direction-aware arrows. The reference has no required raster assets. No replacement logo, illustration or custom SVG artwork was introduced.
- Copy and content: existing six application titles and capability visibility preserved. Descriptions match their real actions. Pending-request/task badges remain and do not shrink out of view. The old enclosing strip and every old strip CSS/test selector were removed.

## Functional verification and findings

All six cards were opened through the in-app Browser; the selected card and resulting data-page matched each application (`navigation.json`). Independent source review confirmed unchanged capability gates, protected pending reads, navigation targets, aria-current, error/loading badge guards and 200-item/hasMore counts. Decorative SVGs remain hidden from assistive technology; native buttons retain keyboard semantics. Console warnings/errors query returned an empty list. A transient preview-start HTTP 500 was resolved using Retry after the isolated backend became ready.

The final TypeScript/Vite production build and scoped formatting/diff checks passed. Existing test selectors were migrated without changing their behavioral assertions. Browser test suites were not rerun for this cosmetic change; the 142-test result belongs to the preceding list/filter task.

No actionable P0/P1/P2 visual findings. The rejected clipped capture `02-cards-ar-two-columns.jpg` contains the wrong region and is excluded; normal full-viewport capture 04 supersedes it. No visual fix was needed after the valid source comparison; later size changes follow the user's explicit requests.

Implementation checklist: card navigation implemented; strip removed; responsive and RTL/LTR directions checked; pending badges preserved; compact height measured; source comparison inspected; build verified. Clinic-host installation remains outside this local preview verification.

Final capture viewport: 1440 × 1150 CSS pixels, DPR 1; saved pixels: 1425 × 1138. Six cards share one row and measure 49.58 px high. Temporary viewport overrides were reset after capture; the preview tab and isolated servers remain available.

---

# Reception list drag and drop — 2026-10-15

final result: passed

The user requested drag and drop in waiting and booking lists, then specified that booking placement changes the appointment time and the occupied target swaps times with the source. Small shared Lucide grips use existing font, surface and teal tokens. Queue targets show before/after insertion markers; booking targets show a swap outline. Pointer capture applies only to the grip, with ordinary row scrolling/actions preserved. Keyboard pickup, targeting, apply and cancellation are available.

Verification is distributed: 12 full-app behaviors per Chromium/Firefox/WebKit (36 cases), plus 3 isolated recovery component cases. Coverage includes Arabic/English narrow pointer layouts, exact source/anchor versions, pairwise booking swaps, eligible/read-only rows, sort/live-change cancellation, cross-list rejection, no optimistic rows, pending guards, exact uncertain retry and permission-revoked payload stripping. Failed reload then successful review exposed a stale-error race that was fixed and verified in all three engines. TypeScript and scoped formatting checks passed. See `.local/reception-list-reorder-20261015/verification.json`; historical harness failures remain separate from final passing coverage.

Real HTTP and in-app UI commands also passed against an isolated synthetic server: waiting insertion, pairwise booking-time swap, exact idempotent replay and preserved duration/quote. Original preview order and appointment times were restored. Screenshots include `queue-target.jpg`, `queue-saved.jpg`, `booking-target.jpg`, `booking-saved.jpg` and `reception-drag-drop.jpg` under `.local/reception-drag-drop-20261015`. The inspection tab was closed and the user's existing preview tab preserved.

The official full installer build passed all native tests and vet on amd64 and 386. Staging and all 18 canonical artifacts were verified, including current embedded frontend, default policies, pinned timezone archive, both client architectures and frozen version/schema/protocol 1.0.0/1/1. Original generated source ZIPs were restored; verification binds the preserved newly generated client archive without modifying authored source. The exact synthetic preview executable matches the canonical packaged x64 server. Installed clinic service PID26348 stayed Running/Auto; no installer was launched. These checks establish local synthetic/browser/package evidence, not clinic-device installation, retention, LAN or physical-printing acceptance.

Final evidence: `.local/reception-drag-drop-20261015/verification.json`.
