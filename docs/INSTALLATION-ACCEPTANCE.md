# PraxisRX clinic installation acceptance

This worksheet is for the authorized installer and physician accepting PraxisRX on the intended clinic host. Preparation was completed on a separate computer on 2026-10-07, Africa/Cairo. **Production acceptance remains pending.** Record the target host, actual configuration and evidence below before real patient use.

## Release and preparation checks

The supplied Windows/amd64 executable reports `PraxisRX 1.0.0-rc.1`, from source commit `83b9e06`. Its SHA256 is `322C3057D2CF460EC90C3423532404BF7EB47A9175B9310118E65D0BEAD22109`.

| Preparation check | Result on 2026-10-07 | Scope |
| --- | --- | --- |
| `go test ./... -count=1 -timeout=180s` | Passed | Real SQLite and local HTTP tests; native Windows execution with repository-local temporary files. |
| `go vet ./...` | Passed | Native static analysis. |
| `npm.cmd run build` | Passed | TypeScript and production frontend; output includes `index-Bm7hWoqo.js`. |
| Executable version and release SHA256 | Passed | Matches `bin/release.json` and the existing release candidate. |
| `deployment/security.tests.ps1` | Passed | Disposable private files, staging integrity, hash rejection and bounded cleanup; no service installation. |
| Six deployment PowerShell scripts | Passed | Parsed without syntax errors. |

The earlier 24-browser-journey and benchmark results are in [verification evidence](VERIFICATION.md). Browser journeys and the benchmark were not repeated during this acceptance preparation. Software checks do not establish target hardware, service, certificate, recovery or print acceptance.

## Target and configuration record

Complete these fields on the clinic host. Keep passphrases, temporary passwords, private keys, tunnel credentials and R2 secrets in approved private custody; evidence should contain only their custody references and redacted status.

| Required input | Actual value or private evidence reference |
| --- | --- |
| Clinic host and topology, installer, physician, acceptance date | Pending |
| Windows edition, release, build and security-update status | Pending |
| Data path, NTFS volume and physical device identity | Pending |
| Backup path, NTFS volume and distinct physical device identity | Pending |
| LAN hostname, stable LAN IP, port and required certificate SANs | Pending |
| Administrator-owned runtime configuration file | Pending; required directory is Windows ProgramData `PraxisRX\config`. |
| Actual clinic branding/logo, physician identity, fees and enabled services | Pending |
| Weekdays, schedules, visit types, priorities, durations and required observations | Pending |
| Actual policy versions, receiving channels and urgent-contact guidance | Pending |
| Recovery custodian and separate package/passphrase custody references | Pending |
| Approved WHO/CDC packs and independent validation fixtures | Pending |
| Print station, printer, stationery and A5 template version | Pending |
| External staff/guardian access decision and real origins if enabled | Pending; LAN-only template has no external listeners. |
| Optional R2 decision | Disabled unless explicitly configured and accepted. |

Windows must satisfy the application's supported Windows 11 Pro/Pro N policy and the [current Microsoft support table](https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information). Recheck support on the installation date. Both storage devices must be physically distinct, local NTFS, fully encrypted and actively protected by BitLocker. Different drive letters alone are insufficient. The native storage guard rejects unsupported or unverifiable disk layouts.

## Package handling and installation order

1. Extract the acceptance ZIP into a separate staging directory. Compare its SHA256 sidecar with the digest delivered through the trusted release channel. `package-manifest.json` records each included file's size and SHA256; compare the executable with the release digest above before running it.
2. On the target, use an elevated Administrator to provision the supported host and both protected devices. Verify they are available before boot-time service startup. Copy **only** `release/clinic-server.exe`, `release/release.json` and `release/third-party-notices.txt` into a dedicated immediate child of Windows Program Files, such as `C:\Program Files\PraxisRX`. Keep docs, scripts, templates and the package manifest in staging. The installer rejects extra files and subdirectories in the final executable directory.
3. Copy `deployment/runtime.lan.example.json` to the administrator-owned Windows ProgramData `PraxisRX\config\runtime.json`. Replace the example LAN hostname and backup drive with actual approved values; set all related TLS/data paths consistently. Keep `development` false. Use `runtime.example.json` only when actual separate public origins and native tunnel listeners have been provisioned. The examples are not approved clinic configuration.
4. From an elevated shell, run the verified installed executable's `tls` command with the actual runtime configuration and comma-separated stable IP/DNS SANs. Verify the displayed public root SHA256 through the clinic's trusted channel. Distribute and trust only the public `data\tls\root-ca.crt` on authorized client devices.
5. Run `init --config <actual-runtime.json> --out <new-encrypted-recovery-package>`. The output parent must already exist and the output file must be new. Supply the unique recovery passphrase privately through standard input, completing the input stream; do not place it in a command argument or transcript. Record separate custody of package and passphrase and verify the initial encrypted snapshot.
6. From the package staging directory, run `deployment/install.ps1 -Executable <installed-clinic-server.exe> -Config <actual-runtime.json>`. It installs the storage guard and clinic services, starts them and waits for readiness. Complete first clinic setup locally with actual branding, accounts and workflow settings.
7. Execute the acceptance checks below on the real devices. Retain private evidence and physician/installer sign-off with the installation's operations records.

See [deployment instructions](deployment.md) for the full commands, service identities and protected paths, and [backup and recovery](backup.md) for encryption and custody. Office and Node are not server runtime prerequisites; Word/Excel checks concern the clinic's document clients. Optional cloudflared is a separate native executable with its own trusted digest and credentials; it is not included in this package.

## Read only prerequisite evidence

These PowerShell queries help collect evidence on the target in an elevated shell. Select only the listed fields so recovery keys and credentials are not printed. Native runtime validation and authenticated storage health must also pass; these inventory queries alone do not accept a device.

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture
Get-Disk | Select-Object Number, FriendlyName, BusType, OperationalStatus
Get-Partition | Select-Object DiskNumber, PartitionNumber, DriveLetter
Get-Volume | Select-Object DriveLetter, FileSystem, HealthStatus, Size, SizeRemaining
Get-BitLockerVolume | Select-Object MountPoint, VolumeStatus, ProtectionStatus, EncryptionPercentage
Get-Service -Name PraxisRX, PraxisRXStorageGuard, cloudflared -ErrorAction SilentlyContinue |
    Select-Object Name, Status, StartType
```

Map the actual data/backup paths to the volume and underlying physical disk evidence. Record inaccessible or inconclusive queries as **Unverified**. Authenticated `GET /api/v1/staff/health`, available to `settings.manage`, reports actual storage, backup, certificate and tunnel health. Public `GET /api/v1/health` reports availability only and is insufficient for storage or backup acceptance.

## Acceptance worksheet

Use a separate evidence record for every row: **status; operator; Cairo date/time; evidence file or private reference; remediation and retest**. Status starts Unverified and becomes Passed only after the stated check succeeds. Not applicable is available only for deliberately disabled optional tunnel/R2 rows.

| Gate | Required check and evidence | Initial status |
| --- | --- | --- |
| Clinic setup | Physician confirms actual identity/logo, enabled services, fees, schedules/types/durations, mandatory observations, policies, receiving channels and urgent guidance. Test staff/guardian access with disposable acceptance records and verified relationships. | Unverified |
| Protected host and storage | Record supported OS and updates; physical mapping for two distinct NTFS devices; active/full BitLocker protection. Verify `PraxisRX` uses LocalService with its dedicated service SID, `PraxisRXStorageGuard` uses SYSTEM, and private config/data/backup/key ACLs. Authenticated health must show current verified storage evidence. | Unverified |
| Cold boot and recovery | Reboot the clean target without signing in. Observe service availability from an authorized LAN client before interactive host login. Perform authorized service-failure and power-loss drills with disposable data; verify restart, intact committed records and backup health. Keep timestamps and service/event evidence. | Unverified |
| LAN TLS and PWA | Verify actual hostname/IP SANs, trusted chain and root fingerprint on supported clinic clients. Install the PWA where supported. Use the LAN origin throughout; all required assets must load without WAN. | Unverified |
| LAN performance and live updates | On a documented disposable acceptance dataset with 100,000 visits, measure ten concurrently authenticated wired clients: search/save p95 below one second and committed updates visible within two seconds. Record host/network, dataset, timings and successful responses. The development-host benchmark cannot pass this row. | Unverified |
| WAN and host disconnection | Disconnect/reconnect WAN or tunnel under the operator's maintenance plan; LAN workflows continue. Separately interrupt client-to-host connectivity: clinical commands become unavailable, no offline writes occur, and reconnection reloads authorized state. | Unverified |
| Local backup and failure drills | Verify the first encrypted snapshot, subsequent 15-minute snapshots, freshness and configured 48-hour/30-day/12-month retention. Exercise controlled capacity/interruption failures on disposable protected storage; preserve earlier data/backups, return actionable errors, and complete the next successful snapshot. | Unverified |
| Replacement physical host | Export a new encrypted archive. Restore with the held package/passphrase into an empty protected destination on a different physical Windows host; rewrap keys there, recreate TLS with `tls-restore`, verify the original public root fingerprint and install services. Confirm integrity and authorized access to records, attachments and issued documents. | Unverified |
| Upgrade and rollback | During an authorized acceptance maintenance window, use the verified replacement hash and `upgrade.ps1` with a new archive. Check both services, readiness and preserved data/key paths. Exercise failure rollback on disposable acceptance state; retain the previous binary and recovery evidence. Incompatible schema rollback requires restoration into a separate empty destination. | Unverified |
| Growth references | Physician approves authentic WHO/CDC provenance, version, checksums, domains and independent fixtures. Import, validate and explicitly activate; confirm age/domain boundaries and audited observation corrections. Keep unsupported/unvalidated calculations disabled. | Unverified |
| Document clients and printing | Open real DOCX/XLSX exports in the clinic's Word/Excel clients; check Arabic/English, numbers and page layout. Test PDF search/selection in the actual readers. Print the selected template on physical A5 portrait at actual size 100%; check alignment, record test confirmation for that version, then publish. Preserve an issued prescription and test historical reprinting. | Unverified |
| Optional public tunnel | If enabled, provision actual cloudflared bytes/hash/credentials and separate staff/guardian origins. Test external TLS, portal isolation, authentication, authorized access and WAN recovery. SCM Running alone cannot pass connectivity. If disabled, record the absent remote configuration and mark Not applicable. | Unverified |
| Optional R2 | If enabled, configure actual credentials privately, confirm encrypted remote upload and restore from actual receiving storage. Verify a slow/failed cloud upload does not block local snapshots. If disabled, confirm the disabled setting and mark Not applicable. | Unverified |

Failure, stale storage evidence or an incomplete mandatory gate keeps production acceptance pending. Resolve and retest the specific gate; retain both the failed and successful evidence.

## Acceptance decision

| Decision field | Record |
| --- | --- |
| Mandatory gates passed; optional decisions/evidence recorded | Pending |
| Outstanding failures and remediation | Pending |
| Recovery custody and replacement-host evidence accepted | Pending |
| Physician approval and date | Pending |
| Installer approval and date | Pending |
| Authorized production start | Pending |

The acceptance package contains the application release, deployment tooling, documentation and examples. Actual clinic configuration, patient data, recovery material, credentials, clinical reference packs and physical acceptance evidence are supplied separately by the clinic.
