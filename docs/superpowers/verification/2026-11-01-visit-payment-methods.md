# Visit payment methods verification

User decision: a main method is sufficient; choosing a submethod is optional.

## Delivered behavior

- Administration → Clinic & booking → Payment methods manages ordered bilingual main methods and optional children, including enabled flags and independent create/manage/delete permissions.
- Unpaid remains a fixed choice outside the editable catalog. Initial catalog is Cash and Transfer, with InstaPay and Electronic wallet children.
- Booking, direct arrival, approval, registration edits, and method edits use the shared catalog. Root changes clear the child atomically. Exact saved inactive choices remain retainable; new invalid choices reject.
- Bilingual names are recorded with visits and refunds. File details, reception lists, history snapshots/change sides, collections, printing, and Excel prefer saved names.
- Custom paid choices are included in registration balances/refunds; recording a choice creates no ledger receipt, charge, or allocation.
- Schema upgrade preserves legacy choices and label meanings. Catalog changes cannot rewrite old visit/refund snapshots.

## Verification

- Go config/auth/core/store: `go test -p 2 ./internal/config ./internal/auth ./internal/core ./internal/store -run 'PaymentMethods|PaymentMethodMigration|ReceptionSchema' -count=1` passed, including catalog validation, contextual reads, version conflicts, initial create level2, closed no-op normalization, nested CRUD/locks and migration preservation.
- Go operations: `go test -p 2 ./internal/operations -run 'ManagedRegistration|RegistrationPayment|DisabledTransfer|VisitPayment|VisitRegistration|VisitEventTimeline|Reception.*Payment' -count=1 -timeout=120s` passed after the final change-side metadata addition.
- Go clinic: `go test -p 2 ./internal/clinic -run 'Managed|Collections|ReceptionRefund' -count=1 -timeout=120s` passed, including custom and root-only methods, refund snapshots and bilingual XLSX names after catalog removal.
- Frontend catalog editor/model/selector: 14 Chromium + 14 WebKit checks passed.
- Registration/booking payment choices: 24 Chromium/WebKit checks passed, including root-only Transfer and a custom child, without ledger side effects.
- Timeline labels: 6 Chromium/WebKit checks passed, including bilingual snapshots and both sides of edits; unknown audit fields remain excluded.
- TypeScript passed after the integrated timeline changes. Scoped diff checks and formatting passed.
- Final `npm run build -- --outDir ../.local/visit-payment-methods/build-final` passed with 31 matching administration applications and 1960 transformed modules. Existing bundle-size advisory remains; no build error.

## Review corrections

Read-only independent review found that the frontend timeline filter discarded snapshot labels and that nullable child arrays could remain unnormalized in stored settings. Both were corrected and covered by focused checks. Scalar timeline change values remain compatible; optional beforePayment/afterPayment metadata carries the saved names.

Early native compiler/bundler checks stalled inside the sandbox. The focused checks were rerun with reviewed escalation on isolated fixtures. No clinic service restart, live data write, commit, push, installer generation, or external deployment was performed.

## Later local activation after the user reported the missing card

The browser showed only 30 administration applications, and the running development executable was still `.local/visit-event-table-runtime/runtime/clinic-server.exe`. Its payment-methods endpoint returned 404, while an existing staff metadata route returned 401, confirming that the running backend lacked the feature.

Rebuilt `web/dist` and `.local/visit-payment-methods/runtime/clinic-server.exe`, made a verified SQLite backup plus a stopped-process data-directory snapshot, then updated the same loopback development instance and metadata. The payment route now returns the expected unauthenticated 401, public clinic health returns 200, SQLite integrity is `ok`, the payment snapshot columns exist, and counts for patients, users, appointments, visits, payment choices and registration refunds match before activation.

Current authenticated-page visual verification could not be completed: Computer Use stopped because it could not confidently determine the Windows browser URL. No further UI automation was attempted after that restriction. The user can refresh administration or open `/staff/admin/payment-methods`.
