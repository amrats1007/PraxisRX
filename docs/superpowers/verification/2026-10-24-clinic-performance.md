# Clinic performance verification — 2026-10-24

This report covers the current working tree based on `905b192551888c759ff5cc153bd968d1524c7151`, including pre-existing uncommitted application changes. Product version remains **1.0.0**. All performance fixtures are synthetic and temporary. No clinic database was opened, and no installer, running clinic service, or deployed package was changed.

## Acceptance envelope

Until the owner supplies actual clinic hardware and traffic, the provisional target is **10 concurrent staff accounts, 200 active visits, 20,000 patients, and up to 500,000 historical visits**. The historical fixture also includes appointments, clinical records, room history, charges, payments, allocations, command scopes, events and per-account notification decisions. At the largest size it contains nearly five million notification decisions, with 90% already read. Closed visits deliberately retain mixed operational statuses, and booking history includes both modern and legacy date representations.

The HTTP harness uses the real Go handlers, authentication/session/CSRF middleware, command/version/idempotency handling and SQLite WAL database with synchronous FULL. Ten clients continuously interleave patient search, reception (50 rows), daily dashboard (the actual default 200-row limit), patient visit history, clinical history, notifications and observation saves, without artificial think time. It also performs an encrypted snapshot concurrently with requests. HTTP failures, incorrect result counts, lost visit versions, foreign-key failures and SQLite integrity failures fail the run. The provisional warm-request budget is **p95 below 1 second for every measured operation**, including the backup phase. First requests and the lifetime financial dashboard are recorded separately.

Browser measurements use the actual production frontend and synthetic routed API responses. The reception and booking views now request 50 rows per page through existing pagination. The fixture contains 200 active patients and checks navigation to all four pages plus ten live refreshes. Refresh latency ends when the changed patient name appears; unchanged badges do not exercise every possible badge-content remeasurement. The final initial-load measurement waits for fonts and four animation frames, and the DOM-growth baseline is taken after paging warmup. Measurements cover rendering independently of backend and LAN timings. Chromium's 4x CPU throttle is a stress scenario, not a claim to simulate a particular processor. DOM trace snapshots are disabled because their own traversal of thousands of nodes substantially distorts these timings.

## Changes and their evidence

- Operational queries start from open/pending visit IDs and indexed booking-day candidates. Closed historical statuses no longer cause daily queue scans. Pending-visit reconciliation now drives its join from the small pending set; a CPU profile identified the previous historical scan as the largest backend cost.
- Daily frontend dashboards request `view=workday`. Lifetime financial totals remain available on the default API and use grouped ledger calculations instead of correlated per-record sums. Explicit fixtures preserve merge, adjustment, refund and allocation-reversal semantics.
- Notification delivery/cursor writes and read-all writes use bounded atomic batches. A derived unread index avoids traversing already-read history. Cached event identity and original command scopes are refreshed from source tables; recipient access is always evaluated against current grants. Special actions and legacy/guardian paths retain ordinary projection. Tests cover revocation/restoration, pagination, source changes, migration/reopen and failed-write rollback.
- The SQLite connection pool retains its configured eight connections instead of continually discarding/reopening six of them under load.
- Backup snapshot copying no longer holds the application command mutex. SQLite's consistent `VACUUM INTO` snapshot runs alongside WAL writers; final publication and existing recovery controls remain. A regression holds an uncommitted writer while verifying the snapshot contains only committed data. See [SQLite VACUUM INTO](https://sqlite.org/lang_vacuum.html) and [WAL concurrency](https://sqlite.org/wal.html).
- Reception badge geometry is measured in shared read/write phases and deferred for offscreen rows. Observers survive ordinary refreshes and actual DOM content changes invalidate badge measurements. Header intrinsic-width probes are batched and cached until their content/fonts/layout change; ordinary divider resizing reuses them. The Cairo date formatter is reused rather than constructed once per row. Fifty-row pages bound rendering work; the measured 200-row/4x stress scenario failed (21.084s initial load, 5.594–8.895s refreshes) and motivated this explicit page-size change.

## Reproduce on the intended clinic host

Use a spare/test host or an isolated checkout; the opt-in harness creates its own temporary synthetic database. Do not point it at live clinic storage. Run tests sequentially after building the frontend: Go embeds `web/dist`, so rebuilding it during `go test` invalidates that run.

```powershell
Set-Location C:\MiskTech\PraxisRX-Pediatrics\web
npm run build
Set-Location ..

$perfTemp = Join-Path $env:LOCALAPPDATA 'Temp\praxisrx-performance'
New-Item -ItemType Directory -Force -Path $perfTemp | Out-Null
$env:GOTMPDIR = $perfTemp
$env:TEMP = $perfTemp
$env:TMP = $perfTemp
$env:PRAXISRX_PERF_VISITS = '500000'
$env:PRAXISRX_PERF_CLIENTS = '10'
$env:PRAXISRX_PERF_ROUNDS = '10'
$env:PRAXISRX_PERF_SOAK_SECONDS = '300'
go test -p=1 ./internal/app -run '^TestClinicPerformance$' -count=1 -v -timeout=30m
```

The same harness accepts 20,000–1,000,000 historical visits, 1–30 clients and up to 3,600 seconds of continuous mixed traffic. Seed construction is excluded from request timings. The seed's artificial single-transaction WAL is checkpointed before traffic. Process working-set peaks include fixture construction; Go heap is reported separately and must not be described as total application RAM.

Browser acceptance uses the normal processor speed by default. To repeat the additional, currently unaccepted 4x CPU stress scenario:

```powershell
Set-Location web
$env:PRAXISRX_BROWSER_CPU_RATE = '4'
npx playwright test tests/performance-workspaces.spec.ts --project=chromium --workers=1
```

Set `PRAXISRX_BROWSER_PROFILE=1` only when investigating a failure; profiling adds overhead. Each successful measurement writes `render-performance.json` in its Playwright output directory.

## Limits of the claim

Passing this envelope does not establish unlimited growth, uninterrupted lifetime service, or acceptance on unknown clinic hardware. Physical clinic-host/LAN/TLS behavior, real multi-browser WebSocket fan-out, power loss, disk exhaustion, large attachment collections, antivirus contention, physical printing and a full-day endurance run remain separate acceptance checks. The HTTP load test does not open ten actual browser WebSocket sessions; browser live-event delivery is synthetic. Unit tests cover migration correctness, but a large existing clinic's one-time index/backfill startup duration was not timed by the fresh-database load harness. Backups require an actual restore rehearsal. The installer must be rebuilt and payload-verified before these source changes can be claimed in a distributed package.

Operational acceptance should retain daily verified backups, monitor free disk space and backup failures, and repeat this benchmark when the real database, client count, host hardware or a significant query/schema changes. Record exact hardware, database sizes, p95/p99, errors and restore results rather than promising that performance can never degrade.

## Execution evidence

Run logs and diagnostic profiles are retained locally under `.local/performance-20261024/`. Earlier failed runs are preserved as diagnostics and are not passing acceptance evidence.

### Correctness and build verification

- Final `go test -p=1 ./... -count=1 -timeout=15m`: **passed**, Windows/amd64 (`final-go-tests.txt`). This normal suite skips the opt-in performance test; its separate pass/fail results are below.
- `go vet -p=1 ./...`: **passed**, exit code 0 (`final-go-vet.txt`, empty diagnostic output).
- Final TypeScript/Vite production build: **passed** (`frontend-build.txt`). Vite still reports a roughly 1.36MB JavaScript bundle before compression; the separate cold-browser stress result must not be inferred from build success.
- After the last UI-only correction, `go test -p=1 ./cmd/clinic-server ./web -count=1` also **passed** against the rebuilt embedded assets (`final-frontend-embed-check.txt`). Backend sources did not change after the complete suite. `source-manifest.json` records 1,171 final source/build input hashes; it is provenance for this working tree, not installer certification.
- Independent read-only review found no blocking issue in the final backend algebra, notification authorization/cache invalidation, atomic batches, or updated badge/header observer behavior. Runtime tests remain the evidence for acceptance.
- The initial browser regression run exposed a missing full-source tooltip already present in the base source and a stale three-status test while the product already had four states including Cancelled. Resolving source labels once per list restores the tooltip and removes per-row context consumers; the count test now verifies all four actual states. Initial failures are retained in `browser-regressions-initial.txt`.
- Final browser coverage comprises **69 distinct cases across Chromium, Firefox and WebKit**, verified across retained runs rather than one clean initial run. The 69-case run passed 60 and exposed nine failures. Six assertions assumed obsolete centered/single-row headers; they now verify the existing four-state responsive containment, alignment within each row and no overlap. Two WebKit paging failures led to synchronous page/arrow updates using cached geometry. One DOM-baseline failure sampled before deferred controls were installed; the final benchmark waits for rendering and takes its steady-state baseline after paging warmup.
- The affected 33-case rerun passed 32; its remaining WebKit test changed an inline width and collected badges before the new layout completed. Waiting for that explicit resize to paint preserves the badge-coverage assertion. All six Arabic/English paging cases then passed across three engines. Evidence: `browser-final.txt`, `browser-verified-rerun.txt`, `badge-paging-final.txt`. The 36 unaffected cases from the original run plus the final affected-case reruns cover all 69 cases. No performance threshold was relaxed.
- No x86 load run, race-detector run, new installer payload verification or physical clinic-host acceptance was performed in this audit.

### Backend: 100,000 historical visits

**Passed**, `final-100k.txt`. Database 536.66MiB, 20,000 patients, 100,000 appointments/records/payments/events, approximately one million per-account notification decisions, 200 current visits and ten managed accounts. SQLite 3.53.4, WAL, synchronous FULL, Go 1.27.1 Windows/amd64, eight logical CPUs. Synthetic construction took 40.85s and is excluded from the timings.

The mixed phase lasted 60.44s and completed 1,080 samples per operation (7,560 requests). Another 20 per operation ran during the first 1.55s of the 9.61s backup. This initial version of the harness sampled the beginning of backup; the later 500,000-visit run below extends traffic through its entire duration. All HTTP, returned-content, final saved-version, SQLite quick-check and foreign-key checks passed.

| Operation | Mixed p95 ms | Mixed p99 ms | Backup-phase p95 ms |
| --- | ---: | ---: | ---: |
| Save observations | 146.30 | 189.23 | 299.01 |
| Reception, 50 rows | 152.38 | 197.77 | 249.20 |
| Daily dashboard, 200 rows | 153.20 | 199.09 | 162.23 |
| Notifications | 282.33 | 411.37 | 335.92 |
| Patient search | 122.14 | 145.86 | 135.07 |
| Patient visits | 127.39 | 156.53 | 106.54 |
| Patient records | 13.37 | 25.81 | 33.84 |

The separate full lifetime financial dashboard took 778.83ms. A 1,000-event catch-up took 109.27–148.63ms per account. Backup completed in 9.61s including concurrent traffic. Process working set was 97.80MiB before traffic and 107.08MiB afterward; process peak was 257.28MiB including fixture and backup activity. Go heap after GC was 3.20MiB. The pool retained all eight connections with zero idle-connection discards. These are short-run measurements, not proof of absence of long-term memory leaks.

### Backend: 500,000 historical visits

**Overall performance gate: FAILED**, `final-500k.txt`. The normal mixed workload met every p95 budget, but notifications during the full backup reached **1,036.61ms**, exceeding the unchanged 1,000ms limit. This is retained as an acceptance gap, not rounded into a pass.

Database 2,712.44MiB; 20,000 patients, 500,000 historical visits/appointments/records/payments/events, approximately five million notification decisions, 200 current visits and ten managed accounts. Seed preparation took 306.51s. The mixed phase ran 301.15s with 3,144 samples per operation (22,008 requests). Continuous traffic throughout the entire 172.31s encrypted backup added 846 samples per operation (5,922 requests). All 3,990 observation saves retained their expected versions; there were no HTTP/content failures or SQLite quick-check/foreign-key failures. The sole test assertion failure was the notification latency budget.

| Operation | Mixed p95 ms | Mixed p99 ms | Full-backup p95 ms | Full-backup p99 ms |
| --- | ---: | ---: | ---: | ---: |
| Save observations | 326.38 | 436.70 | 649.18 | 796.33 |
| Reception, 50 rows | 320.57 | 428.39 | 573.00 | 736.02 |
| Daily dashboard, 200 rows | 299.59 | 400.27 | 555.18 | 740.99 |
| Notifications | 527.78 | 720.28 | **1,036.61** | 1,433.51 |
| Patient search | 120.63 | 149.42 | 303.88 | 395.09 |
| Patient visits | 289.67 | 366.67 | 603.43 | 758.29 |
| Patient records | 18.61 | 29.40 | 48.75 | 130.54 |

Worst individual requests during backup included notification 2,245.34ms, save 1,523.94ms and reception 1,515.63ms; p95 is not a maximum-latency promise. The full lifetime financial dashboard, excluded from the everyday dashboard path, took **10,314.58ms** and remains a costly historical aggregate. A 1,000-event catch-up took 155.96–220.35ms per account.

After traffic and backup, process working set was 83.50MiB, process peak 215.14MiB and private commit 112.62MiB; Go heap after GC was 2.50MiB. Windows working-set trimming depends on system memory pressure, so this does not establish a total-memory ceiling. Eight idle connections remained with zero idle discards.

The retained log also contains one `workday_sync_failed` diagnostic during the artificial five-minute bulk seed, before measured HTTP traffic. The seed completed an explicit successful workday reconciliation before starting traffic. This warning is not hidden or classified as a clean startup test; bulk seed construction and migration/startup acceptance are separate from the measured operational interval.

### Browser results

Final production build, 1366×900, Arabic, 200 synthetic patients in 50-row pages, normal processor speed: **passed in all three engines**. Initial load includes fonts and four animation frames. All four pages and return navigation passed; no JavaScript errors or unintended mutations. The DOM remained at 4,975 nodes before and after ten name refreshes in each engine. Evidence: `browser-final-metrics.json` and `browser-verified-rerun.txt`.

| Engine | Initial load ms | Ten row-name refreshes, min–max ms |
| --- | ---: | ---: |
| Chromium | 1,198 | 80–175 |
| Firefox | 2,567 | 141–254 |
| WebKit | 2,351 | 129–281 |

The earlier standalone Chromium measurement is retained separately in `browser-native.txt` / `browser-native-metrics.json`; the table above uses the final rendering-settle and warmup baseline.

The 4x CPU stress run is **not accepted**: even with 50-row pages initial load was 8,753ms versus the 8,000ms test budget, and return-page visibility exceeded a 5-second assertion timeout. That measurement predates the final tooltip/paging corrections and was not rerun afterward; no final 4x acceptance is claimed. The test machine also experienced substantial memory pressure (7,456MiB usable RAM, as little as 255MiB free). Real minimum clinic hardware must therefore be validated directly.
