# Task 2 administration frontend report

Status: complete; final integrated build and whole-feature review belong to root.

Final integrated outcome and review fixes are recorded in `2026-10-23-notification-administration-verification.md`. The verification below describes this worker's intermediate run; the final record supersedes it.

Implemented the approved workflow application `notifications` / الإشعارات with five internal tabs and one persistent draft. General controls include master/portal/channel/own-action switches, overnight Cairo quiet hours, temporary mute with channel scope, duration, volume, local sound preview and explicit draft presets. Event rules use only the server catalog and provide category/event inheritance, search, selection and field-specific bulk editing. Recipient exceptions support workspace roles, access roles and safe paginated account lookup, all/category/event selectors, per-field inheritance and removal. Draft simulation sends only the preview policy request; local visual/audio previews create no notification delivery. Decision history supports cursor pages, event/recipient/decision/Cairo-date/read/presentation filters and safe server labels/reasons/read status/policy version.

The editor preserves dirty drafts across tabs, normal refreshes, rejected saves and optimistic conflicts. It prevents writes under read-only application access, application closure, data closure or unresolved reads. Successful PUT snapshots cannot be rolled back by older in-flight GET data. Cancel discards changes and ends edit mode. Account IDs appear only as select values/API selectors, never user-facing labels. Access-role inheritance is labeled as a common base because exact workspace-role inheritance requires a chosen account; account simulation is authoritative.

## Files

- New `web/src/notification-settings.tsx`, `notification-settings-model.ts`, `notification-settings.css`.
- Administration/permission/gate/resource metadata: `administration-model.ts`, `settings.tsx`, `permissions.ts`, `application-access.tsx`, `event-scopes.ts`, `page-heading.tsx`.
- Browser coverage: new `web/tests/notification-settings.spec.ts`, and additions to `web/tests/helpers/application-access-fixture.ts` and `administration-applications.spec.ts`.
- Directory expectations now include 43 applications. Two stale pre-existing fixture assertions were updated to current administration header text and the existing Clinic holidays tab.

## Verification

- Red test before UI implementation: the English draft/save scenario failed because `.notification-settings` did not exist.
- TypeScript `tsc -b web/tsconfig.json`: passed after implementation.
- Separate Vite production build: passed at `.local/notification-admin-build`; main `web/dist` was not changed by this worker. Existing large-chunk warning remains.
- Notification administration Chromium: **14/14 passed** (19.6s).
- Notification administration WebKit: **14/14 passed** (49.8s).
- Directory count/search/all-43-card canonical navigation Chromium: **3/3 passed** (18.9s).
- Tests cover Arabic/English, 1440px desktop/390px mobile in light/dark, draft persistence/conflict/error/cancel, bulk editing, role/account exceptions, paginated account/history APIs, complete server-side history filters, denied browser audio, local preview without sends, preset save separation, denied application access, read-only application access and both closure gates.
- Inspected Arabic dark mobile and English light desktop screenshots: readable hierarchy and no horizontal overflow. Screenshot outputs for all language/theme/viewport combinations are in `.local/notification-admin-chromium` and `.local/notification-admin-webkit`.
- After the last separate build/tests, a copy-only qualification was added for access-role common inheritance and unavailable-account inheritance. Root's final build should include this source change.

## Coordination

- Backend confirmed canonical lock: `notifications` / `setting` / `notifications`.
- Backend policy event: `notification.policy.update`; frontend scopes are `notification-settings` and `notifications`.
- Additive history contract agreed with backend: `read=read|unread`, `presentation=quiet|muted`, DTO `presentationStatus=normal|quiet|muted`; date-only from/to are expanded by server in Africa/Cairo including the entire to-date.
- Local audio uses root's `previewNotificationSound(volume): Promise<boolean>` export.
- No commits, push, installers or version change. No other agent's notification presentation/live or Go/SQL ownership was changed.
