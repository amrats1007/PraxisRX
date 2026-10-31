# Fixed administrator authority implementation plan

**Goal:** Every account assigned the built-in administrator role receives all current applications and staff workspaces at their highest supported levels. The administrator role cannot be edited or closed.

**Approach:** Derive administrator levels and scope matrices from current catalogs on every read, ignoring obsolete saved reductions. Preserve role versions for compatibility and normal account/session status checks. Reject administrator role mutations and closure before command execution or cached replay. Render its permission matrix without editing or closure controls.

**Constraints:** Keep other roles independently editable; keep read-only applications at their supported maximum (1); keep active-account, password, clinical binding and business workflow checks. No portal impersonation, commit, push or installer action.

**Compatibility ruling:** Administrator workspace matrices are derived from the catalog, so they are not marked as independently configured restrictions. This retains normal unscoped administrative reads and the legacy pre-initialization protocol. Application startup still initializes shared roles before accepting requests; every configured administrator session receives the fixed full matrix.

- [x] Add failing checks for reduced historical administrator grants/scopes, existing-session authority, protected update/closure and read-only bilingual UI.
- [x] Implement catalog-derived full authority and server-side immutability; remove administrator editor/closure actions.
- [x] Adapt affected old editable-administrator expectations, run relevant package/browser checks, build and review.
- [x] Activate only the verified isolated development runtime and record final evidence.
