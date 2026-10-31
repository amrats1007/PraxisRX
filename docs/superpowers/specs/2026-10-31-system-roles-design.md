# Four system roles and shared permissions

The user requests exactly Doctor, Reception, System administrator and Guardian in administration, and explicitly chose shared editable permissions that apply to every account of a role.

Use the existing Go/SQLite and React/TypeScript application-level model. The role names and identities are fixed; administrators edit permissions, not role names, and cannot create or delete system roles. Staff retain cumulative application levels 0–5; guardian permissions cover only existing family-portal features and cannot grant access to staff data.

The role editor shows affected accounts and explains that saving applies to every current and future member. Save is versioned and atomic, observes account/data locks and delegation boundaries, and preserves at least one access administrator. Current sessions resolve updated permissions on subsequent requests, with transactional revalidation.

Updated user decision: initialize all four shared roles automatically during application startup. Existing saved role definitions remain unchanged; missing roles receive their existing system defaults. Pin inferred staff memberships before initialization, supersede individual grants for all accounts, and advance affected access versions once. Repeated startup must not reset role edits or versions. Preserve an existing capable administrator; if initialization would remove its authority, retain it through an authorized administrator membership or roll back rather than lock out administration. The UI has no first-save activation step. Existing custom-role data remains stored for compatibility but is not offered in the new role-management interface. No live clinic database is opened or changed by this development task.

Account creation and editing select the system workspace role and display inherited permissions, without independent permission editing. Guardian account scope and patient bindings remain enforced.

Approach chosen: central server-side role resolution and versioned administration editor. A display-only catalog was rejected by the user's explicit reply; merely filtering custom-role names would not implement shared authority.

Validate role membership, fresh/stale saves, existing overrides, last-administrator protection, guardian route restrictions, account creation, bilingual UI and narrow-screen layout. Preserve unrelated worktree changes; no commit, push, installer rebuild or live deployment is part of this task.
