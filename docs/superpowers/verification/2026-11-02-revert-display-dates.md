# Revert the two display-date requests

The user explicitly requested undoing the system-wide `dd/MM/yyyy` display change and the later numeric-date bidi repair. This revert restores the previous per-screen formatting, native date editors, and document/export behavior.

## Scope and preservation

- Backed up all 252 initially modified/untracked project files plus the tracked worktree patch under `.local/revert-display-dates/before` before editing.
- Restored 63 reviewed files exactly to their previous repository versions. Mixed files were edited selectively; removed the new formatter, date-input adapter/styles, numeric-date rule, related regression helpers/specs, and original date-task documents.
- A source scan confirms no remaining references to the removed date formatters, date overlays, sync events, bidi class or Go displaydate package in application/test sources.
- Preserved the independent visit label `تاريخ الزيارة`, removal of linked booking, diagnosis alignment, role/workspace edits, notification defaults, print-template group, workspace switcher, three-column reception cards, managed payment methods, and concurrent guardian-workspace work.
- Compared against the pre-revert backup: 142 other modified/untracked files are byte-identical. Critical unrelated role, notification, payment, workspace and layout files are unchanged.

## Verification and activation

- TypeScript, application catalog parity (31 applications), Vite production build and diff checks passed.
- Focused Go document/report/DOB, collections, managed payments and reception refund checks passed in `internal/documents` and `internal/clinic`.
- Twenty source-level Chromium/WebKit calendar and payment-history checks passed.
- Production-build checks passed for both Chromium visit-time cases and the linked-booking omission in Chromium/WebKit. The two complete WebKit visit-time scenarios exceeded their existing 90-second test budget during reload/layout selection. An unchanged-assertion retry with a temporary 180-second copy also failed while waiting for the list-arrangement group during the loading state (the assertion itself has a 5-second limit). No date-comparison failure was reported. The temporary copy was removed automatically; original test limits remain unchanged. These two broad WebKit scenarios are an unresolved verification limitation, not a claim of a green full suite.
- Rebuilt and activated `.local/revert-display-dates/runtime/clinic-server.exe` on the same loopback development service, after verified SQLite and stopped-process directory backups. Database integrity, operational row counts and payment snapshot columns verified after restart.
- Served asset `/assets/index-DYnK94BZ.js` contains managed payment methods and the original medium date style; the date overlay and numeric-date CSS rule are absent. Public health is 200 and the protected payment catalog route retains the expected unauthenticated 401.

No date storage or historical document rewriting was performed. No commit, push, installer generation or external deployment.
