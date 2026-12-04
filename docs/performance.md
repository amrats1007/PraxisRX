# Performance verification — 2026-11-09

The daily Dashboard, live refresh pipeline and frontend delivery were measured
and changed together. The existing growth-percentile work is retained. No
running clinic service was restarted and no clinic database was used by these
checks. Machine-readable observations are in
`performance-results-2026-11-09.json`.

## Findings and changes

| Area | Finding | Change and verification |
| --- | --- | --- |
| Daily Dashboard | The room query traversed archived visits using `visit_recent` to satisfy ordering, then checked whether each visit had an active room. Its room stage alone took about 318 ms on 100,000 historical visits. | Start from the existing `active_room_visit` partial index, then look up visits/patients by ID. Sort only the active-room result. The query-plan regression rejects an archive scan. Projection, ordering, independent room selection and permissions are preserved. |
| Live events | A microtask runs between WebSocket message tasks; it did not combine a burst arriving across those tasks. Twenty events produced 16–18 reception-day reads. | Flush accumulated scopes 40 ms after the first pending event, without moving the deadline on later events. Security/access callbacks remain immediate. Room-entry reads coalesce and old responses cannot override a newer room selection. |
| Obsolete reads | A resource stopped applying a stale response but allowed its request and database work to continue. | Abort owned fetches on identity, scope, epoch or page changes and unmount. Shared prepared transition reads retain their ownership. An aborted read cannot change connection state or replace newer data. |
| JavaScript | The entry imported clinical workspaces, settings, finance and growth data eagerly. | Load these pages on demand with stable module-level React lazy components. React has a separate reusable vendor chunk. The page boundary provides localized loading and recoverable chunk-load failure UI. |
| CSS and fonts | Every screen's CSS and sixteen emitted static font assets belonged to the initial build; eight WOFF2 files were actually requested on a bilingual page. | Vite extracts deferred-page CSS with its chunks. Two local variable WOFF2 files cover the existing Arabic/Latin font families and weight range. `font-display: swap` and publisher Unicode ranges are retained. No global hiding, disabled animations or speculative `will-change` rules were added. |
| Offline delivery | Splitting the shell makes uncached lazy pages unavailable offline. | A final-stage asset catalogue contains every real JS/CSS/WOFF2 output. The v8 worker warms it in batches of four during installation and activates only after success. The catalogue is checked for both absent files and omitted assets. API data is never included. |
| Resource diagnostics | Heap size alone cannot describe process memory or database contention. | The authorized health page now reports Go heap/goroutines, native Windows working set/private commit, cumulative process CPU time, connection-pool occupancy and cumulative connection waits/GC pauses. No extra poller is installed. |

`Server-Timing` on the authorized Dashboard response separates workday sync,
clock, counts, queue and rooms. It contains durations and fixed stage names,
not SQL or patient identifiers. The full historical financial Dashboard remains
a separate, more expensive request; daily workspaces continue using
`view=workday` and do not calculate lifetime balances.

## Recorded results

Backend checks used a temporary synthetic SQLite database: 20,000 patients,
100,000 archived visits, 100,000 appointments/records/payments/events, 200 live
visits and ten managed clients. The normal mixed phase contains 30 samples per
endpoint; the concurrent-backup phase runs until the backup completes, so sample
counts differ between runs. These are single-machine observations, not a fleet
or network SLA. A diagnostic run with concurrent profiling/build/browser work
exceeded search/notification budgets; the final acceptance below was run without
profiling and passed every existing endpoint budget without relaxing them.

| Measurement | Before | After |
| --- | ---: | ---: |
| Daily Dashboard mixed traffic p95 | 3478.52 ms | 91.91 ms |
| Daily Dashboard during backup p95 | 3541.68 ms | 114.48 ms |
| Initial JavaScript, raw bytes including static imports | 2,055,752 | 575,677 |
| Initial JavaScript, estimated gzip bytes | 623,196 | 168,308 |
| Initial CSS, raw bytes | 628,343 | 215,927 |
| Initial CSS, estimated gzip bytes | 91,054 | 34,356 |
| Emitted font files, including unused WOFF fallbacks | 16 | 2 |
| Emitted font bytes | 756,164 | 214,216 |
| Actual font requests on the Arabic fixture | 8 | 2 |
| Doctor: reception-day requests after twenty spaced events | 16 | 3 |
| Assistant: reception-day requests after twenty spaced events | 18 | 4 |

After splitting, total JavaScript gzip across **all** chunks is 661,945 bytes
versus 623,196 before; smaller initial execution has a modest aggregate
compression cost. Offline installation still downloads all public chunks in
the background. Gzip figures are build estimates and do not assert that the
running HTTP server compresses responses.

Browser timing uses the real production bundle with locally routed synthetic
API responses and service workers blocked, separating browser work from
backend/network time. CDP records script/task/layout/style duration, counts and
JS heap; long-task observations are null on browsers that do not support them.
The doctor retains all 200 waiting rows; the reception home preview retains four.
The reception workspace renders fifty rows per page and checks DOM growth over
ten refreshes. Browser observations and optional CPU profiles are test
attachments, not production telemetry or patient-data exports.

In the recorded doctor event burst, script time fell from 287.73 to 137.91 ms
and task time from 397.68 to 202.20 ms. Both runs performed one layout; its time
varied from 10.62 to 15.02 ms. This demonstrates reduced JavaScript update work,
while the measured layout/paint path did not establish a speed improvement.
No paint-speed claim is inferred from smaller CSS alone.

The final backend run retained about 2.03 MiB Go heap before traffic and
2.21 MiB after GC; the Windows working set was about 104–115 MiB, with a
260.85 MiB process peak during seeding/traffic/backup. These are distinct
measurements. Pool wait time was 34.28 cumulative seconds across concurrent
waiters; it is not a single user's wait. The health page's CPU, wait and GC
counters are cumulative; subtract two snapshots to measure an interval. Native
process fields remain unavailable on unsupported platforms, rather than zero.

## Reproducible gates

From `web`, the release gate builds and checks the emitted manifest, including
the full static dependency closure. Lazy imports are excluded from the initial
budget and included in the total/largest-chunk budgets:

```powershell
npm run build:performance
node --test scripts/check-performance.test.mjs
npm run test:performance
```

`web/performance-budgets.json` pins these maximums:

| Budget | Limit |
| --- | ---: |
| Initial JS gzip, all static imports | 200,000 bytes |
| Initial CSS gzip | 40,000 bytes |
| Largest JS chunk gzip | 190,000 bytes |
| All JS chunks gzip | 800,000 bytes |
| Interface fonts | 230,000 bytes / 2 WOFF2 files |
| Document-preview fonts | 1,800,000 bytes / 7 WOFF2 files |
| All shipped fonts | 2,030,000 bytes / 9 WOFF2 files |
| Dashboard fixture ready, CPU rate 1 | 8,000 ms |
| Dashboard event burst visible, CPU rate 1 | 1,500 ms |
| Reception-day reads for twenty events spaced 5 ms | 5 |
| Reception workspace refresh | 3,000 ms |
| Reception workspace DOM growth over ten refreshes | 20 nodes |
| Existing backend endpoint p95, mixed and backup traffic | 1,000 ms |

For an isolated browser build, pass its absolute directory through
`PRAXISRX_E2E_BUILD_DIR`; otherwise tests use `web/dist`. Set
`PLAYWRIGHT_BROWSERS_PATH` to the locally installed browser cache when required.
`PRAXISRX_BROWSER_CPU_RATE` permits an explicit throttle for additional
diagnosis; record it alongside timings and do not mix it with the rate-1 gate.
The report identifies unsupported timing collectors and does not invent zeros.

From the repository root, run the synthetic backend acceptance:

```powershell
$env:PRAXISRX_PERF_VISITS='100000'
$env:PRAXISRX_PERF_CLIENTS='10'
$env:PRAXISRX_PERF_ROUNDS='3'
go test ./internal/app -run '^TestClinicPerformance$' -count=1 -v -timeout=15m
./scripts/test-go.ps1 ./internal/app ./internal/operations -run 'TestHealth|TestDashboard|TestReceptionPlan|TestOperationalListsAreBounded|TestHomeRoom|TestReceptionRoom' -count=1
```

The backend test also checks save durability, SQLite quick-check and foreign
keys. `PRAXISRX_PERF_DIAG_ONLY=1` stops after the first-request phase timings;
that mode is diagnosis only and **does not** certify the load budgets. Optional
Go CPU/heap profiles should be separate from timing acceptance and use existing
absolute output directories.

Regression coverage includes doctor/reception home, clinical growth drafts,
notification delivery, access events, health/certificate renewal and PWA
installation/upgrade/offline lazy imports in Chromium and WebKit. Chunk loading
does not bypass application access or change stored drafts. The running server
has not been updated by this work.

Implementation references: [React lazy and Suspense](https://react.dev/reference/react/lazy),
[Vite CSS code splitting and async loading](https://vite.dev/guide/features.html).

## Document-preview font packaging — 2026-11-14

The recorded November 9 timings above remain historical. The current source
already includes seven selectable document-preview families alongside the two
interface families. Their TTF browser assets made the old two-font gate fail:
4,017,564 emitted font bytes across nine files, including TrueType files.

The browser now receives WOFF2 containers for those same seven fonts. Original
TTF files used by server document generation remain the source. No font family,
glyph coverage, variation axis or Arabic shaping table was subset or renamed.
The preview files total 1,554,068 bytes versus 3,803,348 source bytes (59% less).
The two interface fonts still total 214,216 bytes. Total browser font assets are
1,768,284 bytes; installing the full public offline catalogue includes them.
These are asset-byte measurements, not observed response-time improvements.

The gate keeps its original interface cap of 230,000 bytes/two files, adds an
explicit preview cap of 1,800,000 bytes/seven files, and checks their combined
2,030,000-byte/nine-file ceiling. Unknown font assets count against the interface
cap. TTF/WOFF browser assets still fail. JavaScript and CSS budgets are unchanged.
The Vite manifest identifies preview font assets; they are not subtracted from
total shipped assets or the offline catalogue.

`python scripts/build-document-webfonts.py` regenerates the checked-in browser
containers using the tools pinned in `scripts/document-webfonts-requirements.txt`.
An isolated Python environment is needed only for regeneration, not a normal
frontend or server build. The generator disables WOFF2 table transforms and
compares all decoded OpenType tables. The allowed container differences are the
head checksum adjustment, WOFF2 head flag bit 11 and omission of an empty DSIG;
a font with a real signature is rejected. `--check` repeats the table comparison
without rewriting output. The source/output SHA-256 provenance is checked by
`web/tests/document-webfonts.test.mjs`; changing either file requires regeneration
and review. Existing font licenses and notices also cover these containers.
The encoder API is documented by [fontTools](https://fonttools.readthedocs.io/en/latest/ttLib/woff2.html).

Browser checks load every named family for Arabic and Latin in Chromium and
WebKit. They verify successful FontFace loading, not physical print appearance.
The final clinic load run and exact current build evidence are recorded in
`selected-upgrades-status.md` and `.local/selected-upgrades-20261114/`.

## Report, startup, and messaging acceptance — 2026-12-04

The web reports request one authorized section. `view=summary` returns the
permitted aggregates and snapshot metadata, with allocation details available
through the existing bounded export. Requests without `view` still return
the complete report. Report-date range indexes preserve Cairo civil boundaries.
The same read transaction supplies each response's source-event sequence and
metrics.

The production build serves shared CSS on startup and loads ordered page
styles with the corresponding modules. The growth reference tables use a
lossless packed representation, covered by exact round-trip tests for both
source datasets. Go serves compressed public build files directly when
available. The service worker verifies each file's length and hash, can reuse
matching immutable assets from its previous version or the HTTP cache, and
activates after preparing the complete public build.

| Measurement | Before | After |
| --- | ---: | ---: |
| All-section day summary, HTTP median | 4.40 s | 0.63 s |
| All-section year summary, HTTP median | 7.47 s | 3.04 s |
| All-section year summary response body | 15,911,555 bytes | 30,869 bytes |
| 6,000-appointment CSV export, HTTP median | 5.63 s | 0.097 s |
| Initial CSS, estimated gzip | 120,721 bytes | 35,731 bytes |
| Initial JavaScript, estimated gzip | 200,371 bytes | 197,825 bytes |
| All JavaScript, estimated gzip | 832,267 bytes | 762,618 bytes |
| Guardian mobile sign-in ready, cold median of paired runs | 4.16 s | 3.71 s |
| Guardian mobile home ready, cold median of paired runs | 4.69 s | 4.34 s |
| Staff messages summary, p95 at 10,000 conversations | 271.03 ms | 3.22 ms |
| Staff inbox search for a single match, p95 at 10,000 conversations | 82.07 ms | 3.83 ms |
| Highest request p95 during backup, 10 concurrent clients | 210.41 ms | 145.69 ms |
| Highest request p95 during backup, 20 concurrent clients | 388.77 ms | 269.51 ms |
| PWA first-visit public response bytes through worker activation, Chromium | 4,939,501 bytes | 3,902,715 bytes |
| PWA first-visit public response bytes through worker activation, WebKit | 5,160,646 bytes | 4,391,911 bytes |

The report runs used the same synthetic 100,000-visit archive and measure a
full response over loopback. The new report gate checks seven measured
requests per case after a warm-up. It caps p95 at 2 s for the day, 5 s for the
year, and 2.5 s for the 30-day CSV. Each summary is capped at 128 KiB. The
messaging performance sample contains 20 messages in each conversation.
Separate regressions cover ordering and unread counts for each reader.

Both mixed-load runs used 100,000 archived visits and finished below the
1-second p95 limit for each of seven operations, including during backup.
The 20-client database was 817.07 MiB with the new indexes, up from 794.24 MiB.
Both 20-client runs logged a workday reconciliation error during fixture
seeding and went on to pass durability and SQLite integrity checks.

The guardian readiness tests use a fresh browser context, Pixel 7 viewport
and touch settings, 4× CPU slowdown, a 1.6 Mbit/s downlink, a 0.75 Mbit/s
uplink and a 150 ms network delay. The current limits are 6 s for the
sign-in form and 6.5 s for the authenticated home. Dedicated offline tests
verify worker activation, the complete public catalogue, and navigation
after a temporary synthetic server stops.

The PWA comparisons use three fresh browser contexts per build and engine.
Splitting CSS increased the full offline catalogue from 89 to 121 cached
entries. Activation medians on the local host were 491 ms and 624 ms before
and after in Chromium, and 675 ms and 564 ms in WebKit. Both engines restored
the shell after disconnection. The compressed public response bodies above
measure actual transfer from the local Go host.

Run the existing bundle and browser gates from `web`. The following command
runs the report and mixed clinic load tests from the repository root.

```powershell
$env:PRAXISRX_PERF_VISITS='100000'
$env:PRAXISRX_PERF_CLIENTS='10'
$env:PRAXISRX_PERF_ROUNDS='10'
./scripts/test-go.ps1 ./internal/app -run '^TestClinic(Performance|ReportPerformance)$' -count=1 -v -timeout=25m
```

The performance workflow runs these checks weekly and on manual dispatch with
synthetic data on Windows. The Windows pull-request workflow verifies bundle
sizes, browser startup and offline transitions.
[Scheduled performance workflow](../.github/workflows/performance.yml)
