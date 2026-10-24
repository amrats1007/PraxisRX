# Workspace heading banners verification — 2026-10-24

Applied the approved outer administration banner style to reception and doctor page headings. Existing titles, descriptions, icons and actions are retained. Inner pages have the exact Arabic action “العودة إلى الرئيسية”; home pages retain their existing date action. The clinical title spans a full row above room selection.

## Completed checks

- `npm run build`: passed, including TypeScript. The existing large-bundle advisory remains.
- Prettier check for the six changed source/test files: passed.
- `git diff --check`: passed.
- `page-heading.spec.ts`: 24 passing cases across Chromium and WebKit. Covers both languages, desktop/phone, both workspaces, unaffected administration/guardian headings, correct return destinations, and dark mode.
- Focused doctor/reception navigation run: 11 passing Chromium cases. Covers widths 390/768/1440/1920, returning to home, preserving an unsaved examination after reselecting its patient, and reception home links.
- Visual inspection: reception/doctor desktop captures, doctor phone capture, dark reception capture, and WebKit reception capture compared with the approved preview.

Firefox's 12 cases failed at browser launch before page assertions: `exitCode=3221225506`. Firefox compatibility remains unverified in this environment. The installed browser cache was explicitly selected with `PLAYWRIGHT_BROWSERS_PATH=C:/Users/amrat/AppData/Local/ms-playwright`.

An additional exploratory regression run completed 10 relevant clinical/report cases, including room navigation, long content, dark overview, collections responsiveness and printing. It then exposed an obsolete expectation that the clinical page had no heading. That expectation now requires one banner, and all eight affected language/width cases passed in the focused navigation rerun. Earlier broad exploratory runs were stopped; they are not counted as completed suites.

Screenshots retained under `.local/verification/workspace-heading-banners/`:

- `reception-light-desktop.png`
- `doctor-light-desktop.png`
- `reception-dark-desktop.png`
- `doctor-light-phone.png`

Version remains `1.0.0`. This verification covers the frontend production build and browser fixtures; no installer or clinic-host acceptance was performed.
