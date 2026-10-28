# Patient-file Visits navigation performance

The visible delay when opening Visits and switching its filters came from synchronous table measurement in `VisitDetailBody`. Each value was cloned, inserted, measured and removed separately. This forced a document layout for almost every value, and repeated those measurements when unchanged cards rendered again, including the examination timer tick.

Measurements now insert all pending probes together before reading their geometry. Each mounted table body retains its decisions for unchanged content, candidate column width and typography. Changed values, resizing and completed font loading trigger fresh measurements. Hidden panels retain their last valid decisions. The existing responsive row packing, retained-tab behavior, loading states and ten-record pagination are preserved.

## Before and after

The same Arabic 1440px Chromium scenario used eight registered visits (one active examination), three scheduled bookings, and a ten-record combined page. These are the original failing run and the first passing run on the updated frozen build:

| Action                      | Layout passes before | Layout passes after | Elapsed before | Elapsed after |
| --------------------------- | -------------------: | ------------------: | -------------: | ------------: |
| Open Visits                 |                  332 |                  36 |        2449 ms |        840 ms |
| Return from Patient details |                  166 |                   1 |        1075 ms |        399 ms |
| Registered visits           |                  304 |                   6 |        1626 ms |        443 ms |
| Booked visits               |                   68 |                   8 |         414 ms |        387 ms |
| All                         |                  332 |                  30 |        1664 ms |        677 ms |
| Examination timer update    |                  265 |                   3 |        2267 ms |        478 ms |

The elapsed figures include automation, request settling, and two animation frames. The timer scenario additionally waits for the next interval callback. They are local synthetic measurements, not network or clinic-device latency guarantees. The regression asserts browser layout budgets rather than timing thresholds: at most 20 passes for a timer tick or retained-tab return and 90 for other navigation actions. The old implementation fails these budgets.

## Verification

- `npm run build` passed; Vite retains its existing large-bundle advisory.
- Scoped Prettier and whitespace checks passed.
- The original failing Arabic desktop performance regression passed on the updated build.
- All 96 scoped Chromium cases passed with no skips, failures or retries. This includes the complete 75-case patient-file suite and 21 patient-directory/navigation cases.
- The four final Arabic/English desktop/mobile performance cases recorded 36–70 layout passes on first opening, one on returning to the retained Visits tab, three on the examination timer tick, six for Registered visits, eight for Booked visits and 30 for All. Every case stayed within its budget.
- All 22 scoped WebKit cases passed with no skips, failures or retries. They cover repeated resizing, wrapped and multiline values, delayed loading, scroll stability, failed-read recovery, patient changes and filtered pagination.

Evidence is under `.local/patient-file-navigation-performance-20261027/`: the failing trace, extracted `metrics-before.json`, `metrics-pass1.json`, `metrics-final.json`, build/check logs, source hashes, browser reports, and frozen `dist-pass1/` assets. The directory retains the date on which the investigation started. Tests use the built frontend and routed synthetic API responses. This change only affects frontend measurement and browser regression coverage; no backend, clinic data, installers, or deployment were changed.
