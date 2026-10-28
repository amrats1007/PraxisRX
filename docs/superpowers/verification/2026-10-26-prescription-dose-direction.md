# Prescription dose direction — 2026-10-26

The reported prescription placed an English medicine name above an Arabic dose beginning with Latin digits. Both paragraphs inherited the medicine field's fixed direction, placing the leading amount at the wrong visual end and misordering Arabic runs around internal numbers.

Medicine paragraphs now choose their base direction from the first strong bidi character in their actual text. The existing field alignment, column order and numeric order remain unchanged. Generated markers, including `Rx / `, are retained in the rendered and searchable content but excluded from direction detection. The same shaped contours feed SVG preview and PDF output. No clinical text, template language choice or saved prescription was rewritten.

Changed source:

- `internal/documents/render.go`
- `internal/documents/prescription_formatting.go`
- `internal/documents/prescription_flow.go`
- `internal/documents/prescription_bidi_test.go`

Verification:

- New contour regressions failed before the fix for the reported `50 مره فى اليوم لمدة 90 شهر` and `9000 مه فى التاريخ المعاصر` examples, Arabic-Indic amounts, and English doses in an RTL field. They passed after the fix, including left/right/center alignment and wrapped flow paragraphs.
- A separate Rx/Arabic regression failed before excluding the generated prefix and passed afterward for fixed and flow layouts.
- `go test ./internal/documents -count=1 -timeout=180s` — passed on final source (33.843s).
- The actual-renderer Playwright continuation/preview/PDF download test passed in Chromium on final source (1 passed, 18.3s).
- Independent review found the Rx edge case; a second review reported no remaining actionable findings.
- Rendered synthetic before/after PDFs to PNG and inspected the visible glyph order; leading `50` and internal `90` now occupy their correct positions. Artifacts are under `.local/verification/prescription-dose-bidi/` and contain synthetic medicine text only.
- `git diff --check` passed (line-ending warnings only).

Local development activation:

- Built a new development server at `.local/verification/prescription-dose-bidi/clinic-server.exe`.
- Verified the existing initialized loopback service and process identity, then preflighted the new executable on a consistent isolated clone before restarting the local service.
- Took a consistent SQLite snapshot before restart. Verified 82 protected tables, retained accounts/patients/visits/settings, unchanged runtime key, no invalidated sessions, and database/foreign-key integrity after activation. No migration was applied.
- Updated `.local/dev/active-development.json`; the running loopback service uses the new executable. No installer build, production deployment, clinical save or live prescription edit was performed. The user's open prescription draft was left intact; an already generated preview refreshes on its next normal generation.
