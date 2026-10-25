# Patient merge refresh verification — 2026-10-25

The user approved `2026-10-24-patient-merge-refresh-design.md` and requested implementation. Product version remains PraxisRX `1.0.0`.

## Result and data diagnosis

Read-only inspection confirmed public file **2** still exists as an alias of reference file **1**. Its four registry-history entries and two appointments remain. Exactly one real merge was recorded before this correction and exactly one remains afterward. No real merge was repeated, reversed or deleted.

The source's disappearance from the independent-patient list is expected after a merge. The misleading error came from continuing to request an active-source merge preview after confirmation; that endpoint correctly rejects an already merged source. Completion now stops those preview/duplicate reads, disables another review of the completed pair and retains the successful outcome across navigation. Uncertain outcomes still retry the original attempt and verify the actual canonical reference.

## Requested changes delivered

- Selected-file strips use the approved `Folder` icon. Context selection preserves its public number, and reviewed/confirmed references retain both original file numbers.
- Possible duplicate cards reuse `PatientSearchResult`, including file/national-ID/age/birth-date/gender/phone/address badges and available contact details.
- The merge-reason title appears once with its required indicator and accessible input label.
- Guardian decision cards have clearer surfaces, labels and spacing; the empty state is centered horizontally and vertically in both tested engines.
- The exact heading is `الزيارات المرتبطة بالملفين`. Its cards show bookings and registered open/closed visits, original file references, side, visit type, priority, operational status, lifecycle, attendance/booking details and positions where available.
- `GET /staff/patients/{id}/merge-visits?targetId=...` supplies paginated scheduling metadata for both identity families, including prior aliases. Attended bookings appear once as their visit. Day-mode bookings use the saved booking date and position for ordering. Public file numbers are decimal strings. Both claimed and stored patient-read/merge rights are required; clinical, financial and private guardian fields are excluded.

## Verification

- Red tests reproduced the post-confirmation re-review bug, absent candidate-card details, missing public number when entering from patient context and incorrect day-mode booking order. Each was repaired and verified.
- `go test ./... -count=1 -timeout=300s` passed across the complete project, using a fresh ordinary-user Windows temporary directory and `GOFLAGS=-p=1`. After the ordering correction, `go test ./internal/operations -run TestMerge -count=1 -timeout=120s` passed again. Coverage includes coherent reads, alias membership, closed visits, deduplication, pagination, permissions, receipt replay, rollback, concurrency and unchanged original clinical/financial records.
- Final frontend build passed. The immutable browser build is `.local/patient-merge-refresh-20261024/web-final`, copied from the same `web/dist` embedded before the final server build. Existing Vite chunk-size advisory remains.
- The complete final merge browser suite passed: **48/48** on Chromium and WebKit. It includes Arabic/English, 320/390/768/1487 px, light/dark, keyboard search, centered empty state, appended history pages, lost response/read recovery, stale-review conflicts, completed-pair navigation and no repeated commit.
- Independent review found three issues during development: a Windows-default encoding conversion damaged Arabic comparison literals; day-mode bookings had an empty instant sort key; and workflow-context initialization dropped the public number. UTF-8 literals were restored, booking date/position sorting was covered by a failing/passing test, and selection/outcome references were corrected. The reviewer rechecked the fixes and reported no remaining actionable findings. The public-number response type and endpoint description were corrected as well.
- The initial browser build passed 45 cases and failed three: the two context-navigation cases still clicked the old clinic-brand home action, and Chromium exposed the empty fieldset's vertical-centering behavior. Navigation now uses the workspace action; the public-number assertion then exposed and verified its actual initialization defect. The empty content owns its centered minimum-height area. All three cases passed in the final 48-case run. A temporary TypeScript narrowing error during those edits was fixed before the final successful build.
- Prettier, Go formatting, JSON contract parsing and diff checks passed. Desktop Arabic and mobile dark screenshots were visually inspected; Arabic comparison copy is also asserted by the final test.

## Compiled executable and local activation

The actual built executable was started on a separate loopback port with an isolated synthetic database. Nine HTTP steps verified login, numbered preview, two history pages, a 2→1 merge, identical receipt replay, canonical outcome, the expected 404 from a post-merge active preview and lookup by original file number 2. Original visits, appointments, records, public numbers, booking positions and lifecycle rows remained exactly unchanged; only one merge/event was recorded. The isolated process was stopped afterward.

The same executable was activated on the recorded local development service after a consistent SQLite snapshot and exact process/path/command-line checks. Post-restart comparison retained **81 protected tables**, **2 accounts**, **4 patient rows**, **1 visit**, settings and the runtime key. Integrity is `ok`; foreign-key errors are zero. File 2 still points to file 1, its four history rows and two appointments remain, and the real merge count remains one.

Local evidence is in `.local/patient-merge-refresh-20261024/`: immutable assets, browser screenshots/traces, synthetic binary/API results, runtime logs, snapshot and retention comparison. This covers source, local browsers and the recorded development runtime; no installer or clinic-host rollout was performed.
