# Selected API additions and compatibility

The published OpenAPI document remains OpenAPI 3.1.0 with product version
`1.0.0`. This change documents the selected draft recovery, report and health
additions; it does not claim that every existing endpoint has a fully typed
response or introduce a new product release.

`GET /api/v1/staff/drafts/key` returns the normal `{ "data": ... }` envelope
with `version`, `userId`, `keyId` and `key`. The key belongs to the current
active, unrestricted staff account and current application authority. The
response uses `Cache-Control: no-store`; consumers must not log or persist the
plaintext recovery key. Authentication alone does not grant draft access.

`POST /api/v1/staff/health/incidents/{code}/ack` accepts `{ "occurrences": 1 }` with the caller-observed generation,
the staff session, CSRF token and an `Idempotency-Key`. It requires
`settings.manage` and the current system-health application access. It returns
the acknowledged incident in `data`, records the acknowledging actor and
assigns that actor when no assignee exists. Acknowledgement does not resolve
the cause. A later recurrence invalidates old acknowledgements, including cached replay. Unknown or missing incidents return 404; resolved incidents and
idempotency conflicts return 409. Errors retain the normal `error.code`,
localized `error.message` and `error.requestId` envelope.

The existing report data now describes optional `metadata`, `metricDictionary`
and `metricResults` fields. Metadata records the dictionary version, Cairo
period filters, snapshot time and transaction boundary; `sourceEventSequence`
is the outbox sequence from that same read transaction. Metric definitions
describe the source, period, unit, denominator and exclusions. Scalar results
retain `value`, `availability`, `denominator`, `sampleCount`, `unknownCount` and
`excludedCount`. Numeric zero is a measured result. A zero denominator yields
`value: null` with `availability: "no_denominator"`; it must not become zero or
an omitted value. A non-ratio result has `denominator: null`. Application
projection may omit inaccessible metrics, and table column definitions need
not have scalar entries in `metricResults`.

`GET /api/v1/staff/reports` accepts an optional `view` query parameter.
`summary` returns the permitted report totals and provenance without embedding
individual `financial.allocations` rows. `visits`, `queue`, `finance`, and
`clinical` compute the requested report section with its own application
authorization. The request without `view` retains the existing full report.
Use the existing bounded export with `report=allocations` for period details.
Report data and export provenance use a single SQLite read snapshot per request.

Health data now describes optional `buildIdentity`, `incidents`,
`incidentStatus` and `operationalReadiness` fields. Build identity describes
the running executable, Go runtime and schema definition; source or executable
identity evidence may be absent. Readiness keeps storage checks, local/site/
cloud copy checks and recovery objectives separate. `unknown` is not success.
Optional timestamps and observed durations are omitted when evidence is
unavailable. Boolean false and observed integer zero remain present. Incidents
may be absent if `incidentStatus` reports `unavailable`.

Existing report and health fields remain accepted. The additive top-level data
fields are optional in the schemas so earlier response shapes remain valid;
when present, their documented nested structures are checked. Response objects
allow unknown fields, and clients should ignore fields they do not understand.
Removing fields, changing their meanings or types, tightening existing input
requirements or changing error-envelope semantics requires a separate
compatibility review. `dictionaryVersion` is a metric-definition identifier,
not the product version.

`internal/app/selected_contract_test.go` exercises real application handlers
with authenticated staff fixtures. It checks the selected success/error
envelopes, existing report/health fields, zero/false/null behavior and additive
compatibility. Its small schema checker covers references, JSON types,
required properties, arrays and additional properties used by these selected
schemas. It is not a general OpenAPI validator, a guarantee about all routes,
or evidence of deployment or production acceptance.

`GET /api/v1/staff/command-receipts/{key}` reads only the current-authorized actor's receipt metadata. `committed` proves a stored receipt; `unresolved` does not prove no save, since an in-flight command may still commit. The endpoint never selects the cached response or payload. `recordedAt` is the command serialization timestamp, not an exact commit time. Current session, permission, application and resource guards also apply to this read. The recovery UI uses proof only for review, never as a workflow result or created resource ID.
