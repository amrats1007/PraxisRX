# Certificate renewal from System health

The user requested a renewal button inside PraxisRX after reviewing the existing manual `tls-renew` procedure. Implement directly in the current shared checkout, preserving unrelated work and version 1.0.0. No live certificate rotation, deployment, service stop, installation, or trust-store changes are part of implementation verification.

## Decision

Add a bilingual, themed confirmation action to the TLS card in System health. The running server renews the leaf certificate and atomically activates it for new TLS handshakes. Existing sessions stay connected. Preserve the clinic CA, root fingerprint, current private key, every DNS/IP SAN, and administrator-owned TLS directory. Reusing the existing leaf key allows a single atomic certificate publication without a certificate/key mismatch window. The manual offline command remains available if HTTPS cannot be opened.

Invoking the existing offline CLI from the serving process was rejected because it competes for the instance lock and requires service orchestration. Adding a privileged Windows helper was rejected because the service already has access to its protected state. Hot renewal uses the existing service authority and does not broaden ACLs.

## Contract and authorization

- `GET /staff/health` adds certificate `revision` (SHA256 of the leaf DER), `renewalAllowed`, and optional `renewalUnavailableCode`.
- `POST /staff/health/certificate/renew` accepts `{ "expectedRevision": "<64 lowercase hexadecimal characters>" }`, requires CSRF and Idempotency-Key, and returns completed certificate status.
- System-health becomes editable at managed application level 3 with `settings.manage`; read-level viewers keep read-only access. Add explicit `certificate.renew` command permission, application scope and edit-level mapping; use the existing command engine for current-actor authorization, data/application locks, audit and idempotency.
- Serialize renewals. Reject stale revisions before mutation. Repeated command keys replay the saved result without issuing another certificate. Never accept paths, SANs, certificate bytes, or private material from the browser.
- Development/no running TLS provider is unavailable, not simulated success. Return stable localized error codes without filesystem/key/provider details.

## Publication and UI

Prepare and validate the new certificate before publication. Cache a complete validated keypair in memory for handshakes; atomically replace the public certificate, retain valid prior material on failed publication, and only activate after the audited command succeeds. Keep state metadata consistent; metadata is not the source for displayed validity. Clean up owned staging artifacts and account for interruption in strict inventory checks. Verify Windows publication semantics and regular-file ACL inheritance without altering protected directory ownership.

The UI uses shared Modal, selected Arabic/English copy, existing theme tokens, a pending state, duplicate-click prevention, offline disabling, error/retry and authoritative refreshed dates. Access changes remount pending UI state. Cancellation performs no mutation. Only the backend capability enables the action.

## Acceptance

Tests cover permission levels/revocation/CSRF, stale revision and idempotency, unchanged CA/key/SANs, actual TLS handshakes before/after activation, failed preparation/publication, audit failure handling, localized confirmation/cancellation/pending/error/success, and light/dark responsive layout. Run focused Go and browser suites plus required compilation. Report source/build verification separately from installed-host acceptance.
