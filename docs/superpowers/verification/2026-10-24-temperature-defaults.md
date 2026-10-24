# Exclude temperature from new-clinic defaults, 2026-10-24

The user confirmed that installed clinic setup restores the chief complaint and fixed measurements, but requested removal of temperature from the initial list because it is not a fixed measurement.

## Change

Removed only the temperature definition from `measurements.DefaultSettings`. This shared source supplies new clinic setup, the unsaved settings projection and reception intake when no settings row exists. The initial list is chief complaint, weight, length/height, head circumference and BMI. Existing required/optional flags are retained.

No saved clinic definition or historical temperature observation is deleted or migrated. Temperature remains supported when configured explicitly, and custom measurement creation remains available. No installed data, development accounts, running server, installer, version or release was changed.

Updated existing production setup and app HTTP integration tests for the five-definition baseline and reduced requirements, plus the browser initialization fixture. The production setup test now exercises editable room-entry policy instead of editing a temperature field that should not exist by default.

## Evidence

- Before the production edit, the updated real production setup test failed because setup returned six definitions including `temperature:true`.
- Backend verification command: `go test ./internal/measurements ./internal/auth ./internal/app ./internal/operations -count=1 -timeout=180s`, with a separate normal-user temporary directory and `GOFLAGS=-p=1`. Log: `.local/default-measurements-temperature-green.txt`.
- Browser initialization checks: initial run 7 passed, one WebKit Arabic baseline case timed out waiting for the initial form after 5 seconds. The unchanged case passed in isolation in 12.3 seconds. All 8 unique Arabic/English cases therefore have passing results across the initial run and isolated rerun; this is aggregate verification. Evidence: `.local/temperature-defaults-browser/` and `.local/temperature-defaults-browser-recheck/`.
- Scoped browser-test Prettier check, Go formatting and Git whitespace check passed.

All four backend package suites passed: measurements (1.012s), auth (37.683s), app (53.556s) and operations (65.492s). This includes actual production setup, missing-settings reads, first custom save/reload/replay and new-patient visit registration.

final result: passed
