# Current application catalog and retired business verification

Date: 2026-10-31

## Resulting behavior

- Backend role/application catalogs and frontend role management consume the shared `internal/core/application_manifest.json`. Administration rows derive from the actual administration registry. Every frontend build checks that the registry and shared manifest agree (30 current administration applications).
- Removed payment channels, refund-policy configuration, inventory products/receipts/containers/reconciliation/movements/expiry alerts and inventory reporting from active catalogs, permissions, settings, routes, screens and API contracts.
- Transfer reporting, review, verification, channel configuration and new transfer payment choices are removed for staff and guardians. New choices accept cash or unpaid. Existing historical choices remain pinned unless explicitly changed to a current choice.
- Existing confirmed receipts/refunds, archived proofs and vaccination labels/provenance remain readable. Current vaccination schedules, documentation, corrections and clinical reports remain available. Archive tables are inert; no data purge was performed.
- Retired commands are rejected before both execution and saved-receipt replay. New vaccination records/revisions cannot introduce inventory provenance. Existing provenance remains immutable while clinical details can be corrected.
- Retired notification rule targets are omitted from current settings without rewriting historical policy versions. Generic new guardian proof uploads are unavailable; conversation attachments retain membership/binding checks and archived proof reads retain financial-access checks.

## Checks completed

- Independent integration review identified historical booking-choice preservation, provenance on all vaccination revision kinds and cached command replay. Each received a failing regression test followed by a passing fix. The final independent read-only review reported no remaining important issues.
- A catalog invariant caught the obsolete `payments.verify` edit requirement before its removal. A contract invariant caught seven unreferenced retired command schemas before their removal. Both checks passed after the changes.
- Chromium: 60 role/scope/guardian/messaging/read-permission cases passed. A later 19-case bilingual integration run passed, covering outdated catalog responses, editable/protected roles, messages without role grants, current payment choices and unchanged/replaced historical transfer bookings. Four catalog cases also passed on the subsequent frontend build.
- Initial full Go run exposed old retirement expectations/fixtures and the generic guardian proof-upload authorization gap. These were fixed and rechecked; the final affected-package run is recorded below.
- Frontend production build and the build-time application registry check passed. Final bundle/runtime details are recorded below.
- `git diff --check` passed; Git emitted only line-ending conversion notices.

## Final verification

- Final affected Go packages passed: app (99.028s), auth (72.664s), clinic (26.113s), core (22.415s), documents (42.820s), notifications (cached). Operations passed on its final rerun (81.643s), after replacing the old test expectation that `payments.verify` could still enter reception preferences with an explicit 403 expectation. The same test rejects retired pending-transfer saved filters. Logs: `.local/current-application-catalog-20261031/go-affected-final.log` and `go-operations-final.log`.
- Final contract checks passed after removing seven unused retired command schemas (0.821s). The new no-retired-permission catalog invariant also passed (0.363s).
- The final standard frontend build passed (1,924 modules), producing `/assets/index-CgK3ZZfj.js` and `/assets/index-8O83-ekR.css`. All 19 focused bilingual Chromium checks passed again against this exact published bundle (37.8s). Output: `.local/current-application-catalog-20261031/browser-final-published`.
- Final development executable built successfully: `.local/current-application-catalog-20261031/clinic-server.exe`.
- Activated only the verified isolated development runtime, PID 19520, with the existing `--dev`, loopback `127.0.0.1:8080`, `.local/dev/accounts-20261015/clinic` data and sibling backups. Runtime metadata retains the previous executable and PID for rollback.
- Readiness checks: staff messaging requires login (401); retired stock, transfer-report and vaccine-options routes return 404; embedded frontend and Vite return 200 and the embedded bundle matches the final build. The public OpenAPI contract contains no retired routes. Guardian requests encounter the pre-existing global `guardian_portal_disabled` gate (403) before route dispatch; authenticated enabled-portal fixture checks separately prove the retired guardian routes return 404.
- The initial activation smoke expected 404 before the guardian portal gate; its automatic rollback restored the previous executable. After checking the owning gate implementation, readiness accepts only that exact disabled-portal error for guardian paths and also checks the public contract. No portal setting was changed.
- The initial full Go invocation was not rerun wholesale after its old expectations were corrected; the affected packages and added invariants were rerun as above. No claim is made about additional browser engines or every unrelated browser suite.

## Scope boundaries

No commit, push, installer execution, production installation, credential exposure or production-data deletion. Existing unrelated working-tree changes were preserved.
