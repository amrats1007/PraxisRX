# Clinical prescription preview runtime fix

The running frontend at loopback port 5173 had current prescription-test selection code, but its development API on port 8080 was still running the executable built at 12:32 on 2026-10-31. Inspection of that binary confirmed it supported `testContext` but did not contain the newer `selectedTestOrderIds` JSON field. The current API decoder rejects unknown fields, accounting for the generic invalid-input preview error.

## Correction

- Ran the requested-test authoritative-visit and selected-subset/none preview/PDF regressions against the current source: passed in 3.932s.
- Built the current development server into `.local/prescription-preview-runtime-20261031-01a191da/clinic-server.exe`, retaining the previous executable for rollback.
- Verified the existing listener was the expected development process on `127.0.0.1:8080`, then replaced that process using its existing data and backup directory arguments. The updated process is 22784. No frontend reload, prescription save, permission edit or installer change was performed.
- Verified the updated process owns the same loopback listener and its health endpoint reports available.

## Browser outcome

The already-open clinical prescription recovered after reconnecting to the updated API. Its preview reports ready, contains two pages with both overlays loaded, and has zero preview alerts. The unsaved draft still contains five selected medicines, four checked test requests and the existing 124-character instructions. No patient details or credentials are copied into this record.

A cropped proof image is saved at `.local/prescription-preview-runtime-20261031-01a191da/preview-fixed.jpg`.
