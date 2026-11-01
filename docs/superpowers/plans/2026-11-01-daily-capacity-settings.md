# Daily booking capacity implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement the following tasks in the shared workspace. Preserve concurrent changes; no commit or deployment is requested.

**Goal:** Make daily capacity easier to inspect and change one weekday at a time.

**Architecture:** A dedicated daily-capacity screen uses a retained, versioned schedule snapshot. A pure model patches only the selected day's limits. Existing generic schedule fields remain available for the combined legacy editor.

**Tech Stack:** React, TypeScript, existing administration components, Playwright, Go validation.

## Design and constraints

The user delegated the preceding administration redesign with “نفذ الأنسب”; apply that direction to this analogous request. Show all weekdays with working/closed status, normal/urgent summaries and saved per-type limit count. Select the first working day; closed days can be inspected but not edited. Provide independent Edit/Save/Cancel, bilingual type search and active/all/disabled filtering. Show what blank, zero and positive counts mean beside the fields. Prevent day switching during editing and retain drafts after failures/offline/background refresh. Explicitly discard a draft before loading a conflicting version.

Blank/null means unlimited; zero stops patient-portal booking for the category. Staff registration remains available (verified in `internal/operations/scheduling.go`, `TestStaffDailyLimitsNeedNoOverrideAndReplayOnce`); the old capacity editor's override wording was stale and must be corrected. Aggregate and per-type limits both apply. Preserve other weekdays, closed-day limits, disabled-type limits, row metadata, hours, prices and portal limits. Existing application permissions and setting locks continue to apply. Do not change booking policy or real clinic data.

## Review focus

- Zero versus unlimited, including disabled and hidden type rows.
- Editing one day must not reconstruct or erase siblings or nested metadata.
- Background read errors and 409 conflicts must retain drafts and offer recovery.
- Read-only permissions, closed settings and offline state must block writes.
- Arabic mobile layout must fit long type names and full weekday summaries.

## Tasks

- [x] Add failing pure tests for single-day updates, metadata preservation, unlimited/zero and invalid limits. Implement the isolated model and rerun.
- [x] Add failing browser coverage for weekday navigation, independent save/cancel, search, preservation, failures, locks and conflicts. Implement screen/CSS and stable settings route.
- [x] Build isolated production assets; verify Arabic mobile and English desktop, existing capacity/visit-type preservation flows and targeted Go validation. Request independent read-only code review, resolve findings and record results.

## Verification and review

- Single-day model: RED verified before implementation; 8 model tests passed after implementation/refactoring.
- New weekday-navigation browser test: RED against the prior application build, then passed with the dedicated editor.
- Production build passed to `.local/daily-capacity-settings/dist`.
- Chromium/WebKit daily-capacity and linked visit-type workflows: 32/32 passed. Daily/portal capacity preservation checks: 4/4 passed.
- Final build after Arabic count-direction correction passed; 6/6 bilingual layout/save and search-Enter checks passed on Chromium/WebKit against that artifact.
- Existing combined settings/capacity editor: 10 Chromium checks passed, including closed-day toggling and independent fees/portal caps. The first browser launch used the sandbox's empty browser-cache path; rerun with the installed browser path passed.
- Targeted `internal/auth`, `internal/config`, `internal/operations` tests passed for schedule validation, shared-setting permission preservation and daily/staff booking limits.
- Independent read-only review found search Enter implicitly submitting Save. Regression reproduced a real form-submit event; Enter is now prevented in the filter search while respecting IME composition. Follow-up review confirmed the fix and found no remaining issue.
- Arabic mobile and English desktop screenshots were inspected. The Arabic filtered/total type count was isolated left-to-right to preserve its reading order.
- Formatting and scoped diff checks passed. Real clinic data and runtime were preserved. No deployment, commit or push was performed.
