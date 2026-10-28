# Measurement comparison chart design and text

The screenshot highlighted a native SVG `<title>` tooltip that concatenated an Arabic time marker, numeric date, value and Latin unit into one unstructured string. Browser-native presentation could not isolate the mixed text directions or control its layout.

The chart now uses an HTML tooltip with a separate value/unit row and the existing `LocalizedDateTime` component. Following the user's annotated removal request, the repeated measurement name is omitted from the tooltip. Numeric dates retain LTR isolation and time retains the display language and Africa/Cairo formatting. The tooltip is measured before paint and clamped inside the plot; a ResizeObserver handles content/font size changes. Native point titles were removed to avoid a second competing tooltip.

The plot has a bordered card, a distinct unit badge, subtle horizontal guides and an active-point guide. Each point has a 32 px hit area. Hover, focus and click show details; keyboard activation still selects the matching visit/table page, and Escape dismisses the details before the mobile dialog. Accessible point names use visit order instead of internal visit IDs.

Copy now reads «القياس المعروض», «وحدة القياس» and «ترتيب الزيارات», with matching English labels. The note below the plot clearly explains equal visit spacing, missing measurements and preserved units. Existing measurements, saved/draft separation, permissions, history loading and unit filtering remain unchanged.

## Verification

- Observed the new focused Arabic desktop regression fail before implementation because no accessible tooltip existed.
- Initial design build passed and is retained at `.local/measurement-comparison-design-20261027/dist/`, assets `index-0kPErN1i.css` and `index-Bpzwa7NK.js`.
- Chromium: `measurement-comparison.spec.ts` and `measurement-comparison-model.spec.ts`, **19 passed**: 16 component/browser scenarios and three model scenarios. Existing coverage includes saved-versus-draft values, partial history retries, access revocation, delayed patient changes, unit isolation, visit selection and mobile focus restoration.
- WebKit: **four passed** for the new chart matrix, covering Arabic/English, light/dark and 390/1440 px.
- Strengthened the same four chart cases with direct clicks near the edge of the expanded hit area. Final Chromium/WebKit matrix: **eight passed**. These are reruns of the same scenarios, not additional unique tests.
- New assertions verify the exact saved value/unit and Cairo date/time, absence of native point titles, tooltip containment at the first/middle/last points, the updated label, pointer dismissal, expanded-area click selection, keyboard selection, `aria-describedby`, Escape handling and no write requests.
- Visually inspected Arabic desktop/light, Arabic mobile/dark and English mobile/light screenshots. Dates, time, values and units are separate and readable. Formatting and whitespace checks passed.
- The existing development frontend at `http://localhost:5173/` serves both the updated stylesheet and component with HTTP 200. The development backend remains PID 5984; no backend rebuild, process replacement, database/key change, installer generation or product-version change was needed for this frontend change.

Source/test baselines and preview: `.local/measurement-comparison-design-20261027/`. Final screenshot: `preview-ar.png`. Browser evidence: `web/test-results/measurement-comparison-design-{chromium,webkit,final}/`. Tests use isolated synthetic fixtures and real production CSS/fonts; this verifies the component and layout, not installation or clinic-host acceptance. Unrelated dirty workspace changes were preserved.

The follow-up removes only the tooltip's measurement-name span and its unused CSS rule. Build and formatting checks passed; current assets are `index-DNibwJ0x.css` and `index-DC1FL3so.js`, frozen at `.local/measurement-comparison-design-20261027/dist-without-label/`. All four focused Chromium chart scenarios passed again, including tooltip values/dates, mobile/dark layout and pointer/keyboard selection. The development component confirms the caption is absent and the value remains present. Updated screenshots are under `web/test-results/measurement-tooltip-without-label/`; `preview-ar.png` reflects this final version.
