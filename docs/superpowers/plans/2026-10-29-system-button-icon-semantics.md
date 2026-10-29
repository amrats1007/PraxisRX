# System button icon semantics

> **For agentic workers:** Execute the scoped corrections in the current user-authorized workspace and verify shared presentation plus affected workflows.

**Goal:** Make button icons represent their actions throughout the system, beginning with Sign in incorrectly showing Save.

**Architecture:** Give CommandForm an explicit typed submitAction, preserving Save as the default for actual record editors. Separate navigation/dismissal from data lock/unlock actions. Correct exceptional direct controls and audit every custom submit label for an explicit icon/action contract.

**Tech stack:** React, TypeScript, Lucide, CSS, TypeScript AST audit, Playwright.

**Spec:** The user's system-wide button icon review request and attached login example.

## Constraints

- Preserve request payloads, permissions, handlers, confirmation flows, and existing text unless needed for an accessible icon.
- Preserve the existing primary styling and busy spinner for submit buttons.
- Keep Arabic and English behavior and directional navigation correct.
- Keep intentional text-only tabs, selectors, and actions; review existing icons rather than adding decoration everywhere.
- Preserve unrelated in-progress growth and other UI work.

## Tasks

- [x] Inventory shared forms and explicit buttons with independent read-only audits.
- [x] Reproduce wrong login/default submit icons with failing regression checks.
- [x] Implement semantic action mapping and migrate form callers.
- [x] Separate open/close navigation from actual lock/unlock controls.
- [x] Correct direct upload, cancellation, arrival, and Back controls.
- [x] Extend the system action audit to require an explicit semantic contract for custom submit labels.
- [x] Run semantic/icon, login, shared-style, and affected reception/result workflow checks; production build and source audits.
- [x] Review the complete scoped correction and record evidence.

## Audit findings

- Shared CommandForm uses Save unconditionally; 72 forms were inspected, including 22 custom labels.
- Open navigation inherits LockKeyholeOpen; ordinary close/dismiss inherits LockKeyhole.
- Direct result upload and appointment cancellation reuse Save.
- Pinned appointment arrival confirmation reuses Save; ordinary registration edits still need Save.
- Guardian registration Back always points right, including English.
- Dynamic financial command confirmations should use a neutral Confirm icon rather than implying every selected operation is a record save.

## Completion evidence

See [verification report](../verification/2026-10-29-button-icon-semantics.md) for scope, checks, and evidence paths.
