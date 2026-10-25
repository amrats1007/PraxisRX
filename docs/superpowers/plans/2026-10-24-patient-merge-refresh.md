# Patient merge refresh implementation

> Execute with `superpowers:executing-plans`, inline in the current session, followed by independent read-only review.

**Goal:** Improve the approved merge sections and accurately confirm the preserved identity linkage.

**Architecture:** Shared patient badges and a separate paginated scheduling reader; the existing transactional merge and review-token rules remain authoritative.

**Tech Stack:** React, TypeScript, Go, SQLite.

Approved design: `docs/superpowers/specs/2026-10-24-patient-merge-refresh-design.md`.

Use the existing React/TypeScript components and Go/SQLite service. Implement inline, followed by independent read-only review. Preserve unrelated working changes and all existing clinic data.

- [x] Reproduce the post-success error with a realistic merged-source preview response and assert no second merge. Stop active preview reads after a confirmed result, handle live invalidation/re-entry safely and retain uncertain-command recovery.
- [x] Add an authorized, paginated read-only `GET /staff/patients/{id}/merge-visits?targetId=...` endpoint. Return scheduling metadata for visits (open and closed) and bookings from both original identity families, with booking/visit de-duplication and public original file numbers. Keep clinical/financial/private guardian fields out. Preserve existing review/conflict token semantics. Add API coverage for pagination, alias ownership, permissions and unchanged data.
- [x] Reuse the approved file icon and `PatientSearchResult` in possible duplicate cards. Improve selection/comparison references, family decision cards and centered empty state; show Merge reason once. Add a responsive linked-visits component with status/date/type/owner/priority badges and page controls under the requested heading.
- [x] Run red/green regression checks, appropriate Go package suites and Chromium/WebKit merge checks from an immutable frontend build. Check RTL/mobile/dark screenshots, keyboard behavior and geometry. Obtain a scoped independent review and resolve material findings.
- [x] Rebuild embedded assets/server, exercise the compiled binary with synthetic data, and refresh the recorded development service only after a consistent backup and retention comparison. Confirm source file 2 still references file 1, all original data remain, and no real merge was repeated. Document results and runtime/browser boundaries.

Verification: [patient merge refresh](../verification/2026-10-25-patient-merge-refresh.md).

Review focus: confirmed merges must not trigger source-active reads; uncertain results must retain the same idempotency key; a new pair must not inherit completion; linked booking metadata must appear once even after attendance; independent read/merge grants must both be required and pagination must not expose another family.
