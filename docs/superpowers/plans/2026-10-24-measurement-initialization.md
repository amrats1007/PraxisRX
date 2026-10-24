# Measurement initialization and first visit repair

**Goal:** Repair first measurement save and new-patient visit registration when no vitals setting has been saved.

**Cause:** The empty vitals editor omits the mandatory complaint definition. Its local list shows drafts, while the API rejects the incomplete configuration. Visit creation independently rejects the absent vitals setting after patient creation succeeds.

**Approach:** Share the existing complaint and fixed measurement baseline as unsaved, read-only defaults. Project it through authorized settings/intake reads without writing configuration. First save assigns custom keys and persists version 1. Existing saved settings, validation, data locks, permissions, Cairo closure rules, and reception command receipts remain authoritative.

- [x] Reproduce absent-definition reads, first save, and patient-plus-visit creation using real authenticated HTTP integration tests. Check replay and invalid saved data.
- [x] Add a shared unsaved baseline and use it for settings, intake, requirements and preparation. Permit only known built-in identities on first creation; preserve omitted legacy fields.
- [x] Verify the version-0 editor can save without an artificial edit and becomes saved only after success. Add browser coverage for new measurement persistence/reload and baseline-only save.
- [x] Run focused backend/browser regressions, build, review, and refresh the development server with a SQLite snapshot and retention proof.

**Constraints:** Preserve dirty work, current data, PraxisRX `1.0.0`, and pending admin header preview. No real patient/visit writes during verification and no automatic visit completion on behalf of the user.
