# Patient file and identity verification

The user approved the design in this chat. Product name/version remain PraxisRX 1.0.0.

## Delivered behavior

- National IDs are normalized and checked inside the serialized patient-create/update command. Confirmation and duplicate reasons cannot bypass the check. Empty IDs remain optional. Merged aliases share the surviving patient's identity and reserve the number against other patient families.
- Connection/install controls are in header actions before appearance. Workspace names leave the profile and open their respective home. The profile's back button is removed.
- Patient files use vertical, keyboard-accessible side tabs. Order: demographics, visits/bookings, visit details, the ten doctor clinical sections, fees. Results/attachments no longer have a separate tab.
- Visit details include registration/arrival/booking/lifecycle information, observations, room sessions, saved records, tests, results and scoped attachments. Clinical section history includes open and closed visits with pagination and exact metadata reads for older records. Growth can use authorized visit demographics without registry access or a measurement editor.
- Fees show summary balances and charge descriptions, adjusted amounts, paid/outstanding amounts, receipts, allocations, refunds and references.

## Backend/build checks

- `go test ./internal/operations ./internal/clinic ./internal/app ./internal/core -count=1 -timeout=300s`: all four packages passed, using a fresh ordinary Windows temporary directory.
- After adding linked booking metadata, `go test ./internal/operations -count=1 -timeout=300s`: passed (71.544s).
- `npm run build`: passed. Vite retains its existing large-chunk advisory.
- Prettier checks for changed TSX/CSS/test sources: passed.
- OpenAPI JSON parses successfully; attachment query parameters include patient, visit, record and test-order filters. `git diff --check`: passed.

## Browser checks

- Final immutable production build snapshot: `.local/patient-file-refresh-20261024/build-reviewed/`.
- Snapshot index SHA-256: `DE9075D371FFEBF1D18CABFE805FF31DE382ECCE6E94C5FC2F981DD0DE2A2247`.
- Full patient-file Chromium suite: **39 passed**. Includes clinical-only and scheduling-only access, all open/closed diagnosis history, older test metadata, linked booking schedule, adjusted fees, pagination, live updates, original merged anchors and Arabic/English light/dark layouts at 320–1487px.
- Final Firefox/WebKit focused suite: **28 passed**. Includes the new regression cases, workspace/profile navigation, header placement and mobile/dark screenshots.
- Account-profile suite: all 15 cases passed in the broad run.
- Shared-header suite: 38 passed in the final full run. Its two administration palette cases then passed after repairing the missing data-lock state in the fixture (2 passed in the final focused rerun). All 40 cases are covered by passing final checks.

## Investigation and resolved intermediate failures

The initial 274-case Chromium run produced 263 passes and 11 failures. None is omitted:

- `previous visit tests do not fall back to older orders when the immediate previous visit has none` and `follow-up refreshes linked visit types without losing the entered date`: outdated empty-state copy assertions; updated to current `No data...` while retaining the actual behavioral assertions. Both passed on the immutable-build rerun.
- `structured encounter tabs fit` at 390/768/1440px: actions had already moved outside the form. Updated the selector to the owning record action row. All three passed in the legacy-check rerun.
- `patient file tabs keep their data and actions accessible` at Arabic 320px and English dark 1440px: rebuilding mutable `web/dist` during tests briefly removed assets. This was an execution mistake; all final checks use an immutable build snapshot. Both passed in the final full patient-file run.
- `light/dark navy theme keeps header and editable account data readable`: the fixture had not entered the existing Edit state before inspecting the submit action. Updated that interaction; both passed in the legacy-check rerun.
- `light/dark administration uses the same system palette, header and primary actions as work`: the old fixture omitted the required boolean data-lock state, and mixed actor grants with unrelated application states. The fixture now returns an open data-lock snapshot and derives application states from its actual grants. Both passed in the final focused rerun; product authorization was not changed.

Firefox initially could not launch inside the Windows sandbox (process exit 3221225506). Re-running with an ordinary temporary profile directory outside the sandbox succeeded. A sandboxed attachment-upload test also returned an internal filesystem error; ordinary Windows temporary-directory verification passed without changing product ACL or file logic.

## Review and evidence

Independent review found and repaired the merged-ID ownership case, restricted booking reads, older test visit metadata, linked booking schedule loss and clinical-only growth demographics. Regression checks reproduced each case before its repair. No deferred review findings.

Preview images are in `.local/patient-file-refresh-20261024/previews/`; full browser traces/screenshots are in the sibling final test directories. All patient data in these screenshots is synthetic.

These checks cover source, local build, API tests and isolated browser fixtures. No clinic database, clinic service installation or installer package was changed or executed.
