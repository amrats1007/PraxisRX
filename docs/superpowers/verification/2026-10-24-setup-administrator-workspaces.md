# Setup administrator identity and workspace access

Implemented 24 October 2026 in the existing dirty checkout. Product remains PraxisRX 1.0.0. No commit, publication, or installer rebuild.

## Result

- Setup persists the initial staff account with workspace role `admin` and the existing complete finite permission catalog. Both names remain entered in setup; the English name is also saved as account identity.
- Administrator account rows/details expose the English name, alongside the existing name and username. Account edits retain permission dominance, locks, access-version checks, and command idempotency. English-only changes require a version too.
- Personal-name fields were removed from clinic identity controls and its outgoing section patch. Existing clinic physician metadata remains retained for compatibility.
- Authorized administrators can select doctor, reception, or administration in the header. An explicit workspace query survives reload, internal navigation, and browser history. Selection updates presentation/context without replacing the authenticated actor or its grants. Clinical patient selection is cleared when switching.
- Normal doctor/assistant navigation remains unchanged; query parameters do not grant a restricted account another workspace or more data.
- Existing schema-one databases receive `users.name_en`. A durable migration classifies only an original setup account proven by a `clinic.setup` audit event and lacking an explicit workspace role. It preserves credentials, grants, deliberate role choices, and later edits/revocations.

## Verification

- Observed the initial setup regression fail because the returned account lacked role `admin`.
- Observed the browser regression fail because the administrator lacked the doctor workspace switch.
- Observed the old-schema upgrade regression fail before English-name storage/classification was implemented.
- An independent read-only review found an English-only version-check omission. Reproduced an unversioned rename returning 200, then added the guard and a regression expecting 409. No other in-scope findings.
- Final `go test ./internal/auth ./internal/store ./internal/core`: PASS, 21.634s / 12.498s / 7.938s. Targeted published OpenAPI contract test in `internal/app`: PASS, 2.075s.
- Production frontend build: PASS; assets `index-B7g-s-UT.js` and `index-CFFt0IwY.css`. Existing large-chunk advisory remains.
- 30 focused Playwright cases passed on Chromium and WebKit in 1.4m. Coverage includes Arabic/English administrator names and versioned edits, workspace switching/reload/back/clinical card navigation/mobile overflow, restricted workspace query, setup saving, clinic field separation, and existing doctor/reception/admin navigation.
- Inspected rendered Arabic administrator account rows and the 390px administration workspace. Evidence: `.local/setup-administrator/browser-green/`.

## Local development activation

Built `.local/setup-administrator/clinic-server.exe` and restarted only the verified local `serve --dev` process after a consistent SQLite snapshot. Active development metadata now points to PID 19596. Frontend, Vite and workspace source returned HTTP 200; setup reports development true / required false.

Retention verification preserved both existing accounts, every pre-existing account field and grant, the runtime key, and 81 other protected tables. SQLite integrity was `ok`, with zero foreign-key errors. This development database has no surviving `clinic.setup` audit event, so no existing account role was inferred or changed. New setup and provenance-backed upgrades were verified in isolated integration tests. Installed clinic data and packaged installers were not changed.
