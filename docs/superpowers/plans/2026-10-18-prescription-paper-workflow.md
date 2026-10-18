# Prescription paper workflow implementation plan

Goal: apply the user's marked intake/history removals, first-entry history rows, and settings-managed medication/dose selection with an exact print-engine preview on the physician's scanned paper.

Execution: inline. Preserve unrelated work, existing records/accounts, version 1.0.0, signed-record and tested/published-template contracts. No invented medication doses, physical print-test attestations, commits or installer packaging.

User confirmed preprinted paper: the scan is a preview/calibration reference; the produced PDF prints only the entered medication content, without the scanned background.

Design:
- Remove the complaint tab's internal heading/description and source/history disclosure, plus the history card's internal heading/subtitle and two assessment selectors.
- Show one blank allergy and condition entry when there are no recorded items. Keep empty entries optional, derive recorded state only from completed rows, preserve existing none/unknown states, and show each section's generic Add button only after an item has actually been saved. Saved profiles retain Edit-first.
- Extend medication catalog entries with enabled named dose presets (explicit amount/unit/schedule/duration/instructions). Snapshot chosen entries server-side and retain historical snapshots on revision.
- Add a dedicated prescription composer: adjacent medication/dose lists, chosen-item controls, per-patient/visit drafts, saved Edit-first, and live canonical SVG preview. Saving and explicit signing precede the existing signed PDF-artifact operation. User follow-up removes assistant-task and review-checkbox controls and shows every enabled configured medicine directly without a search or fixed-height list.
- Extend versioned print layouts with a preprinted flag and private immutable reference-image asset ID. Add PNG/JPEG upload/read endpoints and an additive asset table. Reuse the current shaping engine, geometry, overflow checks, and physical-test/publication gates. A reader's preview uses the stored published layout, never caller-supplied geometry.

- [x] Add failing catalog/snapshot/print/background/permission tests and workflow browser cases.
- [x] Implement marked UI removals and optional first-entry history rows.
- [x] Implement medication presets and settings management with snapshot validation.
- [x] Implement private paper assets, published-layout preview and preprinted PDF behavior.
- [x] Implement medication/dose composer, preview, explicit sign and print controls.
- [x] Verify focused backend/browser checks, desktop/mobile captures, and refresh the verified development runtime with retained-data hashes.

Verification complete: six backend packages passed; 48 focused browser cases succeeded across Chromium, Firefox and WebKit (Firefox retried outside the sandbox), plus six final output-reset cases passed. The frontend build and current served asset hashes match. Both development refreshes retained the original data and the user's intervening settings changes. Evidence and limits are recorded in `design-qa.md` and `.local/prescription-workflow-20261018/`.

Review focus: no blank row becomes a positive medical assertion; incomplete rows cannot save; retired dose presets do not rewrite records; stale previews cannot print; source scans never enter the preprinted PDF; oversized content fails visibly; permissions and versions remain checked.
