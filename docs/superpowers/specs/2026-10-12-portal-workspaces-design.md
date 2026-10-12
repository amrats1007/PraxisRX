# PraxisRX portal workspaces

The user requests clearer guardian and staff portals inside and outside, complete workspaces specific to doctors and reception/assistants, and an isolated administrative workspace. On 2026-10-12 the user confirmed that the same staff account switches into administration according to its permissions, with a separate account for administration-only staff.

## Product behavior

- Doctors start with the current consultation and waiting children, with direct patient/visit handoff to the clinical record. Reception/assistants start with arrivals, intake, queue, tasks and payments according to granted permissions.
- Staff operational navigation excludes administrative settings, staff accounts, reports and refund approvals. A labelled accessible header icon switches to `/staff/admin`, and back to the previous operational location. A dedicated admin account starts in administration and has no operational navigation.
- Administrative pages retain the staff session and existing backend capability checks. Workspace selection never grants authority. Role metadata is optional and independent of permissions; existing bootstrap accounts keep their capabilities and infer their operational workspace.
- Guardian home shows verified children, pending verification, actual Cairo-day appointments and working shortcuts. Child-specific actions retain explicit selection. Signed-record visibility, doctor restrictions, policy acknowledgement and password change remain enforced.
- Login portals have distinct role-focused introductions and clear forms, preserving password-only staff login and existing guardian registration.
- Preserve separate clinical finalization, room exit, assistant task completion and payments. Retain clinical drafts in memory. Dirty intake retains its entered fields and original edited version during live updates; untouched intake uses the current server fields and version.
- All surfaces support Arabic RTL, English, dark/light themes, small screens, keyboard focus and honest loading/error/empty states.

## Architecture and compatibility

Use small React workspace modules around existing APIs, a central permission-aware navigation model and optional AppContext patient/visit handoff. Persist optional staff role metadata additively without changing the existing users schema or release schema contract. Full permission catalog remains available to authorized administrators for delegation; role changes cannot bypass grant dominance or last-administrator protections.

Visible spelling remains PraxisRX and version remains 1.0.0. Preserve existing uncommitted landing/branding changes and all clinic data. Develop and verify against isolated synthetic data only; building does not establish installed clinic acceptance.

## Acceptance

Verify default and deep-link routing for doctor, assistant, dedicated admin, guardian and limited accounts; header switching and browser history; no forbidden administrative fetches; live events do not navigate administration into clinical; patient handoff; drafts; policy/password gates; role persistence and invalid/unauthorized roles; Arabic mobile overflow and English dark rendering. Run frontend build and relevant existing browser/Go regressions.
