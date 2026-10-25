# Fixed measurement cards — 2026-10-25

## Delivered

- The fixed catalog is rendered only in Measurements, inside the active tab panel. Complaint does not render it. The existing panel ID/labels are retained on the settings form.
- Four protected measurements keep their established order and appear as medium cards with a preferred 240 px square shape. They wrap responsively and show localized names, unit and requirement with restrained theme colors.
- A read-only View details dialog retains all previously displayed metadata: Arabic/English names, field type/key/unit/requirement/default, configured options, height posture and linked-field definitions. Details and close controls cannot submit the settings form. Escape and return focus use the existing shared Modal.
- Protected definitions, custom measurement editors, save payloads and both room-entry policies retain their existing behavior. No backend, actual settings, data, permissions or product version were changed.

## Verification

- A failing browser check reproduced that the fixed catalog was visible while Complaint was active before implementation.
- Production build passed (TypeScript/Vite), as did Prettier and scoped diff checks. Existing Vite chunk-size advisory remains.
- **56/56 Playwright cases passed on Chromium and WebKit.** This includes Arabic/English, light/dark, 320/390/1440 px card geometry (width 200–270 px and width/height difference below 2 px), tab exclusivity, full read-only height details, keyboard return focus, no writes while viewing, initialization/save/reload, custom-field editing, independent create/edit/delete grants, both room-entry policies and stable measurement order across administration/reception/doctor/history/registration.
- Existing assertions were updated for the intentional catalog placement and read-only details buttons. No definition or save checks were removed.
- Independent read-only static review found no actionable issue in tab/form semantics, metadata preservation, protected data, save behavior or keyboard handling.
- Arabic desktop light and mobile dark screenshots were visually inspected. Evidence is under `.local/fixed-measurement-cards-20261025/geometry/` and `final-ui/`.

Verification covers the local frontend build and isolated browser fixtures. No real settings save, server restart, installer build or clinic-host deployment was performed.
