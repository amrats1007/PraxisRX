# Single Workspace Switcher

Date: 2026-10-25

The administrator header now has one “Switch workspace” button instead of separate destination buttons. Its popup lists only the other workspaces already available to the account. The current workspace title remains visible. Existing single-destination buttons for operational accounts retain their direct navigation. The existing routing and authority checks are unchanged.

The popup stays within the viewport in RTL/LTR layouts and supports opening, closing with the same button or an outside pointer, Escape with focus return, arrow keys and Home/End. Selection closes the popup and follows the existing navigation handler. It is hidden when there is no available destination.

A new browser case first failed because the header rendered two switch buttons. An isolated event trace identified the WebKit trigger issue: pointerdown on the trigger causes focusout with a null related target before click. Closing on that blur changed the state before the toggle click and reopened the popup. The final component keeps pointer dismissal separate from focus movement and ignores null-related-target blur; it uses the existing controlled manual-popover pattern. The temporary event diagnostic was removed.

The final production web build passed (`index-Dhie_Cdx.js`, `index-nHMUiEBe.css`); only the existing bundle-size advisory remained. Prettier and the scoped diff check passed. New regression cases exercise Arabic and English at 390px and 1440px. Existing administrator and layout tests were updated to open the single switcher before choosing a destination.

Final validation: all 7 administrator Chromium cases passed (44.0s), including the 4 new bilingual/viewport cases, full workspace navigation/refresh/history, unchanged authority and restricted accounts. All 8 corresponding Firefox/WebKit interaction cases passed (1.6m) after the null-related-target blur fix. The broader 30-case Chromium navigation/layout suite had passed before this final narrowly scoped focus correction. Desktop and mobile Arabic popup previews were inspected. The local executable built successfully; only the existing nonfatal Go module stat-cache warning was emitted.

Local activation passed isolated and post-start retention checks for 82 protected tables with no changes: 2 accounts, 7 patients, 7 visits, settings and runtime key retained; integrity OK and zero foreign-key errors. Backup: `.local/single-workspace-switcher-20261025/pre-restart-20261025190810.db`. The active local executable serves the exact verified JavaScript/CSS hashes, embedded frontend and Vite switcher module returned 200, and unauthenticated staff health returned 401. No sessions were invalidated. Browser coverage uses synthetic fixtures; this verification is for local development activation.
