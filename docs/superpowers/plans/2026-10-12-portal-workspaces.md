# Portal Workspaces Implementation Plan

**Goal:** Deliver cohesive role-specific operational and administrative workspaces and improve guardian and staff entry.

**Architecture:** Existing staff/guardian authentication and capability checks remain authoritative. React modules share explicit in-memory workflow context and permission-aware navigation; optional role metadata defines the default workspace.

**Tech stack:** Go, SQLite, React, TypeScript, existing Lucide icons and CSS tokens.

**Spec:** ../specs/2026-10-12-portal-workspaces-design.md

## Constraints

PraxisRX spelling and version 1.0.0; preserve local edits; no production state writes; maintain existing permission dominance, policy/password gates, signed guardian visibility and separate visit completion states.

## Review focus

Direct forbidden links must canonicalize without mounting protected resources. History must preserve workspace identity. Role metadata must not grant capabilities. Live room updates must not force admin navigation. Switching must retain clinical drafts and child/visit ownership.

## Tasks

- [x] Shell/navigation: write role and deep-link browser regression tests, implement workspace-model.ts, administration-home.tsx, workspace-shell.css and main.tsx integration, verify routing/history/access/live behavior.
- [x] Account metadata: add optional role persistence, validate create/access changes and actor serialization, retain transaction authority and grant dominance. Add Go regressions and role-aware account setup presets and grouped permissions.
- [x] Staff operations: implement staff-home.tsx with existing dashboard APIs; integrate booking/intake/clinical/results/payment handoffs through optional AppContext navigate(page, context). Gate individual mutations, retain drafts and separate finalization/room exit.
- [x] Guardian/entry: implement guardian-home.tsx with actual children and today's appointments; improve portal login introductions; preserve registration and mandatory gates. Add mocked guardian browser regressions.
- [x] Integration: review all changes, run build, focused browser tests across supported engines and auth/store/core/operations/clinic/app tests (finance lives in clinic). Inspect actual rendered Arabic/English desktop/mobile screens and document limits.

Implement tasks concurrently in disjoint files, then integrate and review. No commit or deployment is required by this request.

## Verification on 2026-10-12

- `npm.cmd run build`: passed TypeScript and production Vite build. Existing bundle-size advisory remains; no build errors.
- Seven focused browser suites: 159 passed across Chromium, Firefox and WebKit. Covers role isolation, authorization, history, live updates, draft ownership, guardian gates, account presets and Arabic/mobile presentation.
- `clinic.spec.ts` against the embedded Go development server at `http://127.0.0.1:8080`: 10 passed on Chromium using isolated synthetic data. The full two-session appointment, attendance, clinical signing, separate room exit, assistant task, receipt and administrative refund journey passed.
- Go packages auth/store/core/operations/clinic/app: passed. Includes role authority/session revocation, legacy command compatibility, wildcard preservation boundaries, vaccine projection and signed-task stock consumption.
- Independent review led to fixes for explicitly cleared clinical selection, write-only clinical access and registration Back. Rendered guardian mobile, staff clinical and administration screens inspected.

These checks establish local source/build and development integration behavior. They do not establish installed clinic-host or installer acceptance; no production deployment or version change was performed.
