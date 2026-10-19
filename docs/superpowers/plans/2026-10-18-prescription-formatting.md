# Prescription formatting implementation plan

**Goal:** Configure prescription content on the uploaded paper using the same medicine and dose picker as the doctor's prescription tab. Save reusable layout settings and render previews and issued PDFs consistently.

**Scope:** Extend the existing print-template flow. Preserve the single Add button, Arabic-first calm palette, saved accounts, version 1.0.0, immutable published revisions, physical-test publication requirement, and signed-record printing checks. Preview examples never become patient records or template content.

**Design:** Keep template identity and image upload above a compact formatting panel. Provide human-readable controls for content placement, font, line and medicine spacing, medicine markers, separators, and separate dose lines. Place temporary medicine/dose/instruction inputs beside the live paper. Use the existing Go renderer for both administration and clinical previews and PDF output. Keep publication explicit after an actual print-test confirmation.

## Tasks

- [x] Add failing Go HTTP/render tests for unsaved manager previews, persisted formatting, canonical doctor previews, issued PDFs, overflow, validation, and permissions.
- [x] Extend layout fields and the shared renderer with validated spacing, structured medicine formatting, markers, and vector separators. Add manager-only unsaved preview and catalog access.
- [x] Extract the existing medicine/dose picker for reuse without changing its clinical behavior. Add template editing, formatting, live sample preview, test PDF, and publication controls.
- [x] Pass structured medicines to doctor previews and choose the current published template automatically for a new prescription.
- [x] Exercise administration save/reload and clinical previews with browser tests; run affected Go packages, frontend build, and browser regression suite. Inspect desktop and mobile captures.
- [x] Refresh the existing development backend with its recorded data directory if required, then verify frontend and setup responses.

## Review focus

- Existing templates without formatting options retain their rendering.
- Physician-only preview requests use the stored published layout; manager edits never leak through stale preview responses.
- Every entered medicine, zero quantity, instruction, and wrapped line survives rendering, or overflow prevents issuing the document.
- Saving edits creates a fresh draft and resets publication evidence; no automatic physical-test attestation.
- Temporary sample inputs and rendered URLs are cleared or revoked appropriately and never saved as clinical records.

## Verification evidence

- Frontend production build passed after the final layout update.
- `go test ./internal/documents ./internal/app -count=1 -timeout=180s` passed after the legacy-metadata fix.
- 33 browser regression cases passed on Chromium, Firefox and WebKit.
- 9 additional cases used the compiled Go renderer to verify saving, publication, physician previews and desktop/mobile formatting. After moving the preview beside the controls, all 6 responsive cases passed again.
- Independent review found a legacy-metadata decoding regression. Its failing regression was reproduced and fixed without weakening envelope/layout validation; review confirmed the fix.
- Development backend refreshed in the recorded data directory. Readiness log, frontend HTTP 200, `development:true`, and `required:false` verified. Account fingerprint, record/template counts and SQLite integrity preserved.
- Evidence is local and synthetic; physical printer alignment remains confirmed by the operator's existing test/publication workflow.
