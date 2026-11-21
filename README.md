# PraxisRX — Pediatrics v1.0.0

Native Windows 10/11 pediatric clinic host for a dedicated or everyday computer, with separate staff/guardian portals, SQLite audit-backed workflows, encrypted immutable files and portable backups. Windows editions/builds are not pinned. Data/backup folders may share a disk, NTFS is not required, and BitLocker is optional. Web assets, bilingual fonts and notices are embedded in the Go executable; Node and Office are not runtime dependencies.

Use the automatic Arabic x86/x64 installer for a fresh install; it generates the recovery phrase and uses `https://PraxisRX:8443` in both local-only and LAN modes. Local-only mode keeps the listener on loopback; LAN mode allows other clinic devices after that name resolves to the clinic host and its public root is trusted. See [Arabic installation instructions](docs/INSTALLATION-AR.md). Build installers with `./deployment/build-installers.ps1`, or a standalone server with `./deployment/build.ps1`, using pinned Go 1.27.4 and Node for the frontend build. For isolated synthetic development: `clinic-server.exe serve --dev --data-dir .local/clinic --backup-dir .local/backups --listen 127.0.0.1:8080`. Development key storage is explicitly unsuitable for real clinic records.

The current product version is **1.0.0**. Ordinary edits and rebuilds keep this version; create a new version only when the user explicitly requests it. The canonical installer output is **`bin/installers`**, with the x64/x86 setup executables directly inside it and their server build inputs under `x64`/`x86`. Do not create duplicate release folders such as `rc6` or republish a second set of installer aliases. Checksums still identify each build independently of its displayed version.

The host installer supports offline updates from a newer approved setup file, with an authenticated encrypted checkpoint, maintenance, readiness checks and resumable rollback. A rebuilt installer that keeps the version updates an installed copy only when its `builtAt` build time is newer, through the same checkpointed update; an older or undated build of the same version is refused, and the update is ready only once the new executable's SHA256 is the one running. All current packages remain **1.0.0**; adding update support does not create a new release. See [update acceptance](docs/UPDATE-ACCEPTANCE.md) before using the flow on clinic hardware.

Follow [deployment instructions](docs/deployment.md) for production prerequisites, private LAN TLS, restricted native services, optional physical-device BitLocker checks, optional Cloudflare Tunnel and upgrades. Follow [backup and recovery](docs/backup.md) for encrypted recovery custody and restore. [Operations API](docs/operations-api.md), [clinic API](docs/clinic-api.md) and [documents API](docs/documents-api.md) describe implemented workflows. The executable publishes the versioned OpenAPI contract at `/api/v1/public/openapi`. Actual clinic settings must be provided by authorized staff.

See the [source map](docs/IMPLEMENTATION.md) for code ownership and the [web development guide](docs/web.md) for build and browser-check instructions. Actual hardware/cold-boot, enabled LAN/tunnel/cloud, replacement-machine restore and physical A5 print acceptance remain operator checks. Building does not install the host; the setup executable performs local installation after Windows elevation and the operator's choices.

Run Go checks in PowerShell with `./scripts/test-go.ps1 ./...`, or pass a package and filters such as `./scripts/test-go.ps1 ./internal/app -run '^TestPatientFile' -count=1`. The runner uses the ignored `.local/go-test-temp` directory for temporary test data and restores `TEMP`/`TMP` afterward. This supports Windows sandboxes whose default temporary directory rejects the vault's atomic file renames; clinic runtime storage and permissions are unchanged.

For installation on the clinic host, use the [acceptance worksheet](docs/INSTALLATION-ACCEPTANCE.md) to record prerequisites, actual configuration, recovery drills and physical-device evidence. A [LAN-only runtime example](deployment/runtime.lan.example.json) keeps external listeners absent until provisioned.

تم تطوير نظام PraxisRX بواسطة مسك التقنية، وهي المالكة لحقوقه. جميع حقوق النظام محفوظة.

PraxisRX is developed and owned by MiskTech. All rights to the system are reserved.

See [attribution and ownership](NOTICE.md). Clinic branding and clinical data are distinct from software ownership; third-party components retain their own licenses.
