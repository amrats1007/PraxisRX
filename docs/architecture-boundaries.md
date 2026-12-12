# Module boundaries and invariant entry points

PraxisRX remains a single Go process with an embedded React PWA and local SQLite.
This change does not introduce network services or move clinic data to a new DB.

| Owner | Responsibility | Approved integration boundary |
| --- | --- | --- |
| `internal/auth` | Staff/guardian sessions, CSRF, current account and workspace authority | Middleware supplies actor and transaction-scoped session checks; it audits admitted sensitive reads without search text |
| `internal/core` | Domain command transaction, permission/application/resource guards, receipts, audit and outbox | `Engine.Command`; external heavy work uses preflight checks, then rechecks inside the final command |
| `internal/operations` | Patient identity, booking, reception and operational visits | Existing registered use cases; their guards remain inside the command path |
| `internal/clinic` | Saved clinical records/results, money and report meaning | Report data is computed in one read transaction with sequence/period metadata; exports reuse that meaning |
| `internal/documents` | Versioned templates/artifacts, rendering, exports and hostile PDF validation | Bounded admission; immutable print plan followed by final revalidation; isolated PDF worker; audited, reauthorized delivery |
| `internal/store` | SQLite connection policy, schema and durable upgrades | `store.Open` validates compatibility and applies upgrades; callers do not replace this with a raw unconfigured connection |
| `internal/platform` | Vault/key wrapping, encrypted backup/recovery, Windows protection, build identity and remote Access verification | Platform APIs; readiness projections cannot turn absent machine/provider evidence into success |
| `internal/app` | Route composition, listeners, files and operational monitoring | Integrates the owners above, preserves LAN/remote/guardian separation and applies maintenance gates |
| `web/src` | Typed new contracts, user workflow, resource context and encrypted recoverable drafts | Server remains authoritative; UI state cannot confer permission or prove a save from an absent response |

The database is still shared across modules. This is a documented ownership and
entry-point contract, not a claim that every existing SQL statement has been
converted into an isolated repository interface. Small new use cases should use
the existing owners rather than duplicating rules or adding a second writer.

## Transaction and heavy-work rules

1. Domain changes use `Engine.Command`, with a stable logical key, action,
   resource and payload. Mutation, receipt, permission/application/resource
   metadata, audit and outbox commit atomically.
2. Authorization hooks run before both mutation and receipt replay. A cached
   success cannot restore a revoked session or grant.
3. Heavy preparation has no authority to publish a domain change. Finalization
   checks current authority and all inputs that can affect the artifact.
4. Admission rejects excess document work rather than growing an unbounded
   queue. PDF parsing uses a separate process, deadline, parser limits and a
   Windows Job memory/process limit. This is resource/process isolation under
   the service account; it is not a separate low-privilege account or an AV scan.
5. `AuditAccess` rechecks current authority and durably records disclosure. Read
   audit creates no command receipt or domain outbox event. Handler-specific
   binding/visibility checks remain required.

## Diagnostics and audit

Service diagnostics retain the existing bounded rotating files (10 MiB per
file, five retained generations in `clinic-server`). They contain selected
codes/request IDs and resource counters, not body text, search terms, tokens or
patient-name labels. Database audit is independent of this rotation; log
cleanup must never delete audit rows. The additional monitor stores at most one
operational incident per supported fixed cause, including recurrence count;
acknowledging an incident neither clears the cause nor modifies clinical alerts.

## Version identities

Product version remains **1.0.0**. The staff health response separately identifies
the running executable's SHA-256, available source revision/dirty metadata,
Go/OS/architecture and schema contract. An unavailable observation stays unknown.
`schemaDefinitionSHA256` hashes the embedded `schema.sql`; it is not presented as
a fingerprint of every installed migration/data row. Build-evidence files bind
the source, dependency lockfiles, check outcomes and optional executable bytes.

Tests and source builds do not activate the current clinic process, prove a
physical print, verify provider credentials or qualify a replacement host.

## Read-audit coverage and integrity limits

The finite sensitive-read categories currently include patient/visit/history,
clinical profiles, guardians/children/bindings/child requests, finance charges/
register/payments/refunds, reports, attachments and print artifacts. The audit
label contains the route category and optionally the bounded path ID; it never
contains query search text or response bodies. These are admitted read attempts,
not claims that every response subsequently completed. Authority is rechecked
on every read, but a repeated `data.read` of the same label by the same actor
within 15 minutes of a recorded row (`core.ReadAuditWindow`) adds no row, so
pages that reload on every clinic update do not grow the audit per reload.
Downloads, exports and prints are recorded every time. File/artifact/export
handlers separately audit and recheck delivery where implemented.

The durable audit table is not currently a tamper-evident chain anchored to an
independent checkpoint. A compromised database/service identity can alter both
clinical state and its local audit. Backup integrity checks do not prove this
history was not rewritten before backup. Independent checkpoint custody, key
separation, retention and result-event coverage need a separate implementation
and operational acceptance; item 51 remains partial for those explicit reasons.
