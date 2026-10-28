# Administration reports development

The user approved comprehensive development after the proposed scope: ready-made date periods, clearer visit/attendance/queue metrics, searchable/sortable tables, period-matched exports, and current vaccination-registration support. Implement in the existing Arabic/English clinic application.

Keep the three existing report applications and their independent access. Add a shared report interface with Cairo-based periods, an explicit apply action for custom dates, refresh, readable number/time formatting and useful missing/empty/error states. Visits show attendance/booking metrics, a daily activity chart/table and status/type breakdowns. Queue reports distinguish room sessions from waiting-time samples. Clinical reports show localized saved diagnoses, clinical activity by staff and current/legacy vaccine registrations.

Use the current snapshot API and existing PDF/DOCX/XLSX exporters. Add aggregate daily/status/type visit data in the same read transaction. Date grouping follows Africa/Cairo, including DST, and daily series includes empty dates. A repeated room entry is another session but not another first-wait sample. Zero samples show an unavailable average rather than an observed zero wait.

Diagnosis reports must include current catalog-backed diagnosis snapshots. Vaccination reports must include current administration records and latest saved revisions; retain historic stock-backed vaccinations, keep outside/history registrations distinct, and never total incompatible dose amounts/units. The reporting period for a vaccination registration uses the original registration date, with the latest saved details.

Table search and sorting operate within each complete aggregate table. Export controls explicitly export all records of the applied period, independently of table-local search. Add a daily-visits export. Preserve existing export types, access checks and report limits. Do not restore retired finance/stock administration groups or clinical approval workflows.

Implementation choices: extend the existing report snapshot, extract the report UI from communication.tsx, use dependency-free accessible charts and shared responsive styles. This offers richer reports without changing routes or adding a parallel dashboard system. Keep all existing clinic data and unrelated workspace edits; no commit, push, installer or production deployment is requested.
