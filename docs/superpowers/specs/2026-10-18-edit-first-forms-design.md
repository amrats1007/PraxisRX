# Explicit editing for saved data

The user wants saved information across PraxisRX to open with disabled controls, and an explicit **تعديل / Edit** button before any changes. Clinic settings must follow this rule while keeping identity, services and contact saves independent.

## Shared behavior

- Use native disabled fieldsets for all editable controls, including nested lists, logo/file pickers and add/remove buttons.
- The Edit button enables only its own form. Preserve existing permission, offline, pending-command and version guards.
- Save is unavailable while locked, including keyboard or programmatic form submission. Successful saves lock the form again; failed saves retain the input and editing state.
- Changing the record, account or access revision resets editing authorization. Existing unresolved-command review/retry controls continue to work.
- Keep existing cancel/navigation and draft behavior. Do not introduce automatic saves or change backend APIs.
- Search, filters, navigation, login and explicit workflow confirmations are controls/actions rather than saved-data editors.

## Coverage

1. Shared CommandForm and reception PreparationForm.
2. Administration: separate clinic sections, schedule/capacity, configuration lists, policies, staff access, printing, backup settings and clinical catalogs.
3. Patient and family demographics, guardian profile/contact forms and clinical history/record editors.
4. Saved reception booking/registration, intake, payment-choice and result-correction forms.
5. Remaining saved-data editors found in the source inventory, with their existing authorization and clinical restrictions preserved.

The user explicitly confirmed that only saved-data forms are locked; new-data forms remain immediately editable. Use an explicit edit-first flag and record identity instead of inferring saved state from DOM values.

## Verification

Exercise locked controls and no writes before Edit, save/relock, failure retention, changing entity/access, offline/pending guards, and per-form independence. Verify real clinic-section saving against an isolated local server and review Arabic/English desktop/mobile presentation. Keep version 1.0.0 and preserve the development database.
