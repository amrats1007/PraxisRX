# Build evidence, dependency inventory and CI

`node scripts/build-evidence.mjs --output .local/build-evidence` writes:

- `evidence.json`: source commit and dirty state, exact SHA-256 hashes of
  `go.mod`, `go.sum` and `web/package-lock.json`, generation time, optional
  artifact hash, and explicit check outcomes.
- `sbom.cdx.json`: CycloneDX 1.6 JSON inventory of the selected Go module graph
  (`go list -m -json all`), npm locked packages, and bundled document font files.
- `licenses.json`: npm declarations, unresolved Go/module declarations,
  notice-file hashes, and bundled-font hashes requiring notice review.

Use `--artifact path/to/clinic-server.exe` to bind evidence to the actual bytes.
An omitted artifact is `not_supplied`; an explicitly supplied missing artifact
fails. This does not change the product version or authorize release. Source
without a readable Git repository is `unavailable`, not a fabricated commit or
clean tree. Lockfile hashes are reproducible; generation timestamps and SBOM
UUIDs intentionally differ between runs.

`--checks path/to/checks.json` accepts an array of `{ "id": "build", "status":
"passed" }` records. Allowed statuses are `passed`, `failed`, `not_run` and
`blocked`; additional evidence references may be included in each record.
Supplying checks makes any nonpassed outcome produce a failing exit code while
still saving the evidence. Without supplied checks, status is `not_run`.
The collector never invokes tests or infers their success. `--go-modules file`
accepts captured `go list -m -json all` output or a JSON array for offline
collection; the inventory labels this supplied source explicitly.

This inventory covers the **build dependency graph**, including transitive,
development, optional and platform-specific locked npm packages. Development
packages use CycloneDX `scope=excluded` to show they are excluded from the
application's runtime requirement, while remaining in the inventory. It is not
a linker-level or browser-runtime reachability inventory. Go module checksums
and npm integrity strings are retained as properties, rather than being
mislabelled as hashes of the built executable. Module replacements are recorded.

A declaration is not a compliance decision. Go module metadata has no license
field, so notices are collected where available and license identity remains
unresolved for review. Missing npm declarations remain unresolved. Font notices
and the frontend third-party notices are inventoried by path/hash. This work
does not assert all attribution obligations have been met or all licenses are
compatible. The public formats follow the [CycloneDX 1.6 JSON schema](https://cyclonedx.org/schema/bom-1.6.schema.json).

## Windows verification workflow

`.github/workflows/verify.yml` runs on pull requests, main/master pushes and
manual dispatch. It installs the Go version pinned in `go.mod` and Node 24,
uses `npm ci`, builds the frontend before Go's embedded-assets build, verifies
Go modules and runs all Go package tests through `scripts/test-go.ps1 -p 1` with
`GOMAXPROCS=2`. It builds one server executable and hashes that artifact.

Security checks run `npm audit --audit-level=high` and source-mode
`govulncheck@v1.1.4`, pinned to the published [Go vulnerability checker release](https://github.com/golang/vuln/releases/tag/v1.1.4).
The checks retain their raw JSON and actual exit status. JSON-mode
`govulncheck` can return zero while reporting symbol-level findings, so CI also
runs `scripts/check-govulncheck.mjs` with the actual scanner exit code. The
checker writes `govulncheck-summary.json` and exits 3 when the first trace frame
names a vulnerable function. It groups repeated findings by advisory and
retains separate counts for advisories without a symbol-level trace. Symbol
reachability is a static analyzer result and may overapproximate interface
calls; it is not an exploitability determination.

Empty, malformed or partially truncated JSON, missing source-scan config/SBOM,
an unexpected scan mode/level and nonzero analyzer exit all fail the check.
Progress messages are optional under the pinned protocol. The protocol has no
completion marker: a syntactically complete prefix cannot independently prove
completion, so the scanner exit must come from the completed process. Tool
installation, network or analyzer errors fail the check; they never become
"no vulnerabilities".
The pinned tool must be reviewed deliberately when upgrading Go or scan policy.

Browser verification installs Chromium and WebKit, copies assets into an
isolated build directory, and starts a new loopback-only synthetic clinic with
separate `.local/ci-clinic` and backup paths. The selected suite covers the
real clinic journey, bilingual reports, login accessibility, patient transitions,
startup continuity, table usability, API command retry boundaries and encrypted
draft recovery, plus browser performance scenarios. Separate Node tests cover
service-worker caching boundaries and connection-state behavior.
This is a named critical-path suite, not the complete Playwright suite or a
full WCAG/production/physical-printer acceptance claim. Full frontend build and
bundle-budget checks also run. The owned synthetic server is stopped afterward.

An always-run collection step records passed/failed/skipped/cancelled outcomes
without upgrading skipped checks to passes. Evidence, scan output, browser
traces, JUnit output and the build artifact are uploaded even on failure where
available. The workflow has been authored locally; a successful hosted CI run,
license review and provider activation remain separate evidence.

Run collector behavior regressions with:

```powershell
node --test scripts/build-evidence.test.mjs scripts/check-govulncheck.test.mjs
```

These tests use independent temporary repositories/lockfiles/artifact bytes and
check hashes, unresolved license handling, failure propagation and missing
artifact rejection. Vulnerability-result fixtures verify that reachable JSON
findings fail despite scanner exit zero, repeated findings are counted without
duplicating advisories, and incomplete/error outputs fail. They do not test
workflow YAML by searching its text.

The bundled-font inventory includes both original document TTF files and the
checked-in WOFF2 browser containers under `web/src/assets/document-fonts/`.
Their source/output provenance is in that directory's `manifest.json`; the
optional regeneration tool is pinned separately and is not a production runtime
dependency. The inventory is a build-input graph, not a complete inventory of
all developer workstation tools or hosted CI images.
