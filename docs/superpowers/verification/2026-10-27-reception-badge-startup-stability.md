# Reception badge startup stability

The badge strip previously rendered all badges without navigation arrows before its asynchronous, shared measurement pass. Adding arrows and fitting the page then moved the visible badges. Font swaps could cause a second adjustment.

The strip and its following notes now retain their layout space while awaiting the first fitted page. They become visible together with the final paging controls. Once shown, they remain visible during subsequent background measurements and refreshes. Batched measurement, nearby-row preparation, offscreen observation and the existing paging logic are preserved.

The measurement commit waits for the current `document.fonts.ready` cycle when layout discovers fonts are still loading. The effect's initial promise can belong to an earlier cycle, so relying on it alone can miss the later fallback/metric update. Individual face states were insufficient in WebKit: the first badge changed from 68.16 to 70.08 px while the font set was still loading. Waiting for the actual current font-set cycle resolved this, including failed-font fallback.

## Final verification

- TypeScript/Vite production build passed: `.local/badge-startup-stability-20261027/dist/`, `index-CnLbip4c.css` and `index-c0ehiqcW.js`.
- **23 Chromium scenarios passed** across first appearance, font failure, paging/partial previews, origin/time badges, notes alignment, keyboard actions, saved split shares, themes and focus/reconnect refreshes.
- **7 distinct WebKit scenarios passed**: four Arabic/English 390/1440 startup scenarios, failed-font fallback and two complete paging journeys. The two long paging journeys initially exceeded their existing 45-second budget; with a scoped 90-second journey budget they both passed in 48.9 seconds combined. All paging assertions remain intact.
- The two mobile startup scenarios were additionally rerun in both browsers after adding explicit offscreen-booking reveal assertions: **4 passed**. These reruns replace the corresponding earlier outcomes and are not added to the distinct scenario count.
- The frame sampler runs from document initialization. With font requests delayed 400 ms it requires loaded fonts and final controls from first visible appearance, with at most 1 CSS px of movement in the first badge's relative position/width. Both mobile lists reveal their badges when scrolled into view.
- The initial regression was observed failing against the previous build before implementation because badges were visible while fonts were loading.
- **One Chromium 200-patient rendering/performance scenario passed**, using 50 rows per page at normal CPU speed. Initial load: **934 ms**. Ten background refreshes: **171–229 ms**. DOM nodes: **4974 before and after**. These are local synthetic browser measurements.
- Scoped Prettier/whitespace checks passed. The development server returned HTTP 200 for the updated module.
- Visually inspected final Arabic desktop and English mobile captures. Mobile offscreen rows were also verified through explicit scroll/reveal assertions.

## Existing test repair

The keyboard-menu test expected `Edit`, while the existing canonical action is `Edit visit`. The same failure was reproduced against the preceding production build. Only the test's expected accessible name was updated; production menu copy and behavior were not changed.

## Evidence and scope

Baselines, builds and source manifest: `.local/badge-startup-stability-20261027/`. Browser evidence: `web/.local/badge-startup-stability-20261027/`, especially `chromium-final/`, `webkit-final/`, `webkit-paging-final/`, `mobile-reveal/` and `performance/`. Earlier diagnostic failures and the discarded CSS probe are retained separately.

The product delta is confined to initial badge visibility and waiting for the correct font-loading cycle. No clinic writes, permissions, backend, installer, schema or version were changed. The shared workspace's other changes were preserved.
