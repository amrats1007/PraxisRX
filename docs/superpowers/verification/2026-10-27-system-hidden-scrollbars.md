# Hide system scrollbars — 2026-10-27

Request: hide scrollbar tracks/thumbs throughout the system while retaining normal scrolling.

Added `web/src/scrollbars.css`, imported by the shared application entry. Its screen-only universal rules hide native bars with standard `scrollbar-width: none` and WebKit pseudo-element display/zero dimensions, plus the legacy Microsoft property. Important declarations deliberately override component-specific thin bars, including portal content and dynamically inserted controls.

No overflow, scroll positions, wheel/touch/keyboard handlers, dimensions, page/dialog structure, print styles, permissions or data contracts changed. Existing stable-gutter declarations remain; measured scrollbar gutters are zero with the shared rule. All public/staff/guardian surfaces use the same entry stylesheet. The sole iframe in source is the existing print-output frame; its printing flow was not modified.

## Verification

- Baseline regression failed as expected: the previous production build reported root `scrollbar-width: auto` instead of `none`.
- `npm run build`: passed, including TypeScript. Assets: `index-DtKc9WiE.css`, `index-snY_mjxt.js`. Existing bundle-size advisory remains.
- Final CSS imported into frozen production build `.local/system-scrollbars-20261027/dist-final/`.
- New scrolling matrix: **12 passed**, covering Arabic/English at 1440px/390px on Chromium, Firefox and WebKit. Chromium's headless scrollbar-hiding default was disabled for these checks.
- Checks verify computed hidden bars, zero page/control scrollbar gutters, actual root/list/textarea/modal wheel movement, horizontal wheel movement, root/modal Page Down and list Arrow Down movement, unchanged textarea content and no application mutations. The probes deliberately include an inline thin-bar style to verify precedence. Real shared registration modal scrolling is included.
- Chromium narrow-screen checks also verify native touch swipes. A mixed-input test initially failed when its synthetic touch fling preceded modal wheel input; isolating touch as the final step resolved the browser gesture-latching interference. The complete corrected 12-case matrix passed without a production-code change.
- Existing reception/doctor entry-layout checks: **8 passed** on Chromium/WebKit, 390px/1280px. Cards/date remain stable as asynchronous content loads.
- Existing previous-visit list wheel/count and long-note tooltip checks: **4 passed** on Chromium/WebKit.
- Final focused evidence totals **24 passing checks**. Artifacts: `web/test-results/system-scrollbars-confirmed/`, `system-scrollbars-layout/` and `system-scrollbars-regressions/`.
- Prettier and scoped `git diff --check`: passed. Development stylesheet returned HTTP 200 with both hiding rules and no overflow changes.

This is local source/build and synthetic browser evidence. Touch input was automated on Chromium, not tested on physical devices. No backend/runtime process, clinic-data, version or installer changes were made.
