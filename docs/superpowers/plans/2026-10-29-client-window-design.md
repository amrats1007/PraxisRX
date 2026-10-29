# Clinic device installer windows

> **For agentic workers:** Use superpowers:executing-plans to implement this plan in the current session. Preserve concurrent changes and leave commits to the user.

**Goal:** Improve every native client-installer window using the existing PraxisRX identity.

**Architecture:** Keep Win32 controls and the bundled Noto Sans Arabic/Inter fonts. Use a shared native dialog layout with a distinct heading, semantic icon, selectable details card and footer; refine the main form using the same visual language.

**Tech Stack:** Go, Windows HWND/GDI, existing native tests and synthetic captures.

**Spec:** `docs/superpowers/specs/2026-10-25-clinic-client-installer-design.md`, plus the current request and confirmation-dialog screenshot.

## Global constraints

- Preserve Arabic/English, light/dark, version 1.0.0, native keyboard navigation and DPI fitting.
- Keep all installation, trust, network, receipt, removal and cancellation behavior intact.
- Keep diagnostics selectable and scrollable. Use synthetic previews without running an installation.
- Preserve the current uncommitted centering changes and all unrelated work.

## Review focus

- Long Arabic titles and descriptions must avoid the close button and stay readable.
- Details and actions must fit the work area at 100%, 150% and 200% display scaling.
- Certificate fingerprints, origins and diagnostic text must remain complete and selectable.
- Destructive actions must retain explicit cancellation and a distinct appearance.
- Changing language/theme/DPI must retain fields, receipt actions and network drafts.

## Tasks

- [x] Refine the shared dialog layout and semantic icon painting. Update the obsolete compact title/body spacing assertion and run the native dialog suite.
- [x] Improve main-form section headers, status treatment and footer. Run the full client-installer tests and synthetic lifecycle captures.
- [x] Review Arabic/English and light/dark captures, run amd64/386 tests and vet, build manifest-bearing client tools and record the resulting artifacts.

## Completion

Native verification and artifact details: `docs/superpowers/verification/2026-10-29-client-window-design.md`.
