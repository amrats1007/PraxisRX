# Examination and diagnosis tabs implementation plan

Goal: implement the user's six specified clinical workspace changes in the current product.

Architecture: retain the versioned records API, signed-record amendments and permissions. Add medical_examination and diagnosis record bodies to the existing visit record model; use the existing settings-managed clinicalMasterData diagnoses with immutable saved labels. No database schema migration or version change.

Scope:
- Remove only the complaint strip's visible combined heading; add icons to each of its two labels.
- Show visit review only when the review tab is active.
- Rename history to the exact Arabic `التاريخ المرضى`; remove its reason control while retaining a system action description for existing audit-required endpoints.
- Add `الفحص الطبى` after history. As clarified by the user, its fixed typed fields are configured in system settings; physicians enter answers, not field definitions.
- Add `التشخيص` after examination with provisional/final type, an enabled configured diagnosis and detailed description.
- Preserve existing notes, read-only access, saved Edit-first controls, per-patient/visit drafts, conflicts, finalization safeguards and record timeline rendering.

Execution: inline in this task. Preserve unrelated working changes and retained development data; no commits, publishing, reset or installer packaging.

- [x] Add failing backend and browser cases for structured records, catalog snapshots, tab order and isolated drafts.
- [x] Implement typed record normalization/validation and snapshot preservation on revisions.
- [x] Implement the two scoped encounter forms and record rendering; apply the requested existing UI changes.
- [x] Update affected tests, run focused Go/browser checks, inspect desktop/mobile UI and refresh the verified development backend when required.

User clarification: extend `clinicalMasterData` with ordered examination fields (stable IDs, bilingual labels, input type, required/enabled flags, help text and stable choice options). Support short/long text, number, single/multiple selection, radio, checkbox, date/time/datetime, email, telephone and URL. Add a dedicated examination settings application. New records snapshot the enabled field definitions and typed answers server-side; revisions retain their original definitions so later settings changes never reinterpret saved clinical facts. Retain existing free-form examination records as readable/revisable historical evidence.

- [x] Cover configured types, required/choice validation, snapshot retention and settings isolation with failing tests.
- [x] Add the settings builder, typed physician renderer and canonical backend validation.
- [x] Rebuild, verify the revised workflow and refresh the same development runtime without changing retained data.

Verified: frontend TypeScript/Vite build; Go config/auth/clinic/core/app packages; 96 focused browser tests across Chromium/Firefox/WebKit; 390/768/1440 settings captures and typed examination captures. Current development executable and embedded assets are verified in `.local/configured-examination-20261018/`; before/after row hashes match. No patient data was saved or signed in the retained development database.
