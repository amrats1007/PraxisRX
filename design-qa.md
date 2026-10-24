# Doctor home — selected reception-style concept 1

Date: 2026-10-21

final result: passed

## Visual truth and comparison

- User selected option 1 in `.local/doctor-home-reception-concepts-20261021/selection-map.json`.
- Source visual truth: `C:/Users/amrat/.codex/generated_images/01a15d10-4d83-7952-9508-85ed6575d48f/exec-836a1a27-f98d-4631-a3f2-bdc63b3d44bd.png`, 1586 × 992 pixels.
- Implementation: `.local/doctor-home-selected-20261021/implementation-desktop.png`, 1586 × 996 pixels, CSS viewport 1586 × 996, DPR 1, Arabic/light, synthetic two-room/four-waiting state. The four-pixel canvas-height difference is not a UI finding.
- Full-view comparison: `.local/doctor-home-selected-20261021/comparison-full.png`. Source and implementation were opened together in a single comparison image at equal horizontal density.
- Focused comparisons: `comparison-apps.png` and `comparison-visits.png` in the same folder. These show the actual launcher, titles, row spacing, actions, colors and content together with their source regions.
- Additional evidence: `implementation-mobile.png` (320 CSS px, long synthetic names), `iab-mobile-rooms.png` (narrow in-app browser), and `iab-dark.png` (in-app browser, dark theme). The built app was opened and its room-exit dialog inspected and cancelled through the in-app browser.

## Findings and comparison history

- First light-theme full and focused comparisons passed with no actionable P0/P1/P2 findings. The implemented composition retains three equal application cards, a divided four-metric strip, the wider room panel on the RTL right and the waiting panel on the left.
- Existing typography tokens and Lucide navigation icons are retained to match the actual reception product. This intentionally avoids reproducing image-generation artifacts in the reference header/icons. The application header, account controls and footer retain their existing behavior.
- Counts retain their actual backend definitions. In particular, completedToday counts room exits, so the accurate existing label is retained instead of implying all clinical records are signed. Room numbers are omitted because the current data supplies visit IDs and entry timestamps, not room numbers.
- Names, chief complaints, available applications, waiting types and counts come from the existing APIs. Patient-name icons and national-ID badges remain available. No sample patients or fabricated room numbers are embedded in product code.
- Dark-theme clinical icon contrast was strengthened using the existing dark background token and verified in the rendered in-app browser. Its final screenshot shows a clear dark icon on the bright teal surface.

## Required fidelity surfaces

- Fonts/typography: existing Noto Sans Arabic/Inter stack, navy heading hierarchy, readable muted supporting copy, and normal wrapping for long patient names. Room complaints use one-line ellipsis with a full-text title.
- Spacing/layout: auto-fit application grid with 235 px minimum tracks, equal 180 px desktop card minimum height, 144 px mobile minimum, 14 px launcher gaps, 12 px corner radii, four metrics (two columns on phones), and a 1.5:1 room/waiting split that stacks below 1180 px.
- Colors/tokens: existing white/light-gray surfaces, restrained teal emphasis, subtle dividers and muted supporting text; native dark tokens remain supported.
- Assets/icons: existing Lucide icons and patient-name component; no raster mockup is used as application UI and no new image assets are required.
- Copy/content: selected title/subtitle and all three permission-dependent applications are implemented. Existing payment report naming, clinical navigation context and count semantics remain accurate.

## Interactions and verification

- Production TypeScript/Vite build passed, including the final dark-theme contrast adjustment. Final output: `.local/doctor-home-selected-20261021/dist/`.
- Prettier and scoped `git diff --check` passed.
- 48 doctor-workspace/room-exit cases passed across Chromium, Firefox and WebKit: Arabic/English, application permissions/navigation, draft preservation, room occupancy, populated layouts at 320/768/1487 px, selected layout at 1586 px, correct per-patient room actions and exit confirmation payloads.
- Six additional direct doctor-home identity cases passed across the same browsers, verifying national IDs in both room and waiting lists. Together these provide 54 passing doctor-scope cases.
- A broader attempt also selected six legacy combined reception/doctor badge cases. Those fail at the reception room expectation before reaching the doctor assertions: the unchanged reception `detailsOnly` strip omits the national-ID badge. The same failure was reproduced against the previous follow-up-eligibility build, before this doctor-home implementation (`baseline-reception-badge/`). It remains an existing reception test/product expectation mismatch; this report does not claim that the broader suite passed. Existing assertions were not weakened to hide it.
- Independent review found no actionable regressions in navigation, permissions, visit/version targeting, timestamps or responsive RTL layout.
- The fresh final in-app preview reported no browser console errors. Manual room-exit opening/cancellation showed the correct patient and made no write.
- The existing development frontend, Vite client, DoctorHome module and StaffHome module all returned HTTP 200. No backend restart, account/data changes, installer build, version bump or publication was performed.

## Implementation checklist

- [x] Selected launcher, metric strip and side-by-side clinical lists.
- [x] Permission-aware navigation and existing patient/visit context.
- [x] Room confirmation and national-ID preservation.
- [x] Desktop/mobile, RTL/LTR and dark-theme verification.
- [x] Full/focused comparison and current design QA report.

No remaining P0/P1/P2 visual findings in the approved scope.

---

# Reception application cards — approved uniform grid

Date: 2026-10-21

final result: passed

## Visual truth and comparison

- Approved source: `.local/reception-apps-design-20261021/desktop.png`, 1440 x 450 pixels; source HTML is retained alongside it. Approval identifies this exact uniform-card concept, including the highlighted registration desk.
- Implementation: `.local/reception-apps-design-20261021/implementation-desktop.png`, 1440 x 900 pixels, CSS viewport 1440 x 900, DPR 1, Arabic, light theme, five available applications, synthetic data.
- Full comparison: `.local/reception-apps-design-20261021/comparison-desktop.png`. Both views have equal width and density. The unchanged application header is excluded from the implementation crop, aligning the application cards at the same vertical position.
- Focused comparison: `.local/reception-apps-design-20261021/comparison-cards.png`. Both card rows were opened together and compared for typography, icon positions, spacing, colors and copy.
- Scope is the application launcher. The product header, statistics icons, queue, occupied rooms and footer retain their existing presentation and behavior.

## Findings and comparison history

- First comparison passed: no actionable P0/P1/P2 differences within the approved launcher scope. At 1440 px all five cards are 264.58 x 160 px, compared with approximately 263 x 160 px in the source; the small gutter difference follows the existing product container.
- The grid wraps automatically. At 768 px it displays three columns, with consistent height within each row. At 390 px the five cards form a single column, each 358 px wide, with no page overflow.
- Comparison uses the actual built React interface, with standard Lucide icons and the existing system fonts; the source image is not used as the application UI.

## Required fidelity surfaces

- Fonts/typography: existing Noto Sans Arabic/Inter stack, bold navy titles, muted descriptions. Labels and descriptions wrap without truncation.
- Spacing/layout: 12 px grid gap, 18 px card padding, 42 px icon surfaces, 160 px desktop minimum height, 12 px card radius. Mobile minimum height is 144 px and grows for readable text.
- Colors/tokens: existing surface, border, teal and muted tokens, with restrained teal emphasis on the registration desk. Native light/dark themes remain available.
- Assets/icons: existing Lucide calendar-plus, clipboard, patients, patient-file, merge and directional arrow icons. No new raster assets are needed.
- Copy/content: all five approved application names and descriptions are present in Arabic; English equivalents retain the existing localization. Only permitted applications are listed, using the shared navigation catalog.

## Interactions and verification

- Production TypeScript/Vite build passed.
- All 87 existing reception-home checks passed across Chromium, Firefox and WebKit: navigation, permission boundaries, summaries, responsive widths 320/390/768/1920, Arabic/English and light/dark themes.
- Read-only preview checks at 1440/768/390 found no horizontal overflow or runtime errors. The desk card opens the desk and the workspace-home control returns to the home screen. Evidence: `.local/reception-apps-design-20261021/visual-verification.json` and `implementation-mobile.png`.
- In-app browser verified the real build's accessible application names and descriptions. Its screenshot bridge timed out; visual comparison uses the successful local browser captures above, not an asserted in-app screenshot.
- Both changed Vite modules return HTTP 200 on localhost:5173 with the new launcher and primary-card marker.
- Formatting and scoped diff checks passed. No clinic records, accounts, settings, backend behavior or installer packages were changed by this design update.

## Implementation checklist

- [x] Resolve the annotated approved concept.
- [x] Replace the oversized featured panel and stacked list with one uniform grid.
- [x] Highlight the registration desk and retain accessible card navigation.
- [x] Derive cards from the existing permission-aware navigation catalog.
- [x] Verify responsive wrapping, themes, localization and existing home behavior.
- [x] Compare source and implementation together at the source viewport.

## Follow-up polish

The purely decorative primary icon could use darker ink in dark mode for additional contrast; its visible text label and directional arrow remain clear. This is P3 and does not block the approved light-theme design.

---

# Previous QA retained below

# Vitals settings — selected visual option 2

Date: 2026-10-18

final result: passed

## Visual truth and scope

- Selected source: `C:/Users/amrat/.codex/generated_images/01a14ba8-a46c-7532-bdc1-f0f543e6118a/exec-514cd256-83d6-456a-83af-478f0c84414a.png`, 1487 x 1058 pixels. This is the second displayed result in the referenced vitals ideation set, the two-pane measurement list/editor, independently of prompt-submission order. It is not the later clinical-tabs ideation set.
- Implementation: `.local/vitals-design-option-2-20261018/implementation-desktop.png`, 1487 x 1058 pixels at CSS viewport 1487 x 1058, DPR 1. The page has a 15 px scrollbar and a 1472 px document. Both source and implementation are Arabic, light theme, Weight selected, editing active.
- The scoped form is x=40..1448, y=340..952 in the source and x=35..1437, y=329..934 in the implementation. Current clinic identity, shared header, administration heading, back navigation and footer are retained from the live product.
- `comparison-full.png` places both full views together at equal 1000 px widths. `comparison-form.png` compares the scoped form crops at equal 1200 px widths. Both combined boards were opened and reviewed.

## Findings and comparison history

- P2 resolved: the first implementation had smaller fields, row labels and save/cancel controls than the selected target, and left-aligned Latin values in the Arabic editor. Evidence: `implementation-first.png`, `comparison-full-first.png`, `comparison-form-first.png`.
- The revision uses 52 px inputs, 20 px pane headings, 14 px field labels, 82 px list rows, and 44 px actions with clear primary/secondary sizing. Arabic editor values align right while key/English/unit inputs retain LTR character direction.
- Post-fix evidence: `implementation-desktop.png`, `comparison-full.png`, `comparison-form.png`. The divider falls at x=994, close to the source x=998; the form is 603 px tall instead of the original long stacked configuration rows.
- No actionable P0/P1/P2 findings remain in the approved form scope.

## Required fidelity surfaces

- Fonts/typography: existing Noto Sans Arabic/Inter stack, navy headings, restrained body weights. The source raster has slightly larger generated body text; implementation retains readable 14-16 px system text. Remaining small raster typography differences are P3.
- Spacing/layout: right list and left selected editor share one white surface with a single divider. Names occupy one row, key/unit the next, followed by the required toggle and help. Footer actions span the surface. Shared surrounding page spacing was retained rather than redrawn from generated chrome.
- Colors/tokens: white/light gray, existing teal selected state and actions, thin system borders and subdued danger delete action. Native dark tokens work in `implementation-english-dark.png`; no gradient or new palette was introduced.
- Assets/icons: the form contains standard trash/plus/save/edit controls using the existing Lucide family. The clinic-uploaded logo and product assets remain in their existing shared components; no new raster assets or drawn substitutes were needed.
- Copy/content: all four source field configurations are retained, Arabic/English names and key/unit remain editable, required state stays explicit, and each item has deletion plus a selected-item deletion action. Add measurement, Save, Cancel and Edit use localized labels.

## Interactions and checks

- Existing saved fields and add/delete controls are disabled until Edit; list selection remains available for reading.
- Saving modified two different measurements, added Pulse and deleted Temperature in one optimistic-version PUT to the existing settings endpoint. Unchanged Chief complaint data was retained. New fields contain no UI-only IDs.
- Reload retained saved values. Cancel restored changed values and an added/deleted row without another write.
- A synthetic failed save retained the active input and editing mode; a retry saved using the same correct version and locked the form. Writes in `fixture-writes.json` have versions 13, 14, 14 and accepted states true, false, true.
- Saving while an incomplete row was hidden selected that row and displayed a localized validation error without sending a write.
- English labels, LTR/RTL directions and keyboard Tab were checked. `browser-checks.json` contains 11 successful browser checks.
- Narrow layouts: 390 px mobile stacks list/editor with document width 375 px, and 768 px tablet has no page-level horizontal overflow. Evidence: `implementation-mobile-top.png`, `implementation-mobile-editor.png`, `implementation-tablet.png`. Responsive checks use modified synthetic content, not the source's exact configuration values.
- Full-page capture of the long mobile page timed out in the browser bridge; viewport captures of the list and editor were used instead and were opened. No full-page mobile screenshot is claimed.
- Existing authenticated Chrome was used for the actual page and a temporary local fixture tab. Real clinic settings were not saved during testing. The fixture tab was closed, viewport restored to 1864 px, and the actual settings page was left locked. Actual-page console error inspection returned an empty list.
- Production TypeScript/Vite build, formatting and scoped diff checks passed. The saved automated settings regression was adapted to select Height in the new editor; it was not run through the Playwright CLI in this design pass.

## Implementation checklist

- [x] Resolve exact option 2 and preserve the existing settings contract.
- [x] Replace repeated edit rows with a selectable list and selected editor.
- [x] Retain edit-first, addition, deletion, required flags, save/cancel and version handling.
- [x] Verify failure retention, cancel restoration, persisted payloads and responsive layout.
- [x] Compare source/implementation together, fix P2 differences, capture again.
- [x] Restore browser viewport and leave the actual application open.

## Follow-up polish

Only minor generated-raster typography differences remain. Package/installer and clinic-host acceptance are outside this source/local-development update.


---

# Previous QA retained below

# Unified clinical tabs — selected visual option 1

Date: 2026-10-18

final result: passed

## Visual truth and scope

- Selected source: `C:/Users/amrat/.codex/generated_images/01a14ba8-a46c-7532-bdc1-f0f543e6118a/exec-beef5f77-d862-469b-bd43-89de00aceab4.png`, 2109 × 746 raster pixels; intended wide desktop component at 1782 × 630 CSS pixels.
- The approved change is the nine-section clinical navigation and its connected active content surface. Existing patient summary, room card, export fields, clinical actions, permissions and persistence remain in place.
- State: Arabic, light theme, medical records selected; same patient/measurements as the supplied reference. No clinical command was submitted during browser checks.
- Implementation: `implementation-viewport.png`, captured in the existing local Chrome session at CSS viewport 1782 × 1100, DPR 1. Browser capture is 1767 × 1091 pixels, excluding the scrollbar/native capture edge.
- The implementation clinical-context crop is `implementation-desktop.png`, 1695 × 586 pixels. The navigation/content crop is `implementation-tabs.png`, 1693 × 278 pixels. Crops follow the recorded DOM geometry in `desktop-geometry.json`.
- Full comparison: `comparison-full.png` places the selected source and current implementation in the same image, each normalized to 1500 px width without changing its aspect ratio. Focused comparison: `comparison-tabs.png` places the two tab rails together at 1693 px width; source crop is x=21..2088, y=366..450. Both boards were opened and inspected.

## Findings and comparison history

- P2 resolved: in the first mobile interaction check the last selected section could remain outside the visible horizontal rail. The selected-button effect now reveals it with nearest scrolling. Post-fix evidence is `implementation-mobile-last-tab.png` and `browser-checks.json`: 390 px viewport, document width 375 px, rail width 341 px, scrollable content 1105 px, exactly one active button, and the final button wholly inside the rail.
- The previous three navigation cards and numbered group headings are absent. All nine existing labels and their order are retained in one rail. Each button has a decorative Lucide icon; the active button has the pale teal surface and teal underline of the selected reference.
- The empty-records timeline separator was removed only for the empty state, matching the clean content surface in the reference.
- Browser inspection found an existing duplicate React key between vaccination documentation and administration children. Their keys now have distinct prefixes. Revisiting vaccination produced no new console errors; the old log entry remains in browser history.
- No actionable P0/P1/P2 visual findings remain within the approved navigation scope.

## Required fidelity surfaces

- **Fonts and typography:** existing Inter/Noto Sans Arabic stack retained. Tab labels are 14 px desktop and 13 px narrow-screen, with a stronger active weight. Long labels remain on one line and scroll on narrow screens. The implementation is slightly more compact than the generated raster's approximate typography; this is minor P3 density polish, with all desktop labels readable.
- **Spacing and rhythm:** continuous white surface, one 57 px rail including its baseline, no separate group-card gaps, 12 px outer radius, and aligned icons/text. Content spacing remains compatible with existing clinical forms.
- **Colors and tokens:** existing white/gray, navy and teal tokens retained; no additional accent palette or background gradient introduced.
- **Image and icon fidelity:** the reference contains ordinary interface icons rather than photographic assets. Existing Lucide vector components supply the corresponding file, history, growth, documentation, prescription, vaccination, follow-up, test and review symbols. No generated raster is embedded as interface code.
- **Copy and content:** all nine Arabic section names, current patient context, and empty-state copy are retained. The existing full export form and persistent visit actions are intentionally retained; the image's simplified export caption is outside this navigation-only change.

## Interactions and checks

- All nine section buttons were clicked and verified selected individually, with the active content region visible.
- Keyboard Tab and Enter activate the next section.
- Mobile first/last section selection was checked, including visibility within the scroll rail and lack of page-level horizontal overflow.
- Existing permission-based section lists and guardian navigation remain in source; no backend contract or permission changes were made.
- Production TypeScript/Vite build, formatting and diff checks passed. The current Go preview build includes the frontend.
- Browser verification used the existing Chrome session. This is local visual/interaction verification, not installer or clinic-host acceptance; no claim of a new cross-browser test run is made.

## Implementation checklist

- [x] Flatten the three section groups into one rail.
- [x] Retain section order, labels, permissions and existing form behavior.
- [x] Apply icons, active background, underline and keyboard focus styling.
- [x] Keep the active mobile section visible.
- [x] Compare full context and focused tab-region evidence.
- [x] Restore the user's browser viewport and leave the clinical page open.

## Follow-up polish

No blocking polish remains. Raster-exact typography outside the scoped tab band was intentionally not imposed on existing clinical content.


---

# Previous QA retained below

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

---
# Medical history unified design - 2026-10-18

Selected target: displayed option 1, `.local/medical-history-designs-20261018/design-1-unified.png`.
Comparison evidence: `design-comparison.png`, synthetic saved Arabic history at a 1487 x 1100 viewport, DPR 1. Full component images normalized to 1000px wide without changing aspect ratio.

Initial findings:
- P2: a generic clinical row rule overrode the medical-history grid, placing chronic-condition notes beneath another column instead of their heading. Increase the specific entry-table selector and recapture.
- P2: the generic doctor card title reduced the selected 26px heading to 17px. Fixed the scoped title selector; post-fix browser computed size is 26px.
- P2: hidden disabled row actions occupied empty vertical space on mobile. Remove disabled row-action boxes from layout and recapture.

The current live Chrome tab has user edits in progress. No patient record is saved, signed or reset by the design task. Synthetic route-fixture captures are used to compare the saved state without changing clinic data.

Post-fix comparison:
- `design-comparison.png` regenerated from final production-build fixture captures. All four chronic-condition values now align with their headers on desktop; disabled Remove actions no longer reserve a row on mobile. The saved values wrap instead of clipping in disabled inputs.
- `medical-history-390.png`, `medical-history-768.png`, and `medical-history-1487.png` show complete reachable controls with no horizontal document overflow. On narrow screens the two assessments and four narratives stack; active navigation scrolls into view.

Required fidelity surfaces:
- Typography: existing Noto Sans Arabic and Inter, navy hierarchy, 26px main heading, 17px section headings, readable 14px body values, and Arabic text preserved. No truncated saved clinical text. Existing product type tokens are retained rather than copying bitmap antialiasing.
- Layout: a single white form, allergy right/chronic left, subtle vertical and horizontal separators, four narrative fields in a 2x2 grid, reason right and Edit/Save left. The prior duplicate signed summary is removed for editors. The existing connected navigation shell and its content inset are retained; this is an intentional product constraint compared with the separated mock frame.
- Colors: white/light-gray surfaces, system navy/border/teal tokens, red allergy attention. No gradient, illustration or photographic asset is required. Lucide icons use the existing product set; minor glyph differences from generated art are acceptable P3s.
- Copy: exact requested `التاريخ الطبى`, directly after `الشكوى والقياسات` and before `السجلات الطبية`. The specified no-signed-review warning is absent. Review/finalization is absent from this tab and remains reachable in its dedicated tab. All six medical-history groups are retained.
- States: saved fields and row buttons are disabled until Edit, with the existing reason requirement and versioned API contract retained. New history remains directly editable. Read-only accounts retain history without edit controls. ISO onset dates remain unambiguous instead of reproducing the generated image's date typography.

Evidence limits: comparisons use isolated synthetic profile values matching the selected mock. Live Chrome was also inspected, but the user is editing there, so no clinic data was saved or signed and no in-progress form was reset. Frontend evidence does not imply installer or clinic-host acceptance.

Implementation checklist: selected image resolved; shared model/permissions retained; requested labels/order/removals implemented; responsive captures compared together; P2 findings corrected and recaptured; production frontend build and formatting passed. Final focused functional test run is recorded in the root report when complete.

final result: passed

Final functional verification: 57 focused tests passed cleanly across Chromium, Firefox and WebKit (2.7m). Coverage includes Arabic/English tab order and history save, Edit-first saved forms and revision changes, read-only and write-only permissions, saved allergy/chronic summary refresh, signed/draft retention, and responsive 390/768/1440/1487 layouts. TypeScript/Vite build, Prettier, and scoped git diff checks passed. The existing Vite large-chunk advisory remains.

An earlier expanded run stopped on a stale patient-name assertion in staff-workflow.spec.ts: the identity ribbon had already been removed by an earlier user request. The test now checks the explicit clinical-read denial and still verifies the saved command's patientId/visitId and absence of unauthorized reads. No production permission behavior was changed to satisfy it. The final 57-case run above passed.

The real clinic.spec.ts end-to-end scenario was updated for the renamed tab and the replacement of the duplicated signed summary, but was not executed against retained clinic data. No installer packaging, installation, data reset, deployment, or version change is part of this task.

---
# Examination and diagnosis tabs - 2026-10-18

Current user direction supersedes the earlier history title and reason-input presentation above. The history tab is now exactly `التاريخ المرضى`, with no visible amendment-reason field. The existing audit-required commands receive a system action description. The complaint strip has no combined heading; its two labels each have a Lucide icon. Review and finalization render only in the final tab.

The doctor tab order is complaint/measurements, history, `الفحص الطبى`, `التشخيص`, then the existing records/care tabs. Following the user's clarification, examination definitions are fixed in the new administration application `بنود الفحص الطبى`; the physician enters answers rather than adding/removing definitions during the visit. The settings editor supports ordered bilingual fields, optional unit/help, required/enabled flags and stable bilingual choice options. Its 13 input types are short/long text, number, single/multiple select, radio, checkbox, date, time, datetime, email, telephone and URL. The server snapshots definitions and validates typed answers; revisions retain the original saved schema. Legacy free-form records retain their historical renderer/editor. Diagnosis requires provisional/final type, an enabled settings-managed diagnosis and the doctor's detailed description. Existing saved forms require Edit; new forms accept entry immediately. Saved diagnosis labels are immutable snapshots and remain usable for revisions after catalog retirement.

Current visual evidence is in `.local/configured-examination-20261018/`: `configured-examination-390.png`, `configured-examination-1440.png` and `examination-settings-390.png` / `768.png` / `1440.png`. Earlier diagnosis and legacy-row captures remain in `.local/encounter-tabs-20261018/`. The synthetic saved-form captures show reachable fields/actions with no document overflow at the tested widths. Visual review found oversized radio inputs and a generic fieldset grid affecting the settings editor; both scoped CSS issues were corrected and recaptured. Live development was inspected without saving or signing any patient data. Its diagnosis and examination catalogs are currently empty; the forms direct the user to system settings rather than supplying invented medical definitions.

The production frontend build and focused Go packages (`internal/config`, `internal/auth`, `internal/clinic`, `internal/core`, `internal/app`) passed. The development backend was refreshed only after verifying the exact prior process and retaining the original data paths. Row hashes for patients, appointments, visits, users, registry history, settings and records matched before/after; current embedded frontend asset hashes match the build. Current evidence: `active-runtime.json`, `served-assets.json`, `development-data-before.json` and `development-data-after.json` in `.local/configured-examination-20261018/`.

The first expanded browser runs found a test reload race and WebKit's emulated timer executing polling during document unload. The test now waits for the saved Edit state, and fixes only Date rather than replacing timers, since these scenarios do not advance timers. Six repeated Arabic/English WebKit save/reload cases passed after that harness correction; production network/security behavior was unchanged.

Final functional verification: 96 focused tests passed cleanly across Chromium, Firefox and WebKit (5.7m). Coverage includes all 13 configured examination input types, typed values including zero/booleans/multiple selections, disabled fields omitted, patient/visit draft isolation, save/reload/revision persistence, settings required flags/options/order and preservation of the diagnosis catalog, exact tab order/removals, history and intake saves, saved allergy/chronic summaries, read-only/write-only permissions, conflicts, finalization guards and responsive layouts. The final test-only formatting pass changed no behavior. This is local development and synthetic-browser evidence; installer/physical clinic-host acceptance was not performed.

---
# Medication doses and preprinted prescription paper - 2026-10-18

The intake tab no longer repeats its heading/description or the source/amendment-history disclosure. Medical history no longer repeats its heading/subtitle or either assessment selector. Its first allergy and chronic-condition rows are visible without Add; blank rows remain unknown rather than asserting a diagnosis or absence. Incomplete rows cannot save, and each generic Add button appears only after an item in that section has been saved. Existing profiles retain Edit-first.

Medication settings now manage explicit bilingual enabled dose presets; the prescription composer shows every enabled configured medicine directly in one box, with only that medicine's doses in the adjacent box. Following the latest user correction, there is no search field, assistant-task control or extra review checkbox. Selecting a dose appends it to the prescription preview; drafts remain scoped to the original patient and visit. The server snapshots the selected catalog values and retains old snapshots on revision, including retired presets. Internal selection IDs are excluded from patient-facing record tables.

Print settings accept a private PNG/JPEG reference image, paper geometry and medicine/instruction fields in a new preprinted preset. The current shaping engine generates the layered SVG preview and signed-record PDF artifact. The scanned image is displayed only underneath the preview; it is never embedded in the PDF, as requested for ready-printed paper. Readers use published canonical geometry, overflow/missing content fails visibly, and existing physical-test/publication gates remain. Save and explicit sign precede printing. Changing selected content or template invalidates old preview/output state. No physical test was attested and no clinic prescription was saved or signed by the agent.

Current local evidence is in `.local/prescription-workflow-20261018/`: the real UI capture `prescription-live.png` shows the four configured medicines directly and both requested controls absent. Synthetic Arabic desktop/mobile captures (390/768/1440) show adjacent medicine/dose lists and the layered paper preview without document overflow. Backend packages `internal/config`, `internal/auth`, `internal/clinic`, `internal/documents`, `internal/app`, `internal/store` passed outside the restricted test environment; focused medication/snapshot/private-paper/overflow tests passed again after the final backend edits. The OpenAPI registered-route contract, frontend production build, formatting and scoped whitespace checks passed.

Browser evidence: the expanded Chromium run passed 58 cases and found four stale assertions for the deliberately removed selectors/disclosure; those assertions were updated. The focused follow-up passed 16 Chromium and 16 WebKit cases. Firefox was blocked at process launch by the sandbox (no product assertions executed); the same 16 cases passed when rerun in the normal process environment. These are 48 successful focused cases across the three engines, not a single clean 48-case command. Final output-reset assertions are verified separately in `browser-print-reset/`.

The development listener was refreshed only after verifying its executable, development flags and retained data path. Before/after row hashes cover patients, appointments, visits, users, registry history, settings and records. The last snapshot also retains the user's settings changes made during the turn. Current executable metadata and served JS/CSS hashes are recorded in `active-runtime.json` and `served-assets.json`; SQLite integrity is `ok`. Version remains 1.0.0. No installer build or physical printer/clinic-host acceptance is claimed.

---
# Flexible room admission and doctor visit controls - 2026-10-18

Queue order is advisory for room admission: preparation shows a nonblocking out-of-turn warning and the command returns it again. Distinct visits can occupy the room concurrently. A per-visit unique active-session index replaces the global single-room index; migration tests preserve existing session rows and historical exits. Intake, day, original identity, version, idempotency and current authority checks remain. Reception and dashboard expose every current occupant, independent of pagination, with the older first-room field retained. The marked post-consultation badge is absent from reception rows.

Doctor tabs now use `خطة العلاج` instead of Records/Clinical documentation, with a visit-scoped saved and editable physician-entered plan. Historical records remain in patient files and guardian readers. The Review/finalize tab and internal prescription title are removed. Complaint and measurements use separate neutral bordered cards, matching allergy/chronic summaries.

Each room patient has an accessible Finish consultation icon beside the selection control. The user explicitly chose signing saved visit drafts and exiting to Consulted. Confirmation targets that exact card, checks its local work including shared patient-history edits, and requires review after a live visit-version change. The server validates every draft before atomically signing and closing only the selected room session. Stale/invalid/unauthorized requests roll back; reentered finalized visits can be finished again. Tests verify another occupant and its drafts remain unchanged. No nested button controls are introduced.

Verification: operations, clinic, store and app Go packages passed in a complete run; strengthened focused rollback and multiroom dashboard cases passed afterward. The full Chromium suite for clinical overview, prescription workflow and reception row actions passed 79 cases. A selected Firefox/WebKit run passed 24 cases. Screenshot inspection found that the new wrapper needed the former button's mobile flex-basis; a new geometry assertion failed against the old build, then passed after correction. The final production build and 24 final Chromium/Firefox/WebKit cases passed, covering 390/768/1440 layouts, exact tab removals, plan save/reload, nonselected patient drafts, stale confirmation and failure retention. Formatting and scoped whitespace checks passed. Current captures include `.local/flexible-room-20261018/doctor-live.png` and `web/test-results-flexible-final/`.

Development was refreshed with two guarded backups and before/after hashes for patients, appointments, visits, users, registry_history, settings, records and room_sessions. All rows were preserved, the legacy index is removed, the per-visit index exists, SQLite integrity is ok, and served JS/CSS equal current dist. Runtime metadata and hashes are in `.local/flexible-room-20261018/active-runtime.json` and `served-assets.json`. Live UI inspection opened and cancelled the finish confirmation without signing or saving patient data. Version remains 1.0.0; no installer or physical clinic acceptance is claimed.

---
# Doctor intake field cleanup - 2026-10-18

Following the marked screenshot, the doctor's Complaint and measurements tab no longer displays measurement-time inputs or Correction reason. Read-only intake also omits the time labels. Unchanged measurements preserve their original values, units, posture and exact timestamps; changed measurements receive the current time automatically. Clinical corrections retain the existing backend audit requirement with the explicit system action description `تحديث الشكوى والقياسات بواسطة الطبيب`. Other intake modes retain their existing presentation and workflow.

The updated regression first failed against the previous build because eight removed inputs were still present. Production build and formatting passed, then 24 focused Chromium/Firefox/WebKit cases passed covering Arabic/English save/reload, automatic correction metadata, unchanged vital signs, physician draft isolation, version conflicts, finalization guards, read-only permissions and 390/768/1440 layouts. Development refresh verified the previous executable and data path, backed up the database, retained hashes for all eight tracked tables including room_sessions, matched the served JS/CSS with dist and returned SQLite integrity ok. Evidence is in `.local/clinical-intake-cleanup-20261018/` and `web/test-results-intake-cleanup/`. Version remains 1.0.0; no retained patient record was edited for verification.

---
# Clinic-configured complete medical history - 2026-10-18

The user confirmed that clinic settings should control the complete Medical history tab, including allergy and chronic-condition sections. Administration now includes `بنود التاريخ المرضى`, reusing the established bilingual field builder, Edit-first behavior and versioned settings command. It controls labels/order, enabled/required flags, help and all 13 generic input types/options, plus the two structured safety sections. Existing definitions are the default until settings are saved; an explicit empty list disables new entry fields. Other clinical catalogs remain intact.

The doctor form follows current enabled definitions in order. Structured allergy/chronic data retain their canonical keys and upper patient summaries. Required sections support an explicit physician negative assessment; blank rows remain unknown. Saved drafts reload with their typed answers. Historical readers use saved labels/types/options. Disabled/changed generic answers are archived under their original definitions; original signed record bodies remain immutable. Settings conflicts retain entered data and expose review of current fields; incompatible unsaved entries remain visible for review. Explicitly clearing optional legacy text no longer restores it from compatibility keys.

Verification: config/auth/clinic/app Go packages passed in a complete final run. A separate focused run passed the added clear-text regression after its expected initial failure. The broad Chromium run passed 69 clinical overview, examination-settings and prescription cases. The new settings/history cross-browser run passed 27 cases on Chromium/Firefox/WebKit, including Arabic/English save/reload, section enable/required controls, catalog preservation, zero/false/multiple selections, conflict review and responsive settings at 390/768/1440. After a final empty-array display cleanup, the production build, formatting and nine focused Chromium history/permission/responsive cases passed again. These are separate runs, with overlapping coverage.

Visual inspection covered desktop/mobile synthetic settings, the default doctor history layout, and the real development settings page. Current captures include `.local/configurable-history-20261018/medical-history-settings-live.png`, `web/test-results-history-final/` and `web/test-results-history-reviewed/`. Live inspection opened and cancelled Edit without changing settings or patient data. The development refresh uses guarded process ownership/data paths, SQLite backups and before/after row hashes for all eight tracked tables. Served JS/CSS match the final build and SQLite integrity is ok. Runtime and preservation evidence are in `.local/configurable-history-20261018/`. No installer, physical clinic-host acceptance, data reset or version change is claimed.

Independent source review found and resolved two additional paths: incompatible unsaved values from configuration review now persist separately as validated physician-entered `retainedHistoryEntries`, including numeric zero and unfinished retired controls, and resumed drafts retain their authorized signature action. Empty/blank prior selections are omitted. All row/assessment/button changes mark the form dirty and block signing or room completion until saved. Canonical current requirements remain strict. Reviewer re-review reported no remaining actionable findings.

Final verification after those fixes: all four Go packages passed again, published API contracts passed, the production frontend build passed, and 54 focused settings/history cases passed in one clean Chromium/Firefox/WebKit run (3.2m). These include numeric/empty-selection retention through save/reload, signature permission checks, button-driven deletion blocking both signature and room finish, legacy clearing, Arabic/English forms, and responsive captures. Final formatting passed after a test-only whitespace correction. The reviewed development binary was refreshed with another guarded backup/hash comparison and serves the exact final JS/CSS; all tracked rows remain intact and SQLite integrity is ok. Current browser evidence is `web/test-results-history-approved/`.

---
# Doctor tab presentation cleanup - 2026-10-18

The doctor tabs omit repeated card headings for examination, diagnosis, treatment plan, historical vaccination/recommendation and follow-up. Shared examination/plan editors retain their headings when opened for a record amendment outside the tab. The prescription tab is `الروشتة`; the tests tab is `الفحوصات المطلوبة` / `Requested tests`. Following the user's clarification, the final three tabs are requested tests, vaccination and follow-up. Internal tab IDs, patient/visit draft keys, commands and permissions are unchanged.

Medicine and dose selection labels use the current UI language, falling back to the other available name for incomplete translations. Medicine buttons no longer repeat the second-language name; selected medicines use the same label logic. Canonical medicine/dose snapshots and the existing preprinted-paper output remain intact.

The updated acceptance cases first failed against the prior labels/order and duplicate bilingual medicine names. Production build passed; 12 Arabic/English navigation and prescription cases passed across Chromium/Firefox/WebKit. A separate 12-case Chromium run passed examination/diagnosis/plan save, conflict and readonly behavior plus 390/768/1440 layouts. Final formatting and scoped whitespace checks passed. Live read-only inspection confirmed the new rail and single-language lists without saving or signing a patient record. Capture: `.local/doctor-tab-presentation-20261018/doctor-tabs-prescription-live.png`; synthetic captures: `web/test-results-tab-presentation-regression/`.

Development was refreshed after a SQLite backup and exact prior process/data-path verification. All eight tracked tables retained their hashes, served JS/CSS match the current build, and SQLite integrity is ok. Current runtime/preservation evidence is in `.local/doctor-tab-presentation-20261018/`. Version remains 1.0.0; no installer or physical clinic-host acceptance was performed.

---
# Compact patient summary height - 2026-10-18

The six upper patient-summary cards use content-driven heights with smaller vertical padding and gaps. Removed the old minimum height and the history grid's forced expansion; empty test/vaccination states no longer reserve a large blank area. Labels, values, history actions and existing content wrapping remain. Mobile history/result actions retain their existing touch-target heights.

Production build and formatting passed. Fourteen existing Chromium/WebKit cases passed, covering Arabic/English history actions, patient-bound chronic summaries and long content at 390/768/1440 widths. Desktop/mobile captures were inspected, and the read-only development view confirmed the compact layout without editing or signing clinical data. Live capture: `.local/compact-patient-summary-20261018/compact-summary-live.png`; synthetic captures: `web/test-results-compact-summary/`.

Development refresh verified the previous executable/data path and created a fresh SQLite backup. All eight tracked tables retained their hashes, served JS/CSS match the current build, and SQLite integrity is ok. Evidence is in `.local/compact-patient-summary-20261018/`. No installer or version change was made.


# Test results dialog — approved design applied, 2026-10-19

## Visual truth and scope

- Approved source: `.local/results-design-20261019/doctor-concept.png` (1120 x 1121), `external-concept.png` (1120 x 1360), and `phone-concept.png` (430 x 1303). The user explicitly approved the earlier design through an annotation. The later removal of the old introductory heading and paragraph remains in effect.
- Production scope: the reception results modal uses the compact presentation of `VisitResults`. Other callers retain both visible groups and expanded external cards. Original patient/order/visit associations, API payloads, permissions, correction/review stages, file recovery and idempotency remain in the existing components.
- Rendered evidence: `.local/results-redesign-apply-20261019/verified/reception-results-history--114f4-t-desktop-and-phone-dialogs-chromium/results-history-ar-1120.png`, `results-external-ar-1120.png`, `results-history-ar-430.png`, `results-external-ar-430.png`, and matching 390 px captures. Firefox and WebKit captures are in the sibling project directories.
- CSS viewports: 1120 x 1400 desktop, 430 x 1600 and 390 x 1600 phone; DPR 1. The reference was a flowing document, while production retains the existing scrollable modal. Comparisons crop to the modal at native density and normalize the mobile modal width from 398 px to 410 px. No device chrome was compared.
- State: Arabic/light; doctor tab, first test expanded, two collapsed rows; external tab with new-result form open. Synthetic patient identity, unlinked-order metadata, blank test date, and collapsed external report differ from mock content deliberately: production retains the actual record context and form defaults.

## Comparison history and findings

- First-pass P2: external form fields occupied only half the available card width. Fixed the parent form track and fieldset span while retaining the two-column inner field layout. Revised screenshots show full-width rows.
- First-pass P2: mobile tabs and date metadata wrapped awkwardly, including a split year. Fixed scoped typography, non-wrapping date metadata and isolated LTR date rendering. The current 430 px and 390 px captures have readable tabs and dates without horizontal overflow.
- First-pass P2: native file-picker copy was English in the Arabic UI. Added a localized, keyboard-accessible label over the actual native file input, plus the selected filename. File handling, validation, disabled state and retry logic are unchanged.
- First evidence: `comparison-doctor-first.png`, `comparison-external-first.png`, `comparison-phone-first.png`. Revised combined comparisons opened and reviewed: `comparison-doctor-final.png`, `comparison-external-final.png`, `comparison-phone-final.png`; focused typography/input review: `comparison-phone-detail-final.png`.
- No actionable P0/P1/P2 differences remain. Accepted product constraints: existing attachment disclosure remains available, cancellation of the external form is in its heading, established input labels and required indicators remain, and the external report body opens on request. These preserve existing functionality without crowding the initial list.

## Required fidelity surfaces

- Typography: existing Noto Sans Arabic/Inter, 23 px modal title (21 px phone), 16 px test names, restrained metadata, readable body inputs and Arabic tab labels. Dates use Cairo time and an isolated day/month/year string.
- Spacing/layout: 1020 px maximum modal, quiet white cards on the existing light background, first test expanded, two entry columns on desktop and a single column on phones, form fields span the card correctly. The extra existing attachment disclosure explains the small height difference from the reference.
- Colors/tokens: existing surface/background/border/teal tokens; no new saturated palette, broad color bands or gradients.
- Assets: existing Lucide flask, document, upload, calendar, chevron and shield icons; no raster assets or illustrations in this UI. No placeholder art.
- Copy/content: approved tab structure and card organization; original removed introductory texts remain absent. Preserve operational field labels and actual patient/visit metadata.

## Interaction and verification evidence

- Red: the new draft-preservation test failed because the doctor tab did not exist.
- Green: 18 focused tests passed in one run across Chromium, Firefox and WebKit. They cover text/file preservation across collapse and tab switching, keyboard tab navigation, earlier-visit capture, original result identity, upload retries, external creation, read-only permissions, scoped recovery and Arabic desktop/phone fit.
- Shared regression: external-upload lost-response check passed. Two older tests initially failed because they omitted the existing Edit step or the existing application-access provider. The correction form was verified byte-equivalent to the pre-task function. Updated only those test interactions/fixtures; both checks then passed. Reports and traces remain in `shared-regression` and `shared-regression-rechecked`.
- Actual Chrome: inspected the already-open reception dialog, switched tabs, opened and cancelled the blank external form, and returned to the original doctor tab without saving. Console error inspection returned an empty list.
- TypeScript/Vite build, Go embedded-server build, formatting and scoped diff checks passed. Existing bundle-size advisory remains.
- Development refresh uses a guarded matching PID/executable/data path, consistent SQLite backup, retained accounts/roles and 23 clinical tables, plus served-asset hashes. Runtime receipt is recorded alongside this report after refresh.

## Implementation checklist

- [x] Apply the exact approved results-dialog concept and preserve the subsequent copy removal.
- [x] Preserve original operations, authority and draft/file state.
- [x] Compare desktop, external-form and phone evidence; repair P2 findings.
- [x] Pass focused behavior, shared-component and responsive checks.

final result: passed

---

# Reception home - selected combined design, 2026-10-19

## Visual truth and scope

The user selected reception-home option 2 with the waiting list and current examination-room section from option 1. The combined concept was generated and shown before implementation. It is saved at `.local/reception-home-selected-20261019/selected-concept.png`; original source: `C:/Users/amrat/.codex/generated_images/01a15439-a5dc-7071-b02e-812b488386ae/exec-10d1be84-3987-46a4-b9f6-8bdc9259b2f8.png`.

Implementation: `web/src/reception-home.tsx` and its scoped CSS, the existing permitted-application list with a primary-item exclusion, and the clinic configuration passed from the existing reception route. The home uses existing day-summary reads and navigation. Other working-tree changes are preserved.

## Rendered evidence and normalization

- Desktop screenshot: `.local/reception-home-selected-20261019/reception-home-desktop.png`.
- Phone screenshot: `.local/reception-home-selected-20261019/reception-home-phone.png`.
- Browser captures come from the production build with isolated synthetic API fixtures. The 1487 x 1058 CSS desktop viewport matches the 1487 x 1058 source, DPR 1. The full-page implementation is 1487 x 1073 pixels because the existing footer adds 15 pixels. No image-density scaling is used in the saved comparisons.
- Phone viewport: 390 x 900 CSS pixels, DPR 1; full page 390 x 1884. The source has no phone variant, so phone evidence validates responsive composition and readable content rather than a pixel-identical mobile reference.
- State: Arabic, light theme, staff reception home, three waiting patients, one occupied room, counts 8 / 6 / 1 / 2, operating day 19 October 2026. Names and waiting durations match the concept. Actual configured visit types replace the mock's clinical complaint examples; the summary contract does not expose clinical complaints.
- Full-view comparisons opened together: `comparison-first.png` and `comparison-final.png`.
- Focused side-by-side comparisons opened: `comparison-launch-final.png`, `comparison-panels-final.png`, `comparison-phone-final.png`. Full-resolution source and implementation regions are placed together before inspection; saved boards preserve their native density.

## Comparison history and findings

1. P2: Phone waiting durations were partly clipped by the 370-pixel local table minimum. Removed that minimum, reduced phone cell padding and queue/visit-column widths, and used body-size table text. The revised phone capture shows all three durations and complete names with natural wrapping. A populated-state assertion now checks the table container as well as the document for overflow.
2. P2: The occupied-room row lacked the quiet highlighted surface of the selected concept. Added the existing teal-soft surface, border, radius and padding to each room row. Multiple occupied rooms remain independent, with spacing between them.
3. Revised full-view and focused comparisons show no remaining actionable P0/P1/P2 findings. Static independent re-review found no issues after the fixes.

## Required fidelity surfaces

- Fonts and typography: retain the product's Noto Sans Arabic and Inter, existing page/section/body tokens, strong headings and muted secondary labels. The concept's generated lettering is interpreted through the established product scale; no new font or raster text is introduced. Table text was increased to body size after inspection. Arabic names wrap rather than truncate; phone durations are complete.
- Spacing and layout: featured desk on the right, three application links on the left, four metrics below, wider waiting table on the right and occupied-room panel on the left. The wider waiting-table ratio follows option 1. At narrow widths the sections stack and metrics use two columns. Existing shared header/footer and clinic identity explain differences outside the home content.
- Colors and tokens: white surfaces, light-gray page, restrained teal actions/icons and the occupied-room surface. Existing dark tokens remain supported. No gradients or new saturated palette; urgency alone uses the existing danger token.
- Image quality and icons: existing Lucide calendar, patient, contact, merge, door and arrow icons remain vector-sharp and consistent with the current product. No raster artwork is needed. The existing clinic identity remains in the shared header; PraxisRX branding remains in the shared footer.
- Copy and content: heading `مساحة الاستقبال`, existing exact application name `مكتب حجز وتسجيل`, permitted patient applications, waiting durations and current-room state. The table accurately says `نوع الزيارة` instead of implying clinical complaint access. Descriptions were made specific to each existing app. The occupied room never simultaneously says available.

## Interaction and verification evidence

- Production TypeScript/Vite build passed after the visual fixes; existing bundle-size advisory remains.
- Final clean run: 81 / 81 reception-home cases passed across Chromium, Firefox and WebKit, no skipped, unexpected or flaky cases. Report: `.local/reception-home-selected-20261019/verified.json`.
- Coverage includes Arabic/English, light/dark, widths 320/390/768/1920, populated desktop/phone captures, navigation, server counts, permission-limited roles, intake-only authority, failure/retry, midnight refresh and coalesced focus events.
- A focused regression uses a client clock in 2030 and server time in 2026, then advances a minute; durations follow the server plus monotonic elapsed time. Both occupied rooms remain visible and notes are not misrepresented as a complaint.
- Populated visual cases report no page errors or mutations. IAB read-only inspection opened the featured desk, verified its route, returned to home and inspected console errors: empty. The synthetic preview is `http://127.0.0.1:50463/staff/dashboard`; it serves the production build and rejects non-GET API operations. No clinic backend is used by this preview.
- IAB screenshot capture was unavailable, so screenshots are the successful browser-rendered Playwright captures of the same production assets, not a claimed IAB capture. Temporary IAB viewport override was reset, and the final preview tab is retained as a deliverable.
- Final formatting and scoped Git whitespace checks passed. No installer rebuild, version change, production data write or clinic-device acceptance is claimed.

## Implementation checklist

- [x] Apply option 2 with option 1 waiting/current-room layout.
- [x] Preserve permissions, existing navigation and live summary refresh.
- [x] Compare source and rendered desktop, focused regions and phone evidence.
- [x] Repair phone clipping and occupied-room surface; re-capture and compare.
- [x] Pass build, final 81-case run, formatting and independent review.

final result: passed


---

# Patients directory - selected option 1, 2026-10-20

## Visual truth and scope

The response annotation identifies the earlier PATIENTS DIRECTORY ideation set, not the separate patient-file application or reception home. The user chose option 1: directory on the right, patient profile on the left, basic/previous-visits buttons, a compact identity block, demographic rows and family contacts. Source: `C:/Users/amrat/.codex/generated_images/01a15439-a5dc-7071-b02e-812b488386ae/exec-85d30f56-9eba-4c45-80da-09897f6d9017.png`, copied to `.local/patient-directory-selected-20261020/selected-concept.png`.

Production changes are limited to the Patients presentation in `web/src/operations.tsx` and the reception-specific rules in `web/src/patient-directory.css`. The existing search, patient selection, pagination, registration dialog, edit form, permissions and previous-visit reads remain. Earlier removal of the page title, search-submit button and profile-close button is preserved. Doctor-specific presentation is unchanged.

## Rendered evidence and normalization

- Full-view comparison: `.local/patient-directory-selected-20261020/comparison-full.png`.
- Focused comparisons: `comparison-profile.png` and `comparison-directory.png` in the same directory. These boards place source and implementation together; both were opened and reviewed before this report.
- Desktop implementation: `.local/patient-directory-selected-20261020/directory-desktop.png`, 1487 x 1058 pixels. Source: 1487 x 1058 pixels. CSS viewport: 1487 x 1058, DPR 1; no density rescaling or device frame is used.
- Phone implementation: `.local/patient-directory-selected-20261020/directory-phone.png`, 390 x 1860 pixels from a 390 x 1000 CSS viewport, DPR 1. Additional 320 and 768 px captures, previous-visit and edit-modal captures are under `capture/capture-selected-directory-a9cb1-th-realistic-Arabic-content/`. The reference has no phone variant; those views assess responsive behavior.
- Matched state: Arabic/light, six synthetic patients, first patient selected, basic details active, one family contact, matching names, file numbers, DOB, phones and addresses. The capture freezes the date to 19 October 2026 to match the source age. The interactive preview uses the current date.
- IAB preview: `http://127.0.0.1:62241/staff/patients`, isolated synthetic API responses, production assets and non-GET API operations rejected. It does not connect to clinic data. The IAB screenshot is `iab-preview.png`; its raster includes a surface offset, so the exact comparison uses the correctly framed browser-rendered capture above. IAB DOM measurement independently reports innerWidth/scrollWidth 1487 and no horizontal page overflow.

## Findings and comparison history

The first normalized full-view and focused comparisons found no actionable P0/P1/P2 differences. The design uses the selected 1.5:1 directory/profile layout and content order. Source-generated font rendering and slightly roomier page framing are interpreted through the existing product typography and compact content-driven cards. No blank height is reserved for a short directory.

Intentional retained product details: patient-name icons remain in directory rows, national-ID attention badges remain available, contact addresses appear as secondary text when present, and the shared header/footer retain actual clinic/account information. These preserve useful existing information without changing the selected composition. The contact table preserves both contacts and guardians; it does not reduce the data to one displayed relative.

## Required fidelity surfaces

- Fonts and typography: existing Noto Sans Arabic/Inter, system body/label/action/section sizes, stronger selected names and identity, muted labels, centered demographic values. Arabic long names wrap where needed. Phone/file strings retain bidi isolation. The mock's raster lettering is not substituted for actual text.
- Spacing/layout: quiet outer surface, table right and profile left, aligned search/add controls, highlighted selected row with an inline-edge accent, two equal profile controls, centered identity, eight compact demographic rows, then contacts and edit action. Below 1050 px the cards stack. At phone widths the four-column directory remains an explicitly labelled, keyboard-focusable horizontal scroll region; all profile/contact content fits without page overflow.
- Colors/tokens: existing white/light-gray surfaces, borders, restrained teal actions/selection and muted text. No new gradients or palette; the screenshot's soft depth is represented by the product's existing card treatment.
- Images/icons: no custom raster artwork is required by this reference. Existing Lucide search/patient and navigation icons and supplied clinic/product branding are retained. The identity uses the existing PatientNameIcon, not drawn placeholder art.
- Copy/content: preserved literal requested search placeholder, column order Name / Record ID / Phone / Address, basic/previous-visits controls, national ID and age, family contacts and edit action. No removed title/close/search button has been reintroduced.

## Verification and interaction evidence

- TypeScript/Vite production build passed. Existing large-bundle advisory remains. Formatting and scoped Git whitespace checks passed.
- Existing functional suite: 50 of 51 cases passed initially across Chromium, Firefox and WebKit. One WebKit case timed out during initial application loading, before the directory appeared. Its trace shows pending bootstrap/patient/access requests rather than a layout assertion failure. Re-running that exact case three times passed unchanged, with traces recorded. This is not represented as one clean 51-case run.
- Reports: `.local/patient-directory-selected-20261020/verification.json` and `webkit-startup.json`. The suite covers immediate search, pagination reset, compact height and aligned controls, contacts/guardians retention through edits, previous visits, patient-only registration, read-only authority and doctor navigation.
- Isolated visual capture case passed with six realistic Arabic rows at 1487/768/390/320 px, checked document fit and contact-table fit, opened previous visits and opened/cancelled Edit. No page errors or mutations were reported. `capture.json` records the run. Initial harness-only ESM configuration errors were fixed locally; production files were not changed for them.
- IAB verification selected the patient, filtered immediately by record 2048, cleared search, opened previous visits, opened the populated edit dialog and cancelled it. Console error checks returned an empty list. The temporary viewport override was reset, and the final basic-details preview is retained as a deliverable.
- Independent scoped source review found no actionable issues in selection, permissions, contacts, doctor isolation or edit behavior.

## Implementation checklist

- [x] Resolve annotation to the exact selected directory image.
- [x] Apply option 1 using existing design-system components and tokens.
- [x] Preserve search, pagination, registration, edits and previous visits.
- [x] Compare full desktop, focused regions and responsive captures.
- [x] Complete build, formatting, behavior checks and independent review.

final result: passed

---

# Account profile - selected option 1, 2026-10-20

## Visual truth and scope

The user's annotation explicitly selects option 1 from the ACCOUNT PROFILE ideation set. It is separate from the patient directory and patient-file concepts. Reference: `C:/Users/amrat/.codex/generated_images/01a15439-a5dc-7071-b02e-812b488386ae/exec-fdf06141-ee36-4521-a382-895626770bfe.png`, retained as `.local/account-profile-selected-20261020/selected-concept.png`.

The selected composition is implemented in `web/src/account-profile.tsx` and its scoped stylesheet: identity on the right in Arabic, personal/security tabs and form on the left, existing shared header/footer. English mirrors the reading direction. The header account action opens this profile; Back restores the existing workspace. The mandatory temporary-password gate remains ahead of the normal profile.

Name and phone are connected to the current account. Username and role are read-only. The new staff endpoint derives identity from the session, rejects extra fields, revalidates command authority, respects account-application closure and retains command auditing/idempotency. The guardian endpoint preserves the existing address atomically when this form omits it. No schema migration is required.

## Rendered evidence and normalization

- Desktop source and implementation are both 1487 x 1058 pixels, CSS viewport 1487 x 1058, DPR 1. Matched state: Arabic/light, personal tab, Ahmed Mahmoud, reception role, username `ahmed.mahmoud`, phone `01000000001`. The comparisons have labels above the images and no density resizing or device frames.
- Full comparison: `.local/account-profile-selected-20261020/comparison-full.png`; focused comparisons: `comparison-form.png` and `comparison-identity.png`. All three were opened and reviewed together with the selected reference.
- Stable implementation captures: `profile-desktop.png`, `profile-phone.png` (390 px, full content), and `profile-security.png` in the same directory. Additional 320/390/1487 px Arabic personal/security captures are recorded per browser under `verified-local/`. The reference supplies no phone/security image; those states are checked against the same design system and responsive behavior.
- English light/dark and long account/clinic names are captured by the shared-header palette cases under `verified-local/shared-header-*/account-profile-*-en.png`; both were opened and reviewed.
- IAB preview: `http://127.0.0.1:64629/staff/dashboard`. It serves production assets and isolated synthetic data; personal saves affect memory in that helper only. The final tab remains open on the profile. Manual checks edited/cancelled a synthetic name, switched tabs and confirmed draft retention; console errors were empty. IAB screenshot capture was unavailable, so exact image comparison uses the successful browser-rendered Playwright captures of these production assets. The temporary IAB viewport override was reset.

## Required fidelity surfaces

- Fonts/typography: existing Noto Sans Arabic and Inter; system page/section/body/label sizes. Inputs use body size; Arabic phone and username values align with the reference while retaining LTR character direction. Long identity names wrap. Generated raster lettering is interpreted through the product's established scale.
- Spacing/layout: two cards with an 18 px gap and approximately the reference's 410 px identity width at desktop. Underlined equal tabs, two-column personal fields, muted locked fields, divided action footer, separated Save/Cancel controls. Cards stack below 900 px and fields stack below 600 px. No horizontal page overflow at 320/390/1487 px.
- Colors/tokens: white/light-gray surfaces, restrained teal actions, existing borders and muted text. All colors use existing tokens, including dark mode. No gradients or new palette were introduced.
- Images/icons: a typographic first-letter avatar, consistent Lucide account/lock/arrow/save icons and existing clinic/PraxisRX branding. No custom raster asset or image placeholder is needed by the chosen design.
- Copy/content: personal details, username, role, workspace, Back, separate security tab, current/new/confirmation password fields and the existing 12-character policy copy. Actual role, workspace and account information replace the illustrative reference data. Header actions remain permission-aware.

## Findings, repairs and verification

The first comparison found smaller input text, left-aligned Arabic phone/username values and touching action buttons. Scoped typography, alignment and spacing were repaired; full and focused comparisons were repeated. No actionable P0/P1/P2 visual differences remain. Minor card framing and generated-lettering differences follow existing workspace spacing and typography rather than adding a second visual system.

Independent review identified that a failed background read could unmount the personal form and lose its draft. The form now stays mounted with retained data while the error/retry appears alongside it. A regression first failed against the old build, then passed after the repair.

Password/session checks also exposed an existing old-socket race. Socket recovery now waits for an in-flight password rotation, then validates the current HTTP session. Both portals are covered for closure after success and closure before the replacement response is released. Expired sessions still sign out. The pending-response regressions failed before the coordination fix; final independent source review found no remaining actionable issues.

- TypeScript/Vite production build passed; the existing bundle-size advisory remains. Full `internal/auth` and `internal/core` tests passed. `TestPublishedContractMatchesRegisteredCommands` passed for the documented new endpoint. Go formatting and all touched frontend formatting checks passed.
- Final clean browser run: **72 / 72 passed** across Chromium, Firefox and WebKit, with no skipped, unexpected or flaky cases. Report: `.local/account-profile-selected-20261020/verified-local.json`. The earlier initial 45-case run and intentional red regressions are separate evidence, not added to this count.
- Browser coverage includes allowed-field payloads, username/role restrictions, personal save/cancel, draft retention across tabs and failed refreshes, guardian address preservation, wrong/mismatched password handling, cleared secrets after success, rotated CSRF, pending rotation, real expiry, initial read retry, application closure, forced-password gates, portal-specific account/logout controls and shared light/dark palette.
- Before the final run, an older palette test was corrected to click the clinic form's existing Edit action before comparing its Save button. A restricted-environment run then failed to launch Firefox before loading any page; the final run uses the normal local environment. No browser protection or product authority was weakened.

## Local runtime evidence

The development backend was rebuilt from current source and refreshed only after its recorded PID, executable, `serve --dev` command, loopback listener and exact development data/backup paths matched. Consistent SQLite backups were taken before the update. After startup, all 75 table hashes, account data, runtime keys and stored files matched the stopped baseline; SQLite integrity and foreign keys passed.

`PraxisRX listeners ready` was present, setup reported `development:true, required:false`, the Vite listener returned HTTP 200 at `http://localhost:5173/`, and the new own-profile route returned the expected unauthenticated 401. Embedded JS/CSS hashes matched the current production build. No real account name or password was changed for verification. This is local development evidence; no installer/package release or clinic-device acceptance is claimed.

## Implementation checklist

- [x] Resolve annotation to the selected account-profile reference.
- [x] Implement identity, personal details and security using existing system tokens.
- [x] Connect own-account editing with authority, closure and address preservation.
- [x] Preserve drafts and coordinate password rotation with live recovery.
- [x] Compare desktop, focused regions, phone and English light/dark views.
- [x] Complete build, backend/frontend checks, independent review and retained-data runtime refresh.

final result: passed

---

# Patient merge - selected option 1, 2026-10-20

## Visual truth and implementation scope

The annotation selects option 1 from the patient-merge ideation set. Exact source: `C:/Users/amrat/.codex/generated_images/01a15439-a5dc-7071-b02e-812b488386ae/exec-92be60ca-4a1f-4730-931e-069cee2cfd3a.png`; retained as `.local/patient-merge-selected-20261020/selected-concept.png`. No sidebar is added.

The implementation retains the existing workflow and authority checks. Two file selectors precede a single field-aligned comparison. Age, phone and address appear alongside identity details, followed by appointments, open visits and pending tasks. Source-family decisions and the documented merge reason form the lower pair of cards, with the reviewed confirmation and review actions below.

The source illustration labels obligations as source-only; the backend snapshot actually includes both files and potentially prior files. The implementation therefore names each obligation's owner and labels this section accurately. Family access continues to require an explicit, reasoned retain-source/revoke decision for every binding. Existing review-token checks, fresh precommit review, conflicts, uncertain-command locking and idempotent retries remain in place.

## Rendered evidence and normalization

- Reference raster: 1487 x 1058. Matched browser CSS viewport: 1487 x 1058, DPR 1; Arabic/light, reviewed pair 2406/1842, the same synthetic names, birth date, phone/address differences, guardian, retained-source decision and completed reasons.
- Full-page implementation: 1487 x 1144, retained as `.local/patient-merge-selected-20261020/merge-desktop.png`. The primary actions fit inside the 1058 px viewport; the full-page capture also includes the footer. Images are compared at native pixel density without stretching either image or introducing a device frame.
- Full side-by-side evidence: `comparison-full.png`. Focused evidence: `comparison-selection.png`, `comparison-table.png`, `comparison-decisions.png`, all in the same folder. Each combined image was opened and inspected before this report.
- Additional opened captures cover 768 px/tablet, 390 px/phone, 320 px/narrow phone and English/dark desktop. Stable phone/dark copies: `merge-phone.png`, `merge-dark.png`; the final production-build captures are under `verified-visual/`.
- The readonly synthetic IAB preview is `http://127.0.0.1:61813/staff/patient-merge`. Manual checks searched and selected the source, selected a possible duplicate as reference, reviewed both files and filled every required decision/reason. Confirmation became available; no real merge was submitted. At 390 px, keyboard horizontal scrolling moved the comparison region while the page itself had no horizontal overflow. Console error checks returned an empty list. The final tab is retained and the viewport override was reset. IAB screenshot capture is unavailable in this environment; image QA uses successful browser-rendered Playwright captures of the same production assets.

## Required fidelity surfaces

- Typography: existing Noto Sans Arabic and Inter, system weights and page/body/label sizes. Arabic names wrap; phone numbers retain LTR ordering. Gender and task values use the existing translations. Generated lettering is interpreted using the established product scale.
- Spacing/layout: paired selectors with search, clear and pale selected-file strips; one bordered comparison table; three compact obligation columns; paired family/reason cards; separated primary/secondary actions. Below 850 px, selectors, obligations and decision cards stack. At 440 px and below, decision labels sit above fields so wrapping cannot cover entered text. The comparison scrolls locally when both patient columns cannot fit.
- Colors/tokens: white/light-gray surfaces, restrained teal actions and existing semantic error colors. Differences use muted neutral cells. Dark mode uses the existing tokens. No new palette, gradients or saturated decorative bands.
- Images/icons: supplied shared clinic/PraxisRX identity plus existing Lucide search, clear, person, calendar, visit, task and information icons. The reference requires no new raster artwork. No placeholder asset or custom drawn substitute was introduced.
- Copy/content: source/reference intent, explicit file number, reviewed field comparison, obligation ownership, source-family access restriction, merge reason and fresh reviewed confirmation. Runtime data and Cairo-local appointment formatting replace illustrative values. Equal comparison columns and existing minimum control sizes are accepted system-level adaptations; generated icon/lettering differences are P3 polish.

## Findings and repair history

1. [P2, repaired] The first capture had a half-width family form because a floated legend interacted with the global two-column fieldset grid. A section heading now precedes a disabled inner fieldset with explicit block layout. Raw `male`/`followup` values were also translated. Evidence: `comparison-full-before.png` and `layout-repaired/` captures.
2. [P2, repaired] Initial vertical rhythm pushed the confirmation below the matched desktop viewport. Scoped heading/helper line height, compact control spacing, removal of inherited definition-list row padding and floating desktop labels brought both primary actions into the viewport. Final evidence: `comparison-full.png` and focused decision comparison.
3. [P2, repaired] At 320 px, a wrapping decision label overlapped the entered reason. Small-screen labels now use ordinary block flow above the controls. A subsequent cross-browser image check found native select text clipping in WebKit and an overly short focused two-line reason at 320 px. The select uses the system control height/padding and narrow-screen reason height is 84 px. Final captures in `verified-visual/` were inspected after rebuilding.
4. [P2 correctness, repaired] Independent review found that clearing a source selected from workflow context could restore it after leaving and returning. Initialization now distinguishes an absent saved source from an explicitly saved null. The navigation regression first failed with the original patient restored, then passed after the fix. Final independent source review found no remaining actionable correctness, authority or accessibility regressions.

No actionable P0/P1/P2 visual findings remain. The reference has no phone or dark-mode frame; those views follow the same system and preserve the complete workflow.

## Verification and runtime evidence

- TypeScript/Vite production build passed. The existing large-bundle advisory remains. Scoped Prettier and Git whitespace checks passed.
- The complete merge suite passed **57 / 57** cases across Chromium, Firefox and WebKit with no skipped, unexpected or flaky cases. Report: `.local/patient-merge-selected-20261020/verified-final.json`. This covers aligned comparison, clearing and navigation, required family decisions, protected access, self-merge prevention, open-visit conflicts, missed live updates, final-review conflicts, identical retries after a lost response, outcome-read retry and Arabic confirmation, plus six responsive/theme captures per browser.
- The final subsequent changes are CSS-only: label flow and reason height at widths up to 440 px, plus the select's system control height/padding. All six responsive/theme captures per browser were rerun: **18 / 18 passed**. Report: `.local/patient-merge-selected-20261020/verified-visual.json`. This is a focused visual rerun, not another complete 57-case run. The earlier nine-case phone rerun is separate intermediate evidence.
- `go test ./internal/operations -run Merge -count=1` passed. No backend contract or database change was introduced by this selected-design implementation.
- The existing development server returns HTTP 200 for the current merge module and stylesheet at `http://localhost:5173/`. The served module contains the explicit-null initialization fix and setup returns `development:true, required:false`. Existing local accounts/data and listeners remain in use. The selected design is available at `http://localhost:5173/staff/patient-merge`.
- Verification uses synthetic browser data and local automated backend tests. No real patient was merged and no installer, release or clinic-device acceptance is claimed.

## Implementation checklist

- [x] Resolve the annotation to the exact patient-merge option 1 image.
- [x] Implement selectors, unified comparison, obligations, family decisions and reason using existing tokens.
- [x] Preserve review, authority, conflict and retry behavior; repair cleared-source restoration.
- [x] Compare the full desktop and focused regions together with the reference.
- [x] Verify phone/tablet, dark/English views, affected narrow-phone repair and browser behavior.
- [x] Complete build, focused backend checks, formatting and independent source review.

final result: passed

---

# Patient files - selected option 2, 2026-10-20

## Visual truth and scope

The annotation selects patient-files option 2, resolved from its displayed-image order. Exact source: `C:/Users/amrat/.codex/generated_images/01a15439-a5dc-7071-b02e-812b488386ae/exec-df2cae26-73f3-41f8-baf8-12e954afe427.png`; retained as `.local/patient-file-selected-20261020/selected-concept.png`.

The existing patient-file application now starts on clinical visits when the account has clinical-read authority. The patient identity strip and underline tabs precede a right-hand visit history and left-hand selected-visit records. The latest visit is selected automatically when no visit was already selected. Older visits, current-record reading, basic demographic editing, refresh and changing the patient use existing APIs and authority checks. Other sections retain their existing lazy loading. No route, backend contract, dependency or database migration was added.

The image's Open visit action is shown only when the actor's existing workspace navigation permits the clinical workspace. The comparison fixture is a reception assistant, so this action is intentionally absent. Reading records does not implicitly grant clinical-room access. Record titles and signed status use existing translations rather than invented note types or author names. Original patient/visit anchors and the canonical grouping reference remain distinct.

## Evidence and normalization

- Reference: 1487 x 1058 pixels. Matched desktop CSS viewport: 1487 x 1058, Chromium DPR 1, Arabic/light, patient 2046 (Nour Ahmad Hasan), Cairo address and phone, selected completed visit 18 October 2026 and two signed notes. Native full-page implementation: 1487 x 1126, `.local/patient-file-selected-20261020/file-desktop.png`. The additional height contains existing control/metadata spacing and the footer; the complete selected-visit panel is within the matched viewport.
- Full combined source/implementation evidence: `comparison-full-final.png`. Readable focused comparisons: `comparison-identity-final.png`, `comparison-visits-final.png`, `comparison-records-final.png`, in the same folder. All combined images were opened and assessed. Native crops are not stretched; neither image has a simulated device frame. The final desktop capture is byte-identical to the revised capture used for the final visual comparison.
- Additional opened browser captures: 390 px phone, 320 px narrow phone, 768 px tablet and English/dark desktop. Stable copies: `file-phone.png`, `file-dark.png`; all six width/language/theme states for each browser are under `final/`. Chromium/Firefox use DPR 1; Desktop Safari/WebKit uses DPR 2 (for example, tablet capture 1536 physical px for 768 CSS px). Those are supplemental responsiveness checks, not a mismatched-density reference comparison.
- Manual IAB preview: `http://127.0.0.1:64117/staff/patient-file`, readonly synthetic API, current production assets (`index-CprjnFHq.js`). Search and selection, automatic October selection, September selection with matching header/body, actual record reader, closing the reader, populated demographic edit form and closing without saving were checked. July was loaded and selected, then retained after switching tabs and refreshing. The no-record state was visible for that synthetic visit. Console error check returned `[]`. The final preview remains open on October and the viewport override was reset. IAB screenshot capture is unavailable in this environment; visual evidence comes from successful browser-rendered production-build test captures.

## Required fidelity surfaces

- Fonts/typography: existing Noto Sans Arabic and Inter, system heading/body/label sizes and weights. The hierarchy follows the selected source: page heading, patient name, tabs, visit heading, record heading and quieter metadata. Dates use fixed `DD/MM/YYYY` in LTR isolation; Cairo time is retained. Names, addresses and small-screen actions wrap without overlapping controls.
- Spacing/layout: white identity strip with divided facts, aligned search/actions, underline tabs and approximately 1:2 visit/record columns. The revised main panels begin at y406 versus source y408. At 850 px and below, panels stack and visit history scrolls within a bounded height; record metadata/body stack on phones. Existing minimum control sizes are preserved. Screens at 320, 390, 768 and 1487 CSS px have no document-level horizontal overflow.
- Colors/tokens: white/light-gray surfaces, restrained teal selected states and existing semantic colors; dark mode uses existing tokens. The inherited broad teal identity background was removed. No new palette, gradient or decorative imagery was introduced.
- Images/icons: supplied clinic/PraxisRX identity and matching existing Lucide icons for search, identity, calendar, phone, address, record, refresh and actions. The reference has no new raster artwork to generate. Icons remain sharp; no placeholder artwork or custom drawn image substitute was used.
- Copy/content: clinical visit dates, complaints, type/status, patient number, original-visit note, readable record bodies and real record-review actions. Basic editing retains national ID, age/date-of-birth choice, contacts and required correction reason. Other file tabs remain available according to authority. Slight generated-lettering/icon differences and long-value wrapping at 320 px are P3 polish; no record content is omitted to mimic the illustration.

## Findings and repair history

1. [P2, repaired] Initial identity surface inherited an unnecessarily broad teal fill. Scoped white-surface styling now matches the selected strip. Initial evidence: `comparison-identity-before.png`; revised evidence: `comparison-identity-final.png`.
2. [P2, repaired] Initial rows showed duplicate paging controls because both the State wrapper and the custom visit list rendered a load-more action. State now delegates pagination to the explicit older-visits control. Inherited record-card bottom margins and repeated identical created/signed timestamps also inflated the vertical rhythm. File-only card margin/metadata rules and suppression of the redundant identical timestamp repair this without changing normal shared-card rendering. Evidence: `comparison-full-before.png`, revised full and focused comparisons.
3. [P2, repaired] Arabic numeric dates could be visually reordered. Fixed date parts and explicit LTR isolation produce the intended day/month/year order in both the list and selected header. Revised visit/record comparisons show the correction.
4. [P2 correctness, repaired] Independent source review found a selected visit outside page one lost its pressed row, heading metadata and optional Open visit action after a tab remount or file refresh, while its records remained selected. A regression reproduced the failure. An exact lookup through the existing `/staff/visits?id=...` query now retains and identifies that visit alongside the current page. The regression passes across all three browsers and the manual July selection check confirms the result. The follow-up independent review found no additional actionable issues and confirmed preservation of original record anchors and shared-card defaults.
5. [Test harness, repaired] An intermediate full run passed 62/66. Two new tests clicked `.last()` before asynchronous pagination had appended the older row on Firefox/WebKit, selecting the still-visible current visit. The failure snapshots showed the current visit pressed alongside the subsequently loaded older row. The tests now wait for the exact older date control. No production change was needed for this harness race. The subsequent complete run passed 66/66 without retries or skips.

No actionable P0/P1/P2 findings remain. Phone and dark-mode frames are absent from the reference, so those views preserve the established responsive system. Minor font metrics and system-sized controls are accepted product constraints rather than a reason to reduce readability.

## Verification and runtime evidence

- TypeScript/Vite production build passed (1744 modules). The existing bundle-size advisory remains. Scoped Prettier and Git whitespace checks passed.
- Final full patient-file suite: **66/66 passed**, 22 cases each on Chromium, Firefox and WebKit, with no skipped, unexpected or flaky cases. Report: `.local/patient-file-selected-20261020/final.json`. Includes default latest selection, paged history, visit replacement, actual-ID record reading, retryable record failure, older-visit continuity, demographic save with the original version exactly once, cleared-file persistence, merge-event refresh, original/canonical references, registry-only and finance-only access boundaries, lazy tabs, and six responsive/theme states per browser.
- Current development server serves both the updated patient-file module and new stylesheet with HTTP 200. Module checks confirm the new visits and demographic form components; setup returns `{"data":{"development":true,"required":false}}`. Development route: `http://localhost:5173/staff/patient-file`. Existing local accounts, data and listeners remain in use.
- Browser validation and edit-submit checks use synthetic data. Manual preview writes are disabled. No real patient was edited, no real clinical visit was opened, and no installer/release or clinic-device acceptance is claimed by this design work.

## Implementation checklist

- [x] Resolve the annotation to the exact patient-files option 2 image.
- [x] Implement identity strip, tabs, visits-first layout and selected record cards.
- [x] Keep paging, retry, actual record identity, demographic edit and navigation authority intact.
- [x] Fix independent-review continuity regression and verify it across browsers.
- [x] Inspect full and focused source/implementation comparisons plus responsive/theme captures.
- [x] Verify manual synthetic interactions, console, production build, formatting and current development route.

final result: passed
---

# Clinical room overview - two-patient height, 2026-10-20

- Request: fix the room list to two visible patients, enable smooth mouse scrolling with no visible scrollbar, and match the selected patient's medical panel height. Source screenshots: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-3192785d-759b-4f41-996a-24daf7c138f0.png` and `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-bb2779d3-40f6-4bef-b546-d2746e66b100.png`.
- Implementation: shared font-aware row/panel sizing; independently scrollable room list below its header; equal-height medical summary with internal scrolling for longer content. Scrollbars are hidden in both panels. Native touch/mouse scrolling, focusable labelled regions and keyboard scrolling remain available. Reduced-motion preferences disable smooth scrolling. Phone lists now also show two vertical rows.
- Manual browser measurement at 1440 CSS px: both panels 227.6 px high; each row 74.8 px; the first two rows fully visible and later rows have zero visible height. The room scroller is 158 px high, reports no scrollbar width, and computed scroll behavior is smooth.
- Mouse scroll moved the four-patient list to scrollTop 158.4 without moving the page. Selecting patient four kept both panels at 227.6 px. At 900 px/English, a wrapping heading initially reduced row space; reserving two heading lines repairs it. Final measurements: both panels 253.6 px, room viewport 158 px. Medical-summary PageDown moved its scrollTop to 220 with pageTop still zero and no scrollbar width. Console errors: none. The temporary synthetic preview was read-only; no clinic data was changed.
- Evidence: `.local/clinical-room-height-20261020/overview.png`, a production-browser capture of the overview with two visible patients and aligned panel boundaries. Final captures for Arabic/English, 390/768/1440 px, dark mode and WebKit are under `final/`. Arabic/English desktop plus phone and tablet captures were opened and inspected. The retained final desktop crop is byte-identical to the inspected crop.
- Final production build and scoped Prettier/Git whitespace checks passed. Existing clinical overview checks: **27/27 passed**, nine each on Chromium, Firefox and WebKit, no skips or flaky/unexpected outcomes. Report: `.local/clinical-room-height-20261020/final.json`. Covers responsive/long content, record-result dialogs, patient switching/drafts, live arrivals, empty state and dark mode. No new persisted tests were added for this bounded presentation change.
- Current Vite server returns HTTP 200 for the updated stylesheet and room-list module, including the shared two-row sizing and new scroll region. Existing development accounts/data and listeners remain in use at `http://localhost:5173/staff/clinical`.

final result: passed
---

# Medical history - inline add/remove actions, 2026-10-20

- Source request: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-8f410085-8f4b-4343-8d8e-1f1d45d503a6.png`. Each editable allergy/chronic-condition row now has a labelled plus icon beside its delete icon. The previous footer Add control depended on pre-existing saved entries and was therefore unavailable for new/empty histories; the inline action is available in every editable row.
- Add inserts a fresh blank entry immediately after the selected row; delete removes only the selected entry and retains one fresh blank row when the last entry is removed. Other field values and draft persistence remain intact. Controls are hidden in the locked read view and remain subject to existing permissions and save behavior. No backend contract or real clinical data was changed.
- Empty rows are omitted from the submitted profile. A nondefault condition status now makes the row meaningful and requires its name; previously status-only input was silently discarded. Removing all recorded entries saves unknown assessment rather than implicitly declaring a negative assessment.
- Two focused cases were observed failing before implementation: missing inline Add for a new history, and failure to require a name for status-only input. The new row-action/last-row/validation cases pass in Arabic and English as applicable across Chromium, Firefox and WebKit (12 new browser cases). Tests exercise insertion in the middle, deletion from the middle/start/end, actual submitted arrays, blank-row filtering and returning to an unsaved patient draft.
- Broader history checks: first complete focused run **44/45 passed**. The single failure was the pre-existing WebKit test `en configured medical history controls sections and typed answers through save and reload`, which recorded 19 access-control fetch errors 12-19 ms after initiating page reload; its functional save/reload assertions succeeded. The unchanged test was rerun twice and **2/2 passed**. This is aggregate verification, not a claim of one clean 45-case run. Reports: `.local/history-row-actions-20261020/final.json` and `webkit-recheck.json`. No errors were filtered or suppressed. An intermediate new last-row test was corrected to use the existing Edit action after returning to a saved profile's locked view.
- Build, scoped Prettier and Git whitespace checks passed. Current Vite module and stylesheet both return HTTP 200 and contain the new row controls. Existing development listeners, accounts and data remain in use at `http://localhost:5173/staff/clinical`.
- Browser-rendered evidence: `.local/history-row-actions-20261020/history-row-actions-full.png` and focused `history-row-actions.png` (1417 x 325 crop from the 1417 x 756 component capture at CSS viewport 1487 x 1100, DPR 1). Arabic and English editable captures were opened and inspected. Existing 390/768/1487 responsive read captures also passed across the three browsers.
- Manual readonly synthetic preview verified the locked form, Edit, inline Add in both sections and removing each newly inserted row without disturbing the original allergy. At 390 px, actions are adjacent 40 px buttons and the document stays within the viewport. At 768 px, each action group is 70 px wide and stays within its row. Browser console errors: none. No save to real clinic data was performed.

final result: passed

---

# Approved administration application heading banners, 2026-10-24

- The user's annotated approval authorizes the earlier preview. Source: `C:/Users/amrat/.codex/generated_images/01a16b1d-0f8c-7dd2-9641-f93a6c537eb0/exec-07e1cde8-00e4-4fe8-985e-31c7182b34c6.png`.
- Parent application headings reuse the reception/doctor banner frame and shared home-button appearance. Arabic button: `العودة إلى الرئيسية`; the existing handler returns to the administration directory. Existing titles, descriptions, icons, fonts, navigation and content are preserved. Breadcrumbs and tabs remain outside; administration home and suppressed child headings keep their prior behavior.
- Opened the approved reference and rendered implementation together. The radius, teal upper edge, thin border, subtle gradient and opposite button placement match the approved frame. Existing product typography/density is retained across the different reference/implementation widths. Checked 1440 x 1000 and 390 x 1000 light/dark screenshots; on phone the button occupies a separate row with no horizontal overflow.
- Actual production-build captures use synthetic fixtures. Stable screenshots: `.local/verification/administration-heading-banners/clinic-desktop.png`, `clinic-phone.png`, `clinic-desktop-dark.png`, `clinic-phone-dark.png`.
- Production build, scoped formatting and Git whitespace checks passed. All 24 selected unique Chromium/WebKit heading/navigation cases have passing results across the initial 21-pass run and targeted 2-case/1-case reruns. Full failure accounting and evidence: `docs/superpowers/verification/2026-10-24-administration-heading-banners.md`.
- Current Vite module/stylesheet return HTTP 200; the served module includes the new banner opt-in and home-button class. A live in-app browser check reached staff login and was closed without editing accounts or clinic data. No installer or clinic-device acceptance is claimed.

final result: passed

---

# Shared system notice style, 2026-10-24

- Reference: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-b7c5fcb4-b722-4fdf-8277-135df32ff301.png`. Registration saved-patient and measurement-settings retry messages now use the same soft surface, 3 px reading-start edge, 9 px corners and small navy body text. Existing error classes retain danger colors.
- A shared stylesheet covers comparable system notices and alerts. Previously plain status notices opt into `callout`. Roles, message copy, retry/save behavior and existing layout remain intact; loading, prices, measurement data and chat bubbles keep their presentation.
- Production app review with synthetic data captured 36 combinations of the three source states at 1440/768/390 px, Arabic/English and light/dark. Measured zero page/message horizontal overflow; both retry buttons issued another settings request. Opened desktop and phone captures, including dark Arabic and English LTR, and inspected against the reference.
- Evidence: `.local/system-messages/visual/` and `measurements.json`. Build, formatting and whitespace checks passed. Current Vite source and CSS return HTTP 200. Detailed evidence, two passing Chromium/WebKit patient-file retry cases and explicit accounting of obsolete registration test failures: `docs/superpowers/verification/2026-10-24-system-message-surfaces.md`.

Visual result: passed. Legacy registration workflow fixtures require separate maintenance; no claim of a fully passing legacy suite is made.
