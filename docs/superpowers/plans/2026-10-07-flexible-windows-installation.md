# Flexible Windows Installation Implementation Plan

> **For agentic workers:** Execute the independently owned platform, state-layout and installer tasks in parallel with test-first development, then perform an independent whole-change review.

**Goal:** Deliver an automatic Arabic x86/x64 installer and remove the deployment restrictions replaced by the user's six requirements.

**Architecture:** Keep the standalone clinic service and transactional domain unchanged. Separate protected runtime authority from user-selected data/backup paths, and orchestrate existing native CLI commands through an embedded-payload setup wizard.

**Tech Stack:** Go 1.27.1, existing x/sys Windows APIs, pure-Go SQLite, React, PowerShell release tooling.

**Spec:** ../specs/2026-10-07-flexible-windows-installation-design.md

## Global constraints

- Windows 10/11 editions/builds are not allowlisted or expired by the application.
- x86 and x64 release packages; no target Go/Node/Office requirement.
- Same-device backup directories allowed, directory overlap forbidden.
- No mandatory NTFS or BitLocker; actual capabilities remain observable.
- Protected state and private secrets; legacy recovery layout preserved.
- No real host installation, BitLocker, firewall or certificate-store mutation in automated development tests.

## Review focus

1. Failed init after internal recovery creation must remain recoverable without replacing keys.
2. User-selected FAT/exFAT data cannot silently place readable app/TLS keys there.
3. Failure after creating services/firewall/trust must not leave a falsely completed install.
4. Re-running setup must never adopt unrelated pre-existing services, files or data.
5. x86 pointer sizes, payload architecture and UAC startup must be correct.

## Task 1: Compatible platform policy and services

**Owner:** compatibility_audit. **Files:** platform log/storage/host/runtime_windows/storage_guard/vault_acl implementations and their tests.

**Consumes:** Runtime.StateDir, EffectiveStateDir(), RequireBitLocker. **Produces:** capability-aware storage, optional guard/service dependency, strict private state, PrepareSetupDirectories.

- [x] Write failing tests for Home/Pro and Windows10/11 builds, same-device backup, FAT/exFAT/ReFS, optional/required encryption and missing capability evidence.
- [x] Run focused tests and observe expected failures.
- [x] Implement compatibility policy, honest diagnostics, conditional ACLs and optional guard lifecycle.
- [x] Run focused tests and report exact outcomes.

## Task 2: Protected state and recovery compatibility

**Owner:** secret_state_layout. **Files:** runtime.go, vault/backup/recovery/r2/TLS, app bootstrap, CLI callers and relevant tests.

**Produces:** Runtime.StateDir/RequireBitLocker/EffectiveStateDir, OpenVaultWithState/Vault.StateDir, RestoreWithState. **Consumes:** strict secureRequiredProductionDirectory.

- [x] Write failing state-separation, legacy-layout and recovery roundtrip/collision tests.
- [x] Observe expected failures, implement metadata layout and integrate all callers.
- [x] Verify key/token/TLS separation, immutable collision refusal and old/new recovery tests.

## Task 3: Native automatic installer

**Owner:** installer_audit. **Files:** new cmd/clinic-setup and optional internal/setup package.

**Consumes:** Runtime fields and PrepareSetupDirectories; existing tls/init/install/start commands. **Produces:** Arabic wizard, effects boundary/controller, bundled payload loader, dry-run --plan.

- [x] Write failing controller tests for payload integrity, state/backup paths, step order, private stdin, retry/ownership, readiness and failure cleanup.
- [x] Observe expected failures, implement controller and native Windows effects.
- [x] Implement Arabic local/LAN wizard with hidden passphrase and progress; native folder selection and completion.
- [x] Test/compile on windows/amd64 and windows/386 without host mutation.

## Task 4: Release tooling, documentation and integration

**Owner:** root. **Files:** deployment/build.ps1 and upgrade.ps1, new resource helper, runtime examples, README/deployment/acceptance/verification/ledger documentation, release version.

- [x] Verify existing policy-sensitive scripts, add optional-guard upgrade coverage.
- [x] Add native manifest resource helper and validate resources on compiled PE files.
- [x] Build both server architectures, write metadata/notices, ZIP the exact payload, build bundled setup and inject manifests; emit SHA256s.
- [x] Run native tests/vet, frontend build, deployment checks, x86/x64 executable version and setup plan tests, browser journeys.
- [x] Obtain independent whole-change review; fix important findings with regression evidence.
- [x] Record measured checks and real-device limits; deliver the two setup executables and revised concise installation guide.
