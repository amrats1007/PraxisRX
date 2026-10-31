# Independent guardian documents implementation plan

**Goal:** Remove the displayed records prerequisite and its enforcement throughout role management, so documents/export can be enabled without medical-record access.

**Approach:** Remove the dependency from role validation and the editor. Expose the existing issued-document and timeline-export services in a guardian documents surface, using their own permission. Reuse the current export form. Keep medical-record routes separately controlled and retain verified patient bindings, record visibility and revocation checks.

**Scope:** No deletion of documents, medical records or patient data; no change to staff roles or portal enablement. No commit, push or installation.

- [x] Reproduce independent role save/editor selection and document access with failing regression checks.
- [x] Remove the dependency and expose documents with their own permission, without fetching medical-record screens.
- [x] Verify role persistence, document/export access, clinical denial, binding/visibility guards and bilingual browser behavior; build and independently review.
- [x] Activate only the verified isolated development runtime and record verification.
