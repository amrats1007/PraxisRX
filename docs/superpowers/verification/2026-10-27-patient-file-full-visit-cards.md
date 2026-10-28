# Full visit data inside patient-file visit cards

Registered visit cards in the patient file now use the same detail table as the Patients application's previous visits. This includes type, lifecycle status, priority, source, payment, booking creation time when applicable, arrival/registration time, waiting and examination duration, every room entry/exit, complaint, visit notes, doctor note, and authorized measurements with their linked details.

`patient-visit-details.tsx` now owns the shared presentation and measurement-settings/active-duration hook. `PatientDirectoryVisits` retains its original query and pagination; `PatientFileTimeline` retains its sorting, filters, booking deduplication, load-more controls, linked booking summary, and visit-details action. Unregistered bookings retain their separate presentation. Registered complaint and notes are rendered once in the full table.

Both surfaces share table styles. Cell selectors include the timeline card ancestor so generic patient-file section padding cannot override the compact detail rows. The ancestor scope also styles the temporary cells measured by `VisitDetailBody`. Wrapped or multiline values span the row; short values remain paired, including the duration pair.

## Verification

- Confirmed the new card test failed against the previous production build because no full detail table existed.
- `npm run build` passed after implementation; Prettier and scoped diff whitespace checks passed.
- Final frozen build: `.local/patient-file-full-visit-cards-20261027/dist-confirmed/`. The frozen directory is the authority for tested assets; other work in the shared workspace also updates `web/dist`.
- Final browser run: **36 passed** across Chromium and WebKit. Covers Arabic/English, mobile/desktop, booked and direct registration, booking creation timestamps, room re-entry totals, automatic closure exit fallback, zero measurements, omitted missing fields, denied measurement access, scheduling-only access, filters, detail navigation, readonly behavior, tab compatibility, and viewport overflow. Existing tab cases also include 320px and dark mode.
- Reviewed Arabic 1440px and 390px card screenshots; the full-width table, paired times, labels, values, and responsive wrapping are legible.
- Active Vite source endpoints returned HTTP 200 and serve the shared card component.

Evidence: `confirmed-tests.log`, `build-final.log`, and exact pre-change source copies under `.local/patient-file-full-visit-cards-20261027/`; final screenshots under `web/test-results/patient-file-full-visit-cards-confirmed/`.

No backend/data changes, process restart, installer build, or product-version change were required. Browser tests use synthetic API fixtures; this is not a clinic-device deployment claim.
