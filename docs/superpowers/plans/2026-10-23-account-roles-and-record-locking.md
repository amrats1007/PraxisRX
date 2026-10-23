# Account roles and record locking implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development. Execute the disjoint core, auth, and UI tasks with fixed interfaces below; primary agent owns record-target integration and final verification. Steps use checkbox syntax.

**Goal:** Assign cumulative per-application access directly or by a live role, and close/reopen a particular saved resource without closing its application.

**Architecture:** Add sidecar role/access/lock persistence. Resolve access into exact application levels and legacy admission grants, enforcing levels at command and HTTP boundaries. Canonical server-owned resource targets enforce manual locks independently of visit workday lifecycle.

**Tech Stack:** Go, SQLite, React/TypeScript, Playwright; no new dependency.

**Spec:** `docs/superpowers/specs/2026-10-23-account-roles-and-record-locking-design.md`.

## Global constraints

- User explicitly said "نفذ" after reviewing the written specification. Continue implementation and verification in this chat without another approval round.
- Reuse current checkout and preserve every previous workday change and unrelated dirty edit. No reset, new worktree, push, installer build, version bump, or automatic legacy account conversion.
- Levels: 0 denied, 1 read, 2 create, 3 edit and close, 4 reopen, 5 delete; levels cumulative within the selected application only.
- One optional live role, plus per-account overrides (including explicit zero). Missing override inherits role; missing role grant denies.
- A closed resource stays readable and cannot be mutated/deleted until explicitly reopened. Workday closure is independent and does not lock clinical history.
- Do not commit overlapping preexisting source edits. Preserve reviewable working-tree changes.

## Review focus

1. Shared settings/account endpoints must not leak or permit writes to a sibling app with the same legacy grant.
2. A role edit cannot indirectly increase the editor's access, remove the last administrator, or change a locked assigned account; atomic failure.
3. A cached command and a previously opened browser cannot bypass a new lock, role change, or explicit zero override.
4. A stable catalog item lock survives renaming/reordering and does not freeze its neighbor or sibling settings fields.
5. Legacy noncumulative grants, wildcard accounts, financial history and workday closure remain intact until explicit conversion.

## Fixed interfaces

- `core.Actor.ApplicationLevels map[string]int` JSON `applicationLevels,omitempty`; nil denotes legacy. `Actor.Permissions` remains the route-admission projection, not the per-app authority for managed accounts.
- `core.ApplyApplicationAccess(ctx context.Context, q core.AccessQueryer, actor *core.Actor) error` loads saved role+overrides and computes route grants. Call after actor authentication and command reload.
- `core.AccessQueryer` supports QueryContext and QueryRowContext for both DB and Tx.
- `core.AccountApplicationAccess{Managed bool, Version int64, RoleID string, RoleName string, Overrides map[string]int, Levels map[string]int}` camelCase JSON.
- `core.ReadAccountApplicationAccess(ctx,q,userID) (core.AccountApplicationAccess,error)`; `core.SaveAccountApplicationAccess(ctx,tx,userID,roleID string,overrides map[string]int,version int64) error` for checked persistence. Roles use `access_roles(id,name_ar,name_en,description,version)`, `access_role_grants(role_id,application_id,level)`, accounts use `account_application_access(user_id,role_id,version)`, overrides use `account_application_overrides(user_id,application_id,level)`.
- `core.ApplicationCatalog()` returns JSON entries `{id,nameAr,nameEn,readOnly}`. Includes existing operational/admin apps plus `roles` and read-only report/system surfaces.
- `core.RequireApplicationLevel(actor, applicationID string, minimum int) error`; legacy fallback uses its exact old grants. `core.ApplicationLevel(actor,id) int` for UI state/admission.
- `core.DataResource{ApplicationID string json:applicationId, Type string json:resourceType, ID string json:resourceId, Key string json:itemKey,omitempty}`; stable comparable key.
- `core.DataLockState` embeds `DataResource`, adds `Closed bool, Version int64, ClosedBy/ClosedAt string, CanClose/CanOpen bool` camelCase JSON.
- `core.ReadDataLock(ctx,q,actor,resource) (core.DataLockState,error)`, `core.SetDataLock(ctx,actor,key string,resource core.DataResource,version int64,closed bool) (core.DataLockState,error)` on Engine. Validate canonical resource before reading/writing.
- Primary-owned `core.ValidateDataResource(ctx,q,resource) error` validates existence+ownership; `core.CommandDataResources(ctx,tx,actor,action,resource string,payload any,replay bool) ([]core.DataResource,error)` resolves all modified targets; core task wires enforcement before fresh/cached commands.
- Auth endpoints: `GET /staff/access-applications`; `GET/POST /staff/access-roles`; `PUT/DELETE /staff/access-roles/{id}`; `GET /staff/users/{id}/application-access`; existing create/access POST gains `applicationAccess:{version,roleId,overrides}`; role write `{version,nameAr,nameEn,description,levels}`. `GET /staff/data-access?applicationId=&resourceType=&resourceId=&itemKey=` and `POST /staff/data-access` with resource fields+`version,closed` primary-owned.
- New `/staff/users` projection adds `applicationAccess` and `accessVersion`. Role GET entries include `levels`, `assignedAccounts:[{id,name,username}]`, `lock` state. Existing legacy fields retained.

## Task 1: Core levels, roles/access persistence, locks and command enforcement

Ownership: `internal/core` except primary's new `data_resources.go` and its tests; `internal/store` new migration and tests. Existing workday code preserved.

- [x] Write/run RED tests for cumulative levels, explicit deny/inheritance, atomic persisted versions, legacy unchanged, app isolation, locks and cached command rejection.
- [x] Implement fixed core interfaces, migrations, catalog/legacy grant projection, command actor reload and per-application enforcement using server effect classification.
- [x] Implement lock state commands with level3 close/level4 open, version checking and resource validation, plus independent manual lock checks before mutations/replays. Role/user command classification must be supported.
- [x] Run core/store/config suites; report exact API/behavior and findings, no source commits.

## Task 2: Auth account/role endpoints, delegation and read isolation

Ownership: `internal/auth` (including narrow preexisting dirty auth.go), its tests. Consumes Task1 contracts; no edits in core/store/web.

- [x] Write/run RED endpoint tests for scoped account creation/update, live roles, explicit overrides, stale versions and direct-read/write isolation.
- [x] Add account matrix fields and identity edits; existing legacy edit retains exact grants unless explicit matrix supplied.
- [x] Add role catalog/CRUD/assignment effect, grant-dominance checks, own-access/last-admin protection, locked assigned-account rejection, atomic session revocation.
- [x] Resolve managed actor access before route admission, return matrix in auth/me and user detail; scope shared account/settings reads to granted applications and preserve operational configuration consumers.
- [x] Run auth suites; report exact endpoint JSON and tests. No source commits.

## Task 3: Accounts/roles frontend and scoped UI access

Ownership: web files (including narrow existing edits preserved), new CSS and targeted browser tests. Primary will coordinate generic resource-lock widget integration rather than rewriting unrelated screens.

- [x] Write/run RED browser cases for per-app dropdown levels, live role selection/overrides, new accounts in both groups, roles CRUD/impact, old-grant preservation, failures and permissions.
- [x] Replace checkbox catalog with reusable application-level matrix; searchable accounts, explicit edit/save/cancel, versioned identity+role+access saves, legacy status notice without silent conversion.
- [x] Add administration `roles` application with accounts/new sections and role management using fixed endpoints.
- [x] Gate navigation/operations by actor applicationLevels as well as old route grants; prevent sibling settings access. Preserve existing branding/styles.
- [x] Add reusable `DataLockControl` and hooks for fixed data-access endpoint. Integrate saved account and role controls plus meaningful record/catalog controls with primary guidance; buttons state/permissions must match server.
- [x] Build and run focused browser suite, inspect Arabic/mobile screenshots, report exact evidence.

## Task 4: Canonical resource targets, domain reads/UI integration and documentation

Ownership: primary `internal/core/data_resources.go`+tests, `internal/app` data-access route/event projection/OpenAPI, targeted operations/clinic/documents integration only as needed; avoid concurrent auth/core/UI edits.

- [x] RED tests for stable sibling catalog locks, ordinary record update/replacement bypass, account and role identity, cached writes, aggregate settings diffs, domain resource parent ownership and workday independence.
- [x] Implement canonical allowed resource types for applications and actual server target IDs; resolve every mutating domain action, including indirect parent replacements, before writes.
- [x] Add data-access endpoints with fresh authenticated actor and command-level scope enforcement; publish safe invalidations without exposing denied source IDs.
- [x] Coordinate UI lock targets for saved rows/catalog sections, clinical records, intake and operational entities. Exact server resource types are authoritative.
- [x] Update OpenAPI/user documentation; test touched backend suites and frontend/browser checks after integration.

## Task 5: Final independent review and local delivery

- [x] Independent spec/quality review of core, auth, UI and domain integration. Fix confirmed findings and rerun affected checks.
- [x] Review all feature deltas, preserving prior dirty work. Verify no incomplete or misleading UI protection remains.
- [x] Build/restart local development with consistent SQLite backup, expected source-migration comparison and retained account/content/key/integrity evidence. Do not activate/convert existing accounts automatically.
- [x] Record exact tests, remaining limitations, and final user workflow. No claim of clinic-device installation or acceptance.

## Execution ledger

Ruling: The user's explicit "نفذ" authorizes proceeding from the approved written spec through implementation and testing without a further plan approval loop. Use subagent-driven development because core/auth/frontend boundaries can be made concrete and reviewed independently.

Ruling: Work in the already-used current checkout to include the user's uncommitted workday and other changes; a fresh worktree would omit them. Source changes stay uncommitted and reviewable, with no destructive reset or branch mutation.

| Pair/task | Produced/consumed boundary | Pre-flight result |
| --- | --- | --- |
| Core/Auth | Actor levels, access schema/helpers, catalog | Fixed above; auth owns actor call sites, core owns command reload |
| Core/UI | applicationLevels and named endpoints | JSON fixed; legacy nil preserves old UI tests |
| Core/Primary | DataResource/lock helpers vs canonical target resolver | Fixed signatures; separate files avoid collision |
| Auth/UI | role/account endpoint payloads | Fixed paths and fields; report any mismatch immediately |
| Task1 | tests vs catalog, role inheritance, lock enforcement | Consistent; no legacy auto-conversion |
| Task2 | scoped reads, writes, role effects | Consistent; authority checks happen in transaction |
| Task3 | matrix and role flows | Consistent; UI is backed by server checks |
| Task4 | canonical targets/shared-setting changes | Consistent; no user-supplied alias trusted |
| Task5 | local runtime and preservation | Consistent; no installer or clinic acceptance |


## Final execution evidence (2026-10-23)

Implemented all five tasks. Independent review found and verified fixes for bounded delegation, identity concurrency, canonical resource aliases, report exports, live-role chat consumers, resource membership, shared-setting scoped saves, optional role catalogs, backup export and indirect queue/booking effects. The final focused review reported no remaining confirmed blockers.

- Final complete core/auth/app suites passed; final complete operations suite passed after preserving existing invalid/stale request errors. Complete documents/clinic/store/config/workday suites passed. Focused platform backup/export checks passed. Final API contract checks passed.
- Final production frontend and development executable built successfully. Accounts/roles24cases x3browsers=72PASS; saved-prescription correction/lock4cases x3browsers=12PASS. Worker regression coverage120PASS. Arabic mobile screenshot inspected.
- Local development restarted with a consistent SQLite backup.75protected tables and2accounts retained, runtime key unchanged,7new access tables empty, no account conversion or automatic record lock, integrityok and foreignKeyErrors0. Frontend/Vite/roles module and initialized development setup verified.
- Detailed local evidence: `.local/account-roles-20261023/verification.md` and `runtime-retention.json`. User guide: `docs/ACCOUNTS-ROLES-AR.md`.
- Changes remain reviewable and uncommitted; prior workday and unrelated edits preserved. No installer build, release/version bump or clinic-host acceptance is claimed.
