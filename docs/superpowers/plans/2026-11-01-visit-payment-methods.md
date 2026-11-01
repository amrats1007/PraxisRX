# Visit payment methods implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development for independent catalog, UI and persistence tasks, with parent-owned integration using the interfaces below.

**Goal:** Manage main and optional child visit payment methods from an administration application and use them consistently in booking/registration and historical displays.

**Architecture:** Versioned `paymentMethods` settings and a contextual metadata read feed a shared frontend provider/selector. Existing payment-mode IDs remain protocol keys; persisted label snapshots retain historical names. Generalize registration metadata validation and paid-choice classification without changing ledger receipt behavior.

**Tech stack:** Go, SQLite migrations, React/TypeScript, existing application permissions, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-01-visit-payment-methods-design.md`

## Interfaces and ownership

- Backend catalog task: `internal/config/payment_methods.go`, auth/core settings/catalog/scoped-read integration, store schema upgrade. Types `config.PaymentMethods`, `PaymentMethod`, `PaymentSubmethod`; `DefaultPaymentMethods()`, `ParsePaymentMethods(json.RawMessage) (PaymentMethods,error)`, `(PaymentMethods).Resolve(mode,sub string,activeOnly bool) (ar,en string,ok bool)`, `IsPaidRegistrationChoice(mode string) bool`. Snapshot columns `payment_label_ar`, `payment_label_en` in `appointment_payment_choices` and `reception_refunds`; response fields `paymentLabelAr`, `paymentLabelEn`.
- Frontend catalog/UI task: model/provider, management application, selector and pure labels, route/catalog integration. Provider export `PaymentMethodsProvider`; hook `usePaymentMethods()` exposes catalog/loading/error/reload. `VisitPaymentChoice` retains mode/transferType, `onModeChange(mode:string,transferType?:string)` updates both fields atomically, accepts optional `recorded` value for inactive historical choices. Export `visitPaymentLabel(value,lang)` preferring snapshots and `isPaidVisitChoice(value)` for presentation. Parent owns form call sites and operational row/finance consumers.
- Parent integration: operations persistence/read projections/history; clinic collection/refund/export projections; all form payloads and display filters, focused end-to-end checks.

## Tasks

- [x] Backend catalog, contextual reads, permissions/CRUD/version tests, and lossless schema migration.
- [x] Administration editor and shared method selector/provider; bilingual, optional child, disabled-current and draft/conflict tests.
- [x] Replace cash-only coercions in registration/booking/approval/edit paths; persist/return snapshots; recognize paid custom methods in registration collections/refunds and labels/exports.
- [x] Run focused Go/browser checks, build and formatting, then review for authorization, historical compatibility, stale catalogs and omitted fields.

## Review focus

Unknown or disabled new IDs reject; unchanged disabled historical values retain snapshots. Root-only Transfer succeeds. Child/root mismatch rejects. Catalog edits respect application levels and locks. No payment choice creates a ledger receipt. Migrations preserve IDs and legacy transfer rows. Custom paid choices remain paid/refundable after rename/deletion. Omitted payment fields preserve prior choices. Catalog invalidation updates active forms without destroying drafts.

## Execution ledger

- User confirmed optional child selection. All other choices above are implementation decisions following existing patterns.
- Initial inspection confirmed cash-only frontend/server validation and constrained SQLite metadata columns, plus paid/refund assumptions requiring integration changes.
- Ruling: preserve this existing dirty workspace and do not commit or create a separate checkout; prior authorized work and concurrent edits must remain visible and intact. Implement independent file scopes against the interfaces above, then review the integrated feature.
- Completed with 58 focused browser checks across Chromium/WebKit, six Go package scopes, TypeScript, isolated production build, formatting and diff checks. Independent review corrections and exact commands are recorded in `docs/superpowers/verification/2026-11-01-visit-payment-methods.md`.
