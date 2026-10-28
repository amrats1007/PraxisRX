# System tooltip design

All 50 explicit tooltip trigger declarations now use the notes preview appearance. This covers the previous 47 native HTML hints and three growth-chart hints, including shared reception facts/pills that render many dynamic rows. Notes, measurement comparison, landing availability, and the general popup share `system-tooltip-surface`: surface color, 3px teal top edge, 12px corners, shadow, typography, and readable padding. Width adapts to content; long text wraps and scrolls inside viewport bounds.

`SystemTooltips` is mounted once in `main.tsx`. It delegates explicit `data-tooltip` events without adding trigger wrappers or changing click actions. It supports mouse hover, keyboard focus/Escape, dynamic text and removal, nested/SVG/disabled targets, and touch long press with movement cancellation. `TooltipPopup` uses the top layer in the anchor's dialog context. Long help can receive keyboard focus through Alt+ArrowDown; normal field arrows and popup-control shortcuts remain unchanged.

Native title attributes used as hints moved to `data-tooltip`; accessibility text was preserved. Existing differing `aria-description` remains authoritative while the visual hint is open. Original described-by tokens are retained. The iframe title remains its accessible frame name; card/modal heading props are unchanged. Growth's chart name and description remain accessible.

## Validation

- Initial real-header regression failed against the previous production build because no styled tooltip appeared. A later accessibility regression reproduced the loss of the language control's existing instructions before the described-by guard was added.
- The broad browser run passed **63 cases**, with **one existing Windows WebKit offline-branding case skipped** because that test documents unsupported cached/local-blob image decoding during offline emulation. Coverage included shared hints, notes previews, chart tooltips, landing availability, reception event hints, and branding compatibility in Chromium/WebKit.
- After the final accessibility guard, **24 shared-tooltip browser cases passed** against `dist-verified`, including Arabic/English, light/dark, 390/1440px layouts, long mixed-direction/unbroken text, scrolling, modal top-layer hit testing, nested/SVG/disabled targets, original descriptions, focus restoration, native arrows/validation, dynamic updates/removal, and touch gestures. These are overlapping verification runs, not 87 unique cases.
- An existing WebKit comparison-dialog focus failure was corrected by focusing its trigger before opening. The broad run then passed its close/restore-focus case in both engines.
- AST retention comparison checked **138 interactive elements** against exact pre-task source copies. No unintended changes to existing labels, validation constraints, values, disabled conditions, navigation, or command handlers were found. The comparison trigger's explicit focus call is the single intentional handler difference.
- `npm run audit:tooltips`: **50 triggers, four shared-style surfaces, one retained frame name, zero gaps**. The new audit rejects new unmanaged native/SVG hints and tooltip surfaces missing the shared class.
- Production build, Prettier, and scoped whitespace checks passed. Final frozen assets: `.local/system-tooltip-design-20261027/dist-verified/` (`index-BMBXrpV5.js`, `index-C295omy0.css`).
- Active Vite source endpoints returned HTTP 200 and serve the shared host and skin. Reviewed mobile long-text and desktop dark-mode screenshots.

Evidence: `.local/system-tooltip-design-20261027/` contains inventory, pre-change sources/tests, retention comparison, frozen builds, and validation logs. Final shared-host artifacts are in `web/test-results/system-tooltips-verified/`; broad surface artifacts are in `web/test-results/system-tooltips-final/`.

No backend, stored data, installer, or version change was required. Version remains 1.0.0. Browser checks use fixtures/emulation; they do not establish real clinic-device or Firefox acceptance. The local backend was not restarted for this frontend-only change.
