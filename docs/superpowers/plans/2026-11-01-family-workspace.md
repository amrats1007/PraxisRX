# Family Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax for tracking.

**Goal:** Deliver the approved comprehensive improvement of all eight Family workspace pages.

**Architecture:** Keep current APIs, access checks and command semantics. Add focused family components and scoped CSS; reuse clinical, financial and account components with conservative guardian branches. Share patient identity and selection patterns through `guardian-patient-context.tsx`.

**Tech Stack:** React 19, TypeScript, existing Lucide icons/CSS tokens, Playwright synthetic API fixtures.

**Spec:** `docs/superpowers/specs/2026-11-01-family-workspace-design.md` — approved by the user with “اعتمد التطوير الشامل وابدأ التنفيذ”.

## Global Constraints

- Arabic RTL and English LTR; use existing date/currency formatters and design tokens.
- Preserve unrelated existing worktree changes. Do not commit, push, restart or change clinic data.
- Booking requests remain unconfirmed until clinic approval; retain cancellation/version/idempotency behavior.
- Family access remains bound to current verified original identities; no clinical editing or new payment services.
- Verify 320, 390, 768 and 1440px layout; real build with synthetic API fixtures.

## Review Focus

- Back/Forward with two different patients must restore the correct patient, especially finance/documents/booking.
- Patient-fetch errors must stay errors and must not look like missing verification.
- Second-page patients and older documents/messages/payments remain reachable; no false totals.
- Shared components preserve staff behavior and guardian document independence.
- Profile identity refresh, password/policy gates and revoked links remain correct.

### Task 1: Family foundation, home and records (root)

**Files:** create `web/src/guardian-patient-context.tsx`, `web/src/family-workspace.css`; modify `main.tsx`, `guardian-home.tsx`, `guardian-home.css`, guardian branches in `clinical.tsx`; test `guardian-workspace.spec.ts` and new `family-workspace.spec.ts`.

**Interfaces:** `GuardianPatientSummary({ patient?: Row, children?: ReactNode })` presents only known identity; `GuardianSelectionEmpty()` offers an accessible choose-patient instruction. Shared styling is scoped under `.family-workspace`; selectors/headers use `.guardian-patient-summary`.

- [x] Add behavioral tests for document navigation from child, no completed-request duplication on home, and structured test results.
- [x] Run meaningful regression tests against baseline to observe missing behavior.
- [x] Implement shared identity/empty presentation, shell descriptions and family styling; compact home and add document/chat child actions; render structured test results readably.
- [x] Run focused tests plus guardian saved-record tests and inspect screenshots.

### Task 2: Children and appointments (worker A)

**Files:** create `web/src/guardian-children.tsx`, `guardian-children.css`, optional `guardian-booking-requests.css`; modify `guardian-booking-requests.tsx`; create `web/tests/guardian-children.spec.ts`; extend `guardian-booking-requests.spec.ts`.

**Interfaces:** export `GuardianChildren(): ReactElement`; root wires its import in main. Consume `GuardianPatientSummary` from Task 1 if useful. Do not modify `communication.tsx` or `main.tsx`.

- [x] Add a test with one linked patient plus the completed original request and one pending request; assert exactly one linked identity with separated request history and explicit edit action.
- [x] Add a pagination test asserting one load-more control, and booking no-slots/selected-slot state tests.
- [x] Observe regression failures before implementation.
- [x] Build patient cards with explicit contact edit, separate pending/history, collapsible registration form; retain API/version semantics and loaded-page access.
- [x] Improve booking hierarchy and empty slot/holiday/error states; remove duplicate More, add `aria-pressed` to slots, and synchronize history patient context conservatively.
- [x] Verify focused browser cases in Arabic/English and existing booking request tests.

### Task 3: Documents and accounts (worker B)

**Files:** modify `guardian-documents.tsx`, `finance.tsx`; create `guardian-documents.css`, `guardian-finance.css`, `web/tests/guardian-services.spec.ts`.

**Interfaces:** consume shared `GuardianPatientSummary`; existing `workflowContext`/`updateWorkflowContext` carries `{patientId, patientName, visitId}`. Root provides shell CSS and import. Do not modify main/communication/clinical.

- [x] Add Back/Forward tests for two patients on documents/finance, and document context, empty selection and download error cases.
- [x] Add a refund history test proving selection of an older payment without leaving the refund form, plus empty refunds.
- [x] Observe missing behaviors on baseline.
- [x] Implement document context sync, clear selection/loading states, useful issued-document cards, guarded downloads and pagination.
- [x] Fix family finance history context and stale mutation selection; improve balance hierarchy and narrow layout, old payment reachability and refund empty states. Preserve staff accounting behavior.
- [x] Run services regression tests and existing guardian documents/account checks.

### Task 4: Conversations and unified profile (worker C)

**Files:** modify Chat/Conversation/Profile only in `communication.tsx`, `account-profile.tsx`; create `guardian-chat.css`, `web/tests/guardian-chat-profile.spec.ts`.

**Interfaces:** `Profile` accepts optional `onUpdated: (profile: Row) => void`, `onAuthUpdated: (result: Row) => void`, `workspace: string` and reuses AccountProfile. Root wires these props via Content. Do not modify legacy GuardianChildren in communication, main or other workers' files.

- [x] Add tests for a second-page patient, a child fetch error, required staff recipient validation, conversation search and patient context.
- [x] Add profile address save/cancel and immediate identity update tests.
- [x] Observe regression failures before implementation.
- [x] Add guardian search, patient-aware creation and conversation identity; use State pagination/error handling; avoid submission with zero recipients and avoid stale recipients after switching patient.
- [x] Reuse AccountProfile for guardian Profile, expose address only for guardians and preserve omitted address semantics for existing callers.
- [x] Verify guardian conversation creation/send with synthetic responses and shared staff chat/account regressions.

### Task 5: Integrate and review (root)

- [x] Confirm all worker diffs meet their task, resolve integration issues and remove unused legacy family code only when safe.
- [x] Build, run formatting/diff checks and focused Chromium/WebKit suites. Browser setup failures are environmental and must be resolved before treating tests as evidence.
- [x] Capture and inspect all eight family pages in both languages, narrow/wide layouts and dark theme; fix observed overflow/readability issues.
- [x] Dispatch an independent final review of the task-specific files. Address actionable findings and rerun affected checks.
- [x] Record final evidence and limitations in `docs/superpowers/verification/2026-11-01-family-workspace.md`.

## Execution ledger

- Approved scope: comprehensive current Family journey; user has no additional issue priority.
- Ruling: work in the current checkout to integrate the substantial existing uncommitted product changes; no Git metadata mutation or copying unrelated work into a new worktree. Preserve a task baseline under ignored `.local/family-workspace/` for review.
- Preflight: Task 1 produces shared identity component consumed by Tasks 2–4; exact signature above. Task 1 owns main/shell/home/clinical; Task 2 owns separate children/booking; Task 3 owns documents/finance; Task 4 owns communication/account. No concurrent file ownership conflicts.
- Baseline build passed. Initial Playwright launches failed because browser lookup resolved into sandbox AppData with no installed executable; resolving browser path before relying on results.

- Completion: all five tasks complete; full build, formatting and diff checks passed; 106 Family checks (Chromium/WebKit), 15 account/security, 8 current messaging and 2 visual journeys passed. 80 screenshots saved. Four legacy staff redirect checks remain documented outside this passing scope. No commit, push, deployment or clinic-data changes.
