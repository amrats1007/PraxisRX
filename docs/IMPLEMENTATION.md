# Source map

PraxisRX is a Go modular monolith with an embedded React interface and SQLite storage. Product version and installer output rules are in [README](../README.md); operational acceptance is in [installation acceptance](INSTALLATION-ACCEPTANCE.md).

| Area                                                    | Owning source                                                               |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| Executable entry points                                 | `cmd/clinic-server`, `cmd/clinic-setup`, `cmd/clinic-client-setup`          |
| HTTP integration and API contract                       | `internal/app/app.go`, `internal/app/openapi-v1.json`                       |
| Transactions, authorization and application catalog     | `internal/core`, `internal/auth`, `internal/core/application_manifest.json` |
| Database schema and migrations                          | `internal/store`                                                            |
| Patients, appointments, queue and clinic workdays       | `internal/operations`, `internal/workday`, `internal/holidays`              |
| Saved clinical records, results and payments | `internal/clinic`                                                           |
| Documents, printing and growth references               | `internal/documents`, `internal/growth`                                     |
| Native installation, client setup and platform services | `internal/setup`, `internal/clientsetup`, `internal/platform`               |
| Web interface and browser checks                        | `web/src`, `web/tests`, `web/playwright.config.ts`                          |
| Packaging and artifact verification                     | `deployment/build-installers.ps1`, `deployment/verify-installers.py`        |

Build and development commands are in [the web guide](web.md) and [deployment guide](deployment.md). Domain contracts are documented in [operations API](operations-api.md), [clinic API](clinic-api.md) and [documents API](documents-api.md). Check the owning source when changing behavior; documentation is not a record of a passing build or deployment.
