# Medication catalog and prescription ordering

Date: 2026-10-26

## Intent and agreed scope

Improve Administration → Medication catalog and let administrators set the order of medicines and each medicine's doses. The user selected one shared order managed in Administration and shown to all physicians in the prescription picker.

## Approach

Use the existing ordered `clinicalMasterData.medications` array and nested `doses` arrays. Add accessible Move up / Move down buttons alongside their entries. This follows the existing examination settings pattern and works with mouse, touch and keyboard. Dragging would require an additional interaction and accessibility implementation; alphabetical sorting would override the requested manual order. No schema migration or extra ordering field is needed.

## Proposed interface

- A searchable medicine list with Arabic/English matching, visible activation state, dose counts and absolute position in the shared order.
- Move up / Move down controls for medicines, plus the same controls on dose cards. While search is active, disable medicine movement and explain that clearing search restores ordering controls, avoiding movement across hidden results.
- Clear selected medicine details, bilingual name fields, activation controls and readable dose cards. Preserve the existing label-only dose format and any historical structured dose fields.
- A compact summary of total/enabled medicines and doses, and clear empty/search states.
- One explicit Save persists the complete draft, including ordering; Cancel restores the saved catalog. Existing edit mode, permissions, online state, data locks and optimistic version handling still apply.
- The prescription picker continues to display enabled medicines and enabled doses in the saved array order. Existing prescription records keep their original snapshots and item order.

## Constraints and verification

Keep unrelated working-tree changes intact. Verify administration movement, selection, save/cancel, bilingual search, permissions/closed state, narrow-screen layout, and the order delivered to the physician after saving/reloading. Run the frontend build, focused browser tests, and targeted backend tests for catalog persistence, read order and version conflicts.

## Implementation choices

Reuse React, existing icons, CSS variables and settings endpoints. Use local styles scoped to medication settings. No new package, database migration or installer build is planned.
