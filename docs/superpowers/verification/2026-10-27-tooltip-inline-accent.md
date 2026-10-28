# Tooltip accent follows interface direction

The shared tooltip surface now uses `border-inline-start: 3px solid var(--teal)` in place of the top accent. Arabic surfaces show the accent on the right; English surfaces show it on the left, regardless of numeric or mixed-direction tooltip content. The ordinary top border remains 1px. This applies to general hints, note previews, comparison tooltips, and landing availability through their existing shared class.

Updated the existing tooltip checks to verify logical accent color/width, the corresponding physical side, the opposite 1px side, and the 1px top edge. No trigger, text, interaction, or layout structure changed.

Validation: production build, formatting, and scoped whitespace checks passed. Tooltip inventory remains 50 triggers/four shared surfaces with zero gaps. **28 cases passed** in Chromium and WebKit across Arabic/English, desktop/mobile layouts, light/dark chart scenarios, note previews, landing availability, and general hints. The active Vite stylesheet returned HTTP 200 with the inline accent and no former top-accent declaration.

Evidence: `.local/tooltip-inline-accent-20261027/` and `web/test-results/tooltip-inline-accent/`. No backend restart, data change, installer rebuild, or version change was required.
