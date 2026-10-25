# Compact fixed measurement cards — 2026-10-25

The fixed measurements catalog now uses compact rectangular cards instead of enforced 240px squares. Preferred width is 228px; height follows the content. Reduced padding, gaps, icon size and badge padding remove the large empty center. Rounded corners, a tinted details action, and a focus-within border improve the hierarchy while retaining theme colors and wrapping bilingual labels.

The change is limited to catalog styling. Measurement order, metadata, read-only detail dialogs, editable fields, settings payloads and permissions retain their behavior.

## Verification

- The existing geometry regression was updated for the requested compact shape and first failed against the previous build (240px width exceeded the new 228px bound).
- TypeScript/Vite and native embedded-server builds passed; formatting and scoped diff checks passed.
- **28 Chromium tests passed in 1.3 minutes**, covering Arabic/English, light/dark, 320/390/1440px layouts, compact card bounds, complete detail dialogs, Escape/focus return, absence of writes while viewing, default/custom settings save/reload, independent editor permissions, room-entry policies and consistent measurement order across workspaces.
- Arabic desktop light and mobile dark screenshots were visually inspected. The five responsive screenshots are retained under `.local/compact-measurement-cards-20261025/screenshots/`.
- Independent read-only review found no actionable issue.

Activated `.local/compact-measurement-cards-20261025/clinic-server.exe` after isolated preflight and snapshot `pre-restart-20261025125950.db`. Preflight/live checks retained 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key; integrity was `ok` with no foreign-key errors.

Embedded assets `index-p15oTwgW.js` and `index-ilKhai3m.css` matched the tested build. Embedded/Vite frontend probes returned HTTP 200 and unauthenticated staff health remained HTTP 401. Evidence is in `.local/compact-measurement-cards-20261025/runtime-verification.json`. Installers were not rebuilt.
