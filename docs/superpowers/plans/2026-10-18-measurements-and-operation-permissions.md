# Measurements and independent operation permissions

The approved scope covers the whole system, including patients and clinical records. Existing signing, corrections, immutable history, refunds, and other explicit clinical actions retain their safeguards.

## Product behavior

- Manage chief complaint in its own tab inside the measurements application.
- Remove the sidebar count heading and per-row trash buttons. Keep one contextual Delete action.
- Assign immutable measurement and linked-field identifiers on the server. Show the identifier as read-only.
- Support number, text, long text, select, date, and boolean inputs, with multiple typed linked fields.
- Keep height posture attached to height, including legacy stored posture and defaultPosture.
- Render, validate, save, and display linked values throughout intake and registration. Preserve historical observations.

## Permission model

Existing bundled mutation permissions become edit-only. Explicit create/delete permissions cover existing operations, with a one-time migration preserving previously granted capabilities. Full collection saves require every operation detected by stable identity comparison. Command receipts retain the original required permissions so revocation also applies to replay.

No patient or signed-record deletion feature is introduced. Existing cancellation, supersession, and correction workflows remain the available operations.

## Implementation and verification

1. Shared strict measurement definitions, identifier generation, typed values, and backend validation.
2. Settings editor with independent action controls and separate chief complaint management.
3. Typed intake/registration controls, linked serialization, and historical display.
4. Backend and frontend operation permission enforcement, migration, and replay checks.
5. Focused Go tests for schemas, values, immutable identifiers, permission combinations, migration, and replay; frontend build and focused browser checks.

Existing uncommitted changes are preserved. This task does not build installers or change the product version.

## Delivered contracts

Measurement definitions use immutable server-generated keys, optional `type` (legacy default: number), select `options`, and multiple typed `linkedFields`. Observation values retain their JSON scalar type and store linked values in `linkedValues`. Numeric built-ins keep their canonical unit/type. Height retains its existing `posture` value and `defaultPosture` setting. Unchanged historical values and retired linked values survive later definition changes.

`settings.create`, `settings.manage`, and `settings.delete` independently govern added, edited, and removed catalog entries, including nested fields/options. Clinic service/phone rows have persistent internal identities; legacy mirrors of the first contact do not require an unrelated edit grant when the row is removed.

Existing mutation names such as `patients.register`, `clinical.write`, and `results.capture` retain edit/correction authority. Their new create permissions govern initial entity creation. Existing cancellations receive separate delete permissions. Signing, verified binding, vaccinations, refunds, and other explicit domain actions keep their own checks. Descriptive contact data remains part of editing its patient record; actual guardian account/binding operations remain separately authorized.

Historical bundled staff grants expand once through a durable migration, with changed staff sessions invalidated. Later revocation is never undone at login or restart. Each command receipt records the original required operations, and replay checks those requirements against current authority. Signed clinical records remain immutable and no patient or signed-record hard deletion endpoint is introduced.
