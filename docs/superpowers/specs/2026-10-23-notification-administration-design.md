# Notification administration

Status: approved by the user on 2026-10-23, including explicit authorization to start implementation.

## Intent and agreed scope

Provide full administrative control over which automatic notifications reach users, who receives them, and how they appear. The user explicitly selected notifications inside PraxisRX, with optional visual alerts and sound. External messaging services are outside this request.

Add an Arabic-first administration application named **الإشعارات** / **Notifications**, following existing application permissions, closure controls, data locks, save conventions, theme tokens and responsive layouts. Keep product version `1.0.0`.

## Existing system

- `web/src/live.tsx` displays a bell, unread count, event list and individual mark-read action. It also receives WebSocket events that refresh data and recheck sessions and access.
- `internal/app/app.go` currently uses the same `eventList` for the bell list and WebSocket stream. Its notification endpoint scans only the last 200 raw outbox entries.
- `internal/app/event_projection.go` and `managed_events.go` enforce recipient visibility and transform sensitive events into safe collection refreshes.
- `notification_reads` stores read status. The outbox and audit describe business operations and must remain independent of notification presentation.
- There is no current administrative notification policy, sound channel, or automatic visual notification channel.

## Approaches

1. A simple on/off matrix per event and workspace role. Smaller, but cannot provide the requested account exceptions, quiet periods or explain why a notification was suppressed.
2. A central notification policy with inherited defaults, event rules, role/account exceptions, preview and a decision history. Recommended because it provides the requested detailed control through one administration application.

The user approved approach 2 and this design.

## Administration sections

### 1. General settings — الإعدادات العامة

- Master enable/disable for all automatic notifications.
- Independent staff and guardian portal switches.
- Independent delivery channels: notification centre/bell, on-screen alert, sound.
- New installations seed an explicit everyone/all-event rule with enabled, bell, popup, sound and includeOwn all false. The inherited general settings retain bell-only delivery and includeOwn true for later customization. Initialization preserves existing saved policies.
- Enable/disable notifications caused by the recipient's own operations. The initial all-event rule excludes them.
- Optional quiet hours using Africa/Cairo time. Quiet hours suppress automatic popups and sound while notifications remain in the bell. Support intervals crossing midnight.
- Optional temporary mute with an explicit end time. The UI states whether it mutes all channels or only popup/sound.
- Automatic visual alert duration and one supported local sound with volume and an explicit preview button. No remote audio dependency.
- A compact effective-settings summary and presets: current behaviour, bell only, all off. Applying a preset updates the draft and requires the normal Save action.

### 2. Event rules — أنواع الإشعارات

Provide a searchable, grouped catalog of the actual business events in the repository. Each rule can inherit defaults or explicitly select delivery channels and intended audience.

Groups include:

- Registration, patient identity and family links.
- Booking requests, confirmations, edits, cancellations and rescheduling.
- Attendance, queue changes, room entry/exit and completed consultations.
- Saved clinical documentation, medical history, measurements, vaccination records, investigations and reviewed results.
- Chat activity.
- Receipts, payment reports, verification and refunds.
- Stock, expiry and inventory operations.
- Clinic configuration, holidays, working day, application/data locks, users, permissions, policies and backup operations where actual events exist.

Subtypes use clear Arabic/English names and descriptions. Do not promise scheduled appointment reminders, expiry scans or other new event producers that the system does not currently implement. Existing producers appear in the catalog; future producers must be explicitly classified or placed under a documented “other updates” fallback rule.

Each row offers event enable/disable and inherit/on/off overrides for bell, visual alert and sound. Bulk editing and category toggles affect only the selected rule set. Show inherited values, explicit overrides and disabled dependencies clearly.

### 3. Recipients and exceptions — المستلمون والاستثناءات

- Defaults apply to everyone who is already entitled to see the underlying event.
- Workspace role exceptions: administration, doctor, reception and guardian.
- Existing custom access-role exceptions, where assigned, followed by individual account exceptions.
- An account picker uses display names and usernames, supports search and pagination, and does not expose account IDs as user-facing labels.
- Optional exclusion of the event author can be overridden for a particular event/recipient scope.
- Notification permissions never grant access to a patient, clinical record, private conversation or administrative application.

Precedence is deterministic: system/portal off switches are hard limits; then defaults → event rule → workspace role → assigned access role → account override. A narrower override can explicitly enable or disable a channel within the hard limits. Event eligibility and privacy authorization always apply before notification rules.

The administration application owns these choices. Personal notification settings are not added in this initial scope; existing language/appearance and browser audio restrictions still apply.

### 4. Preview and testing — المعاينة والاختبار

- Select a real event type and a recipient, then display the effective channels and a readable explanation of the rule that decided the result.
- Use synthetic sample content; preview must not reveal real protected record contents or pretend that recipient eligibility has been established without a real event.
- Distinguish policy evaluation from actual event eligibility: a preview says “if this account is entitled to see the event”.
- Allow local on-screen and sound previews only for the administrator performing the test. Do not send test notifications to other accounts.
- Preview is available for an unsaved draft and must be clearly marked as a preview; saving is separate.

### 5. Notification history — سجل الإشعارات

- Paginated history filtered by event type, recipient and decision/time range: delivered, suppressed by rules, muted presentation, read.
- Show the safe event label, user display name, time and reason, with the policy version used. Do not expose private event resource IDs or contents through this log.
- Acknowledgement actions include individual mark read and mark all visible notifications read. Acknowledge only events the actor is currently entitled to see.
- Administrative decision-history viewing is separately gated by the notification application’s read access, with recipient search constrained to its authorized administration API.
- Do not delete business audit/outbox records when notifications are hidden or acknowledged. Notification history and audit retention are separate concerns.

## Delivery behaviour and implementation invariants

1. Preserve WebSocket data refreshes, access revocation, guardian policy rechecks and session expiry even when every notification channel is disabled. Apply notification policy only in the delivery/presentation layer.
2. Build a dedicated, paginated notification read model rather than filtering the last 200 global outbox rows in the browser. Busy unrelated activity must not erase an eligible user's notifications.
3. Every delivered/suppressed decision is associated with the user, source event and effective policy version. Processing is idempotent across retries, reconnects and multiple open tabs.
4. Rules apply prospectively. A saved change takes effect from its serialized outbox boundary. Do not replay older events as new popups or retroactively delete delivered notifications when a rule changes. The existing finite bell history is preserved as a legacy baseline without generating popups or sounds.
5. A delayed processor must evaluate the policy version effective at the source event's boundary, rather than whichever policy happens to be newest when it processes that event. Policy activation ordering and event time come from server serialization, not browser clocks.
6. Recheck current event eligibility when listing/reading or rendering a notification. Revoked patient bindings, hidden clinical records and lost application permissions must remove the notification from that user's accessible list.
7. Sound and popups operate only while PraxisRX is open. They are in-app alerts, not OS notifications or background push. Browser audio requires deliberate user interaction; show an accessible enable-sound control if playback is blocked. Do not promise sound that the browser refuses to play.
8. On initial load/reconnect, populate the bell silently. Only newly observed, eligible events create automatic alerts. Deduplicate event IDs, bound queued presentation, and avoid a burst of stale sounds. Quiet periods suppress transient presentation permanently for events received during that period; do not replay them afterward.
9. A mute expiration resumes future events and does not replay notifications accumulated during the mute. Use a stable server-provided Cairo-time reference rather than relying on a misconfigured workstation clock.
10. Notifications never replace the feedback needed to finish the user's current action. Validation errors, failed saves, access/session errors, and confirmation or recovery flows keep their existing behaviour. The new policy governs automatic event notifications.
11. Save operations require server-side authorization, application access, data-lock checks, optimistic version/conflict handling and an audited command. A stale browser cannot overwrite a newer policy silently.
12. Notification decision failures must not undo a completed clinical/booking/financial command or weaken event visibility; use replayable outbox processing.

## Builder-owned implementation choices

The builder chooses internal package boundaries, exact endpoint paths, SQL indexing and polling/processing mechanism, within the invariants above and existing Go/SQLite/React/TypeScript conventions. No new external dependency or service is necessary. A single always-running standalone worker service is not required: the existing application process owns replayable notification processing.

Use a central event catalog shared by the server's validation and presentation API; do not maintain divergent frontend and backend action-name lists. Existing event projection rules remain the authority for visibility. Untrusted incoming policy/action/recipient identifiers require strict validation.

## Acceptance criteria

- An authorized administrator can discover **الإشعارات** in administration and edit/save each stated control. Read-only and closed-application/data states work normally.
- An event can notify one permitted role/account while another permitted recipient receives nothing, without disclosing it to anyone lacking underlying access.
- Explicit account exceptions and every inheritance layer produce the documented result; previews and live delivery agree.
- Master/portal mute, channel toggles, author exclusion, overnight quiet hours and mute expiry work with Cairo server time.
- Bell-only, popup-only and sound-only combinations behave as configured and remain accessible. Browser audio denial is handled accurately.
- Live data and security invalidations continue with all notification channels off.
- More than 200 unrelated events, reconnects, duplicate processing, multi-tab use and policy changes do not lose eligible history or create duplicate/stale transient alerts.
- Existing access-restriction and guardian-visibility event tests remain passing; add focused backend/model/browser tests for policy precedence, delivery and administration.
- Verify Arabic/English, light/dark, desktop/mobile and keyboard interaction, then type-check and build the production frontend.

## Not included

External email/SMS/WhatsApp delivery, push when the application is closed, newly scheduled reminder/monitoring producers, custom message composition or real bulk announcements, changes to medical/financial audit retention, and user-level personal preference editing are separate features rather than implied notification policy work.
