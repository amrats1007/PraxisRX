# Flexible Windows installation

The user's six requirements on 2026-10-07 replace the previous mandatory Windows Pro/build, NTFS, distinct-device and BitLocker deployment policy. Windows 10 and 11, including Home, must run without edition/build expiry checks. The user explicitly requested both 32-bit and 64-bit installation packages.

## Intended outcome

A clinic can install on its existing everyday computer or a dedicated computer by opening one setup executable. The setup wizard asks for local-only versus LAN access, data and backup locations, and a private recovery passphrase. It performs the remaining available setup work automatically. Actual clinic identity, accounts, fees and schedules remain inputs to the existing application setup screen.

## Runtime and storage

- Accept Windows kernel major version 10 or later; do not pin editions, feature releases or support expiry dates.
- Keep the database and backup repository in separate, non-containing directories; they may be on the same volume and physical device.
- Permit local writable filesystems without an NTFS-name or ACL-capability prerequisite for the selected data/backup paths. Preserve and verify ACL protection where supported. Do not hide ordinary ACL/probe failures as unsupported capability.
- BitLocker is optional. `requireBitLocker` defaults to false; explicit opt-in verifies active/full encryption on the selected volumes. Neither mode requires separate devices or NTFS.
- Live SQLite and its WAL remain local and plaintext. Disk encryption is an operator choice; an ACL-less filesystem cannot provide Windows account isolation for those files. Encrypted attachment blobs and backup archives retain application AEAD encryption.
- New installs keep machine-wrapped keys, TLS private material and the first-setup token in protected Windows ProgramData state, independent of selected data/backup filesystems. Existing installations with no `stateDir` retain their legacy layout.
- Existing idempotency, role authorization, backups, recovery, missing-key refusal and single-instance rules remain.

## Shared interfaces

`platform.Runtime` adds `StateDir string` (`stateDir`) and `RequireBitLocker bool` (`requireBitLocker`). `EffectiveStateDir()` returns StateDir or legacy DataDir.

`platform.OpenVaultWithState(dataDir, stateDir string, development, create bool)` stores opaque blobs under dataDir and keys/TLS under stateDir; OpenVault retains legacy behavior. `Vault.StateDir()` exposes the resolved state directory to backup/recovery code.

`platform.RestoreWithState(ctx, archive, destination, stateDir, pkg, passphrase, development)` restores into empty data and state destinations without replacing prior installations. Restore remains the legacy entry point.

`platform.PrepareSetupDirectories(executableDir, configDir, stateDir string)` validates Windows known-folder destinations and protects their application parents before privileged payload/config/key creation.

## Installer

- Native Arabic Windows wizard, hidden passphrase fields, no Go/Node/Office installation dependency.
- Embedded payload contains exactly clinic-server.exe, release.json and third-party-notices.txt; validate its hashes and entry allowlist before executing it.
- Required Administrator elevation is requested by Windows/UAC. The installer does not enable BitLocker or format drives.
- Known-folder program/config/state defaults; same-disk data and backup defaults, with user-selected data/backup paths.
- Local-only binds 127.0.0.1 and uses https://localhost:8443. LAN uses the host name with detected LAN IP SANs. LAN firewall rule is scoped to the local subnet and trusted network profiles.
- Protect directories, publish release/config, provision TLS, initialize recovery using stdin, install/start services, trust only the public root on this host, verify SCM and certificate-validated HTTPS readiness, create shortcuts and open the application.
- Privately expose/copy the initial setup token to complete real clinic setup. No tokens/passphrases in process arguments, logs or URLs.
- Retain a protected ownership/progress journal. Resume only owned failed fresh installations; never replace unrelated services, clinical data or keys. A completed install can be reopened. Roll back newly created host effects on failure while retaining recovery/data evidence.
- Client certificate trust for other LAN computers and real hardware acceptance require work on those computers; setup provides the public certificate and clear instructions.

## Delivery and evidence

Build x86 and x64 server/setup packages from the same source and locked dependencies. Embed a Windows compatibility/UAC manifest without requiring third-party installer tools. Provide SHA256 manifests.

Tests cover the new Windows/storage matrix, optional BitLocker, state separation and portable recovery, installer ordering/ownership/retry/failure behavior, payload validation and native pipeline secrets. Compile and execute compatible x86/x64 binaries on the available host, run native suites/static analysis/frontend build and browser journeys against the embedded server.

Do not claim Windows 10 physical installation, ACL-less-volume installation, UAC interaction, cold boot or printer acceptance unless actually performed on those devices. The available development host is Windows 11; these installation checks remain explicit release evidence limits.
