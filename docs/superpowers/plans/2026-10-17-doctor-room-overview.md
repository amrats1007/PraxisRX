# Doctor room overview implementation plan

> Execute inline with superpowers:executing-plans. Use a reviewer for the completed change.

**Goal:** Implement the approved compact, muted two-panel clinical overview in the existing application.

**Visual spec:** `C:/Users/amrat/.codex/generated_images/01a1456b-4a93-7053-bc01-7f36230423dc/exec-9d641774-5c13-425d-a6e6-9bb5efb95203.png`.

**Architecture:** Preserve clinical documentation and existing permissions. A room list selects a patient/visit; a compact overview exposes signed allergy history, complaint/vitals, ordered tests and recorded vaccination recommendations. Results and full histories open in existing modal infrastructure. Add bounded filters to existing read APIs rather than changing storage or room occupancy rules.

**Constraints:** Exact PraxisRX branding, version 1.0.0, no new sidebar, no restored patient/visit dropdown or change-child button. White/neutral badges with teal selection and red attention states. Keep the approved desktop footprint; adapt gracefully on smaller screens. Preserve optimistic versions, patient/visit-specific drafts and authorization. Never invent result authors, allergies or age-based vaccination schedules.

## Review focus

- A new room arrival must not replace a patient selected for documentation.
- Previous-order results retain their original order/patient/visit and version.
- Unknown allergy information is distinct from an explicit negative signed assessment.
- Older vaccination records remain reachable independently of ordinary note pagination; unsigned/superseded records are distinguished.
- Long names, many measurements, missing information, network errors, read-only/write-only permissions and mobile RTL remain usable.

## Tasks

- [x] Test and add room-status filtering and vaccination kind/status filters to existing APIs, retaining permission gates and pagination.
- [x] Implement room selection, compact badges, allergy/vitals, vaccination summary/history and result view/edit dialogs; keep documentation workflows intact.
- [x] Test patient switching, retained drafts, historical-result writes/conflicts, permission boundaries, dates and empty/error/responsive states with synthetic fixtures.
- [x] Build, run focused Go/Playwright checks, compare desktop/mobile captures with the approved image, fix visible differences, document QA and leave a local preview open.

Validation: production build passed; full `go test ./internal/operations ./internal/clinic` passed. The final visual revision passed 78 Chromium/WebKit cases across clinical overview and doctor workspace, plus two focused staff-workflow cases. After the final order-refresh error correction, 10 affected Chromium/WebKit cases passed, including a successful list refresh alongside a failed detail refresh. Review findings (attachment-only results, stale versions, actual vaccine product identity) were corrected and covered. Current visual evidence and comparison history are in root `design-qa.md` and `.local/doctor-room-review-20261017/`. Synthetic local preview: `http://127.0.0.1:5198/staff/clinical`, left open at the overview.

No installer build, version change, commit or publication is part of this task.
