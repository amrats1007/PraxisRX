# Installer consistency correction implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans task-by-task. Root owns serial Go launches.

**Goal:** Make network approval, all installer error language and heading spacing clear and consistent.

**Architecture:** Preserve backend policy and add receipt-free presentation logic. Keep a shared pure diagnostic presentation layer separate from existing raw diagnostic evidence parsing. Use measured heading geometry in the current native renderers.

**Tech Stack:** Go 1.27.1, native Win32/GDI, embedded Noto Sans Arabic/Inter, version 1.0.0.

**Spec:** docs/superpowers/specs/2026-10-25-installer-language-network-heading-fixes.md

## Global constraints

No implicit Public conversion/firewall expansion, live installation, clinical-data change, private-value leak, version change or unrelated checkout reset. Preserve exact compatible server payloads and prior edits.

## Review focus

- Public unchecked/checked and switching to Private/Domain update the inline explanation and approval state.
- Nested, startup, removal, update and ordinary errors share selected-language presentation; technical literals retain exact bytes.
- Unknown/wrapped/joined diagnostics do not leak private values or foreign-language prose on screen.
- Arabic/English text ink has a compact title/subtitle gap at different DPI, including custom network and uninstall forms.
- Dialog buttons, selection, scrolling and existing lifecycle/cancellation behavior remain intact.

## Tasks

- [x] Reproduce current language/spacing/readiness defects in focused tests, then implement network readiness UI without backend policy changes.
- [x] Implement and wire shared error presentation for both installers, preserving literal diagnostics and redaction.
- [x] Implement measured compact heading groups across main/custom/generic windows; verify with native captures.
- [x] Independent review, focused/full applicable tests and vet on amd64/386.
- [x] Rebuild and verify compatible host/client installers and the complete public client ZIP; record final hashes and limitations.
