# Reception note preview design — 2026-10-27

The highlighted visit-note tooltip used the browser's native title presentation. Replaced that presentation with a scoped `ReceptionNotePreview` shared by visit notes and cancellation reasons in the reception lists.

The compact row keeps its original text and ellipsis. Hover, keyboard focus or a touch/click opens a white card with a subtle teal edge, wrapped text, preserved line breaks and internal scrolling for long content. A body portal avoids table clipping; placement follows reading direction and stays within the viewport. Existing theme variables supply colors.

Escape and outside interaction dismiss the preview. Arrow Down moves keyboard focus into long scrollable content; Escape restores trigger focus. The trigger is explicitly `type="button"`. No visit commands, note editing, values, urgency, ordering or list layout rules changed. Existing badge font-stability changes were preserved and verified against the pre-task source snapshot.

## Evidence

- Before building the change, two Arabic desktop/touch production-build checks reproduced the missing custom tooltip against the preceding build.
- `npm run build`: passed, including TypeScript. Assets: `index-DNOEUAQC.css` and `index-BjJk8g7D.js`. Existing bundle-size advisory remains.
- Final focused run: **12 passed** across Chromium/WebKit (`reception-list-design.spec.ts`, selected note-preview and existing note-row layout cases).
- New checks cover Arabic/English, 1440px mouse and 390px touch, full mixed-direction text and long unbroken content, multiline wrapping, scrolling inside the card, viewport bounds, unchanged row height/position, keyboard reading and focus restoration, outside/Escape dismissal, and zero visit mutations.
- Existing checks cover notes in queue/booking lists at 1440px, 1789px and 390px, split/stacked layouts, urgency and action alignment, empty-note omission and overflow.
- One intermediate touch test tried to refocus a trigger that intentionally retained focus after Escape. Corrected the test to leave focus first, then verified genuine focus re-entry and keyboard scrolling. The full final selection passed.
- Prettier and scoped `git diff --check`: passed. Development component source returned HTTP 200 with the custom tooltip and no native title.
- Arabic desktop/mobile screenshots visually reviewed. Artifacts: `web/test-results/reception-note-preview-final/`.

This is local source/build and synthetic browser evidence. Firefox, physical touch devices and clinic-device deployment were not tested. Backend, clinic data, release version and installers were unchanged.

## Follow-up: remove the preview heading

Removed the visible heading, its icon and divider at the user's marked location. The card now contains only the note text. The trigger keeps its accessible label and icon, and focus styling follows all four card corners. Existing preview checks now require no heading/icon inside the tooltip.

Follow-up build passed (`index-C8VxyadW.css`, `index-CaAt8aS2.js`); all eight Arabic/English desktop/touch preview checks passed on Chromium/WebKit. Artifacts: `web/test-results/reception-note-preview-no-heading/`. Development source returned HTTP 200 with the heading absent and note content retained.
