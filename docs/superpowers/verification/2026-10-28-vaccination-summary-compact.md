# Compact vaccination registration summary

Reduced the summary card's padding, heading/icon size and section spacing. Dose/stage is now its own labeled fact alongside target age. Dose amount and unit share one value, such as `5 mg`; missing amounts show one dash. Existing notes, wrapping and registration behavior are retained.

- Frontend and embedded-server builds passed; the existing frontend bundle-size warning remains.
- Formatting and scoped whitespace checks passed.
- All eight focused Chromium/WebKit cases passed on the first run, covering Arabic/English registration, combined amount/unit display and 390px/1440px layouts. Phone and desktop screenshots were inspected in `web/test-results/vaccination-summary-compact-20261028/`.

Activated `.local/vaccination-summary-compact-20261028/clinic-server.exe` after consistent snapshots and isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Verified PID 10496, frontend/health HTTP 200, and served `/assets/index-DUSQ3vE5.js` plus `/assets/index-y6MTDDUj.css` exactly matching the tested build. Binary SHA-256: `089561B690BC17014C9771C87E94529EB4B8E3710C911361AE88E989897BE257`.

Runtime evidence is under `.local/vaccination-summary-compact-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
