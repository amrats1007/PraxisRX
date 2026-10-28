# Free-text allergy source and retirement of the allergen application

> **For agentic workers:** Execute inline using superpowers:executing-plans; review the combined change before completion.

**Goal:** Make the medical-history allergy source an ordinary free-text input, detach its datalist and remove the allergen administration application.

**Architecture:** Keep existing allergy record names and save contracts unchanged. Retire the administration directory/access entry, settings routing and generated datalist. Preserve the old shared settings field as compatibility data; the retired application cannot authorize new catalog changes. Other clinical catalog saves must preserve that field and all other siblings.

**Tech stack:** React/TypeScript, Go, existing Playwright and Go tests.

## Constraints

- No deletion or rewriting of patient allergies, family/history records, unrelated catalogs, users, permissions or session data.
- No automatic writes from opening the form. Free-text values use the existing required-field and whitespace validation.
- No schema migration, commit, push or installer rebuild. Preserve unrelated dirty work.
- Existing legacy catalog settings may remain stored but must not supply the input or appear as an administration application.

## Tasks

- [x] Extend existing browser checks for a text input without a list, arbitrary names surviving save/reload, and the administration directory without allergens. Add backend coverage for removed application authority and preservation of old catalog settings when another catalog is edited.
- [x] Remove input/list/editor/application routing connections; remove the active backend application and its legacy all-application refresh/replay listing. Preserve the compatibility setting owner so a direct mutation of the retired field is rejected rather than becoming an unowned write.
- [x] Run focused browser/core/auth/application regressions and build the frontend/server. Review the combined diff for permission and shared-setting regressions.
- [x] Preflight the verified server on a consistent isolated clone, then update the checked development runtime with a backup and strict retained-data comparison. Verify the retired application is absent and document results.

## Review focus

Keep the unrelated Allergies and chronic conditions application; remove only Allergen catalog. Preserve medication/diagnosis/investigation lists, their datalists and their shared-setting payloads. Previously saved arbitrary allergy names must display and round-trip normally. Old deep links must not reopen the retired editor; active permission catalogs must not advertise it.

## Execution ledger

- Initial RED: core application retirement, retained catalog write rejection and clinical API omission all failed for the intended existing behavior. Browser RED showed `list="praxisrx-allergens"`; retired deep link reopened the editor.
- Source change: detached the allergy input/datalist and removed only the active allergen catalog application. Compatibility setting ownership and raw values remain.
- Browser verification: 9/9 focused Chromium checks passed after the frontend build, including Arabic/English at 390px and 1440px, all directory card navigation, retired deep link and shared catalog retention. An initial concurrent run loaded the previous dist for its first cases; the completed-build rerun is the authoritative result.
- Fresh-context review: one Important finding about persisted retired role/override grants. Reproduced as login `invalid_application_level` before fixing. Reads now omit the explicit retired ID from effective access and role projections; incoming new retired grants stay invalid. The regression also covers sessions, account listing, role assignment/editing and read-only retention of stored grants.
- No implementation deviations from user scope; no schema migration or destructive data cleanup.

- Final: fixed retained retired-grant access — `TestRetainedAllergenGrantsDoNotBreakAccountsOrRoles` failed at login before the fix, then the complete core/auth suites passed. Focused app tests passed; optional repeated app linking was stopped under memory pressure. Frontend/server builds and final vet passed.
- Activation complete: clone and live strict retention both passed (82 protected tables, unchanged schema, runtime key retained); backend and Vite HTTP 200; served bundle matches this task’s verified frontend build. No unresolved review findings; no commit/push/installers.
