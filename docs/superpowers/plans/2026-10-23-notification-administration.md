# Notification Administration Implementation Plan

> For agentic workers: execute the specified independent server and administration-UI domains under superpowers:dispatching-parallel-agents, then integrate and review the whole result. Preserve all unrelated dirty work; no commits, publication, installer changes or version bump.

**Goal:** Implement the approved administrative notification policy, persisted delivery/history, and in-app bell, visual and sound presentation.

**Architecture:** Keep the authorized WebSocket stream separate from notification delivery. A central Go catalog/policy evaluator and replayable per-user delivery read model provide administration APIs and a paginated recipient feed. React uses these APIs for the administration application and transient presentation.

**Tech stack:** Existing Go/SQLite and React/TypeScript/CSS, Playwright; no external service or dependency.

**Spec:** `docs/superpowers/specs/2026-10-23-notification-administration-design.md`, explicitly approved by user.

## Global constraints

- Arabic first; `لا توجد بيانات...` and `جار تحميل البيانات...` for standard states.
- Version `1.0.0`; Cairo server time; full privacy/application/data-lock authorization.
- Muting notifications must not mute data refreshes or security/session events.
- Save prospective rules at a serialized outbox boundary; preserve historical delivery and legacy bell baseline silently.
- Browser sound requires interaction; no background push or external delivery.

## Shared JSON contract

```ts
type Channels = { bell: boolean; popup: boolean; sound: boolean };
type NotificationRule = {
  id: string;
  scope: "all" | "category" | "event";
  target?: string; // category ID or action; empty for all
  recipient: "everyone" | "workspaceRole" | "accessRole" | "account";
  recipientId?: string; // admin/doctor/assistant/guardian, role ID, or account ID
  enabled?: boolean;
  bell?: boolean; popup?: boolean; sound?: boolean; includeOwn?: boolean;
};
type NotificationPolicy = {
  enabled: boolean;
  portals: { staff: boolean; guardian: boolean };
  defaults: Channels & { includeOwn: boolean };
  quiet: { enabled: boolean; start: string; end: string };
  mute: { until: string; allChannels: boolean };
  presentation: { durationSeconds: number; volume: number };
  rules: NotificationRule[];
};
type CatalogEvent = { id: string; category: string; titleAr: string; titleEn: string; descriptionAr?: string; descriptionEn?: string };
type Category = { id: string; titleAr: string; titleEn: string };
type AccessRole = { id: string; nameAr: string; nameEn: string };
type Recipient = { id: string; name: string; username: string; portal: string; workspaceRole?: string; accessRoleId?: string };
```

- `GET /staff/notification-settings` → `{version, policy, catalog: CatalogEvent[], categories: Category[], roles: AccessRole[], serverNow}`.
- `PUT /staff/notification-settings` body `{version, policy}` → same shape. Use version 1 for persisted initial defaults. Reject unknown/invalid/conflicting rule scopes and recipient identifiers.
- `GET /staff/notification-settings/recipients?search=&offset=0&limit=30` → `{items: Recipient[],hasMore:boolean}`. Return selected account labels through lookup IDs if needed (`ids=id1,id2`), without broad account write access. Selected-ID queries are batched at 100 IDs with explicit `limit=100&offset=0`, including policies with up to 2,000 account exceptions.
- `POST /staff/notification-settings/preview` body `{policy,action,recipientId}` → `{delivery:Channels,reasonAr,reasonEn,serverNow}`. Policy simulation only; no actual notification or claim.
- `GET /staff/notification-settings/history?before=&limit=30&action=&recipientId=&decision=&from=&to=&read=&presentation=` → `{items:[{id,eventId,action,titleAr,titleEn,recipientName,createdAt,decision,reasonAr,reasonEn,read,policyVersion,presentationStatus}],hasMore,nextBefore}`. Decisions use `delivered` / `suppressed`; `read=read|unread`, `presentation=quiet|muted`, and `presentationStatus=normal|quiet|muted` retain structured filters. Cairo date-only end bounds include the entire selected day.
- Existing `GET /{portal}/notifications` with no query keeps array compatibility but obeys delivery policy.
- `GET /{portal}/notifications?limit=40&before=&channel=bell(optional)` → `{items,hasMore,nextBefore,unread,latestSeq,serverNow,presentation:{durationSeconds,volume,quiet:boolean,muted:boolean}}`. The bell filter applies before pagination; `latestSeq` is the fully processed account cursor.
- Feed items retain `id,seq,action,resource,createdAt,read` plus `titleAr,titleEn,delivery:Channels,policyVersion`. `resource` must be reprojected and authorized, never copied unchecked from outbox.
- `POST /{portal}/notifications/{id}/read` remains; `POST /{portal}/notifications/read-all` marks only eligible bell notifications; `POST /{portal}/notifications/{id}/present` → `{claimed:boolean}` provides a server-side atomic once-only presentation claim across tabs/devices.
- All `api` response bodies retain the existing `{data: ...}` envelope. Error codes follow standard `core.Handle` behaviour. New history/recipient DTOs expose safe display names, not protected source contents.
- Recipient precedence is everyone → workspaceRole → accessRole → account; within each recipient layer specificity is all → category → exact event. Reject duplicate selectors; list order never changes precedence. Global enabled/portal switches remain hard limits.
- Initial general defaults: enabled/portals/bell/includeOwn true, popup/sound false; quiet disabled with `22:00`–`08:00`; mute empty/allChannels false; duration 6 seconds, volume 0.35. New installations also seed an everyone/all-event rule with enabled/bell/popup/sound/includeOwn explicitly false, matching the five "All event types" controls. Existing saved policies are preserved.
- Backend owns all event and category labels. Frontend does not invent an action catalog.

## Task 1: Server policy, delivery and administration APIs

**Files:** new `internal/notifications/` package; new `internal/app/notification_*.go` and tests; additive `internal/store/schema.sql` tables; integration changes in `internal/app/app.go`, `internal/core/application_access.go`, application scopes/permission helpers and relevant authorization metadata.

**Ownership:** server implementer owns all Go/SQL changes for this feature. Do not change frontend files or other existing behaviour. Root coordinates interface fixes.

- [x] Write/run failing focused tests for precedence, strict validation, overnight quiet hours and prospective policy-version ordering.
- [x] Implement central catalog, policy model/evaluator and paginated recipient/delivery/decision storage, including lazy legacy baseline and replay cursors.
- [x] Implement APIs above with audited versioned saves, application ID `notifications`, proper read/edit closure and data-lock checks. Keep eventList/stream unfiltered.
- [x] Exercise actual projection/privacy restrictions and account-role changes. Read acknowledgement requires bell eligibility; presentation claims independently require popup or sound eligibility, including popup-only and sound-only deliveries.
- [x] Verify >200 unrelated events, idempotent retry/claims, delayed processing with policy version changes, save conflicts and multi-account isolation.
- [x] Run focused Go tests with normal-user temp/cache paths. Report commands, failures and final results.

## Task 2: Administration application

**Files:** new `web/src/notification-settings*.tsx`, `.ts`, `.css`; `administration-model.ts`, `settings.tsx`, `event-scopes.ts` and navigation/page-heading metadata as necessary; focused browser fixtures/tests.

**Ownership:** administration implementer owns these frontend files; do not edit `live.tsx`, `main.tsx`, global notification CSS or transient-presentation modules. Coordinate event-scopes changes with root.

- [x] Add **الإشعارات** / **Notifications** to `workflow`, application ID `notifications`, using existing permissions/data locks/access boundaries.
- [x] Build the five approved sections using the shared contract. Save/dirty drafts, presets and inherited overrides remain clear and survive read refreshes; conflicts retain the draft and offer reload.
- [x] Add search/bulk event editing; workspace/access-role/account exceptions, paginated recipient lookup, inherited values and remove-exception actions.
- [x] Implement draft preview and local-only popup/sound preview. Root will export `previewNotificationSound(volume:number):Promise<boolean>` from `notification-presentation.tsx`; no real notification sending.
- [x] Build searchable decision history and readable rule explanations with server-provided labels. Report unsupported contract issues early.
- [x] Test Arabic/English and representative desktop/mobile, read-only/closed access, error/conflict handling and no test sends.

## Task 3: Recipient presentation and integration

**Files:** root owns `web/src/live.tsx`, new `notification-presentation.tsx`, `.css`, `notification-model.ts`; focused browser/model tests and fixes to shared contract after coordination.

- [x] Preserve useLive session/security invalidations and add notification-policy refresh scopes without affecting patient selection.
- [x] Implement paginated bell feed with array-compatible fixtures, unread badge, mark-all and authorized per-event acknowledgement.
- [x] Add accessible automatic visual alerts and locally generated sound, bounded presentation queue, server claim and cross-tab deduplication.
- [x] Initial/reconnect feed is silent; quiet/mute suppresses transient alerts without removing bell history; audio denial offers explicit enable/preview action. Dismissal must not steal focus.
- [x] Test initial/reconnect silence, duplicate events/tabs, selected channel combinations, browser audio denial, retained action errors and all-channels-off data refresh.

## Final verification and review focus

- [x] Run Go policy/API/privacy tests, relevant existing event tests, frontend type-check/build and focused Playwright suites.
- [x] Inspect Arabic/English screenshots, light/dark desktop/mobile and keyboard interaction.
- [x] Fresh independent review of the feature, fix important findings with regressions, and rerun affected checks.
- [x] Update this plan's checkboxes and write an evidence summary. Do not commit or publish.

Review focus: delayed processors across policy changes; metadata leakage through history/preview; eligibility loss after delivery; network/claim errors and browser sound restrictions; draft conflicts and inherited-vs-explicit controls.
