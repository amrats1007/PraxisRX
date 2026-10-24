# Saved form action lifecycle

**Goal:** Apply the user's specified action sequence to saved data forms throughout PraxisRX and rename the workday section to `الإغلاق التلقائي للزيارات` / `Automatic visit closure`.

**Design:** New unsaved data shows Save only. Saved open data shows Edit and its existing Close control. Editing shows Save and Cancel only; Cancel restores the saved snapshot. Closed data shows its existing Reopen control without Edit. Existing permissions, server data locks, version checks, clinical drafts and transaction recovery remain authoritative. Blank create-another command forms remain new records after reset.

**Approach:** Keep the shared CommandForm, edit-mode hook and data-lock controls; add explicit saved/closed record context and use the same visibility rules in custom editors. Determine saved settings per application section so a sibling schedule save cannot count as a saved workday. Preserve existing data-lock endpoints and granularity.

## Tasks

- [x] Reproduce the shared Save/Edit/Cancel/Close/Reopen sequence with browser tests, including failed save and cancel restoration.
- [x] Update shared form actions, settings saved-state boundaries and workday naming/state. Add targeted workday coverage with an unsaved section beside saved booking settings.
- [x] Apply equivalent visibility to custom settings editors and clinical/reception record controls. Preserve command receipt/recovery flows.
- [x] Build and run focused shared-form, settings, access and clinical/reception regression checks. Review the resulting diff and record evidence.

## Verification focus

- Defaults and saved sibling settings are not saved data for the current section.
- A failed save stays editable, and no close or edit action appears while editing.
- Reopening only restores view mode; it does not start editing automatically.
- Cancel restores controlled fields and repeatable rows without a write.
- Closed or revoked records cannot submit through keyboard or synthetic events.
