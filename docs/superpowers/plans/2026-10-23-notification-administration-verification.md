# Notification administration implementation and verification

Date: 2026-10-23. Status: implemented and locally verified against the approved design. Product version remains `1.0.0`.

## Delivered behaviour

The administration directory now includes **الإشعارات / Notifications** at `/staff/admin/notifications`, with five sections: general settings, event rules, recipients and exceptions, preview and testing, and notification history.

- Master and portal switches; independent bell, on-screen alert and sound channels; recipient-own-action controls.
- Inherited category/event rules, workspace roles, custom access roles and named account exceptions, with search and bulk editing. Recipient layers take precedence before scope specificity. Selected account labels are safely batched at 100 per request, including policies containing 2,000 account selectors.
- Cairo quiet hours, including overnight intervals; temporary mute for presentation or all channels; alert duration, local sound and volume previews; draft presets.
- Draft policy simulation and local-only presentation previews. Read-only access, application/data closure, save failures and version conflicts retain their existing boundaries and preserve unsaved drafts.
- Paginated decision history with event, account, decision, date, read and presentation filters, readable reasons and policy versions. Date-only end bounds include the entire selected Cairo day.
- Paginated bell history, unread count, individual/read-all acknowledgement, optional automatic visual alerts and optional sound. Initial load and reconnection establish a silent baseline. Server claims prevent duplicate presentation across tabs or devices; quiet/muted/stale events are not replayed.

Policy saves activate at a serialized outbox sequence boundary. Delayed processing retains the policy version associated with the original event. The editable catalog contains actual source events; privacy projection labels remain display-only. Every delivered item is projected and authorized again when read or claimed. Notification policy changes do not suppress operational refreshes, session checks or access invalidation.

## Final production build

From `web/`, formatting completed, `node node_modules/typescript/bin/tsc -b` passed, and `node node_modules/vite/bin/vite.js build` passed (1,821 modules, 28.96 seconds). The existing large-bundle advisory remains; there were no build errors.

Final assets served to browser tests:

| Asset | SHA-256 |
| --- | --- |
| `web/dist/assets/index-BMuDLTav.js` | `CAE37350B4A76316BDA520383D319FA2C84D4094AFE22E22E11B68EC146BC88A` |
| `web/dist/assets/index-B_W27R3R.css` | `410ADDFA62F111EE7C541E6692486FFD38AE5E334F2B0845C731ACBBFA8B046E` |

## Browser and model verification

The five notification suites contain 37 cases per browser: recipient delivery (8), feed model (5), inheritance model (2), selected-account loader (5), and administration (17). Chromium and WebKit have passing results for all 74 unique project/case combinations.

The integrated run initially passed 73/74 cases. One WebKit recipient test emitted its new event while the connection's startup feed refresh was still establishing the intentional silent baseline. Trace inspection showed the startup refresh and new-event refresh overlapping, with no presentation claim. The fixture now opens and observes the initial notification centre, then closes it before emitting a new event. No production behaviour was weakened. All 16 recipient cases were rerun and passed on both browsers (54.0 seconds).

Commands, from `web/` with `PLAYWRIGHT_BROWSERS_PATH=C:/Users/amrat/AppData/Local/ms-playwright` and no `PRAXISRX_E2E_BUILD_DIR` override:

```powershell
node node_modules/@playwright/test/cli.js test tests/notification-model.spec.ts tests/notification-delivery.spec.ts tests/notification-settings-model.spec.ts tests/notification-settings-recipients.spec.ts tests/notification-settings.spec.ts --project=chromium --project=webkit --reporter=line --output=../.local/notification-final-browsers
node node_modules/@playwright/test/cli.js test tests/notification-delivery.spec.ts --project=chromium --project=webkit --reporter=line --output=../.local/notification-delivery-final-settled
```

Coverage includes independent channel combinations, silence on first load/reconnect, quiet/mute expiry, privacy removal and denied feeds, read errors, sound activation/denial, operational refresh with every channel off, Arabic/English, light/dark, desktop/mobile, bulk edits, safe account search/pagination, 31/101-account UI regressions, 2,000-account loader batching, cancellation/access failure, precedence, closures and optimistic conflicts.

Related Chromium regressions passed: directory count/search/all 43 canonical cards (3), clinical visibility refresh scopes (2), shared headers across seven surfaces in two languages at three widths (6), and expired-session/password-rotation checks for staff and guardians (5).

The related run initially exposed a stale account-profile fixture: it omitted the existing explicit `guardianPortalEnabled: true` flag, so guardian tests stopped at the intended portal-unavailable screen. Only that fixture flag was corrected. The five session/password cases then passed (25.2 seconds); the other 11 related cases had passed in the integrated run. Outputs are `.local/notification-related-final` and `.local/notification-session-final`.

Final Arabic dark desktop and English light mobile screenshots were visually inspected; prior Arabic mobile and English desktop inspection also passed. Controls and text remain readable, with no page-level horizontal overflow in the tested widths. Screenshots are retained under the notification browser output folders.

## Server verification

The root independently reran the final policy/API suite after source freeze:

```powershell
$notificationTestRoot = Join-Path (Get-Location) '.local/notification-server-tests'
$env:TEMP = "$notificationTestRoot/tmp"
$env:TMP = $env:TEMP
$env:GOTMPDIR = $env:TEMP
$env:GOCACHE = "$notificationTestRoot/cache"
$env:GOFLAGS = '-p=1'
& 'C:/Program Files/Go/bin/go.exe' test ./internal/notifications ./internal/app -run 'TestSpecificity|TestStrictPolicy|TestOvernight|TestOwnOperations|TestProjectionLabels|TestNotification' -count=1 -timeout=120s
```

Result: `internal/notifications` passed (0.424s), `internal/app` passed (8.676s). Regressions exercise strict selectors, source/projection separation, Cairo date bounds, prospective versions, delayed processors, retries, legacy silence, independent channel claims, >200 unrelated events, role/account changes, privacy/revocation, locks, conflicts, malformed query parameters and 100-label recipient lookup.

The server worker also passed full `internal/core`, `internal/auth` and `internal/store` suites; focused maintenance/default-initialization/privacy regressions; and the existing guardian WebSocket regression. The WebSocket check initially hit the sandbox's loopback-socket restriction and passed when run in the approved unrestricted environment.

## Independent review and limits

Independent whole-feature review identified three important issues: frontend inheritance ordering, projection-only event controls, and incomplete selected-account label hydration. All three were fixed with regression coverage. The reviewer checked the final deltas and reported no remaining Critical/Important findings.

Focused whitespace checks passed. Source, SQL/API integration and the current production frontend bundle are verified locally. Browser tests use synthetic users and controlled API/WebSocket fixtures; Go tests exercise the actual HTTP/database logic. This record does not claim clinic-host deployment, physical audio acceptance or installer refresh. No dependency, version, installer, commit or publication change was made for this feature.
