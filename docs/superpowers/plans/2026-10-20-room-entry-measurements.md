# Optional measurements before room entry

**Goal:** Let a settings administrator allow room entry before required measurements are recorded.

**Design:** Add `allowRoomEntryWithoutMeasurements` to the existing `vitals` settings, defaulting to false. Expose it in Administration > Measurements. Missing measurements may be deferred; required chief complaint, validation of recorded measurements, visit status/day/version, permissions and command idempotency remain enforced. Keep visit requirement snapshots and preparation-status badges unchanged. Reception receives a separate `canEnterRoom` decision from the server.

**Tech stack:** Go, SQLite transactions, React/TypeScript, Playwright.

## Constraints

- Exact product name PraxisRX, version 1.0.0, Arabic-first restrained clinical UI.
- Preserve unrelated work already in this shared checkout.
- Do not enable the setting in the user's data automatically.
- Preserve existing settings permissions, application closure, validation and audit.

## Implementation

- [x] Add failing operation tests for default/off/on entry, required complaint, invalid recorded measurements, unchanged requirements and current-setting rechecks.
- [x] Add failing settings HTTP tests for round-trip, invalid values and authorization.
- [x] Extend measurements schema and transactional room-entry/readiness checks; run Go tests.
- [x] Add failing browser coverage for setting save/reload/cancel and incomplete-visit action eligibility.
- [x] Add checkbox, local edit/save/cancel state and accessible explanation; use server readiness in reception.
- [x] Update API documentation; build and run relevant existing and new tests with separate output directories.
- [x] Review the scoped diff and record verification results.

## Review focus

- Missing or false setting retains strict entry requirements.
- Required complaint and invalid recorded values cannot be bypassed.
- The policy takes effect for existing visits without changing saved requirements.
- Entry eligibility does not mark missing measurements as completed.
- Settings edits preserve measurement definitions, protected fields and unrelated settings.

## Verification

- Full `internal/operations`, `internal/auth`, and `internal/measurements` test packages passed.
- Focused app tests passed for the new policy-change event projection and existing reception event permissions. An independent reviewer identified the need for this projection, then confirmed the fix has no actionable findings.
- TypeScript/Vite production build, formatting and scoped diff checks passed.
- Chromium: 28 affected measurement-editor and reception-action cases passed.
- Firefox/WebKit: eight new queue-eligibility cases passed. The initial four settings cases had one pass and three timing/load-wait failures. After isolating the fixture WebSocket connection, all four settings cases passed on repetition.
- Arabic/English policy layout inspected at desktop/mobile sizes; saved definitions remain unchanged and the policy survives reload and cancellation correctly.
- Updated the retained development server only after checking its exact process, data path and `development:true, required:false`. Frontend HTTP 200 and the listeners-ready log confirmed startup. Account fingerprint, measurement definitions and patient/visit/record counts matched before/after. The setting remains false.
- These are source, browser and local-development checks; installers were not rebuilt.
