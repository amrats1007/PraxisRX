# Vaccination schedule dose columns

The clinical vaccination table now shows dose amount with its unit in one column and dose notes in a separate column. Vaccine name and dose/stage remain independent. Empty values show an em dash. Mobile cards keep notes across the full width, including saved line breaks. Printed schedules use the same eight-column structure, with target dates kept on one line.

- Extended the existing bilingual schedule and print cases. The initial implementation check failed on the expected eight cells versus the previous six.
- Frontend and embedded-server builds passed. The existing frontend bundle-size warning remains.
- Twelve focused Chromium/WebKit cases passed: Arabic/English schedule registration and printing, plus 390px/1440px layouts. Following the final print date styling, all four Arabic/English print cases passed again, including the single-line date assertion.
- Formatting and scoped whitespace checks passed. Inspected desktop and mobile schedule screenshots and the final Arabic print screenshot.
- Browser evidence: `web/test-results/vaccination-table-columns-20261028/` and `web/test-results/vaccination-table-columns-final-20261028/`.

Activated `.local/vaccination-table-columns-20261028/clinic-server.exe` after consistent snapshots and an isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Verified PID 14304, health/frontend HTTP 200 and served assets matching the tested build: `/assets/index-BgOtmnR4.js` and `/assets/index-KjF_0qYq.css`. Binary SHA-256: `5D749B13C97A69326565C982733C0B4749662ED5261087BA2A686F03700C88F5`.

Runtime evidence is under `.local/vaccination-table-columns-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
