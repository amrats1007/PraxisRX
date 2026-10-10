# Windows installation

PraxisRX runs on Windows 10 and Windows 11, including Home, Pro and other editions, without an application edition/build allowlist or feature-release expiry. Separate x86 and x64 packages support an everyday Windows computer or a dedicated computer. Go, Node, Office and a separate database server are not target-machine dependencies.

## Automatic installation

Open the matching PraxisRX-Setup-x86.exe or PraxisRX-Setup-x64.exe. Windows requests Administrator permission to install the native service. The Arabic wizard asks for local-only versus LAN access, data and backup folders, and optional required BitLocker protection (off by default). It generates a strong random recovery passphrase automatically and provides a separate masked, read-only display and copy action; no passphrase typing or confirmation is required.

The installer verifies its embedded release, protects application/configuration/state folders, writes runtime configuration, provisions HTTPS, initializes encrypted recovery and the first backup, installs/starts the clinic service, trusts only the public root on this host, creates a scoped LAN firewall rule when selected, checks SCM and certificate-validated HTTPS readiness, creates shortcuts and opens the application. It privately supplies the first-setup token for entering actual clinic identity, accounts, fees, schedules and policies in the existing application.

An installer-owned journal permits retry of interrupted fresh setup while retaining data and recovery material. The generated passphrase is machine-DPAPI wrapped in private config before recovery initialization, bound to the owned plan/release, and checked against any retained recovery package before redisplay. It is excluded from runtime/journal JSON, progress and errors. Existing manual recovery packages without a generated-phrase envelope retain their operator-held phrase. Unrelated existing installations are refused. A different installed release requires the protected backup/upgrade workflow; setup does not overwrite it.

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

New installs use https://PraxisRX:8443 in both modes. Local-only mode binds 127.0.0.1:8443; LAN mode binds :8443 with matching certificate SANs, plus the detected Windows hostname/local IPv4 SANs. Setup adds its managed PraxisRX-to-loopback alias on the host without renaming Windows or changing IP/router/DNS settings. It preserves unrelated hosts entries and refuses an existing conflicting binding. Other clinic devices need LAN DNS or their own hosts entry mapping PraxisRX to the actual stable host IP; the host's hosts file is not distributed to them. Browser lowercase hostname normalization is accepted for the same configured origin, without authorizing other hosts or ports. Use the configured origin for browser writes. Legacy owned plans retain their authenticated installation authority.

Other LAN clients need explicit trust of the public state/tls/root-ca.crt after verification of its certificate SHA256 fingerprint. Setup configures trust on its own host, not other computers. The fingerprint hashes certificate DER, not the PEM file bytes. Do not distribute server.key/private state. LAN firewall access is restricted to LocalSubnet and Private/Domain profiles.

## Services and optional protection

PraxisRX runs under LocalService with its dedicated service SID, automatic startup and restart recovery. It works on a dedicated or everyday computer. Production foreground serving remains refused; explicit --dev is isolated loopback development only.

requireBitLocker defaults false. Normal storage checks do not require BitLocker, WMI protection queries or a guard dependency. When explicitly enabled, PraxisRXStorageGuard runs as SYSTEM and verifies active/full protection on the selected volumes with signed configuration-bound evidence. This opt-in does not require distinct disks, NTFS or Pro by name; failure to prove the requested protection fails that optional policy. Existing legacy guards remain compatible. Health reports actual capabilities and unknown encryption rather than assuming protection.

## Advanced commands and upgrades

The automatic installer is the normal fresh-install entry point. Advanced commands remain tls, tls-check, init, install, start, stop, backup, export, restore, tls-renew, tls-restore and recover-staff. Supply passphrases through stdin, never arguments. stateDir is optional for legacy layouts; omission retains sensitive state inside dataDir and therefore retains its strict private authority requirements. New arbitrary-filesystem installations use explicit protected stateDir.

Configure TLS at EffectiveStateDir()/tls/server.crt and server.key. Stop the service before renewal. Portable restore uses empty data/state destinations and rewraps keys for the replacement machine; tls-restore preserves the recovered root. See [backup and recovery](backup.md).

upgrade.ps1 stages a trusted binary in the private installed directory, creates a fresh encrypted archive, preserves the prior binary and waits for startup. It tolerates an absent optional guard. Incompatible schema rollback still requires restoration into empty destinations.

Public staff/guardian access remains separately provisioned and disabled in the LAN-only example. Native cloudflared credentials/DNS and optional R2 storage are not fabricated by setup. install-cloudflared.ps1 retains protected staging, trusted SHA256 and dedicated service SID checks.

## Build and acceptance

Run deployment/build-installers.ps1 to build frontend assets, verify native code and emit x86/x64 installers, server releases, manifests and SHA256 files under bin/installers. build.ps1 remains the standalone-server builder.

Use [installation acceptance](INSTALLATION-ACCEPTANCE.md) on the actual clinic computer. Record selected storage/protection, startup before sign-in, chosen LAN/client trust, backups/replacement-host recovery, document clients and A5 print approval. Software checks do not establish physical Windows 10/11 installation, UAC interaction, disk behavior or power-loss/printer acceptance.
