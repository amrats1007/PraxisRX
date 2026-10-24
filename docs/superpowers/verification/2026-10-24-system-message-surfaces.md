# Shared system message surfaces, 2026-10-24

The user supplied two registration messages and a third image as the desired notice style. The reference is `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-b7c5fcb4-b722-4fdf-8277-135df32ff301.png`: soft teal background, rounded corners, navy text and a single teal edge at the reading start.

## Implementation

`web/src/system-messages.css`, imported by `main.tsx`, applies the existing callout treatment to block alerts, inline notices, registration saved/pending messages, load errors, duplicate notices and floating notifications. Existing error classes retain danger text/accent/surface. Logical borders follow RTL/LTR. Existing layout and action handlers are preserved; retry buttons wrap within narrow notices. Duplicate notice disclosures keep their existing internal padding and avoid nested alert frames.

Relevant unstyled status messages in booking, cancellation, refund, registration recovery, patient files and family-message delivery now opt into the existing `callout` class. Message copy, permissions, data behavior and live-region roles are unchanged. Chat bubbles, loading indicators, consultation fees and measurement data are not selected by the shared notice rules. Styles are screen-only.

## Verification

- Production TypeScript/Vite build passed: `index-CGh4eov6.js`, `index-IwQ3S8DW.css`. Existing large-chunk advisory remains. No installer was rebuilt.
- Actual production app was rendered with synthetic request routing. The visual review exercised patient creation followed by rejected visit registration, measurement-settings failure with Retry, and the unselected patient-file notice used as the reference. No clinic data was accessed or changed.
- Captured 36 application screenshots: 3 states x Arabic/English x light/dark x 1440/768/390 px. All measured messages have a 3 px start border, no opposite border, 9 px radius and the shared light/dark teal surface. Both page and message horizontal overflow are zero. The retry action issued a second settings request in both languages. Evidence: `.local/system-messages/visual/measurements.json` and adjacent PNGs. Opened and inspected Arabic desktop saved-patient/retry, Arabic dark phone, and English light phone retry captures.
- Existing `record read failure stays retryable for the selected visit` passed on Chromium and WebKit. Evidence: `.local/system-messages/verified/`.
- Broader legacy registration checks could not serve as acceptance for this change: `search copy and removed registration controls stay consistent in both modes` and `mode switching preserves complaint and measurements while booking submits only complaint` still click the removed `Register / book visit` launcher. The `after-search registration retains a saved patient after a rejected manual arrival and retries only the visit` fixture uses obsolete permission assumptions and fails before the registration message; a diagnostic grant adjustment still failed at the expected new-patient option and was reverted. Initial run was interrupted after repeated retired-control failures; a narrower run reported 2 passed, 4 failed on the obsolete search fixture. Traces are retained under `.local/system-messages/workflows/` and `verified/`. No test-source changes remain from this task, and no product permissions were altered to accommodate these cases. The current search path was exercised successfully in the production-app visual review with explicit synthetic authority.
- Scoped Prettier and `git diff --check` passed.
- Current Vite main module and shared CSS return HTTP 200. The main module imports the shared stylesheet, whose served content includes the logical border rule. Available at `http://localhost:5173/` with the existing runtime.

Visual implementation and direct retry verification passed. Legacy registration test maintenance remains separate from this presentation change.
