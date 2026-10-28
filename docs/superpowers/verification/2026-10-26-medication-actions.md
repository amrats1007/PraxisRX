# Medication action placement

User clarification: remove the visible “كل إعدادات الأدوية” caption and arrange the action buttons correctly.

Placed Edit/Save/Cancel first in the footer, followed by the inherited catalog lock. Moved the selected-medicine lock to its own header, outside the disabled editing fieldset. The editable fields retain the original disabled conditions inside a nested fieldset. Scope captions are visually hidden within medication settings; distinct accessible scope names remain available.

Validation:

- Production build passed (`index-ChY5Izeo.css`, `index-4u6STYdt.js`); existing bundle-size warning remains.
- 4 focused Chromium tests passed: Arabic/English scoped actions plus English medicine/dose direction and save/reopen persistence.
- The same 4 scenarios passed on Firefox and WebKit: 8 passed.
- Remaining medication-catalog Chromium regressions: 13 passed, covering reorder/save, cancel, retry, permissions, closed/offline states, empty catalogs and responsive long names.
- Final caption assertion, run after both lock controls load: 2 Chromium tests passed again.
- Independent review found no significant issue; confirmed the item lock is outside disabled fields and existing permissions remain intact.
- Inspected the narrow-screen action layout. Read-only inspection of the user's existing local browser confirmed the hidden captions, correct footer/header groups and LTR English inputs. No live lock, save, navigation or reload actions were performed.

The two routed action tests first failed against the previous footer layout, then passed after the change. They verify the actual request payloads distinguish `setting-item` with `medications/medicine-a` from the whole `setting` resource and exercise reopening both scopes. Only synthetic data was used for these writes.

Existing medicine-catalog design/order changes were preserved. No backend behavior, database migration, commit, push or installer work was included.
