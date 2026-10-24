# All waiting visits and bookings on doctor home

Date: 2026-10-24.

## Change

Doctor home now renders every row in its waiting and scheduled booking lists. It retrieves all server pages in queue order instead of requesting and rendering four entries. Both the reception-day source and the dashboard fallback used by doctors without queue permissions are covered. The existing reception home remains a four-row preview.

`useResource` gained an opt-in `all` mode that follows `X-Has-More` using the server's `X-Page-Limit`, merges rows without duplicate IDs, and publishes the completed result through the existing loading, refresh, error and access-revision behavior. Existing append/page callers retain their modes.

## Verification

- Updated the existing Arabic/English doctor-home test to use six waiting visits and nine bookings, served two rows per page. Arabic covers the reception-day source; English covers dashboard fallback without queue permissions. All names, orders, counts and the last booking page are asserted.
- Before implementation, the updated test failed with two visible waiting rows instead of six. After implementation, the multi-page cases passed in Chromium and WebKit, including phone layout.
- TypeScript/Vite production build passed. Existing bundle-size advisory remains.
- Focused doctor/reception home and data-loading run: 48 passed; six stale baseline assertions failed (shared application-card geometry and removed patient/appointment links). Updated those assertions to the current shared card layout and the existing authorized home booking reads; all six compatibility reruns passed. Production code did not change for these assertion repairs. Logs: `.local/doctor-home-all-tests.txt`, `.local/doctor-home-all-compat.txt`.
- `git diff --check` passed.
- Current local Vite endpoints for doctor home and booking preview returned HTTP 200 and contain the new complete-list request/mode. The initial sandbox-only HTTP check was network-blocked; the read-only host check succeeded.

Screenshots with synthetic data: `.local/verification/doctor-home-all-visits/desktop.png` and `phone.png`. Existing unrelated UI/workday changes were preserved. No clinic data, stored settings, version, installers or Git publication were changed.
