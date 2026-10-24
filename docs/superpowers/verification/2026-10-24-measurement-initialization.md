# Measurement initialization repair

## Observed cause

The referenced development-reset chat confirms that reset removed settings while retaining accounts. A read-only inspection of the active development database found no `vitals` setting. Its editor therefore started with no complaint or fixed definitions. A row added to its sidebar was local draft state; the API rejected its save because the mandatory complaint definition was absent. New-patient registration independently saved the patient, then failed visit creation with `vitals_not_configured`.

## Resulting behavior

- Missing settings project the same built-in intake baseline used by clinic setup. Following the user's temperature-default correction on 2026-10-24, it contains complaint and weight required, with fixed height, head circumference and BMI definitions also available. Temperature is not included automatically. See `2026-10-24-temperature-defaults.md`.
- Reads do not persist a setting. Administration receives version 0 and Save only; defaults alone do not establish saved data.
- The first save permits the system's own fixed identities and assigns custom measurement and linked-field identities on the server. Reload retains the saved definitions and version.
- Existing saved definitions and omitted legacy fields retain their meaning. Invalid existing rows are never replaced by projected defaults, including for managed application access.
- Reception registration, required-field snapshots and visit preparation read the same baseline. Missing configuration no longer interrupts patient-plus-visit creation. Required intake still applies before room entry.
- Patient and visit command replay retains one patient, one appointment and one visit. No real patient or visit was created during verification.

## Evidence

- Real HTTP red tests reproduced missing editor defaults, first-save `invalid_configuration`, and new-patient visit `vitals_not_configured`.
- Browser red tests reproduced disabled Save on an unsaved baseline.
- Read-only review found a projected-value versus stored-row distinction for malformed/null managed settings. A failing managed-account regression reproduced it; the fix checks actual SQL-row presence.
- The focused backend run passed normalization, first save/replay/reload, new-patient visit registration, preserved invalid data, managed invalid rows, and existing complaint/measurement policy round trips. Logs: `.local/measurement-initialization/review-green.txt`.
- Final new browser regressions: **8 passed (40.3s)**, Arabic and English on Chromium and WebKit. They check all four fixed definitions and complaint before first save, Save-to-Edit transition, custom identity, and reload persistence. Log: `.local/measurement-initialization/browser-final.txt`.
- Related browser run: 22 of 24 passed initially; two WebKit assertions timed out during loading. Isolated follow-up passed the affected reception case and custom save/reload case. The final new cases use a condition-based 15-second wait for saved controls and all pass.
- Frontend production build passed (`index-Dy7aiXRp.js`), with the existing bundle-size advisory. PraxisRX remains `1.0.0`.
- The first full Go run exposed `TestRoomEntryComplaintPolicySettingsRoundTrip` and `TestRoomEntryMeasurementPolicySettingsRoundTrip`; preserving omitted legacy fields resolved both. Full `internal/auth` and `internal/measurements` suites then passed on the final source. Log: `.local/measurement-initialization/go-final-changed.txt`.
- The broad run also hit `TestSetupPermissionRepairAuthorityProposalLeavesLiveRotationAndEvidenceReplacementAvailable`, `TestUpdateNativeRestorePublisherResumesBothPublicationCuts`, and `TestUpdateNativeTransactionRestoresCheckpointAfterFailedTargetWrites` under the workspace-created temporary directory. A new normal-user temporary directory resolved the access errors without product changes or weakened ACL assertions: the complete `internal/platform` suite passed, and both affected `internal/setup` cases and all their subcases passed. Logs: `.local/measurement-initialization/go-final-changed.txt` and `go-native-setup-final.txt`. All other packages passed the broad run, including `internal/operations`, `internal/app`, `internal/store` and `internal/workday`.

## Development activation

The fresh server executable was built successfully and activated on `127.0.0.1:8080` (PID 15540). Vite, the frontend and the current vitals source all returned HTTP 200. Setup confirms `development:true`, `required:false`.

An online SQLite backup was taken before restarting. The post-restart verifier confirmed identical retained contents across **84 protected tables**, both accounts retained, the runtime key unchanged, integrity `ok`, and zero foreign-key errors. No patient, visit, appointment or setting was inserted to make the visible repair work; system definitions are projected on reads. Runtime evidence: `.local/measurement-initialization/runtime-refresh.txt` and `runtime-retention.json`.

No installer, commit or publication was requested.
