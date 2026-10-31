# Independent permissions by workspace and application

User correction: permission rows repeated in different applications must be independent. The user explicitly also requires the same application to have independent permissions in Doctor and Reception workspaces. Keep the four system roles and account inheritance; change application sharing, not role membership.

Each operational application has a scope key `workspace/application`, for example `doctor/clinical`, `doctor/patient-file`, `reception/patient-file`. Each scope stores its own existing resource-level matrix. Copy current saved role values into each scope initially. Saving or searching one application must preserve every other scope. Existing level zero stays denied until explicitly changed. Keep existing five permission choices, locks, delegation limits, guardian rules and administrator continuity.

## Contract

- Role and staff actor JSON gain `applicationScopes: Record<string, Record<string, number>>` and `applicationScopesConfigured: boolean`. Staff actors also expose `applicationBaseLevels` to retain global administration ceilings separately from operational unions. Existing `levels`/`applicationLevels` retain administration, family and compatibility fields.
- Operational scope definitions match the existing `system-role-permission-groups.ts` application lists. Workspace IDs are `doctor` and `reception`; frontend workspace role `assistant` maps to `reception`.
- A new `system_role_scope_grants(role_id, scope_id, application_id, level)` table stores separate operational matrices. No destructive migration. Missing stored scope configuration seeds the old resource levels. Explicit zeros remain zeros.
- Staff operational API requests use `X-PraxisRX-Application: workspace/application`. Configured independent roles require a valid context for operational endpoints. Server projects permissions for that scope before read admission, writes and transaction/replay checks; a high grant in a sibling scope cannot satisfy the selected scope.
- Metadata/auth/global administration endpoints retain their existing authority. Administration application contexts validate their existing catalog IDs; guardian feature authority stays unchanged. Dashboard contexts are read-only aggregates within their workspace.
- The frontend projects its actor consistently for the current operational page, filters each navigation item using that item's own scope, and sends the matching context for API, preview, download and attachment operations. Global chat uses its own workspace chat scope.
- Legacy roles/clients without saved independent configuration retain existing behavior. New scope configuration cannot delegate capabilities the editor does not possess in that same scope.
- Guardian contact rights inside operational scopes must never grant guardian account administration. The global guardian administration row retains its own base value and is visible under Administration. Operational contexts cannot invoke account-administration routes; admin contexts cannot substitute for operational contact contexts.
- Each application's detailed rows include the dependencies of its existing workflows (for example clinical authority for Reception result capture, and patient/attachment rights for conversations). Seed those rows from the existing values; an explicit zero still denies that dependent operation.

## Implementation responsibilities

Core model owns Actor/SystemRole fields, catalog, role loading, scope projection and projection during transaction fresh-actor resolution. Auth owns role persistence/delegation and HTTP/transaction admission. Frontend owns role controls, scoped actor projection/navigation and transport context. Verify browser editing/save/reload plus real Go reads, writes and idempotent retries across scopes.

UI work is staged outside the running Vite source tree until verified, to avoid reloading an open unsaved clinical draft. Preserve all existing concurrent changes and do not alter live role settings through the UI.

## System-wide verification extension

The user's follow-up explicitly includes every application in the system. Existing unique administration resource IDs and separate guardian feature IDs remain independent; repeated operational resources keep their workspace/application matrices. Visible aliases must resolve to one explicit owner: Collections uses its existing `report-finance` ID for navigation, transport, read/export checks and the visible permission label. Backup configuration/recovery controls use their own level 3, never a sibling's shared legacy grant. Account-management controls use the server's full same-scope dominance decision rather than a page-projected aggregate. Proof reads resolve current managed authority and recheck the exact owner inside their snapshot when the response belongs to one report.
