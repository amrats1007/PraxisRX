# PraxisRX v1 implementation ledger

Approved requirements, updated 2026-10-07: full v1 pediatric clinic modular monolith; Go standalone Windows 10/11 service (x86/x64, any edition/build) with embedded bilingual React PWA; one clinic/physician/room; SQLite WAL, operator-selected data/backup folders and optional BitLocker; encrypted files/backups; UUIDv7; Cairo civil time; EGP minor units. External staff use password authentication without MFA. Verified guardians see signed records and reviewed results unless doctor-restricted. Queue order is staff-controlled. Booking eligibility releases at scheduled end or cancellation. Consultation charge is posted at attendance registration. Clinical finalization, room exit, and assistant completion remain separate. Transfers require staff verification. Backups every 15 minutes; R2 disabled by default. No bulk import.

## Execution

- [x] Shared transactional engine, schema, UUIDv7/Cairo/EGP infrastructure and versioned OpenAPI contract.
- [x] Identity, guardian binding, patient registry, appointments and atomic room control; regressions verified with real SQLite.
- [x] Signed clinical records, visibility, amendments, orders/results, follow-up tasks, payments/refunds, vaccination/inventory and scoped chat.
- [x] Arabic-first interfaces, recoverable guardian registration, role-specific workspaces and independent theme/language preferences.
- [x] Encrypted attachments, portable backup/recovery, bilingual shaping/printing and genuine PDF/DOCX/XLSX exporters.
- [x] Complete allocation ledger, typed longitudinal history and requested report families; real transactional tests and genuine exporters verified.
- [x] Authenticated client WebSocket integration, automatic doctor encounter context and live guardian/assistant updates; individual journeys verified in all three browser engines.
- [x] Native Windows service lifecycle, trusted TLS provisioning, protection attestation, upgrade/recovery code and standalone release packaging; installation-specific hardware acceptance remains pending.
- [x] Native unit/integration and authorization suites, static analysis, 184-operation route-contract checks, 24 complete browser journeys, bilingual document QA, benchmark and standalone release verification. Installation acceptance gates remain documented separately.

Ruling: worktree creation succeeded, but its directory was outside session writable roots; archived unused worktree and implement in writable repository on codex/praxisrx-v1. This preserves the approved implementation without editing main.

Ruling: parallel workers own disjoint modules (web, clinic workflows, document/platform adapters); root owns shared contracts, identity, patient/scheduling operations and HTTP integration. Shared schema contracts are declared before dispatch. Workers do not edit go.mod or shared migration files.

Ruling: production setup requires actual clinic settings and protected paths. Development mode is explicit and separate, runs only on loopback with isolated .local data and synthetic browser-test fixtures. Missing clinic configuration and unvalidated growth data remain disabled, with actionable setup errors; no fabricated production defaults.

## Interface contracts

Go module github.com/misktech/praxisrx. internal/core supplies Actor, Engine, Error, ID, JSON, Require and Command transactional execution. internal/store supplies Open(ctx,path) and schema. Domain modules accept *core.Engine and expose Register(*http.ServeMux, Middleware) with Middleware func(permission string,http.HandlerFunc) http.Handler. Domain route handlers receive authenticated actor using core.ActorFrom(r.Context()). Read/write HTTP helpers in core provide Decode, Reply, Fail and Key. Core.Command commits audit and outbox atomically, serializes writes, preserves idempotency and checks command payload reuse. Commands require Idempotency-Key header; resource version is passed in request JSON for updates. UUIDs and timestamps are supplied by core.

Module route families: /api/v1/staff/patients, guardians, bindings, appointments, visits, records, test-orders, stock, charges, payments, transfer-reports, refunds, chat, settings, reports, print-templates, attachments, growth; /api/v1/guardian/profile, children, appointments, records, payments, transfer-reports, chat, attachments. See internal/store/schema.sql as shared contract. Response envelopes: {data:...}, errors {error:{code,message,requestId}}. Lists return arrays. POST commands return affected entities; mutations emit outbox events and audit records. Header credentials are never accepted in lieu of sessions.

## Verified integration decisions

The application refuses to recreate a missing database in an established installation. An OS file lock prevents concurrent hosts from opening one clinic data directory. Production clinical writes require recovery setup, an initial local encrypted snapshot and current storage-protection verification. Backup/export errors are returned before binary response headers. R2 credentials are stored in encrypted blobs and are never returned by the settings API.

Notification scans close database rows before authorization lookups, advance to the last scanned event rather than the current global maximum, and refresh session permissions. Guardian notification and attachment checks include active relationships, signatures, restriction ancestry and current result review. Remote boot permits read-only public setup status; setup commands remain local. LAN portal links remain on the LAN origin.

Independent auth review exposed and verified fixes for delegation over existing stronger accounts, loss of the last administrator, one-time credential retry delivery, changed-password idempotency, obsolete policy acknowledgement and malformed workflow settings. Session issuance now checks the verified password hash while serializing infrastructure writes with domain commands. Tests cover concurrent password changes and a stale login racing credential replacement.

Production hardware and clinic-supplied inputs are launch acceptance requirements. Synthetic fixtures are confined to explicit loopback development mode. Physical A5 alignment, clean-host cold boot, replacement physical host, configured public tunnel origins and actual R2 receiving storage require installation-specific verification; development tests do not claim these were performed.

Independent final review also proved and fixed registry-only dashboard exposure of financial aggregates. Those SQL queries and fields now require applicable payment, refund or reporting authority; authenticated integration tests cover denial and each permitted financial role.

## Delivery evidence

The approved six stages are implemented in the repository: foundation/contracts/encryption/service code; clinic setup and identity; registry and operations; clinical care and stock; finance and guardian services; and reporting/settings/recovery/release tooling. See [verification evidence](VERIFICATION.md) for executed checks and the outstanding hardware, reference-data and physical-print acceptance gates. Software implementation completion does not imply those installation gates have been performed.

The modular monolith keeps booking, clinical, stock and ledger invariants inside one transactional boundary. SQLite avoids a separate database service while WAL and indexed bounded reads support the configured clinic workload. The pure-Go executable embeds the PWA and fonts to remove frontend runtimes and WAN asset dependencies from clinic operation. Separate native cloudflared and the narrow storage-attestation helper serve specific deployment/security needs; neither replaces local LAN traffic or clinical domain logic. Typed versioned settings and explicit commands preserve future extension without distributing transactional ownership across unnecessary services.

## Installation acceptance preparation

On 2026-10-07 the user chose preparation in this checkout, with production installation on another host. Fresh native tests, static analysis, frontend build, release version/checksum, deployment regressions and script parsing passed. The [acceptance worksheet](INSTALLATION-ACCEPTANCE.md) records the required target evidence and pending sign-off; the LAN-only runtime example supplies no remote listeners. Physical host/service/storage, client trust, replacement-host, actual reference data and print gates remain unverified. Actual clinic configuration and recovery custody stay with the clinic.

## Flexible Windows installation requirement update

The user explicitly replaced the previous deployment restrictions on 2026-10-07 and requested both 32-bit and 64-bit packages. Windows 10/11 edition/build expiry, mandatory NTFS, distinct physical backup devices and mandatory BitLocker are removed from the current policy. Dedicated and everyday host computers are supported; data/backup folders remain distinct and non-containing. The new Arabic native setup automates payload verification, protected state, runtime/TLS/recovery, services, host trust, scoped LAN firewall, readiness and shortcuts. Actual clinic inputs remain user-provided.

Protected metadata is separated from chosen data/backup storage for new installs; legacy explicit layout and portable recovery remain supported. Live database/WAL storage is plaintext without optional disk encryption; ACL-less selected data cannot claim Windows account isolation. Attachment/backup AEAD remains. See the design/plan under docs/superpowers and the Arabic installation guide.

The rc.2 x86/x64 automatic installers were built and inspected after complete native tests/static analysis on both architectures. Its browser journeys passed eight per engine with isolated synthetic backends. Independent setup review fixes cover journal authority, interrupted TLS and exact firewall scope. [Historical rc.2 verification](VERIFICATION.md#historical-rc2-automatic-installation-verification) records those checksums; the latest verification entry records the superseding delivery and physical installation checks still pending.

The user then requested the LAN name `PraxisRx` and automatic recovery-phrase generation. The rc.3 setup uses `https://PraxisRx:8443`, provisions matching TLS names and a managed host-only loopback alias without renaming Windows or changing router/IP settings. Other devices still require name resolution and public-root trust. The generated phrase has 160 bits of randomness and private DPAPI custody under installer configuration authority, with safe interrupted-setup reuse and no substitution for existing manual recovery. Browser DNS-host case normalization preserves the configured origin boundary. The GUI separates phrase display/copy from the bootstrap token and clears rejected private results. Installation acceptance remains a physical-host check.
