# Managed visit payment methods

The user requested an administration application managing the paid choices offered while registering/booking visits, with optional submethods (e.g. Transfer → InstaPay / Electronic wallet). The user explicitly confirmed that choosing a submethod is optional. Unpaid remains a fixed system choice.

## Product behavior

- Add **طرق الدفع / Payment methods** under **العيادة والحجز / Clinic & booking**.
- Two levels: stable-ID parent methods with stable-ID children; bilingual names, enabled flags, and ordered arrays. Add/edit/reorder/disable/delete definitions through the existing versioned settings and application CRUD controls.
- Initial catalog: Cash; Transfer with InstaPay and Electronic wallet. Unpaid is always present outside the editable catalog.
- Root selection is sufficient even when it has children. Changing a root clears the selected child. Disabled entries are unavailable for new selections; an unchanged recorded selection can be retained during unrelated edits.
- Persist label snapshots with appointment payment choices and registration refunds, so renamed/removed definitions do not rewrite historical display. Legacy choices retain their known labels.
- This is registration metadata. Recording a method continues to create no receipt, charge, allocation, or settlement. Existing registration-based paid/unpaid summaries and refund eligibility recognize any nonempty method except Unpaid.
- Keep existing `paymentMode` (root ID) / `transferType` (optional child ID) protocol fields for compatibility. New response label fields are `paymentLabelAr` and `paymentLabelEn`.

## Implementation choices

Use a versioned `paymentMethods` setting, a `payment-methods` application, and a contextual read endpoint `GET /staff/payment-methods`. Reusing retired payment-channel/transfer-proof settings would mix unrelated financial workflows; introducing a separate ledger is outside the requested registration feature. Stable IDs plus label snapshots support arbitrary methods while retaining existing data contracts.

Catalog types: `PaymentMethods { methods: PaymentMethod[] }`; each parent has `id,nameAr,nameEn,enabled,children`; each child has `id,nameAr,nameEn,enabled`. `later` is reserved and cannot be configured. Parent/child IDs are globally unique, trimmed ASCII identifier strings; names are trimmed, nonempty, at most 100 runes. Limit 100 parents and 500 total entries. Empty catalogs are valid because Unpaid always remains available.

## Constraints

Preserve all unrelated dirty workspace work. No commits, runtime restarts, live clinic-data changes, or installer generation. Schema upgrades are implemented and tested on isolated databases. Follow existing administration UI, scoped read permissions, application closure, CRUD levels, optimistic versioning, and event invalidation patterns.
