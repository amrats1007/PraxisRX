# Independent guardian documents verification

Date: 2026-10-31

## Behavior

- Removed the Arabic/English prerequisite statement and disabled-state rule from the role editor. Removed the matching backend role validation rule.
- `guardian-documents=1` now saves and persists with `guardian-records=0`. Records, tests and other clinical-screen access remain separately controlled.
- Added an independently authorized guardian documents navigation item, home shortcut and page for issued-PDF downloads and timeline exports. The page fetches bound patient identity and document resources only. It does not mount medical-record/profile/test screens.
- Reused the existing clinical export form through `clinical-timeline-export.tsx`, preserving the existing clinical workflow and file formats.
- Document services still enforce verified active patient bindings, saved-record availability, restricted-record visibility, document permission revocation and vault integrity. No document or patient data was deleted.

## Evidence

- Observed failing backend role-save and real application workflow checks (`invalid_application_level` for documents alone), followed by passing fixes: auth 0.469s; app 1.477s.
- Observed three failing browser checks before implementation: missing documents navigation and disabled document permission controls in both languages.
- The application integration test exercises real role save, issued-document listing/download and DOCX export with documents alone. It verifies medical records/tests return 403, restricted records are excluded from exports, revoked bindings deny documents, and document permission revocation immediately denies all document endpoints.
- Chromium run: 39 of 40 cases passed, including bilingual independent role selection/save/reload, role lifecycle, guardian feature containment and intrinsic messaging. The documents download/export case completed its body but timed out during browser-context teardown; its trace shows a roughly one-hour gap at that teardown. The focused rerun explicitly awaited both saved downloads and passed (8.9s). No product change was needed for the teardown failure.
- Production frontend build passed: 1,926 modules; `/assets/index-DAhjKTHi.js`, `/assets/index-8O83-ekR.css`. Backend executable build passed.
- Independent read-only review found no important issues. `git diff --check` passed.

## Final package and runtime results

- Full affected Go packages passed: core 68.924s, auth 105.676s, app 121.651s, documents 72.299s. Log: `.local/independent-guardian-documents-20261031/go-final.log`. Unrelated packages and additional browser engines were not rerun for this change.
- Activated `.local/independent-guardian-documents-20261031/clinic-server.exe`, PID 35172, preserving the existing `--dev`, loopback listener and `.local/dev/accounts-20261015/clinic` data with sibling backups. Previous executable and PID are retained in runtime metadata for rollback.
- Runtime readiness passed: role endpoint requires authentication (401); embedded frontend and Vite return 200; embedded bundle exactly matches `/assets/index-DAhjKTHi.js`.

No commit, push, installer execution, production installation, portal enablement change or live role/data mutation was performed.
