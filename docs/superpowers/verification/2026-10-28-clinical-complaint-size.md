# Clinical chief complaint size

Matched the clinical chief complaint's default minimum height to reception's 112px complaint fields. Removed the previous 218px desktop and 130px smaller-screen minima. Existing width, text, edit/save behavior and vertical resizing are retained.

- Production frontend and embedded-server builds passed. Existing bundle-size and sandbox module stat-cache warnings remain non-fatal; both builds exited 0.
- Formatting and scoped whitespace checks passed.
- Ten distinct focused Chromium/WebKit cases passed across the main and focused runs: layouts at 390px, 768px and 1440px, plus Arabic/English complaint and measurement draft/save/reload behavior. Desktop and phone screenshots were inspected.
- Two initial WebKit layout cases clicked another tab before patient selection had committed. The existing layout case now waits for the selected room card and ready panel; all three WebKit layouts passed in the focused run.
- One WebKit Arabic save/reload case subsequently reached its 45-second total timeout with the post-reload session read pending. It passed alone in 20.4 seconds with a 90-second test limit and no product-source change.

Evidence: `web/test-results/clinical-complaint-size-20261028/`, `web/test-results/clinical-complaint-size-webkit-final-20261028/`, and `web/test-results/clinical-complaint-size-webkit-reload-20261028/`.

Activated `.local/clinical-complaint-size-20261028/clinic-server.exe` using consistent snapshots and an isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Verified PID 13444 and frontend/health HTTP 200. Served `/assets/index-DWs-B0ja.css` exactly matches the tested build and contains the 112px complaint minimum. Binary SHA-256: `4D47283D830F44A400AFD2CF85D6D737ABB525BEB24B02ABBC8AAAD378D835FB`.

Runtime evidence is under `.local/clinical-complaint-size-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
