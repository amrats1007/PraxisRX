# Clinic Client Installer UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Repair and improve all clinic-client installer screens to follow the established PraxisRX design.

**Architecture:** Keep native Windows controls and the existing client controller. Separate pure network/lifecycle view models, themed dialog presentation, and drawing from the integration/operation flow.

**Tech Stack:** Go 1.27.1, Win32/GDI, existing embedded fonts/assets, existing client receipt/network APIs.

**Spec:** `docs/superpowers/specs/2026-10-25-clinic-client-installer-design.md`

## Global Constraints

- Native Windows/Go; Arabic/English; light/dark; product version 1.0.0.
- Preserve trust confirmations, network validation, authenticated receipt recovery/locking and offline removal.
- Synthetic previews must not invoke native effects or alter installed files/ACLs/networking.
- Retain exact installed server payloads for compatible same-release host tools.
- Preserve prior unrelated permission-repair work in the working tree.

## Review Focus

- Fresh receipt versus interrupted/removing/foreign-kit receipt: correct permitted actions.
- Cancelled trust/address/removal prompts: no false completion or writes.
- Ambiguous or unsuitable network observations: no invented address/gateway/DNS.
- Theme/language/DPI transitions: no input/selection/focus loss or clipped Arabic.
- Missing external kit with valid installed receipt: removal still works offline.

### Task 1: Network and lifecycle models

**Files:** new `cmd/clinic-client-setup/flow_windows.go` and tests.
**Interfaces:** `clientActionsFor(receipt, kit)`, `clientInitialAdapter(adapters, requested)`, `clientAdapterLabel(adapter, lang)`, `clientNetworkSummary(adapter, lang)`, `clientNetworkPrefill(adapter, kit)` returning field-ID values.

- [x] Write failing receipt-state and network-observation tests.
- [x] Implement exact action state, friendly labels and conservative prefills.
- [x] Run focused tests and report interfaces to integration owner.

### Task 2: Rendering and DPI

**Files:** `paint_windows.go`, `presentation_windows.go`, focused presentation tests.
**Interfaces:** existing `clientPresentation`, with `manual` presentation state and receipt-derived action models; main integration owns controls/layout and state refresh.

- [x] Test canonical filtered pixels, face selection and measured Arabic text slots.
- [x] Improve asset filtering, font roles, native checkbox/combo pixels and DPI helpers.
- [x] Preserve control accessibility and state; run focused rendering tests.

### Task 3: Dialogs

**Files:** new `dialogs_windows.go` and tests.
**Interface:** `showClientDialog(owner uintptr, presentation *clientPresentation, request clientDialogRequest) (bool, error)`; request includes localized title/body/details/action/cancel labels and dialog kind. Nil presentation creates standalone Arabic/light resources safely.

- [x] Test actual native modal layout, keyboard, cancellation and resource cleanup using synthetic windows.
- [x] Implement themed selectable content, measured sizing and overflow-only scrolling.
- [x] No install/controller/native receipt calls in presentation tests.

### Task 4: Integration

**Files:** `main_windows.go`, `design_windows.go`, existing UI tests.

- [x] Write regressions for hidden manual fields/fresh removal and cancelled operations.
- [x] Inspect lifecycle under lock, use dropdown-to-GUID selection and receipt binding.
- [x] Refresh actions after operation attempts; use explicit completed/cancelled outcomes.
- [x] Route every application dialog through the new presentation.
- [x] Preserve selection/raw drafts during theme/language/DPI changes.

### Task 5: Verification and delivery

- [x] Capture synthetic main/dialog states in Arabic/English, light/dark, automatic/manual and DPI variants; inspect actual captures and repair visible defects.
- [x] Independent code/design review; native focused tests, full Go suite and applicable x86 checks/vet.
- [x] Rebuild both client tools and matching-release host installers; verify payloads/PE/manifests/hash sidecars and preserved server SHA256.
- [x] Produce a separate complete public client ZIP for this host using its unchanged public manifest/root, retaining the installed original.
- [x] Record evidence and link the verified files for the user; do not claim real device installation acceptance.
