# Clinical patient-switch field stability

## Request and root cause

Keep the fields in the doctor clinical tabs visible while selecting another room patient; replace the patient data together once it is ready.

Patient/visit keys correctly reset the editors and separate drafts, but each remount initially replaced its form with `State` loading content. The previous minimum-height guard preserved the outer panel's height without preserving its fields. The regression reproduction held reads for the next patient: the eight measurement fields fell to zero.

## Implementation

- Add a doctor-only resource transition boundary around the clinical workspace. React Suspense retains the committed workspace while a transition prepares the replacement patient and visible tab resources.
- Give each selection/tab intent a fresh, in-memory promise cache. `useResource` consumes a prepared first page synchronously and its effect adopts that same response. Other applications retain their existing resource behavior, including silent background refreshes, pagination, permissions and errors.
- Start the four independent patient/visit/order reads together. Preserve every request-key dimension; a retained retry counter can reuse the same fresh prewarmed response.
- Keep the outgoing patient's selected card and data consistent until commit. Make the patient overview and tab content inert during the transition; room selections and tab navigation remain available.
- Acknowledge the latest cache's commit explicitly, so superseded reads cannot leave the current form inert. Release a cancelled transition's height even when its tab/identity key returns to the previously committed value.
- Preserve existing editor keys, draft storage, locks and edit-first behavior. Gate record/print-artifact reads by their consuming Records tab rather than delaying doctor tabs with unused reads.

The implementation uses cached promises and transitions as described in [React Suspense](https://react.dev/reference/react/Suspense).

## Verification

- Production frontend build passed; only the existing bundle-size advisory remains.
- Red reproduction captured in `.local/clinical-patient-field-stability-20261025/red/`.
- Final cancellation/error recovery checks: 2 passed, Chromium and WebKit; evidence in `.local/clinical-patient-field-stability-20261025/cancellation-verified-2/`.
- The grouped regressions passed: 62 checks in `.local/clinical-patient-field-stability-20261025/final-verified/`, plus the 2 cancellation/error recovery checks above: **64 distinct checks passed** across Chromium and WebKit on the same final production build.
- Added frame-sampling and held-read coverage for all ten tabs in Arabic/English at 390/1440 px, checking retained fields, inert pending forms, correct replacement values and return to the first patient. Added rapid-selection/draft-write coverage.
- Static review checked patient isolation, access, request identity, cancellation, retry and commit acknowledgement; identified issues were addressed.
- Prettier and scoped Git whitespace checks passed. The pending-form screenshots were inspected at phone and desktop widths.

These are local production-bundle checks with synthetic API fixtures. No installer, clinic-host deployment or clinic acceptance was performed.
