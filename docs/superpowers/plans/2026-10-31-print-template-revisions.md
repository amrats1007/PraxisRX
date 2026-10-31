# Print template revision numbering and header actions

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Remove the divider above the editor's Edit button and show a persistent revision number that increases for every saved member of a template family.

**Architecture:** Keep `version` as the existing optimistic concurrency token. Add a separate persisted `revision`, number legacy family members in saved order, and allocate the next family revision inside the save transaction. Display revision in the library and editor, while commands continue sending version.

**Tech stack:** Go, SQLite, React, CSS, Playwright.

**Spec:** The user's two reported issues and screenshot in this chat.

## Constraints and review focus

- Preserve existing template bodies, identities, publication/test state, and printed artifacts.
- Give unrelated templates independent revision sequences, including templates sharing a name.
- Editing an older family member must allocate after the highest saved revision.
- Physical testing and publication must not change the displayed revision.
- Migration must be safe to repeat; scope the divider fix to header actions.

## Steps

- [x] Add failing API and migration regressions for revision sequencing and legacy preservation (both failed on the missing revision before implementation).
- [x] Add the revision column/migration and transactional family allocation in `internal/store` and `internal/documents/service.go`.
- [x] Display revision in `web/src/print-template-settings.tsx`; remove the header action border in its CSS.
- [x] Verify API/store tests, bilingual browser save/reload behavior, header action styling, and the frontend build. Preserve concurrent workspace changes; do not restart a clinic runtime or modify clinic data.

## Verification ledger

- Initial API regression failed with missing `revision` (0 rather than 1); legacy migration regression failed on the missing column. The initial browser regression displayed lock version 3 rather than supplied revision 7.
- Focused independent read-only review found no actionable issue in the revision, migration, concurrency, or header-action changes.
- Isolated Vite production build passed. Whole-project TypeScript currently fails in the concurrently edited finance entry in `web/src/main.tsx` (unsupported `clinic` prop); that code was not changed for this task.
- Ruling: bundle the unchanged browser scenarios into an ignored test artifact before running them. A concurrent shared manifest refactor introduced a native Node JSON-import failure during ordinary Playwright discovery; bundling resolves JSON in the same way as the application build without editing the shared manifest or its owners' work.
- New save/reload/header-action scenarios passed for Arabic and English at 390px and 1440px in Chromium and WebKit (8 distinct cases). Two existing Chromium save/formatting scenarios also passed. The first WebKit desktop run completed all assertions but timed out capturing the entire long editor; the final capture targets the relevant header, and all four WebKit reruns passed.
- Focused TypeScript checking of `print-template-settings.tsx` and its imports passed. `git diff --check` passed for the task's files. Inspected the Arabic desktop capture: Edit has no top divider and the selected revision is 9 after two edits of revision 7.
- Backend regressions passed: `TestTemplateRevisionsFollowSavedFamilyMembers`, `TestTemplateRevisionMigrationPreservesLegacyTemplates`, and `TestPrescriptionTemplateRequestedTestEditsPersistAfterReload`. The final run used a dedicated workspace Go cache/temp directory, `-p 2`, and execution outside the sandbox after sandboxed package-export/vet import failures. All databases were synthetic temporary fixtures; no clinic runtime was restarted and no clinic data was migrated during this task.
- Activation: the persisted revision/API field requires running the updated server. The frontend and backend changes are prepared together; the existing running server was left untouched.
