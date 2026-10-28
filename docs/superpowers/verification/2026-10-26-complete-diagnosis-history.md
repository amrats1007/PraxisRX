# Complete diagnosis identity in visit history — 2026-10-26

Previous-visit diagnosis strips now display a localized diagnosis type and the saved diagnosis name, code and available category. Diagnosis text wraps fully instead of using the general two-line preview limit. The details dialog uses the same identity formatter.

New diagnoses save a canonical `diagnosisCategory` snapshot from the configured catalogue. Same-diagnosis revisions preserve that snapshot, including an explicitly empty category. Legacy records without a category snapshot may use current catalogue metadata, while their saved name and code remain intact. Missing legacy metadata is not written by a read or inferred when unavailable.

The catalogue's explicit `includeInactiveDiagnoses=true` projection supports historical metadata for disabled diagnoses. Ordinary responses remain filtered, other catalogue types remain filtered, and editors continue to exclude inactive diagnoses from new choices. A saved diagnosis remains available for correction. Optional legacy catalogue reads in shared record details are restricted to staff with clinical read permission.

Verification:

- Watched the model regression fail with only the diagnosis name, before type/code/category formatting was added.
- Watched the canonical snapshot test fail because the supplied forged category was retained; it passes with the catalogue category and preservation across subsequent catalogue changes.
- Watched the inactive-metadata API test fail with one diagnosis instead of two before adding the explicit history projection.
- All 22 history-model tests passed, including saved/legacy/empty category behavior.
- The full `internal/clinic` package passed (72.187s), including canonical, forged, legacy and explicit-empty snapshot cases.
- Three focused `internal/app` tests passed: inactive diagnosis metadata, existing vaccination projections and medication order projections.
- Final frontend build and scoped Go vet/server build passed. A module-cache access warning during sandboxed Go work was resolved by completing vet/build outside that sandbox.
- Six focused browser scenarios passed in Arabic and English across Chromium, Firefox and WebKit. They cover immutable saved identity, legacy category lookup for an inactive diagnosis, matching details, full narrow-screen text and absence of writes. The initial Arabic geometry assertion compared text scroll height with its line box; the final assertion checks full text Range bounds against its card, with diagnosis line clamping explicitly disabled.
- Eight Chromium regressions passed: diagnosis save/clear, retained visit drafts and catalogue choices, read-only views, prior diagnosis details and all clinical tabs at 390px/1440px. After the staff permission guard was added, both complete-diagnosis scenarios and the read-only scenario passed again on the final build.
- Inspected the Arabic narrow-screen history screenshot. Independent scoped review reported no remaining actionable findings after the inactive-metadata fix. Scoped diff whitespace checks passed apart from line-ending warnings.

Evidence is under `.local/verification/diagnosis-complete-history/`.

The new development executable was tested against a consistent isolated database clone before replacing the verified loopback development process. Live activation completed with runtime key retained, 82 protected tables verified, no migration, no session invalidation, no protected data changes, successful integrity/foreign-key checks, and the existing accounts, patients, visits and settings retained. Active runtime metadata points to this task's `clinic-server.exe` (PID 31240 at activation). No live clinical record was created or amended for verification.

No installer rebuild, version change, commit or push was performed.

Follow-up: added the optional Detailed description field to diagnosis history strips, preserving internal line breaks. Blank descriptions add no label; legacy description-only records show the description once rather than using it as the diagnosis name too. Watched the extended model case fail before the change, then all 22 model tests, both focused Arabic/English Chromium browser cases (390px/1440px) and the frontend build passed. Evidence is under `.local/verification/diagnosis-history-description/`. This follow-up changes the frontend only; it did not restart or rebuild the backend executable activated above.

Direction follow-up: diagnosis details now render the name, code and category as separate direction-isolated parts in display-language order. Codes keep LTR direction, name/category use their own text direction, and each separator stays with its following value when wrapping. Saved data and the plain history formatter remain unchanged. A browser geometry check with a numeric `50581` code failed before the change because its separator appeared on the wrong side, then passed in all six Arabic/English Chromium/Firefox/WebKit cases. All 22 model tests and the frontend build passed. Inspected the Arabic narrow-screen dialog. Evidence is under `.local/verification/diagnosis-direction/`. This is a frontend-only follow-up, without backend restart or installer rebuild.
