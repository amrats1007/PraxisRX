# Uninstall network retry implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development for the two disjoint implementation tasks, then review the combined change before rebuilding installers.

**Goal:** Complete authenticated full-uninstall retries after original DHCP and DNS have returned, without restarting IPv4 configuration unnecessarily.

**Architecture:** Keep the existing fresh-snapshot ownership and expected-state guards. Native restoration can reuse a verified original IPv4/DNS configuration and restore only an installer-owned profile category. Transfer the network journal's namespace custody to the deletion inventory before destructive cleanup.

**Tech stack:** Go 1.27.1, Windows PowerShell 5.1, existing native Windows fixture transport.

**Spec:** `docs/superpowers/specs/2026-10-09-clinic-network-clients-design.md`.

## Global constraints

- Preserve Windows 10/11 and amd64/386 compatibility and product version 1.0.0.
- Preserve exact adapter/profile identity, independent DNS source, manual address/route ownership, lease provenance, and fresh Expected-state checks.
- Accept a new valid DHCP lease rather than forcing the previous leased address.
- Retain the current bounded timeout and refuse foreign edits or absent required lease readiness.
- Exercise only synthetic network commands and disposable file fixtures; real affected-host acceptance remains separate.

## Review focus

- A recovered DHCP lease has a different address but valid matching registry/subnet/gateway proof.
- IPv4/DNS are original while the installer-owned Private category still needs restoration to Public.
- Required DHCP evidence is stale or absent; the original-state shortcut must not claim success.
- A fresh snapshot differs from Expected or includes foreign manual configuration; no shortcut may authorize mutation.
- A retained journal pin prevents later directory removal unless namespace custody is transferred securely.

## Task 1: Restore an already recovered network without IPv4 writes

**Files:** `internal/setup/network_script.go`, new `internal/setup/network_restore_retry_windows_test.go`.

- [x] Add native regression fixtures for a renewed original DHCP lease with Private-to-Public restoration and for a fully original configuration; assert no DHCP, DNS, address, or route writes.
- [x] Run the new fixtures and confirm the existing unconditional writes fail their assertions.
- [x] Add the smallest native restoration shortcut after existing fresh ownership/Expected checks, requiring semantic original configuration and required lease readiness.
- [x] Preserve normal restoration, missing-lease failure, and foreign-state refusal with meaningful affected tests.

## Task 2: Release network journal pins during inventory custody transfer

**Files:** `internal/setup/network_uninstall_windows.go`, `internal/setup/uninstall_effects_windows.go`, `internal/setup/uninstall_windows.go`, new `internal/setup/uninstall_network_pin_windows_test.go`.

- [x] Reproduce retained journal/ancestor handles blocking disposable inventory deletion before changing implementation.
- [x] Store the network journal pin explicitly and release it at the existing authority-to-inventory handoff.
- [x] Preserve protected receipt cleanup, root identity transfer, control hashing, ancestor guards, and idempotent close.
- [x] Verify children and root paths actually disappear after successful handoff.

## Task 3: Review and deliver

- [x] Independently review the combined diff against the constraints and observed target snapshots.
- [x] Run affected checks, then canonical `deployment/build-installers.ps1` for both architectures and `deployment/verify-installers.py`.
- [x] Record validation and deliver the rebuilt installer with an authenticated `--uninstall` retry command; claim affected-host success only after that host confirms removal.

## Delivery evidence

- Both independent task reviews and the combined patch review approved the scoped implementation.
- Canonical amd64/386 build, full Go tests/vet and file-only artifact verification passed. Aggregate build metadata: `2026-10-11T15:01:26.5568387Z`; product version remains 1.0.0.
- Native update fixtures require a scratch directory with normal user TEMP authority. Repository scratch inherited Modify-only authority caused owner/DACL publication denial; switching all three temporary-directory variables fixed the unchanged fixtures, without ACL/source weakening.
- See `docs/VERIFICATION.md` for final hashes and validation boundaries. Delivery used the retained authenticated receipt and rebuilt x64 setup's `--uninstall` entry point. On 2026-10-11 the user supplied the completed-removal screenshot and final report: network restoration and both installed roots completed, with no remaining/manual items. User-reported affected-host full-uninstall acceptance passed; independent post-removal filesystem/internet/reboot checks were not performed.
