# Guardian role editing — 2026-11-01

The role management application now allows authorized staff to edit and save the guardian role's available portal applications. Changes apply to existing sessions and future guardian accounts. The guardian identity and bilingual names remain protected from renaming, deletion and role-level closure. The administrator's permissions remain fixed.

Editing requires level 3 for both role management and guardian account management. Guardian grants remain limited to the existing portal feature namespace and levels 0/1. Staff application grants and staff workspace scopes are rejected. Linked-account locks, optimistic versions, idempotent saves, policy consent, portal enablement, patient bindings and account restrictions continue to apply. Messaging remains available under the shared messaging policy.

## Compatibility

Existing installations previously ignored historical reductions in guardian grants. The new `system_role_customizations` marker activates the saved matrix only after an explicit authorized save, preserving effective access beforehand. The marker and grants commit in the same command transaction. Startup creates the table through the existing idempotent schema initialization and retains saved customizations.

## Verification

- `TestGuardianRolePermissionsCanBeEditedAndRestored` and `TestGuardianRoleEditingRetainsValidationAndAccountLocks` failed with `protected_system_role` before the change and passed after implementation.
- The final focused Go recheck passed for both packages: `internal/app` (20.402s) and `internal/auth` (3.667s). It covers guardian save/restore, validation, linked-account locks, current/future account propagation, existing WebSocket session refresh, messaging with disabled optional applications, and scope validation.
- The strengthened authorization regression separately passed after verifying that its limited editor has role-management access without guardian-management access.
- Frontend production build passed. Formatting and scoped diff checks passed.

The initial broader Go run used `go test ./... -p 2 -count=1 -timeout=10m` outside the sandbox. It found two fixtures retaining the previous immutable-guardian expectations: `TestPermissionFreeMessagingKeepsMembershipAndClinicalBoundaries` expected a permitted edit to return 403, and `TestSystemRoleScopeValidationIsAtomic` expected the old protection error instead of a 400 validation error. Both expectations were updated and both tests passed in the focused recheck. The complete packages were not rerun after these test-only changes.

The broad run completed. Every other package passed except `internal/setup`, where `TestUpdateNativeRestorePublisherResumesBothPublicationCuts/after-rename-before-completion` encountered `update rename failed: Access is denied`. That installer test passed unchanged in isolation (package 0.561s). All reported failing cases therefore passed their final rechecks; this is not a claim that one complete repository-suite invocation exited successfully.

An earlier sandboxed focused run of `TestEditableSystemRoleChangesRefreshEveryOpenRoleConnection` could not connect to its temporary loopback WebSocket servers. Its doctor, reception and guardian cases passed outside the sandbox.

Browser validation uses the isolated production build, Chromium and WebKit, including Arabic/English editing, cancel, save, reload, re-enable, account-management authorization, protected role identities and guardian portal feature gating. Initial failures in the new edit tests were resolved by reopening the permission disclosure after cancel and by checking managed application levels when enabling Edit. The Chromium synthetic-document download check passed outside the sandbox after its sandboxed download was canceled.

The first browser run passed 28/36 cases. The final-build recheck passed 13/14 cases, including both languages of `guardian permissions can be edited and saved while role identity stays protected`, `guardian role editing requires guardian account management authority`, `documents-only guardian can download and export without fetching medical-record screens`, and the shared role-update refresh model. The remaining Arabic WebKit `staff roles can be renamed created and deleted while administrator and guardian stay protected` case passed in isolation (1/1, 18.0s). Its English WebKit counterpart also passed in the final-build recheck after failing in the earlier run. These are selected cases verified across runs, rather than one wholly green browser-suite invocation.

Local detailed logs and browser traces are under `.local/guardian-role-edit-20261101/`.
