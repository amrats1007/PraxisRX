# Operational readiness evidence

The readiness projection distinguishes runtime compatibility, disk protection,
backup creation, independent copy verification and recovery drills. It does
not modify BitLocker, service accounts, ACLs, volumes, secrets or providers.
No overall green result stands in for missing evidence.

`AssessOperationalReadiness(Runtime, OperationalEvidence)` accepts an explicit
observation time and the existing `StorageHealth` and `Backup.Status` maps.
Optional `LocalRecoveryPoint`, `SiteCopy`, `CloudCopy` and `RestoreDrill` values
must come from actual recorded checks. Health supplies `RestoreDrill` from the
latest report recorded by `clinic-server restore-drill` (see below);
`LocalRecoveryPoint`, `SiteCopy` and `CloudCopy` remain absent until checks for
them exist. Synthetic test fixtures are never production evidence.

## Recovery targets and observations

The local targets from the selected requirements are RPO 15 minutes (900
seconds) and RTO 120 minutes (7200 seconds). A target is not an achieved result.

- `local.completedAt` is the backup status's existing `lastSuccess` value. Its
  historical semantics vary between creation metadata and completion. It is
  never used as the data recovery point.
- `local.snapshotNotBefore` is the conservative bound captured immediately
  before SQLite snapshot creation. With `recoveryPointBound=not_before`, the
  snapshot's data point is at or after that time. Its age is therefore an upper
  bound, not an exact SQLite read time.
- `local.snapshotAgeUpperBoundSeconds` reports that bound's age at the explicit
  observation time, rounded up. It does not prove the backup can be restored.
  Older catalogs without the new bound leave this field unknown.
  When a later scheduled check found the database unchanged
  (`local.unchangedCheckedAt`), the age is measured from that check instead:
  the same snapshot still holds every change up to it.
- `rpo.observedUpperBoundSeconds` is supplied only when explicit restorable
  recovery-point evidence matches the recorded snapshot bound and has a valid
  verification timestamp at or after snapshot completion. A point older than the 15-minute target remains
  `exceeded`. An unverified point remains `unknown`, even if its creation was
  recent. This is scoped to the local point, not every failure scenario.
- `rto.observedSeconds` is supplied only for a passed, completed drill with
  explicit start, finish and operational scope. It measures that drill's
  duration, rounded up. It is not a guarantee for a later incident. A missing
  drill is `unknown`; a failed drill remains `failed`.

Upload completion is also not a recovery-point timestamp. Current cloud
delivery facts can report a successful upload without claiming the object was
independently downloaded, verified or restored. Future or inconsistent times
do not produce a recovery measurement.

## What the targets mean today

| Failure | Recovery point actually available | Recovery path |
| --- | --- | --- |
| Damaged database, host intact | Latest local snapshot (within 15 minutes of any change) | Restore from the local repository |
| Data disk lost, backup repository on a **different** physical disk | Latest local snapshot | Restore from the surviving repository |
| Data and backup repository on the **same** disk, or the computer is lost | The latest portable export kept off the computer | Fresh install, **Restore clinic**, export + recovery phrase |
| As above, with R2 enabled | Still the latest portable export | R2 receives uploads but has no download or restore path; it is not a recovery copy yet |

So the 15-minute RPO holds only while the computer and its backup disk
survive. After whole-computer loss, the data lost is everything since the last
portable export that left the building; the clinic's export routine sets that
number. Record it in the acceptance worksheet as the clinic's real RPO.

## Restore drill (RTO evidence)

`clinic-server restore-drill --archive <export.zip> --recovery <clinic-recovery.pkg> --scratch <empty-or-absent-dir> [--config <runtime.json>] [--dev]`
reads the recovery phrase from standard input. Run it on the replacement
computer or any spare Windows computer, elevated, without a clinic
configuration. It:

1. restores the export into `<scratch>` exactly as **Restore clinic** does
   (authenticated archive, database checksum, every object authenticated);
2. opens the restored database with this executable, which applies any pending
   schema migrations, then runs `integrity_check` and `foreign_key_check`,
   counts every table's rows and decrypts every restored object;
3. deletes `<scratch>` (only a directory it found absent or empty), and prints
   a JSON report: start, finish, duration, schemas, row counts, objects,
   pass/fail with a short failure code.

With `--config`, the report is also stored as `restore-drill.json` in that
clinic's protected state directory. Health then reports
`operationalReadiness.rto` as `within_target` or `exceeded` against 7200
seconds, or `failed`, with the drill's scope. A failed drill is recorded too.

The drill measures restoring and verifying data. It does not include
installing Windows, the installer's network and TLS steps, or bringing staff
devices back; time those separately during the replacement-host acceptance.
Repeat the drill after updates that change the schema and at least every
three months, and keep the export and recovery phrase in separate custody.

## Failure domains and independent integrations

| Observation | What can be reported | What still needs evidence |
| --- | --- | --- |
| Local snapshot creation recorded | Local backup creation is active | Restore correctness and material custody |
| Data and backup share a measured physical disk | Disk independence failed | Independent copy on another device |
| Measured different physical devices | Disk independence is active | A verified restore is needed before disk-loss survival is claimed |
| Different drive letters, paths or partitions | No physical independence inferred | Measured device identities |
| Two devices in one computer | No host- or site-loss survival inferred | Independent host and offsite copy verification |
| R2 runtime disabled | Cloud is disabled, without a stale-cloud alarm | No cloud availability is claimed |
| R2 upload reported | Delivery active, restore verification unknown | Independent download, integrity check, recovery material and restore |
| R2 delivery failed | Cloud failed | Local backup can remain active |
| Explicit verified offsite copy | Only the attested disk/host/site domains | Its age, retention and later reverification |

`IndependentCopyEvidence` requires configured/enabled state, a restorable
recovery point, verification time and explicit independence flags. These facts
must refer to that copy and recovery point, not another successful restore.
The function does not invent this evidence from a bucket name, provider flag,
different physical disks, local path or successful upload. A disabled or failed
runtime cloud provider cannot be made active by older independent-copy evidence.

## Protection and authority evidence

The existing storage assessment's compatible result means the runtime can use
the observed local filesystems. It does not establish BitLocker protection,
Windows security support, effective ACLs, a least-privilege service identity or
independent recovery custody. `volumeProtection` remains unknown when the
existing probe did not measure active data/backup volume protection. Optional
`requireBitLocker=false` does not turn unknown protection into success.

The database is not encrypted by the application; attachment encryption and
encrypted backup packages do not cover the live database, WAL or temporary
files. `osAndTempProtection`, `serviceIdentity`, `secretACLs`,
`recoveryMaterialCustody` and `environmentQualification` remain unknown in this
projection until separate real checks are implemented and recorded. A
filesystem's support for persistent ACLs is not proof of the effective ACLs on
secret files.

For a production acceptance record, inventory the actual OS, DB/WAL, temporary,
state/key, sensitive output and backup paths and their physical volumes. Record
active protection and effective authorized/unauthorized access tests. Record
where independent recovery material is held without recording a secret or
placing the passphrase with the backup. This upgrade does not execute those
machine changes or access tests.

## Environment qualification matrix

The rows below define required acceptance evidence. They are deliberately
`NotRun`: code-level tests on the development machine do not qualify a clinic
device, browser, printer or replacement host. Fill one row per actual device
and browser combination; never copy a passing result between machines.

| Environment | OS edition/build/architecture | Browser/version | Security coverage and reassessment | Storage/encryption and secret access | Startup/update, clinical workflow and print | Independent restore and duration | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Clinic server device | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun |
| Reception workstation | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun |
| Doctor workstation | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun |
| Guardian supported browser/device | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun |
| Replacement recovery host | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun | NotRun |

For each populated row, retain date, device identity, exact versions, operator,
test scope and evidence reference. Confirm the device's current security
coverage with its OS/browser vendor and set the next reassessment date. Runtime
support for Windows 10 or 11 does not establish that a particular edition,
build or support arrangement currently receives security updates.

The automated tests for this module use controlled times and status fixtures.
They verify unknown-state handling, failure-domain separation and calculations.
No live encryption, service identity, site-loss recovery or environment
qualification is asserted by those tests.
