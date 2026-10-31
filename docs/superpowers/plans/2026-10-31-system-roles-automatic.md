# Automatic system-role initialization

User explicitly requests automatic unification for current and future accounts, without a first manual role save.

- [x] Add failing tests for initialization of all four roles, inheritance by existing/new members, saved-profile preservation, repeat startup and administrator continuity.
- [x] Add atomic role bootstrap to authentication initialization and wire it into application startup before requests are admitted. Pin existing inferred memberships before introducing defaults and version affected accounts once. Preserve saved role definitions.
- [x] Remove first-save migration copy from role/account screens and update focused bilingual UI checks.
- [x] Verify startup integration, role/delegation regressions, production build and targeted Chromium/WebKit checks. Independent review must cover administrator continuity and initialization replay.

Keep legacy authorization fixtures explicit: tests that intentionally exercise unconverted per-account authority may construct that state after application startup; production startup itself always initializes roles. New startup tests use the real production path without resetting roles.

Do not edit live clinic data, commit, push, rebuild installers or change unrelated worktree edits.

