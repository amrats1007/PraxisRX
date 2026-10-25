# Certificate Renewal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Renew the clinic leaf TLS certificate from the System health application with preserved client trust and uninterrupted service.

**Architecture:** A validated atomic certificate provider serves cached keypairs. A serialized audited application command prepares and publishes a same-key certificate using the existing encrypted CA and SANs. The TLS card offers a capability-gated bilingual confirmation action and refreshes actual status after completion.

**Tech Stack:** Go crypto/tls/x509, existing command/auth engine and native file publication; React/TypeScript/shared Modal; Go tests and Playwright.

**Spec:** `docs/superpowers/specs/2026-10-25-certificate-renewal-design.md`

## Global Constraints

- Preserve unrelated working-tree changes, installed hosts, version 1.0.0 and all clinic data.
- No live rotation, service interruption, deployment, trust or ACL mutations during testing.
- Preserve CA/root/private key/SANs and protected directory ownership.
- Browser paths and private material are never accepted; enforce application edit authority and existing CSRF/idempotency/audit.

## Review Focus

- A read-only user with settings.manage inherited from another application cannot renew.
- An old/stale snapshot or duplicate request cannot silently issue multiple certificates.
- Failed file publication or audit persistence leaves a working active keypair.
- A restart/interrupted metadata write must not leave a mismatched keypair or change trust.
- Confirmation/keyboard/offline/access revocation must not produce an unintended mutation or false success.

### Task 1: Certificate preparation, publication and hot provider

- [x] Write and run failing tests for preserved authority/SANs/key, stale revision, failed publication, rollback and real new TLS handshakes.
- [x] Implement focused `internal/platform/tls_live*.go` helpers; keep TLS directory fixed and account for staging names in inventory where necessary.
- [x] Run focused platform tests; review cryptographic and native publication behavior.

### Task 2: Authorized audited renewal API and live listener integration

- [x] Write and run failing permission/API tests for managed edit vs read/sibling authority, CSRF, idempotency and stale revisions.
- [x] Add exact command scope/permission/level mapping and managed edit capability for system-health.
- [x] Add serialized renewal endpoint, backend capability projection and stable localized errors; wire cached TLS provider into `serve`.
- [x] Run app/core/auth/cmd tests with rollback/failure and handshake coverage.

### Task 3: Bilingual renewal UI

- [x] Add failing browser tests for capability, confirmation/cancellation, pending duplicate/offline, success refresh and error retry.
- [x] Add focused TLS renewal component, themed responsive styles and selected-language copy; update frontend mutation mapping.
- [x] Run the focused browser suite in Arabic/English and inspect mobile/dark captures.

### Task 4: Integration and review

- [x] Run appropriate broader Go checks, TypeScript/Vite build and browser regressions; document unrelated failures if present.
- [x] Obtain independent implementation review and resolve findings.
- [x] Save verification evidence and report implementation vs installed-runtime availability honestly. Do not commit, push, rotate live certificates or deploy without applicable authorization.
