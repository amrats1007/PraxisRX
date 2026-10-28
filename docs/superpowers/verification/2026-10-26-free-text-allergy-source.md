# Free-text allergy source and allergen catalog retirement

## Result

- Medical-history allergy sources use the existing ordinary text input without a catalog/datalist. Required and whitespace validation remain unchanged. Existing names and profile save contracts remain intact.
- Removed only the Allergen catalog application from administration, settings routing and active permission catalogs. Its old deep link returns to the administration directory. The Allergies & chronic conditions configuration application remains.
- Legacy shared `allergens` settings remain stored, cannot be changed through the retired owner and are omitted from clinical form master data. Other catalog saves preserve their existing contents.
- Persisted retired role grants/overrides are ignored on account/role reads without rewriting storage. Login/session, user listing, existing role assignment/editing and strict rejection of new retired grants are covered.

## Verification

- RED evidence: all three initial Go regressions failed on the existing catalog; browser input and old-route regressions failed before implementation. The review finding was reproduced with `invalid_application_level` at login before its fix.
- Final `go test ./internal/core ./internal/auth -count=1 -timeout=180s`: passed, including the saved-grant compatibility regression.
- Focused clinical-master-data, diagnosis, medication, vaccination and contract application tests: passed before the saved-grant read adjustment. A redundant repeat was canceled during linking because free system memory fell to about 150 MiB; it did not produce a test result. The full core/auth suites passed after that adjustment.
- `go vet ./internal/core ./internal/auth ./internal/app`: passed after the final fix.
- Frontend TypeScript and Vite production build: passed. Existing large-bundle advisory remains. Server build: passed.
- Chromium: 9/9 focused checks passed, including Arabic/English at 390px/1440px, all directory links, retired route denial and catalog sibling preservation. A preliminary run during the build used the old dist for its first cases; only the completed-build rerun is treated as final.
- Fresh-context read-only review found one Important saved-grant compatibility issue. Fixed with a failing-then-passing integration regression and the complete core/auth suites; no unresolved scope findings.

## Development activation

Consistent SQLite clone preflight and checked loopback activation passed. Strict comparisons verified all 82 protected tables unchanged, including all settings, allergy/history records, account grants, 2 accounts, 7 patients and 10 visits. Schema unchanged; integrity OK; no foreign-key errors; runtime key retained. Both backend 8080 and Vite 5173 returned HTTP 200. The backend serves the exact frontend bundle verified by this task (`index-FLSBmeLQ.js`); a concurrent task subsequently generated a different current dist, so comparison uses this task’s saved build log. Native HTTP probes initially timed out under memory pressure; direct probes without proxy then succeeded. No installer, production deployment, commit or push was performed.

Local evidence: `.local/verification/free-text-allergy-source/` (build/test logs, scoped before-task patch, strict retention helpers and snapshots).
