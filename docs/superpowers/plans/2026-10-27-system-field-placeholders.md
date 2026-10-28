# System Field Placeholder Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, with one scoped independent review at the end.

**Goal:** Provide meaningful placeholders for every eligible system field and clear prompts for existing empty select choices.

**Architecture:** Inventory JSX through the installed TypeScript parser. Add one pure localized label/type helper, use it as the shared Field default, and add explicit source-level hints to uncovered native controls. Keep custom text and native unsupported control types intact. Audit generic configured/measurement renderers separately to cover runtime field schemas.

**Tech Stack:** Existing React/TypeScript, TypeScript AST audit, Playwright production-build and component fixtures.

**Spec:** `docs/superpowers/specs/2026-10-27-system-field-placeholders.md`.

## Global Constraints

- Preserve form values, defaults, validation, option values, selected states, permissions and save/draft behavior.
- Preserve customized placeholders and meaningful filter/selection choices.
- Support Arabic/English and placeholder alignment without changing entered-value direction.
- Do not add unsupported placeholder behavior, DOM injection, dependencies, backend/release changes or clinic-data writes.

## Review Focus

- Dynamic field types must exclude dates, checkboxes and other unsupported controls correctly.
- Labels passed to generated hints must be visible localized labels, not storage keys.
- Select prompt improvements must not replace meaningful All/None choices or change defaults.
- Existing explicit hints, units and technical examples must win over defaults.
- Configured fields, dialogs, public/setup and guardian flows must be covered in addition to shared Field.

### Task 1: Audit and reproduce gaps

- [x] Inventory all 466 field declarations and identify uncovered shared/native controls.
- [x] Add behavior tests for missing defaults, custom hints, dynamic fields and select/default preservation; observe the baseline failures.
- [x] Review all uncovered native label contexts and blank select prompts.

### Task 2: Implement source-level coverage

**Files:** New `web/src/field-placeholder.ts`; `web/src/ui.tsx`; uncovered native field modules and configured/measurement renderers; an audit script under `web/scripts/`.

- [x] Add the pure helper and shared Field defaults.
- [x] Add localized native hints and improve only bare empty-option prompts, preserving all values and defaults.
- [x] Re-run the complete source audit and resolve every eligible uncovered control.

### Task 3: Validate and deliver

**Files:** Focused browser/component tests and `docs/superpowers/verification/2026-10-27-system-field-placeholders.md`.

- [x] Build and verify shared/configured fields, staff/guardian/setup examples, alignment and form/save regressions.
- [x] Complete independent review, formatting/diff checks and served-source verification.
- [x] Record measured coverage, unsupported native types and verification limits.

## Rulings

Use the existing dirty workspace and targeted snapshots to preserve previous authorized changes. Add hints in React source rather than extending the alignment observer to mutate form semantics. A native control that cannot display placeholders is an explicit type exception, not a reason to change its type or add fake values.

Independent review identified an English label containing an Arabic contact name. Reproduced the incorrect instruction language before fixing it. Shared/configured fields use explicit UI language; inference for standalone native labels uses their first letter. Custom hints and measurement units keep priority. Review of the correction found no remaining actionable issue.

Desktop WebKit in this environment exposes native date/time `.type` as text. A minimal browser probe confirmed the difference from Chromium. Runtime coverage checks classify these intentional exceptions by their declared type attribute. Product date/time behavior is unchanged.
