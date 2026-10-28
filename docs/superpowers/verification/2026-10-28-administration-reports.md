# Administration reports development verification

Date: 2026-10-28. Scope: the three existing visits, queue and clinical administration reports; comprehensive development approved in the conversation.

## Delivered behavior

- Cairo-based Today, Yesterday, This week (Saturday start), This month and Last 30 days presets, custom applied dates, explicit refresh and last-updated timestamp. API, UI and exports share a 366-inclusive-day limit. Exports are disabled for unapplied/invalid periods and failed/updating snapshots.
- Visit metrics, zero-filled daily chart and accessible daily table; appointment/visit status and configured bilingual visit-type breakdowns.
- Queue metrics distinguish room sessions from unique first-entry waiting samples, including repeat room entries. Missing waiting samples display an unavailable value.
- Clinical diagnosis snapshots have bilingual names; staff activity and current/legacy vaccination registrations use searchable, sortable, paginated aggregate tables. Dose amounts remain separate across units, retain precision, and sort numerically. Modern administrations never acquire an invented stock quantity.
- Original registration periods retain the latest saved administration/history revision. Outside/history totals are separate from clinic administrations. Recommendations retain the existing latest-saved-revision timestamp semantics; their underlying query was deliberately left unchanged.
- Existing PDF/DOCX/XLSX infrastructure receives the applied report period; a daily-visits export was added. Export scope is explicitly independent of local table search and sorting. Each report retains its own access projection/export authorization.

## Verification

- `npm run build` passed (TypeScript and Vite); existing large-bundle advisory remains.
- `go build -trimpath -o .local/administration-reports-20261028/clinic-server.exe ./cmd/clinic-server` passed.
- Focused clinic/document report, access-projection, automatic-room-release and structured export tests passed. Regressions cover Cairo autumn and spring DST, zero-filled days, first wait/re-entry samples, saved diagnosis snapshots, vaccination revisions/cancellations/outside entries, configured type labels and malformed selected timestamps.
- Export regression preserves a `0.0001 ml` dose rather than rounding it to zero.
- Chromium/WebKit: 30 cases passed in the broad final run. Two additional dose-sort cases initially assumed ascending on a numeric column's first click; the expectation was corrected to verify descending then ascending, and both cases passed. All 32 selected cases have passed on the final source/build. One further Arabic/mobile alignment check passed.
- Browser coverage includes Arabic 390px and English 1440px views, presets/custom/invalid dates, period-bound download names/options, search/sort/pagination, empty/error states, midnight click-time presets, decimal dose sorting and unit search, and report-specific exports.
- Visually inspected final Arabic mobile visits and English desktop clinical screenshots; no page overflow. Table overflow remains contained and scrollable.
- Focused Prettier and Git whitespace checks passed.
- Independent read-only review found three correctness issues: spring-forward end boundary, stale preset date after midnight and fractional dose sorting. All were reproduced by regressions, fixed and rereviewed; no important scoped findings remained.

## Local activation and data retention

- Verified previous development process PID 15260, exact executable, `serve --dev`, initialized setup and loopback ownership before stopping it.
- Consistent SQLite snapshot and isolated startup preflight passed before activation. Original development data directory and runtime key were retained. Backup/rollback guards are recorded in `.local/administration-reports-20261028/activate-runtime.ps1`.
- Activated local development PID **9784** at `127.0.0.1:8080`; frontend and `/api/v1/health` return 200.
- Binary SHA256: `948F246120F85DB553C23423567BEE47CAC396309030707E8157E6C2EB7B60A4`.
- Served `index-C999XqV5.js` and `index-D-kZeNCK.css` match the tested build byte-for-byte.
- Strict before/after retention: **82 protected tables**, existing schema, **2 accounts**, **13 patients**, **18 visits**, settings and runtime key retained. SQLite integrity OK and no foreign-key errors.
- Local evidence: `.local/administration-reports-20261028/{progress.md,preflight-retention.json,runtime-retention.json,served-verification.json}` and `web/test-results/administration-reports-{final,dose-final,alignment}-20261028`.

No commit, push, installer build, production deployment or clinic-data edit was performed for this task. Existing unrelated workspace changes were preserved.
