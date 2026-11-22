# PraxisRX installation acceptance

Use the automatic Arabic installer described in [Arabic instructions](INSTALLATION-AR.md) and [deployment](deployment.md). Windows 10/11 editions/builds are not pinned; x86 and x64 packages are distinct. NTFS, separate physical disks and BitLocker are optional.

## Installation record

| Input | Actual value/evidence |
| -------------------------------------------------------- | -------------------------------------- |
| Host, installer, physician, date | Pending |
| Windows 10/11 and x86/x64 architecture | Pending |
| Dedicated computer or everyday computer | Pending |
| Local-only or LAN mode | Pending |
| Chosen data and backup folders; filesystems/capabilities | Pending; same physical disk is allowed |
| Optional BitLocker decision | Off by default; record operator choice |
| Selected LAN hostname/IP and clients, if enabled | Pending or Not applicable |
| Clinic identity/accounts/fees/schedules/policies | Pending |
| Recovery package custody and separate passphrase custody | Pending |
| Approved clinical references and print template | Pending |
| Optional public tunnel and R2 decisions | Disabled unless explicitly provisioned |

Do not include passphrases, private keys, setup tokens or cloud credentials in evidence. The protected installer journal is program state, not a replacement for operator acceptance.

## Normal installation

1. Run the matching setup executable and accept Windows Administrator elevation.
2. Choose this-computer-only or clinic LAN; choose data/backup folders or keep the same-disk defaults.
3. Optional required BitLocker remains off unless deliberately selected. Setup generates the recovery passphrase automatically; retain it through the separate private copy action.
4. Let setup copy/verify the embedded release, configure HTTPS/recovery/services/trust/firewall/shortcuts, check readiness and open the application.
5. Use the privately supplied first-setup token to enter actual clinic/account/workflow values.
6. Retain a separate recovery package copy and separate passphrase custody. New LAN clients use https://PraxisRX:8443 after LAN name resolution and public-root trust/verification; setup defines that alias only on its own host.

The installer does not format drives, activate disk encryption, fabricate clinic settings or configure other computers. An interrupted owned installation can be resumed; unrelated existing folders/services are retained and refused.

## Acceptance checks

Record status, operator, Cairo date/time and private evidence for applicable rows. Physical Windows 10/11 installation, UAC, real non-ACL volumes and cold boot require actual hardware checks; policy unit tests are not that evidence.

| Check | Expected outcome | Status |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Setup and modes | Correct x86/x64 installer, real clinic setup, service available on chosen ordinary/dedicated computer; local-only stays loopback; LAN host/client PraxisRX link works | Unverified |
| Chosen storage | Both selected folders available/writable and non-overlapping; no NTFS/distinct-disk requirement; ACL/size limits understood | Unverified |
| Optional encryption | Off does not block operation; on verifies existing full/active BitLocker protection | Unverified or Not applicable |
| Protected state | Keys, private TLS material and bootstrap token stay in protected ProgramData state; selected FAT/exFAT data does not store new-install keys | Unverified |
| Startup | Automatic service, failure restart and availability after reboot before host sign-in; preserve committed disposable records | Unverified |
| LAN, if selected | Trusted certificate/name on actual clients, assets available without WAN, isolated portal permissions and live updates | Unverified or Not applicable |
| Local-to-LAN switch, if used | Same-release installer switches a complete local install in place: same data, accounts, origin, clinic CA and recovery phrase; static IP, firewall rule and client package created; a forced failure and an interrupted switch both return to local-only on Resume / open | Unverified or Not applicable |
| Backup and recovery | Generated phrase privately retained; interrupted setup reloads the same phrase; initial and 15-minute encrypted snapshots; controlled failure preserves prior data; portable restore on replacement computer with held package/passphrase | Unverified |
| Upgrade/rollback | Trusted staged binary, fresh archive, service readiness and prior-binary rollback; optional guard absent is supported | Unverified |
| References and documents | Authentic validated reference packs; actual PDF/Word/Excel behavior; physical A5 test and selected template publication | Unverified |
| Optional tunnel/R2 | Actual origins/credentials/storage and end-to-end recovery when enabled | Unverified or Not applicable |

Live SQLite/WAL are plaintext unless the chosen storage provides disk encryption. Application attachment blobs and backup archives remain encrypted. ACL-less filesystems do not provide Windows account isolation; their native file-size limits remain. Same-disk backups do not survive loss of that disk, so retain an independently held recovery/archive copy for disaster recovery.

## Acceptance decision

| Decision | Record |
| ------------------------------------------------------- | ------- |
| Applicable checks and chosen optional settings recorded | Pending |
| Failures/remediation and retest | Pending |
| Recovery custody and replacement-host recovery verified | Pending |
| Physician/installer approval and production start date | Pending |

## Build evidence

Record the selected build's release manifest and checksums alongside this worksheet. Source checks and package verification apply to the exact artifacts examined; physical installation acceptance remains specific to the target computer.
