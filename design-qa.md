# Doctor workspace — selected option 1

## Compact doctor room overview — 2026-10-17

final result: passed

Implemented the user-approved muted two-panel concept inside Clinical. The right panel lists actual `in_room` visits; the left shows the selected patient, signed allergy assessment, complaint/measurements, previous tests and recorded vaccination recommendations. Detail/result/history dialogs preserve the compact desktop band and the existing clinical forms below it. All evidence uses isolated synthetic fixtures.

**Visual truth and normalization**

- Source: `C:/Users/amrat/.codex/generated_images/01a1456b-4a93-7053-bc01-7f36230423dc/exec-9d641774-5c13-425d-a6e6-9bb5efb95203.png`, 1984×793 px.
- Source content crop: x=20–1967, y=122–644, 1947×522 px. Navigation and clinical tabs are retained from the existing app because the user previously requested their compact sizing.
- Browser implementation: `.local/doctor-room-review-20261017/final-results/clinical-overview-ar-compa-300f9-tures-an-older-order-result-chromium/clinical-overview-panel-ar.png`, 1729×471 px, captured at CSS viewport 1985×1000, DPR 1. The overview is below the existing header/navigation, within the approved desktop footprint; the automated desktop ceiling is 540 px.
- Full comparison: `.local/doctor-room-review-20261017/overview-comparison.png`. Reference and implementation content regions are both normalized to 1400 px width, preserving aspect ratio. This compares layout/density, not identical sample data or pixels.
- Focused comparison: `.local/doctor-room-review-20261017/room-badge-comparison.png`; readable urgency, selection, name and badge inspection. Both comparison boards were opened together with their source and rendered implementation.
- IAB context proof: `.local/doctor-room-review-20261017/implemented-preview.png`, native content capture 1265×712. DOM viewport 1280×720, DPR 1; native frame cropping is excluded from the fidelity comparison. Measured overview 1203.56×491 CSS px. The final preview remains open at `http://127.0.0.1:5198/staff/clinical`.
- Additional inspected states: `.local/doctor-room-review-20261017/mobile-overview.png` (390 px viewport, cropped from a full 390×4074 page), `dark-overview.png` (1280 px viewport), and full Arabic/English/responsive screenshots under `final-results/`.

**Findings and comparison history**

- P2 resolved: initial normalized comparison showed small text, spare space around the identity row and an undifferentiated tests/vaccines region. The final revision raises room names/headers, puts identity facts alongside the name where space permits, groups badges into two columns, adds a neutral complaint surface, and restores separate bordered test/vaccine summaries. Before evidence: `overview-before-comparison.png`, `room-badge-before-comparison.png`; after evidence: current comparison files above.
- P2 resolved: long mobile names expanded the room row vertically. Names now clamp to two lines in the list with the complete accessible name/title; the selected patient identity remains complete in the adjacent summary. Mobile room cards scroll locally, with no page overflow. Urgent badges move below the name on narrow screens.
- P2 integration findings resolved: document-only results now open for read-only doctors; document uploads reveal a stale-order notice and an explicit reload that retains typed result text; the newest order version wins even when the exact-detail request fails but the list refresh succeeds. The failure exposes a retry control. Real administered-vaccine records resolve their product name through the linked product read projection, without rewriting signed bodies.
- No actionable P0/P1/P2 visual findings remain in the reviewed states.

**Required fidelity surfaces**

| Surface | Evaluation |
| --- | --- |
| Fonts/typography | Existing Noto Sans Arabic/Inter stack verified in browser. Native app typography is preserved: 22 px patient identity, 18 px room names, 14–16 px section headings and 12–14 px pills. Complete selected names wrap; list names retain full accessible text. This is deliberately denser than the oversized concept lettering. |
| Spacing/layout | RTL room list at roughly 27%, selected summary in the remainder, 16 px gap, restrained 9–12 px radii. Summary is 471 px high in the matched desktop capture. More room rows scroll inside the panel. Smaller screens place the list above the summary. |
| Colors/tokens | Existing white/gray/navy/teal tokens, neutral pills, teal selection. Pale red and red text mark urgency/allergy attention. Past recommendations remain neutral because a past target date alone does not prove a missed vaccination. Dark tokens were visually inspected. |
| Assets/icons | Existing PraxisRX branding and Lucide line icons remain sharp. No decorative raster assets or approximated logos were introduced; no custom SVG reconstruction was needed. |
| Copy/content | Actual patient/visit facts and recorded histories drive the display. Unknown allergy status differs from an explicit signed negative assessment. Captured results differ from physician review. Dates use Cairo display; signed dates do not substitute for unknown administration dates. |

**Intentional product constraints**

Result-author identity is not supplied by the order API, so the UI does not invent a secretary/physician author badge. Vaccinations show signed recorded doses and prior physician recommendations, rather than an inferred age schedule. Completed linked recommendations and superseded signed revisions are removed from the compact preview. Additional details and paginated histories remain available in dialogs or the existing Tests tab. Current room occupancy rules and permissions are unchanged; the list shows the returned room visits. Longitudinal history requires `clinical.read`; protected intake data is distinguished from unrecorded data for accounts without read access.

**Verification**

- `npm run build`: passed on final source (existing large-chunk advisory remains).
- `go test ./internal/operations ./internal/clinic`: passed, including status/kind filtering before pagination and real vaccination product-name projection without stored-body mutation.
- Final layout revision: 78 Chromium/WebKit cases passed in `clinical-overview.spec.ts` and `doctor-workspace.spec.ts`; two focused write-only/live-update workflow cases also passed.
- Final refresh-error adjustment: 10 affected Chromium/WebKit cases passed, covering Arabic/English capture of an older order, attachment-only viewing, upload/reconciliation and failed-detail/successful-list refresh. Exact original order IDs and optimistic versions are asserted.
- Other covered states: retained patient/visit drafts, new arrivals not stealing selection, unknown/negative/error allergy history, empty room, all measurements, readonly/writeonly permissions, responsive 320–1985 px layouts and dark display. The page error collector is empty in the main capture journeys; IAB console-error inspection returned `[]` after final rendering.
- Local browser evidence does not represent clinic-device installation or physical-print acceptance. No package, version or deployment change was made.

**Open questions:** none blocking the agreed implementation.

**Implementation checklist:** API filters/product projection, compact overview, result/history dialogs, context/draft protection, error handling, responsive visual review and local preview are complete.

## All doctor applications review — 2026-10-17

final result: passed

Scope: Home, Clinical, Patients, Appointments against their selected first design images below, retaining later navigation-card size, copy and removal requests. Current-run evidence is in `.local/doctor-all-review-20261017/`. Screens were captured from current production assets with isolated synthetic data, at 1487×1058, DPR 1. No clinic data was used.

Source visual directory: `C:/Users/amrat/.codex/generated_images/01a1456b-4a93-7053-bc01-7f36230423dc/`.

| Step | Application and captured state | Selected visual | Accepted current capture |
| --- | --- | --- | --- |
| 1 | Home, occupied room, three waiting children and a pending order | `exec-e7d30756-fc23-4d1b-9445-cc13c6bad8a6.png` | `01-home-after.png` |
| 2 | Clinical, selected Adam/2046/visit-1 and blank clinical note | `exec-a51b098c-ee65-4ec5-9b46-eeac26b714e2.png` | `02-clinical-note-after.png`; Records state: `02-clinical-records-after.png` |
| 3 | Patients, selected Adam and basic/contact details | `exec-82cd0765-f831-4d03-901e-781ae2f8432a.png` | `03-patients-after.png` |
| 4 | Appointments, selected scheduled Leila/2047 and collapsed booking form | `exec-fa17854f-fd1c-41a0-8c19-1089135547dd.png` | `04-appointments-after.png` |

All capture paths above are relative to the current-run evidence directory. The accepted native screenshots were inspected, then their saved images were opened in comparison boards. A transient loading capture was rejected and overwritten after the loaded room heading was visible. Full-page IAB exports were not used. The four-panel overview is `all-pages-final.png`, arranged in RTL reading order (1 top right, 2 top left, 3 bottom right, 4 bottom left). It is an overview, not 1:1 fidelity evidence.

Comparison geometry: source and native implementation images are 1487×1058. Implementation CSS viewport is 1487×1058 at DPR 1; the 15 px native scrollbar leaves a 1472 px document for the longer pages (`capture-dimensions.json`). `*-after-comparison.png` puts reference left and current capture right at equal 1000 px content widths. Home excludes its superseded title/date and removed workflow section; the other pages align the title at source y=211/current y=157, compensating for the later compact navigation. Home source/current crops begin at y=285/y=150. These are content-region comparisons, not a claim of pixel identity. The focused `patient-profile-detail-comparison.png` and `appointment-detail-detail-comparison.png` were opened to judge readable labels, buttons, icons and spacing. Clinical's full comparison includes legible field labels, counts, patient facts and save strip.

Comparison history and resolved findings:

- P1, Patients: initial `03-patients-before-comparison.png` showed a sparse header, raw birth dates, no age column, and tiny profile facts. Added the identity icon, real age/localized birth date, child/contact section headings, the missing age column, and matching action icons. Restored readable facts and desktop master/detail proportions. The revised comparison and focused profile image show the result.
- P1, Appointments: initial `04-appointments-before-comparison.png` lacked age/file context and separate date/booking-position facts. Restored those from available patient/appointment data, with the selected design's detail icons and working attendance/cancellation controls. The selected row has a visible single-selection indicator backed by the existing pressed button state. A preview fixture's non-product status `attended` was corrected to actual `arrived`; actual arrival is localized as حضر.
- P2, shared page typography/actions: table headers, profile definitions, badges and action text inherited smaller shared defaults. Doctor-scoped styles restore readable 15–18 px labels/table controls and 21–25 px section/identity headings, without resizing the later requested compact application cards.
- P2, appointment toolbar/detail rhythm: added working Previous/Next/Today navigation around the native date input, aligned the controls with booking, and restored the detail card's roughly 620 px desktop composition. Appointment selection and date changes retain the unfinished booking text; existing commands, versions and permission guards are reused.
- P2, Home hierarchy: initial `01-home-before-comparison.png` had weak metrics, small room/queue headings, a short room highlight and stacked task identification. Restored the metric hierarchy, room highlight/action sizing, circular waiting count, actual Cairo arrival time and aligned task/patient/action columns. The final Home comparison retains the requested replacement intro copy and removals.
- P2, Clinical alternate state: selecting Records made the review group wrap at the target desktop width. Adjusted only the wide-screen group proportions/padding; all three review controls now have the same measured top coordinate (440.375 px) in `02-clinical-records-after.png`. Clinical note remains aligned with its selected reference.
- P2, mobile table readability: manual 390 px capture revealed compressed headings breaking into individual letters despite passing document-overflow assertions. Patient/appointment tables now preserve readable column widths inside their own scroll regions. These regions have accessible names, keyboard focus outlines and verified arrow-key horizontal scrolling at 320 px. Current phone evidence: `04-appointments-mobile.png`; populated 320/768/1487 px regression screenshots are under `final-selection/`.

Required fidelity surfaces:

- Typography: actual Noto Sans Arabic/Inter, retained weights and navy hierarchy; explicit readable table/detail/CTA sizes replace inherited small text. Arabic long names wrap; labels and controls remain legible. Font rasterization and small icon optical differences from generated reference art are P3.
- Layout/spacing: checked page heading placement, paired Home panels, patient directory/profile ratio, appointment list/detail ratio, patient ribbon, care groups, note cards and save strip. Later compact cards and removed Messages/workflows/Home heading are intentional. Mobile reflows use single columns and locally scrollable data tables.
- Colors/tokens: actual system white/teal/navy/background/border tokens are retained. Scheduled appointments use a blue status treatment, arrival teal and cancellation the existing danger token; a dark-theme token counterpart exists for scheduled status. No mock gradient or second brand palette was introduced.
- Assets/icons: existing PraxisRX brand assets plus Lucide line icons; identity, calendar, record, clock and order icons use actual components. The original assets are not replaced with approximate logo drawings. No generated imagery was necessary.
- Copy/content: requested Arabic page names, replacement Home intro and removals are preserved. Ages, identifiers, dates, contacts, visit state and order counts come from real fields, not copied mock values. Native date formatting, actual booking position, full age including months, and actual room arrival time can differ from the mock's sample text.

Intentional product constraints: Home's dashboard does not provide birth dates, so no age or fabricated relative wait duration was added there; actual Cairo arrival time and available visit context are shown. Patient profile retains its actual two sections, edit/history tools and close action; there is no invented previous-visits tab or city field. The appointment list retains actual pagination behavior without fake page numbers or select-all/bulk actions. Clinical retains its real diagnosis datalist, required fields, unlimited real character counts and assistant/finalization controls. These account for additional content or native-control differences.

Verification: production TypeScript/Vite build passed. All 69 doctor-workspace checks passed across Chromium, Firefox and WebKit (`final-verified/`, 3.0 min). After the final appointment selection marker, all 15 affected populated-layout/booking/attendance/cancellation checks passed again (`final-selection/`, 54.8 s). They cover Arabic/English at 390/768/1440/1920 px, selected long names at 320/768/1487 px, retained clinical context/drafts, actual patient/appointment-bound commands, grant filtering and keyboard table scrolling. The first sandbox run could not launch Firefox (Windows access denial); the installed browser passed in the normal-user verification run. No dependency download or security configuration change was needed.

Final result has no remaining actionable P0/P1/P2 finding in these four doctor applications. Final IAB console warnings/errors were empty. P3 native-control and font-rendering differences remain. This is visual/functional frontend verification using synthetic data, not full WCAG certification or clinic-device/installer acceptance. Preview: http://127.0.0.1:5195/staff/dashboard. No backend, clinic database, installer, branding or product version change.

Implementation checklist: current screenshots captured first; references opened; combined comparisons inspected before/after; major differences corrected; focused text/icon comparisons inspected; responsive and keyboard table behavior checked; context/command regressions passed; build passed; preview left available. Historical reports below remain for provenance.

## Clinical screen fidelity correction — 2026-10-17

final result: passed

The user rejected the earlier visual acceptance. This correction reopens the clinical screen against the exact selected clinical image `exec-a51b098c-ee65-4ec5-9b46-eeac26b714e2.png`. The previous review below does not establish fidelity for this screen.

Initial comparison: `.local/clinical-fidelity-20261017/before-comparison.png`, opened together at equal content widths. Reference: left; current implementation: right. Both are Arabic/light, selected Adam/record 2046, occupied visit, blank clinical note. The reference is 1487×1058; the native IAB viewport is 1487×1058 at DPR 1. Its full-page export displaced content, so `before-native.png` is authoritative. The crops begin at the title/selectors; the shorter application cards and removed Messages application are later user changes and are intentionally excluded from fidelity findings.

- Resolved P1: Restored the patient identity icon, record number, age, separate visit/date/reason/status/documentation facts, and change-child action using actual patient/visit data. Recorded attendance measurements remain available in a disclosure.
- Resolved P2: Aligned the patient/visit/search reading order, in-control captions and desktop selector/title positioning with the reference.
- Resolved P2: Restored larger clinical headings/navigation, field icons, instructional placeholders, actual character counts and the two-column note-card layout.
- Resolved P2: Restored the save strip's draft hint, disk icon and wider primary action. The existing assistant-task request remains available within this strip; submission and validation behavior are retained.

Final evidence: `.local/clinical-fidelity-20261017/final-desktop.png` is the native IAB capture at 1487×1058, DPR 1. `.local/clinical-fidelity-20261017/final-mobile.png` is the native 390×844 phone capture. The final side-by-side board `final-comparison.png` and focused patient ribbon board `summary-detail-comparison.png` were opened and reviewed. The clinical-content crops are displayed at equal 1000 px widths, with source left and implementation right. The source crop starts at (35, 211), the implementation at (35, 157): the 54 px difference reflects the later requested compact navigation. This normalization does not claim pixel equality. The final patient ribbon is 100 px high and follows the same horizontal composition.

Required fidelity surfaces:

- Typography: retained Noto Sans Arabic/Inter, navy headings, readable 16 px field headings, matching line-icon scale and RTL alignment. Long Arabic patient names wrap without clipping.
- Sizing/layout: restored the segmented patient ribbon, three care-navigation groups, two-by-two clinical fields and full save strip. Later requested compact application cards remain. Phone/tablet layouts stack, with no horizontal document overflow at 320, 768 or 1487 px.
- Colors/tokens: reused the system white surfaces, pale background, navy text, borders and teal active states.
- Brand/assets: reused the existing PraxisRX branding and Lucide icons; no raster assets or approximate logo replacements were needed.
- Copy/content: retained the requested الكشف على المرضى and actual clinical data. The native diagnosis datalist remains an input, visit time distinguishes same-day visits, and counts reflect real input without inventing the mock's 2000-character cap. Missing clinical metadata is not fabricated. Finalization, room exit and history remain below the main form.

Verification: production TypeScript/Vite build passed. All 57 doctor workspace checks passed across Chromium, Firefox and WebKit. After the final desktop-only selector alignment, all 15 affected clinical behavior/responsive checks passed again across those browsers. Evidence directories: `.local/clinical-fidelity-20261017/verified/` and `final-layout/`. These checks cover patient/visit-bound draft submission, assistant-task fields, diagnosis suggestions, counter reset, Arabic/English content and long patient names. Final IAB console warnings/errors were empty.

Two browser regressions discovered during verification were fixed: WebKit reset native output text after form reset, so character counts now use a small text element; native select intrinsic content produced phantom overflow at 320 px, so only those selector captions clip overflow while keeping an explicit focus-visible outline. No global document overflow hiding was introduced.

No remaining P0/P1/P2 finding in this clinical correction scope. P3 differences are limited to native control/font rasterization. The preview at http://127.0.0.1:5194/staff/clinical uses isolated synthetic data and current production assets. No clinic database, backend contract, installer or product version changed. The original review below is historical and does not replace this correction evidence.

## Latest requested changes — 2026-10-17

Removed the Home “مسارات العمل” section and the doctor Messages application. The doctor navigation now has four cards: Home, Clinical, Patients, and Appointments. The old `/staff/chat` link returns to Home without loading chat data.

Validation: the frontend production build passed, and all 42 doctor workspace checks passed across Chromium, Firefox, and WebKit, including Arabic/English navigation and responsive layouts. Current synthetic browser evidence is in `.local/doctor-remove-apps-20261017/verified/`.

The original five-application design review below is historical; the removals above supersede its Messages and workflow-section references.

## Original design implementation review

final result: passed

Reviewed on 2026-10-17. Scope: the existing PraxisRX doctor workspace, all five applications. This is implementation in the product, with an isolated synthetic preview at http://127.0.0.1:5193/staff/dashboard. No clinic database or installer was changed by the preview.

## Visual truth and evidence

Selected image directory: `C:/Users/amrat/.codex/generated_images/01a1456b-4a93-7053-bc01-7f36230423dc/`.

| Application | Selected image | Final implementation evidence |
| --- | --- | --- |
| Home | `exec-e7d30756-fc23-4d1b-9445-cc13c6bad8a6.png` | `.local/doctor-design-20261017/home-implementation.png` |
| Clinical | `exec-a51b098c-ee65-4ec5-9b46-eeac26b714e2.png` | `.local/doctor-design-20261017/clinical-implementation.png` |
| Patients | `exec-82cd0765-f831-4d03-901e-781ae2f8432a.png` | `.local/doctor-design-20261017/patients-implementation.png` |
| Appointments | `exec-fa17854f-fd1c-41a0-8c19-1089135547dd.png` | `.local/doctor-design-20261017/appointments-top.png`, `appointments-bottom.png` |
| Messages | `exec-9ac4dca0-5200-4bbd-9eb9-78195a9854b2.png` | `.local/doctor-design-20261017/messages-top.png`, `messages-bottom.png` |

Every `*-comparison.png` in the evidence directory places its selected image and implementation together. These combined images were opened and reviewed. Focused `*-detail-comparison.png` images were also opened for navigation, Arabic typography and heading/selector placement. The original source images and implementation images were opened separately before comparison.

Sources are generated bitmaps, 1487 × 1058, with no original CSS viewport metadata. Implementation: IAB, Arabic RTL, light theme, 1280 × 720 CSS viewport, DPR 1. Full-page captures exclude the scrollbar (1265 px wide): home 1265 × 1197, clinical 1265 × 1687, patients 1265 × 1093. Sources and implementations are displayed at equal 800 px widths in comparison boards; proportions are preserved. This is visual normalization, not a claim of pixel equality.

The IAB full-page export shifted the image horizontally for appointments and messages despite measured scrollX=0 and document width=1265. Those exports were replaced as evidence by actual native viewport captures at the top and bottom. Native images are 1265 × 712; recorded CSS scroll positions are appointments 0/346 (document height 1066), messages 0/450 (document height 1170). Capture metadata is in `*-capture.json`. Their overview composites are supplemental; the two unmodified viewport captures and DOM geometry are authoritative.

States: populated workday with room/waiting/tasks; selected child/basic details; active visit/blank clinical note; selected scheduled appointment with booking form collapsed; selected child-related conversation with received and sent messages.

## Findings and corrections

No actionable P0/P1/P2 issue remains in the reviewed scope.

- Initial P2: the navigation grew too tall and the clinical title wrapped or clipped at desktop widths. Reduced card spacing/type at 1200–1399 px and retained full accessible names/tooltips. Final live DOM check found no clipped application titles. Initial evidence: `patients-initial.png`; final evidence: all final captures and the title-fit assertions.
- Initial P2: form selectors addressed direct children even though CommandForm wraps controls in a fieldset. Corrected selectors; clinical fields now use two columns and message composition places Send beside the input. Final clinical/message captures confirm the corrections.
- Initial P2: hiding booking unmounted uncontrolled source/notes. Kept the form mounted, removed automatic closure on appointment selection, and prevented nested row controls from selecting rows. The booking regression test covers toggle/selection/cancellation input without discarding notes or sending a command.
- Comparison P2: the home room actions stacked and duplicate card margins increased page length; the conversation creation action did not fill its panel. Aligned room actions side by side, reduced home spacing and widened the conversation action. Evidence: `home-comparison-before-final.png`, `messages-comparison-before-final.png`, and their final comparison boards.

## Required fidelity surfaces

- **Typography:** existing Noto Sans Arabic/Inter, navy headings, readable field labels, restrained hierarchy. Full Arabic app titles fit; no missing Arabic glyphs were observed. Long descriptions retain title tooltips. English/Arabic navigation and phone layouts passed automated checks.
- **Spacing/layout:** five cards above all doctor applications; no global doctor sidebar/menu. Home retains its room, waiting, counts, tasks and workflows. Patient directory/profile and conversation list/body remain paired on desktop; appointments use a large list and smaller detail panel. Layouts stack on smaller screens. Clinical context uses a horizontal ribbon and grouped care navigation.
- **Colors/tokens:** reused the actual system background, white surface, navy text, border and teal tokens; active cards use the system teal soft surface and teal border. No new palette or mock gradient was introduced.
- **Images/icons:** reused the supplied PraxisRX brand assets and existing Lucide UI icon library. These references require no photographic/illustration assets. Product branding was not recreated as an approximate drawing.
- **Copy/content:** exact requested الرئيسية and الكشف على المرضى are visible. Synthetic names/data differ where needed for valid ages and privacy. Actual product fields and permission checks determine the content; speculative fields in the raster mocks were not fabricated.

Intentional product constraints: the existing diagnosis datalist remains an input; clinical finalization, room exit, assistant task request and audit/history controls remain available. Patient contacts and amendment history use the real data model rather than an invented previous-visits tab. Existing booking controls and row commands are preserved; mock pagination, recipient names, unread counters and per-message file illustrations are not invented. Existing footer and development banner behavior remain part of the product. These explain additional content/height compared with the generated frames.

## Functional and responsive verification

- Production frontend build passed, TypeScript and Vite. Existing large-bundle warning remains.
- 42 doctor/navigation checks passed across Chromium, Firefox and WebKit. After adding phone/tablet application checks, all 24 doctor-design checks passed across those engines. The final CSS refinement was followed by another 8/8 Chromium pass.
- 18 shared-header checks passed in Chromium, covering Arabic/English, 390/768/1440 widths, account controls, administration switching, themes and guardian mobile navigation.
- Broader workflow/navigation run: 22/24 passed. Two reception checks still fail on missing existing controls: `patient reader sees a readable file without unauthorized account or editing actions` (Search child combobox) and `registration draft survives Escape and a real administration workspace round trip` (Register arrival button). They are outside the doctor redesign and are not reported as passing. Evidence: `.local/doctor-design-20261017/current-test-results/`.
- IAB manually verified patient selection → clinical record, selected appointment details, the populated home and selected conversation. No console warnings/errors appeared in the final preview log check. Automated tests verify note retention across navigation, restricted cards, booking field retention, conversation search/send and no document overflow at 390/768 widths.
- Independent read-only source review found two issues above; both were fixed, and follow-up review found no further important issues.

## Follow-up polish

P3 only: optional patient/person icons and smaller header/detail decorations from the generated mocks can be refined separately. No backend, installation or physical-device acceptance is implied by these frontend checks.

Implementation checklist: selected images resolved; real product components retained; five applications implemented; permissions/context/drafts checked; final captures compared; build checked; focused tests checked; preview left open. No publication or version change.
