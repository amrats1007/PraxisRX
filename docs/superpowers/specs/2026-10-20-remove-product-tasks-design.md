# Remove the product Tasks feature

The user requested complete removal of the Tasks feature, its business logic, and associated system surfaces, and a suitable replacement for the doctor-home task counter.

The replacement is **Patients in the room / مرضى في غرفة الكشف**, using the existing dashboard `inRoom` count. Remove task pages, navigation, forms, draft state, notifications, clinical post-task controls, rules, grants, application catalog entries, task endpoints, automatic generation, completion, booking authority, cancellation/reopening side effects, dashboard and merge projections.

Preserve ordinary appointments, booking requests, existing task-origin appointments, clinical records and amendments, followup medical instructions, vaccination recommendations and direct administration with inventory accounting, room entry/exit, financial records, patient merges, and unrelated working-tree changes.

Fresh databases must contain no task tables. Existing databases need an atomic, idempotent retirement migration dropping task_booking_history, task_appointments, and tasks, removing taskRules and obsolete task grants/application states, and cleaning derived command application/permission metadata. Keep immutable clinical bodies, audit, command receipts, and historical JSON provenance intact. Retired endpoints/actions must not execute through replay. Take a consistent full backup before upgrading the live development database.

Product version remains 1.0.0 and the existing schema-version convention remains unchanged. No commit, push, installer publication, or installation is requested.

Acceptance requires successful fresh/legacy storage tests, clinical signing/finalization and direct vaccination tests, ordinary booking/cancellation/restore/merge tests, removed-route and authorization tests, frontend type/build/format checks, affected browser checks in Arabic and English, final independent review, and a retained-data development restart.
