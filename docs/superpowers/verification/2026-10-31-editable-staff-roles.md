# Editable staff roles verification

Implemented the user's clarified scope: staff role names can be edited, new staff roles can be added, and unused staff roles can be deleted. Administrator and guardian identities/names are protected. Existing permission editing for all roles is retained.

- Added only new schema tables; existing role/grant storage, accounts and records are preserved. Custom role identities retain an independent doctor/reception workspace kind.
- API coverage includes rename, duplicate/stale names, protected roles, idempotent creation, custom account creation/assignment, changes reaching existing sessions, in-use deletion, versions, locks, grant ceilings and deleted built-in roles remaining removed after initialization.
- Account managers without role-administration read access receive only delegable role identity/name/workspace options. Their custom account identity is preserved even when catalog reads fail.
- Independent review identified the assignment-catalog gap; its API test reproduced HTTP 404 and browser test reproduced a missing option before the fix. Follow-up review found no remaining important issue.

## Final checks

- Production frontend build: passed (`tsc -b && vite build`). Existing Vite chunk-size warning remains.
- Complete `internal/auth`, `internal/core` and `internal/store` Go package suites: passed with `go test ... -p 1 -count=1 -timeout=10m` (150.286s / 24.930s / 15.394s).
- Chromium: all 55 role, account, role-event and account-profile checks passed, including Arabic/English creation, rename, deletion, protected roles, assignment without role read, unavailable catalogs and mobile layout.
- Arabic mobile screenshot inspected at `.local/editable-staff-roles-final-chromium/system-roles-ar-staff-role-5738d-and-guardian-stay-protected-chromium/editable-role-ar-mobile.png`.
- Development server executable built successfully at `.local/editable-staff-roles-20261031/clinic-server.exe`, embedding the latest frontend.
- Focused app startup, state-layout and role-WebSocket checks passed (6.364s). Their first sandboxed run could not connect to temporary loopback sockets; the same checks passed with local socket access.
- An initial broad Go run hit an overly short two-minute suite timeout; the complete rerun above passed. An initial browser run had two old assertions expecting no staff-role delete button; they were updated to require the in-use delete button to be disabled, then all 55 checks passed.

## Development activation

UI follow-up: guardian now immediately follows administrator in the role list. Edit/close and delete actions share one responsive footer through the existing form action portals, preserving separate versioned save/delete submissions and disabled/protected behavior. Frontend build and all four targeted Arabic/English role-management/lifecycle browser checks passed; the Arabic mobile footer was visually inspected.

Before activation, the recorded backend PID 28708 was verified against its exact executable, explicit development flag and isolated development data path. It was replaced by the verified new executable as PID 35064, with the same data and backup arguments. Runtime metadata was updated while retaining the previous executable pointer. A second check confirmed the process remained running, the new role-options API required authentication (401), and the Vite frontend responded (200). No real account/role mutations were performed during these readiness checks.
