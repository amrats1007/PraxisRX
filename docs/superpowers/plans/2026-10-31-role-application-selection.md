# Role application selection implementation plan

**Goal:** Select or deselect applications for Doctor, Reception and custom clinic-team roles. Administrator and Guardian retain all their applications, as explicitly confirmed by the user.

**Architecture:** Reuse persisted zero permission levels: operational application checkboxes clear only their own complete workspace scope, while administration checkboxes clear only their own application level. Restore the preceding values when reselecting within the same edit; a previously saved disabled application starts at read access on re-enabling, bounded by the editor's delegation ceiling. Messaging stays intrinsic and absent from this editor.

- [x] Add bilingual browser regressions for application selection, independent scopes, cancel/reload, new roles, fixed roles and delegation limits; observe missing-checkbox failure.
- [x] Implement accessible checkboxes and draft restoration without introducing a second authorization model.
- [x] Build and run affected role, application-scope and fixed-role checks; inspect responsive rendering.
- [x] Rebuild and activate the isolated local development runtime and record verification.

No production data changes, commit, push or installer changes.
