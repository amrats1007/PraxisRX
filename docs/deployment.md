# Windows installation

PraxisRX runs on Windows 10 and Windows 11, including Home, Pro and other editions, without an application edition/build allowlist or feature-release expiry. Separate x86 and x64 packages support an everyday Windows computer or a dedicated computer. Go, Node, Office and a separate database server are not target-machine dependencies.

## Automatic installation

Open the matching PraxisRX-Setup-x86.exe or PraxisRX-Setup-x64.exe. Windows requests Administrator permission to install the native service. The Arabic wizard asks for local-only versus LAN access, data and backup folders, and optional required BitLocker protection (off by default). It generates a strong random recovery passphrase automatically and provides a separate masked, read-only display and copy action; no passphrase typing or confirmation is required.

The installer verifies its embedded release, protects application/configuration/state folders, writes runtime configuration, provisions HTTPS, initializes encrypted recovery and the first backup, installs/starts the clinic service, trusts only the public root on this host, creates a scoped LAN firewall rule when selected, checks SCM and certificate-validated HTTPS readiness, creates shortcuts and opens the application. It privately supplies the first-setup token for entering actual clinic identity, accounts, fees, schedules and policies in the existing application.

An installer-owned journal permits retry of interrupted fresh setup while retaining data and recovery material. The generated passphrase is machine-DPAPI wrapped in private config before recovery initialization, bound to the original owned plan/release, and checked against any retained recovery package before redisplay. It is excluded from runtime/journal JSON, progress and errors. Existing manual recovery packages without a generated-phrase envelope retain their operator-held phrase. Unrelated existing installations are refused. Completed owned hosts use the offline installer update below when an approved newer release exists.

## Replacement-host restore

On a fresh replacement host, select the destination folders and local/LAN mode, then choose **Restore clinic**. Select the encrypted portable ZIP exported from the old clinic and enter its original recovery phrase in the masked input. The ZIP includes recovery.pkg; individual repository snapshots are not portable exports. Setup restores and verifies data/objects and rewraps keys before TLS/service provisioning, recovers the original clinic CA, makes a new local backup, and verifies HTTPS readiness. Existing accounts/passwords and recovery phrase are retained. It never overwrites an existing installation.

The protected setup journal binds pending restoration to the source hash. Setup copies and verifies an encrypted staging archive under protected config before consuming it; the system drive needs space for this temporary copy. After recorded data publication, retries finish host setup without replaying the backup and remove that staging copy. An ambiguous publication interruption retains all data and refuses automatic replay until local review. A proved-empty failed restore can retry corrected input. Offline `tls-restore --resume` reconciles only known partial TLS files using the authenticated recovered CA; complete valid material is retained. Use a compatible build and validate replacement-host recovery on actual elevated Windows before clinic acceptance.

## Offline installer updates

Open the newer setup executable on the host, using the same architecture. The wizard authenticates the existing installation, shows both versions and the encrypted backup location, and requires confirmation of temporary downtime. It stages and checks the embedded release descriptor, preserves original service startup/running state, exports and authenticates a checkpoint, publishes the release, and tests authenticated loopback readiness under maintenance before durable commit. A failed target launch restores the complete original database/object snapshot and original protected state before the old service can resume.

Product and delivery versions remain **1.0.0** until the user explicitly requests a new release; clinic installation itself does not bump the version. Same version and identical server SHA256 permits opening/resuming. Same version with different server bytes updates only when the installer's `builtAt` is newer than the installed `release.json` (readiness then requires the running executable's SHA256 to equal the target); older or undated same-version builds, older targets, cross-architecture targets and installed databases outside the target's `minSchemaVersion`..`maxSchemaVersion` range are refused. The target migrates the database forward on first start; rollback restores the checkpoint and must return the source schema. Future-version test fixtures do not publish a new product version. No internet update discovery or download is involved.

The full private transaction receipt is `config/updates/<id>/receipt.json`; the bounded server maintenance projection is `config/update-state.json`, linked by `activeUpdateID` in the setup journal. Missing or conflicting active evidence keeps access blocked. The pre-update encrypted archive is under the selected backup directory at `updates/<id>/pre-update.zip`. Prior server files, protected state checkpoint and any failed dataset are retained with recorded identities; they are not deleted automatically. The immutable recovery binding survives a change to the current release hash without rewrapping the saved phrase or changing the recovery package.

Resume an interrupted transaction with its exact original target installer. Ordinary setup, permission repair and uninstall cannot run during a pending transaction. A retry after durable commit or rollback commit only finishes service/receipt bookkeeping; it never replays an older checkpoint over later clinic writes. See [update acceptance](UPDATE-ACCEPTANCE.md) for synthetic target-host checks.

If interrupted restoration preparation has incomplete object evidence, its recorded stage is retained for inspection and publication stays refused; the UI reports pending recovery rather than claiming a completed rollback. The existing public client connection package is preserved byte-for-byte. Browser application assets update with the host; refreshing the separate Windows client setup tools/package is a later explicit scope.

## Storage choices

Data and backup repositories must be distinct, non-containing directories. They may share a drive and physical disk. A separate disk is an optional resilience choice. Local writable filesystems are accepted without an NTFS-name requirement; unavailable/read-only storage, unsafe/reparse paths and actual I/O errors are rejected.

Attachment blobs and backup archives remain AES-GCM encrypted regardless of BitLocker. Live SQLite, WAL and temporary consistent database snapshots are plaintext. With disk encryption disabled, disk-level confidentiality is not claimed. FAT/exFAT and other filesystems without Windows ACLs cannot provide Windows account isolation for the selected data/backup directories. Filesystem limits still apply; FAT32's approximately 4 GiB per-file limit constrains database and archive capacity.

New installs keep machine-wrapped runtime/backup keys, TLS private material and the first-setup token in protected Windows ProgramData state. These secrets do not follow the selected data/backup filesystem. ACLs remain enforced where supported. Executable/configuration/state authority uses the protected Windows system application directories.

## Managed paths and network

- Program: Windows-known Program Files/PraxisRX, containing only clinic-server.exe, release.json and third-party-notices.txt, plus preserved rollback executables.
- Config: Windows-known ProgramData/PraxisRX/config/runtime.json.
- State: ProgramData/PraxisRX/state; keys under keys, TLS under tls, bootstrap.token at its root.
- Recovery handoff: ProgramData/PraxisRX/recovery/clinic-recovery.pkg; retain a separate offline copy and separate passphrase custody.
- Data and backups: chosen local folders; defaults ProgramData/PraxisRX/data and ProgramData/PraxisRX/backups.

New installs use https://PraxisRX:8443 in both modes. Local-only mode binds 127.0.0.1:8443; LAN mode binds :8443 with matching certificate SANs, plus the detected Windows hostname/local IPv4 SANs. A browser that opens the host by one of those other names is redirected to the clinic address (`lanOrigin`); API calls by another name get `use_clinic_address`, because sessions, CSRF origin checks and the installed app belong to that one address. Setup adds its managed PraxisRX-to-loopback alias on the host without renaming Windows or changing IP/router/DNS settings. It preserves unrelated hosts entries and refuses an existing conflicting binding. Other clinic devices need LAN DNS or their own hosts entry mapping PraxisRX to the actual stable host IP; the host's hosts file is not distributed to them. Browser lowercase hostname normalization is accepted for the same configured origin, without authorizing other hosts or ports. Use the configured origin for browser writes. Legacy owned plans retain their authenticated installation authority.

Other LAN clients need explicit trust of the public state/tls/root-ca.crt after verification of its certificate SHA256 fingerprint. Setup configures trust on its own host, not other computers. The fingerprint hashes certificate DER, not the PEM file bytes. Do not distribute server.key/private state. LAN firewall access is restricted to LocalSubnet and Private/Domain profiles.

## Services and optional protection

PraxisRX runs under LocalService with its dedicated service SID, automatic startup and restart recovery. It works on a dedicated or everyday computer. Production foreground serving remains refused; explicit --dev is isolated loopback development only.

requireBitLocker defaults false. Normal storage checks do not require BitLocker, WMI protection queries or a guard dependency. When explicitly enabled, PraxisRXStorageGuard runs as SYSTEM and verifies active/full protection on the selected volumes with signed configuration-bound evidence. This opt-in does not require distinct disks, NTFS or Pro by name; failure to prove the requested protection fails that optional policy. Existing legacy guards remain compatible. Health reports actual capabilities and unknown encryption rather than assuming protection.

## Advanced commands and upgrades

The automatic installer is the normal fresh-install entry point. Advanced commands remain tls, tls-check, init, install, start, stop, backup, export, restore, tls-renew, tls-restore and recover-staff. Supply passphrases through stdin, never arguments. stateDir is optional for legacy layouts; omission retains sensitive state inside dataDir and therefore retains its strict private authority requirements. New arbitrary-filesystem installations use explicit protected stateDir.

Configure TLS at EffectiveStateDir()/tls/server.crt and server.key. Stop the service before renewal. Portable restore uses empty data/state destinations and rewraps keys for the replacement machine; tls-restore preserves the recovered root. See [backup and recovery](backup.md).

System health also provides **Renew certificate** to staff with edit access to that application (managed level 3, or the exact legacy `settings.manage` grant). It confirms the action, renews the server certificate with the existing clinic CA/key and all current addresses, and activates the verified certificate for new TLS handshakes without stopping the service. Existing clinic-device trust and connected sessions are retained. The action is unavailable in development mode or without the managed live TLS provider.

Online renewal uses CSRF, idempotency, application permissions and an audited command receipt. An authenticated public recovery intent reconciles an interrupted publication against that committed receipt before TLS activation on restart. The intent never contains a private key. The date shown after renewal comes from the active certificate; an expired/unusable clinic CA requires host trust maintenance rather than leaf renewal. The offline `tls-renew` command remains available when the HTTPS application cannot be opened; preserve all existing DNS/IP SANs using `--san` and stop the service for that offline procedure.

`upgrade.ps1` is the older advanced binary-only workflow for manually managed deployments. It does not synchronize an installer journal, preserve its phrase binding, or automatically restore data after a failed target startup. Use the offline setup update for installer-owned hosts; the wizard does not invoke this script. Incompatible schema changes are outside the supported installer update protocol.

Setup never enables internet access. An administrator can later publish the staff and guardian portals through a Cloudflare Tunnel from Administration → Internet Access, using one address or two subdomains; the server embeds and supervises the pinned connector itself. See [internet access](internet-access.md) and the [Arabic administrator guide](INTERNET-ACCESS-AR.md). Optional R2 storage is not fabricated by setup.

## Build and acceptance

Run deployment/build-installers.ps1 to build frontend assets, verify native code and emit x86/x64 installers, server releases, manifests and SHA256 files under bin/installers. build.ps1 remains the standalone-server builder.

`clinic-server.exe release-info` prints the embedded version, architecture, supported schema interval and update protocol without reading clinic configuration. `python deployment/verify-installers.py` independently checks both canonical host/client packages, PE/manifests, payload allowlists, version/protocol/schema and SHA256 identities without launching delivered executables.

Use [installation acceptance](INSTALLATION-ACCEPTANCE.md) on the actual clinic computer. Record selected storage/protection, startup before sign-in, chosen LAN/client trust, backups/replacement-host recovery, document clients and A5 print approval. Software checks do not establish physical Windows 10/11 installation, UAC interaction, disk behavior or power-loss/printer acceptance.
