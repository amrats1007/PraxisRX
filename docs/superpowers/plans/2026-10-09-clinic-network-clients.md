# Clinic networking and client setup implementation plan

> **For agentic workers:** Use superpowers:executing-plans with independent implementation agents and focused reviews. Steps use checkbox syntax for tracking.

**Goal:** Configure a stable LAN host and provide a generated, removable clinic-client setup package.

**Architecture:** A reusable injected network controller owns Windows adapter effects. Host setup keeps its journal and role; client setup has a separate protected receipt. A public client-kit package links the host's installed TLS identity and network to both client executables.

**Tech Stack:** Go 1.27.1, x/sys/windows, native Windows UI, constant PowerShell scripts with JSON stdin, existing pinned Windows artifact helpers.

**Spec:** `docs/superpowers/specs/2026-10-09-clinic-network-clients-design.md`

## Global constraints

- Keep PraxisRX 1.0.0, Windows 10/11, x86/x64, optional BitLocker and existing flexible storage policy.
- No live network/certificate/service changes during development verification.
- No speculative antivirus exclusions, disabled firewall or widened Public-profile access.
- Both package executable architectures; public kit has no secrets or patient information.
- User requested execution now. Proceed autonomously using the reviewed chat requirements; retain honest physical-host evidence limits.

## Review focus

- A switch-only subnet has no usable current IPv4, gateway or DNS: allow explicit static configuration without inventing a gateway.
- DHCP IP with manually configured DNS: restore the independent original sources.
- A process dies during a host/client effect: durable intent must permit only matching partial-effect recovery.
- An administrator changes network/hosts/certificate/file artifacts later: preserve changed or pre-existing state.
- The installed uninstaller is inside its own removal directory: avoid false complete removal or pathname cleanup helpers.

## Task 1: Shared network controller

**Files:** new `internal/setup/network*.go` and behavioral/native-script tests. Own no existing UI or install/uninstall files.

**Interfaces:** Produce `NetworkPlan{AdapterGUID, IPv4 string; PrefixLength int; Gateway string; DNS []string; MakePrivate bool}`, `NetworkAdapter`, `NetworkSnapshot`, and `NetworkController` with Capture/Apply/Verify/Restore. Produce `DiscoverNetworkAdapters(context.Context) ([]NetworkAdapter,error)` and `NativeNetworkController`. Plan validation and snapshots are platform-neutral; discovery and operations have Windows/non-Windows implementations. Document exact exported field/method signatures to the coordinator immediately.

- [x] Write and run failing tests for plan validation, snapshot normalization/source preservation and conditional restore decision, including optional gateway/DNS and conflicting adapter/profile.
- [x] Implement constant JSON-stdin PowerShell discovery and capture; bind GUID and profile identity, inspect static DNS source, preserve unrelated adapters/IPv6/manual secondary addresses.
- [x] Implement persisted IPv4/static DNS and explicit Private opt-in, DAD/active+persistent verification, original-state restoration guarded by before/requested-state comparison.
- [x] Run affected tests/vet on amd64 and 386. Report script contracts and integration concerns.

## Task 2: Separate client controller and native tool

**Files:** new `internal/clientsetup/*.go`, `cmd/clinic-client-setup/*.go`. Own no host installer/network/package/build files.

**Interfaces:** Consume `setup.NetworkPlan`, shared controller and `internal/clientkit.Manifest`. Define a portable injected Install/Inspect/Remove controller plus Windows protected receipt/effects; client command consumes extracted manifest/CA and supports install/repair/uninstall/adopt/manual-network options with GUI defaults.

- [x] Write/run failing tests for manifest validation through clientkit, local effect provenance, conflict/adoption, durable intent/retry/rollback, client host-role refusal and offline removal.
- [x] Implement strict receipt schema and separate managed paths, exact CA/hosts/shortcut/app-entry effects with protected authority/pinning, no speculative protection changes.
- [x] Implement no-DHCP adapter form, owned-address validation and shared conditional network rollback.
- [x] Implement native Arabic/English install/remove UI, administrator startup, argument preservation, installed Apps entry and honest self-cleanup.
- [x] Verify affected tests/vet/builds both architectures; document remaining integration needs and actual checks.

## Task 3: Public kit and build packaging

**Files:** new `internal/clientkit/*.go`, new `cmd/clinic-setup/client_payload*.go`, update `deployment/build-installers.ps1`; no existing host UI/install code.

**Interfaces:** Produce `Manifest{Version int; Origin, HostIPv4 string; PrefixLength int; RootSHA256 string}` with strict Parse/Validate(root PEM); `BuildPackage(manifest Manifest, root, x86, x64 []byte) ([]byte,error)` ZIP of allowlisted public entries. Expose `bundledClientExecutables() (x86,x64 []byte,err error)` in clinic-setup through generated/embedded client payload; unbundled returns actionable unavailable error.

- [x] Write/run failing tests for strict schema/CA/fingerprint/origin/usable unicast IPv4/prefix, allowlisted deterministic ZIP and secret rejection.
- [x] Implement module and Arabic public instructions; publish both architecture PE executables only after hash/architecture verification.
- [x] Build both client executables first, inject manifests, record hashes, embed them in both host installers independently of server ZIP.
- [x] Verify package tests and PowerShell syntax; coordinate build order with client implementer.

## Task 4: Host journal, UI and package integration

**Files:** update `internal/setup/plan.go`, `install.go`, relevant journal/uninstall schema/effects; add `network_install*.go`; update host wizard/completion/localization and add network dialog/publisher files.

**Interfaces:** Consume tasks 1/3. Optional `Plan.Network` preserves old journals; `Result.ClientPackageFile` holds absolute ZIP path. Inject network/package effects without forcing unrelated test fakes to mutate Windows.

- [x] Write/run failing tests for chosen-IP SAN, unchanged local/legacy plans, save-before mutation and rollback/retry, exact full-uninstall network restoration and services-only retention.
- [x] Integrate network capture/intent/apply/verify before LAN service readiness, preserve snapshot across attempts and validate receipt schema.
- [x] Add adapter/IPv4/prefix/gateway/DNS dialog and Private opt-in; show selected network before applying. Allow blank isolated-subnet gateway/DNS. Preserve UI language/theme/secrets/preview behavior.
- [x] Publish kit automatically under actual AppDir/ClientSetup with protected authority; show path in completion/reopened information, retain technical-detail placement.
- [x] Verify affected host tests; review legacy installation behavior and retained journal semantics explicitly.

## Task 5: Review, delivery and acceptance docs

- [x] Review independent task diffs and integrate API contracts, resolve all actionable findings.
- [x] Update `docs/INSTALLATION-AR.md`, network/client acceptance checklist and verification evidence.
- [x] Run complete appropriate native checks and canonical amd64/386 build pipeline; inspect PE manifests/architectures/public embedded kit and hash metadata.
- [x] Final fresh review and targeted repairs/checks. Report deliverable paths and physical-host limitations without claiming unperformed network acceptance.
