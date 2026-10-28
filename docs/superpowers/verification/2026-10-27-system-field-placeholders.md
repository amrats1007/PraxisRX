# System field placeholders — 2026-10-27

Request: ensure every system field has an appropriate placeholder.

## Implemented

- Shared `Field` now supplies localized input/textarea hints and meaningful text for its existing empty select choice. Existing customized placeholders keep priority.
- Added 68 missing native placeholders and improved eight bare empty select prompts across 42 modules. Also covered optional PatientSearch hints, blank ClinicalNoteField hints, and configured/measurement fields including unitless values.
- Active UI language governs shared/configured fields and dynamic patient labels. Standalone labels infer language from their first letter so an Arabic contact name cannot change an English instruction.
- Preserved existing examples, units, meaningful All/None choices, option values/defaults, validation and form handlers. No extra empty choices or DOM placeholder injection.
- Added `npm run audit:placeholders`, which inventories TSX declarations and reports uncovered eligible native controls or bare empty select choices. Browser checks complement source coverage for runtime labels and shared defaults.

## Source coverage

Final audit: **466 declarations, zero reported gaps**.

| Coverage | Declarations |
| --- | ---: |
| Shared Field defaults | 226 |
| Native explicit hints | 98 |
| Local props object supplying hints | 2 |
| Native selections with existing choices | 77 |
| Native types without placeholder support | 63 |

The initial audit found 158 eligible shared Field declarations without explicit hints and 68 uncovered direct native sites. Runtime review additionally found the optional PatientSearch fallback and blank/unitless shared-renderer cases.

Checkbox/radio, hidden/button/file, range/color, and native date/time/month/week controls retain their labels and native UI. A populated native select retains its selected default; an existing meaningful filter choice remains unchanged.

Compared all 160 pre-task TSX files to the saved source baseline using TypeScript tokens for every Field/input/textarea/select/option attribute, excluding the intentionally changed placeholder attribute: **zero control-contract changes**. This checks names, types, values/defaults, required/disabled/hidden, limits, option values and event expressions. Source snapshot and detailed coverage JSON are under `.local/system-field-placeholders-20261027/`.

## Verification

- `npm run build`: passed, including TypeScript. Final JS `index-BGnsPFpy.js`; existing CSS `index-DbZEk0jQ.css`. Existing bundle-size advisory remains.
- `npm run audit:placeholders -- --json ../.local/system-field-placeholders-20261027/coverage.json`: passed.
- `node .local/system-field-placeholders-20261027/compare-field-contracts.mjs` from repository root: 160 files, zero contract changes.
- `tests/field-placeholders.spec.ts`: **6 passed** across Chromium/WebKit. Checks Arabic/English shared/configured hints, technical custom hints, unitless measurements, select prompts/defaults, zero/date values, language switching without lost draft/focus, mixed-language names and unsupported types.
- Selected production-build workflows across `placeholder-alignment`, `guardian-booking-requests`, `setup-save`, `form-record-actions`, and `save-feedback`: **22 passed** across Chromium/WebKit. Includes rendered-field coverage in staff registration, guardian booking and initial setup, successful/rejected saves, retained drafts, record actions and uncertain-result retry.
- Final focused browser evidence: **28 passing checks** (6 components/helper + 22 workflows). Artifacts: `web/test-results/system-placeholders-final-fields/` and `web/test-results/system-placeholders-confirmed-flows/`.
- Scoped Prettier check and `git diff --check`: passed. Arabic mobile registration screenshot reviewed: placeholders stay inside fields, native birth date stays visible, and typed phone values retain LTR behavior.
- Development source `/src/field-placeholder.ts` returned HTTP 200 and contained the final language fix.
- Independent scoped review found one instruction-language issue; a failing regression reproduced it, the correction passed, and reviewer inspection found no remaining actionable issue.

Regression evidence includes the original missing shared hint, missing optional PatientSearch hint, and mixed-language instruction failure before their fixes. One intermediate WebKit run reported date/time controls as missing hints because the test used the browser's resolved `.type`; a minimal Chromium/WebKit probe proved this environment's WebKit resolves those native types to text. The check was corrected to inspect the declared type and the complete 22-workflow selection then passed.

## Limits

This is a complete audit of source field declarations plus focused synthetic browser coverage, not an exhaustive execution of every data-dependent screen or every configured field combination. Chromium and WebKit were tested; Firefox and clinic-device deployment were not. Existing clinic data, backend/runtime process, release version and installers were unchanged.
