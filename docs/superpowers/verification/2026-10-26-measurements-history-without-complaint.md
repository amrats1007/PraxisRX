# Measurement history without complaints — 2026-10-26

The Measurements & vital signs previous-visit summary and detail dialog now contain measurements only. Visits containing only a complaint are omitted from that section, including legacy complaints stored in observations. The dedicated complaint history and saved clinical data are preserved. Empty-state copy now refers to measurements and vital signs.

Measurement recording time also ignores complaint-only saves. The server stores the old observation state in each save snapshot, so the history model compares each snapshot with the following snapshot or current observations before accepting its timestamp. Missing metadata does not imply a measurement change.

Verification:

- Watched the new complaint-only visit regression fail before the display/history fix and pass afterward.
- Watched the complaint-only save timestamp regression fail before the timestamp fix and pass afterward.
- All 24 history-model tests passed on final source, covering legacy complaints, custom zero/false measurements, timestamps and existing record history.
- `npm run build` passed on final source.
- Final browser checks passed: 12 Arabic/English measurement and growth detail scenarios across Chromium, Firefox and WebKit, plus two Chromium all-clinical-tab scenarios at 390px and 1440px. They verify measurements from the exact saved visit, complaint exclusion, retained dedicated complaint history and no writes.
- Six additional Chromium regression scenarios passed for canonical measurement order and patient-file/history readers, alongside the earlier run of the two all-tab scenarios. These preceded the isolated timestamp follow-up; the two all-tab scenarios were repeated on final source.
- The initial concurrent detail run passed ten scenarios; two WebKit scenarios reached the five-second count assertion while still displaying the loading state. The final run used the surrounding resource assertions' 15-second allowance and one worker; all 12 passed.
- Inspected the final Arabic measurement dialog screenshot: measurement cards start at the top with no complaint card or leftover gap.
- Independent review found no remaining actionable issues. Scoped `git diff --check` passed apart from line-ending warnings.

Synthetic browser evidence is under `.local/verification/measurements-history-complaint/`, with final screenshots in `details-final/`. No live patient data was changed. This task did not rebuild installers, restart the backend, commit or push.
