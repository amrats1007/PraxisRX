# Clinical summary history implementation plan

**Goal:** Show current-visit notes, complaints and measurements, the patient's latest diagnosis and treatment plan, and read-only history actions for the four requested clinical categories when multiple entries exist.

**Spec:** The user's five requirements in this chat, followed by the instruction that the four visible history buttons read **الكل** / **All**. Specific names remain in modal titles. Retain the existing single-line previews and full-text View action. No note archive was requested. Complaint and measurement history is grouped by visit; multiple measurement fields in one visit count as one recording. Diagnosis and plan revisions remain stored, while current versions determine the overview and history count.

**Architecture:** Reuse the existing patient-scoped records and visit resources, pagination, permission checks and Modal. Add shared current-record selection and history rendering. The current visit remains authoritative for intake and never falls back to another visit. No backend writes, schema changes or installer work.

**Tech stack:** React, TypeScript, existing CSS tokens and Playwright.

## Constraints and review focus

- Preserve patient-family scope supplied by the API, and avoid mixing stale data between selected patients or visits.
- Respect clinical and intake read rights. History navigation must not issue mutations.
- Reconcile revisions and visit versions; don't count a replaced source record as a separate diagnosis or plan.
- Find multiple valid entries beyond the first page, preserving error/retry and load-more behavior.
- Preserve false/zero and saved measurement values, units and linked values. Production has no per-visit field-definition snapshots; use available current labels or raw keys for retired fields. Completed/historical visits must not depend on today's preparation queue.
- Keep RTL, phone layouts, keyboard focus and the existing one-line design.

## Implementation

- [x] Add focused browser cases for latest patient records, current-visit intake, conditional history buttons, complete dated history, pagination, permissions and patient changes; confirm failure against the prior build.
- [x] Add `clinical-summary-history-model.ts` for record/visit reconciliation and meaningful measurement entries, with focused model coverage.
- [x] Add `clinical-summary-history.tsx` for conditional read-only history dialogs and pagination scanning; extend `ClinicalSummaryValue` with a compact action slot.
- [x] Update encounter summaries to use patient-wide diagnosis and plan records, and attach history actions.
- [x] Reuse the existing visit history in the patient summary for complaint and measurement archives, preserving current-visit values and available definitions.
- [x] Verify build, focused old/new browser cases and formatting, review the scoped changes independently, and address material findings.

**Validation:** The prior build failed the new latest-patient-plan expectation. The final build passed, along with 69 focused Chromium/Firefox/WebKit cases covering the new history dialogs and prior compact-summary, permission and current-note behavior. Independent review confirmed the history renderer no longer uses the queue-only preparation endpoint. Development Vite serves the updated `الكل` module successfully.

**Execution:** Inline in the current checkout, preserving existing work. A read-only reviewer is used after implementation, as instructed by the requesting-code-review skill.
