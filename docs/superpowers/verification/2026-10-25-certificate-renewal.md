# In-system certificate renewal — verification

Status: implementation, verification and independent review complete. Installed runtime unchanged.

## Result

System health contains a bilingual **Renew certificate** action in the TLS card. The backend projects its capability from edit authority, managed live TLS availability and application/data state. The confirmation retains the selected language and shared theme, disables duplicate/offline submissions, preserves an idempotency key across uncertain retries, and updates dates from completed server status and later authoritative reads.

Online renewal retains the encrypted clinic CA, public root, existing leaf private key and complete SANs. A validated atomic provider applies the certificate to new TLS handshakes without stopping the service or disconnecting established sessions. The offline CLI still rotates leaf material separately and remains subject to its stop/instance-lock requirements.

An authenticated `tls/renewal.json` stores only old/new public certificates and metadata, retained key/root hashes and the command identity. Before startup activation or another renewal, recovery compares it with the committed SQLite command receipt. Uncommitted publications restore prior material; committed ones retain the issued certificate. Partial old/new file combinations are reconciled conditionally, and unexpected/tampered authority retains evidence and fails closed.

## Evidence already observed

- Expected REDs: absent platform/API methods; unauthorized/sibling authority admitted before exact command mappings; forged-portal receipt replay; missing UI button; rollback metadata-sharing retry; ignored private PEM in public chain; tampered intent publication; startup activation without receipt recovery; newer authoritative certificate obscured by UI overlay.
- Focused Windows amd64 Go run passed for core/platform/app/setup/clinic-server (root session90171), including actual TLS handshakes, unchanged root/key/SANs, stale revision/idempotency/concurrency, native sharing failures, audit failure, intent authentication and committed/uncommitted/partial crash recovery.
- Independent whole-feature source review found and then accepted repairs for the audit/crash gap and stale UI overlay. Final re-review reported no actionable scoped findings.
- Production TypeScript/Vite build passed (root17923), with the existing large-bundle advisory; final JS `index-CnW04NIC.js`.
- Synthetic Chromium System health suite: 42 passed before the final focus-only correction. Final changed focus/fence/mobile cases: 18 passed across Chromium/Firefox/WebKit. Administration regressions: 33 passed. Root inspected both logs and Arabic desktop/mobile captures.
- Further inspection identified that the mobile dark fixture could be overwritten by initial application theme state. The test now sets the stored preference before startup and asserts actual root/modal background and text colors. All 9 true-dark desktop/mobile checks passed across Chromium/Firefox/WebKit; root inspected the corrected Arabic dark capture. No product CSS correction was needed.

## Final checks

- Full Windows amd64 `go test -p 1 ./... -count=1 -timeout=8m` passed (root10624): 23 packages, zero failures; web has no Go tests.
- Full-source `go vet -p 1 ./...` passed. Its sequential script then attempted x86 compilation, which encountered a concurrent frontend asset replacement (`index-BVbjjGou.js` disappeared during embedding). This was a build-input race, not a failing Go check.
- Windows x86 compilation passed from an isolated evaluation snapshot containing 24 matching Go/API feature inputs and the protected verified frontend build. The resulting task-local executable is PE machine `0x14c`; it was not run, packaged or installed. See `build-snapshot.json`, `build-x86-result.json` and `verification-summary.json`.
- All 30 scoped source hashes matched before/after final checks. Unrelated concurrent frontend builds changed the shared dist; it was preserved rather than reset. Browser tests and x86 compilation used the verified `index-CnW04NIC.js` snapshot. This is not a claim that the shared dist or production runtime was frozen.
- Scoped whitespace validation passed. The standard existing large-bundle advisory remains; no new dependencies were added.

## Scope and artifacts

All UI API mutations used intercepted synthetic fixtures; Go tests used isolated temporary vaults and databases. No live certificate was renewed, no installed service was stopped/replaced, and no host/client trust store, network, clinical data or installer package was changed by this feature task. Existing unrelated changes remain in the shared checkout. Product version remains **1.0.0**. Source/build verification is not an installed-host upgrade or clinic acceptance.

Evidence is in `.local/certificate-renewal-20261025/`, `.local/certificate-renewal-ui-*.log`, and `.local/certificate-renewal/`. Key logs are `go-test-amd64.log`, `certificate-renewal-ui-chromium-verified.log`, `certificate-renewal-ui-focus-fence-final.log`, and `certificate-renewal-ui-administration.log`. Scoped input hashes were recorded before final broad checks in `inputs-before-final.json`.
