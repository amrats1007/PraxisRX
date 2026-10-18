# Configurable medical history implementation plan

**Goal:** Let clinic settings control the complete Medical history tab, including allergy/chronic sections and typed history fields.

**Architecture:** Extend the existing clinical master settings and field builder with `medicalHistoryFields`. Missing configuration uses the existing two structured sections and four narrative fields; an explicit empty list disables new entry fields. Keep canonical allergy/chronic data for the upper safety summaries. Store canonical field definitions with each history revision and retain retired answers and original records.

**Constraints:** Implement inline, preserve the dirty checkout and retained data, keep PraxisRX/version 1.0.0 and existing permissions/version/idempotency/signature rules. The user confirmed all of the tab is configurable. No medical sample answers, real patient edits, installer or publication.

- [x] Add failing config/profile tests for full settings, types, duplicate sections, required/invalid answers, forged definitions, disabled fields, legacy preservation and immutable signed revisions.
- [x] Extend `internal/config/masters.go` and add history definitions/defaults. Extend `internal/clinic` normalization/validation using existing typed answers; expose canonical current fields in the staff master read.
- [x] Extend the existing settings builder for `medical-history`, retaining other master catalogs. Add the administration application and settings route.
- [x] Render ordered configured sections/fields in `clinical-history.tsx`, retain drafts and hidden values, support saved definition summaries and safe revisions after configuration changes.
- [x] Verify focused/full Go packages, settings and doctor save/read/reload/conflict browser cases, permission boundaries and responsive captures.
- [x] Update API/QA docs and perform a guarded development refresh with backup, table hashes and served-asset comparison.

Review focus: disabling a section cannot erase allergy/chronic summaries; setting changes cannot relabel old signed answers; stale settings or clinical versions must not overwrite data; zero/false/multiple choices must retain their types; no unauthorized reader may fetch settings or hidden clinical data.
