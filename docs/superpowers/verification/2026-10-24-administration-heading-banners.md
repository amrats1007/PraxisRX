# Administration application heading banners, 2026-10-24

The user's annotated `نفذ` approves the previously shown administration heading concept. The parent heading in `AdministrationApplication` now opts into the existing shared banner and uses the existing home-button appearance, labelled `العودة إلى الرئيسية` / `Back to home`. Its handler still returns to the administration directory. The shared banner CSS includes the administration workspace only when the heading explicitly enables the banner.

Titles, descriptions, icons, fonts, breadcrumbs, tabs, suppressed child headings, routes, permissions and data behavior are preserved. The administration directory and guardian headings retain their prior presentation. Existing unrelated work and PraxisRX `1.0.0` are preserved.

## Verification

- Red evidence: the updated Arabic administration heading assertion failed against the previous build because the heading had a transparent background. Log: `.local/administration-heading-banners-red.txt`.
- `npm run build`: passed TypeScript and Vite production build. Assets: `index-UzTMJS0_.js`, `index-BMUiWeZO.css`. The existing large-chunk advisory remains. Log: `.local/administration-heading-banners-build.txt`.
- Selected existing heading and hours navigation checks: initial Chromium/WebKit run **21 passed, 3 failed** of 24. Two failures were a new incorrect test expectation for the existing English administration directory title (`Administration workspace` rather than `Administration`); the expectation was corrected. The remaining unchanged WebKit Arabic reception test reached its 90-second test timeout during the concurrent run.
- Corrected English administration cases: **2/2 passed**, Chromium and WebKit, desktop and phone across all listed administration routes and return navigation. Log: `.local/administration-heading-banners-english-final.txt`.
- Unchanged WebKit Arabic reception case, isolated with one worker: **1/1 passed** in 33.5 seconds. Log: `.local/administration-heading-banners-assistant-final.txt`.
- All **24 unique selected cases** therefore have passing results across the initial run and targeted reruns; this is aggregate verification, not a single clean 24-case run. Initial log: `.local/administration-heading-banners-verified.txt`.
- Scoped Prettier check and `git diff --check`: passed.
- Current Vite development module and stylesheet return HTTP 200. The served administration module includes `banner: true` and `administration-back page-heading-home`. Source edits are available at `http://localhost:5173/staff/admin/clinic` without restarting the existing backend.

## Visual review

Approved reference: `C:/Users/amrat/.codex/generated_images/01a16b1d-0f8c-7dd2-9641-f93a6c537eb0/exec-07e1cde8-00e4-4fe8-985e-31c7182b34c6.png`.

Reference and actual production-build captures were opened together. The rounded border, teal top edge, subtle gradient, right-aligned Arabic title/icon and opposite return button match the approved outer-frame treatment. Existing product typography and content density are retained; the reference is 2025 px wide and actual desktop verification uses a 1440 px viewport. On the 390 px phone viewport the button wraps onto its own row. No horizontal overflow was observed. Breadcrumbs and tabs stay outside the frame; services retains no duplicate child heading. Desktop and phone dark captures were also opened and inspected with readable text/button contrast.

Stable evidence under `.local/verification/administration-heading-banners/`:

- `clinic-desktop.png`
- `clinic-phone.png`
- `clinic-desktop-dark.png`
- `clinic-phone-dark.png`

The browser captures use synthetic fixtures with the current production build. The live in-app preview opened at the staff login page and was closed without changing authentication or clinic data. No installer, deployment or clinic-device acceptance is claimed.

final result: passed
