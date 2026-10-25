# National ID live validation — 2026-10-24

The user confirmed both symptoms: duplicate patient creation and no warning while entering an existing national ID. Read-only inspection found four patient rows with one national ID, representing three active identities and one merged alias. All four creation timestamps precede activation of the earlier server build containing the authoritative create/update uniqueness check. Existing duplicates were preserved for deliberate review; no patient was removed, merged or renumbered by this correction.

## Delivered behavior

- A read-only `POST /api/v1/staff/patients/national-id-check` checks a complete valid number before saving, using the same national-ID normalization and merged-identity ownership rules as the authoritative save path. The number remains in the request body. A conflicting ID returns `duplicate_national_id` without exposing the owner's details.
- Independent create-only accounts can check availability without patient-read access. Supplying an existing patient ID for an edit exemption requires patient-edit permission and an active file. Authentication and CSRF remain enforced.
- The shared registration/demographics field checks after a short typing debounce, shows a clear Arabic/English error and marks the input invalid. Native validity blocks submission once a duplicate is known. Changing/clearing the number removes the old warning; aborted or outdated responses cannot mark a different number invalid.
- The serialized create/update command remains the authoritative protection, including when typing checks are delayed/unavailable or someone registers the number concurrently. Confirmation and duplicate reasons cannot bypass it. Optional blank national IDs and editing the same patient's own number remain supported.

## Checks

- New API regression tests initially failed with 405 for the missing check route. The browser regression initially failed because the old field had no duplicate error or invalid state.
- Existing focused national-ID operation tests passed before the new UI work.
- Full authenticated app tests verify create rejection, Arabic digits, confirmation/reason bypass attempts, update rejection, keeping the owner's number, create-only access without data disclosure, forbidden read-only access and unauthenticated rejection.
- The independent review found a normalization error in the first draft of the check handler: normalization replaces the input pointer, so the lookup must use `patientNationalID(input)`. This was corrected and verified by the Arabic-ID cases. No remaining blocking review findings.
- `go test ./... -count=1 -timeout=300s` passed for the entire Go project, including app, auth, operations, core, store, setup and Windows tool packages, using a fresh ordinary-user temporary directory with `GOFLAGS=-p=1`.
- Production frontend builds passed to the immutable `.local/national-id-live-fix-20261024/web-build` and `web/dist`, followed by rebuilding the embedded server. Existing Vite bundle-size advisory remains.
- The four new browser cases passed: Arabic and English on Chromium and WebKit. They verify the warning before save, zero save requests for a known duplicate, clearing validity after correcting the ID and a successful save with the unused number.
- Eight related duplicate-review/disclosure cases passed across the same browsers. The shared-phone fixture now uses distinct national IDs, so its permitted confirmation represents a potential duplicate by phone rather than contradicting the hard national-ID rule; all four desktop/mobile checks passed after that correction. An initial assertion wrongly counted the registration form's retained generic validation banner as the field's duplicate alert; the regression now scopes to the national-ID field and checks native `validationMessage` as well.
- A pre-existing fee test used the removed generic registration button. Its navigation was updated to current patient search. Its price calculations and priority transitions pass, but `visit fee follows visit type and priority including an explicitly free urgent visit` still fails on Chromium and WebKit because the existing fee-value box and payment select differ in height by 4 px (expected at most 1 px). No fee UI/CSS was changed for this national-ID correction. These two visual failures remain outside this correction; the browser suite is not represented as wholly green.
- Formatting and diff checks passed.

## Compiled-server and local activation evidence

The exact newly built executable was started on a separate loopback port with a fresh synthetic database and a synthetic registrar session. Thirteen real HTTP steps passed: login, initial create, duplicate rejection, confirmation rejection, reason rejection, Arabic-digit rejection, availability checks for Latin/Arabic input, own-ID exemption, another distinct create, conflicting update rejection, retaining the owner's ID and final patient listing. Only two synthetic patients exist, and only one owns the tested number. The isolated process was stopped afterward.

The same executable was then activated on the recorded development service after a consistent SQLite backup and exact process-path/command-line checks. Retention comparison confirms 81 protected tables unchanged, both accounts retained, all four existing patient rows retained, the visit and settings retained, unchanged runtime key, SQLite integrity `ok` and zero foreign-key errors. The frontend and its national-ID source return HTTP 200. Existing duplicate files were preserved.

Final running executable SHA-256: `BE8733E033107609AF6D5335817D4F17A62D3481538FBB8D70404BEA85B3A861`. The recorded process matches that executable and `serve --dev`; the source served at the user's `127.0.0.1:5173` origin contains the live check.

The current user Chrome tab could initially be read, but subsequent inspection lost its debugger attachment. No patient creation or modification was attempted through that tab. The UI evidence is from isolated browser checks; real HTTP acceptance used the compiled executable with synthetic data. A page refresh loads the new client behavior for an already open tab.

Local evidence: `.local/national-id-live-fix-20261024/` contains the synthetic binary/API checks, isolated browser results, snapshots, runtime logs and retention comparison. Product version remains `1.0.0`; no installer or clinic-host rollout was performed.
