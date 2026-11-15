# Report metrics and export contract

Dictionary version: `2026-11-14.1`. The executable dictionary is the
`metricDictionary` field returned by `GET /staff/reports`. Each entry names its
source, time scope, unit, denominator and exclusions. `metricResults` supplies
the scalar value, availability, sample size, denominator, unresolved count and
excluded count. Application access projects both fields together with the
underlying report values.

## Period and snapshot

`from` and `to` are inclusive Cairo civil dates, at most 366 dates. Timestamp
queries use the corresponding half-open UTC interval, including fractional
timestamps in its first second. Booking-position appointments use their saved
`booking_day`; legacy appointments use `start_at`.

All summary aggregates and any exported detail rows come from one SQLite read
transaction. Its first read captures `sourceEventSequence`; `metadata.snapshotAt`
is the server observation time used for open room durations. The event sequence
is a provenance marker, not a version identifier for every database write.
`metadata.filters`, `timezone`, `dictionaryVersion` and `scope=all_matching_rows`
record the request meaning. Export titles retain these dates, timezone, snapshot
time, event sequence and dictionary version in XLSX, CSV, DOCX and PDF.

The screen request and a later export request are independent snapshots. Data
may change between them; this implementation does not retain a historical
snapshot or promise byte-for-byte identity between requests. Display pagination,
sorting and local table search do not change the server period or aggregate.
Exports contain all matching server rows, up to 10,000; larger detail datasets
fail explicitly with `report_too_large_narrow_dates` instead of truncating.

## Scalar meanings

| Metrics                                                                                                                    | Meaning and sample                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visits`, `cancelledVisits`                                                                                                | Arrival events in the period, including subsequently cancelled visits. Sample is all period visits. These are distinct from bookings.                                                                                                                                                                                                                                                                |
| `patientVolume`                                                                                                            | Distinct canonical patient families among those arrivals; merged aliases count once. Sample is period visits.                                                                                                                                                                                                                                                                                        |
| `patientsRegistered`                                                                                                       | Patient registrations created in the period, including registrations later merged. Sample is registrations.                                                                                                                                                                                                                                                                                          |
| `appointmentCount`, `cancelledAppointments`, `noShows`, `lateArrivals`, `unarrivedNoShows`                                 | Bookings in the saved booking-day/legacy-start period, classified by current status. Sample is all period bookings. `noShows` includes status `no_show`/`noshow` even if the patient arrived later; `lateArrivals` and `unarrivedNoShows` distinguish these cases.                                                                                                                                   |
| `arrivedAppointments`, `unresolvedAppointments`                                                                            | Arrived-status bookings and bookings without arrived/no-show/cancelled status respectively. Sample is all period bookings.                                                                                                                                                                                                                                                                           |
| `noShowRate`                                                                                                               | Marked no-show bookings divided by arrived-status plus marked no-show bookings. Cancelled bookings are excluded; scheduled/other statuses are unresolved and excluded from the denominator. Sample is all period bookings, including cancellations and unresolved cases. Late arrivals still marked no-show remain in the numerator. This is a status metric, not a clinical attendance probability. |
| `queue.enteredCount`, `queue.completedCount`                                                                               | Room entries during the period; explicit room exits during the period respectively. Automatic room releases are excluded from completed count. Sample is corresponding session count.                                                                                                                                                                                                                |
| `queue.waitingCount`                                                                                                       | Current waiting state among arrivals in the period; sample is all period arrivals.                                                                                                                                                                                                                                                                                                                   |
| `queue.waitSampleCount`, `queue.waitMinutes`, `queue.averageWaitMinutes`, `queue.p95WaitMinutes`, `queue.invalidIntervals` | First room entry in the period minus arrival, once per visit. Re-entry does not add a waiting sample. Entry before arrival is invalid, excluded and counted unresolved. Sample is valid plus invalid first-entry intervals. Average and nearest-rank P95 use the valid sample denominator.                                                                                                           |
| `queue.roomMinutes`                                                                                                        | Session overlap with the requested period; open sessions end at snapshot time. Sample is overlapping session records, including sessions entered before the period.                                                                                                                                                                                                                                  |
| `financial.chargesMinor`                                                                                                   | Signed charges and adjustments created in the period. Sample is contributing charge rows. Charges are distinct from collection.                                                                                                                                                                                                                                                                      |
| `financial.receiptsMinor`, `financial.refundsMinor`, `financial.allocationsMinor`, `financial.netMinor`                    | Payments created, refunds executed, signed allocations created, and payments minus executed refunds in the period. Sample is contributing ledger rows; pending/rejected refunds are excluded.                                                                                                                                                                                                        |
| `financial.netAllocatedMinor`                                                                                              | Signed allocations across all time as of this snapshot; sample is allocation rows.                                                                                                                                                                                                                                                                                                                   |
| `financial.outstandingMinor`                                                                                               | Current root charges plus adjustments minus allocations across all time. Sample is root charges. The detail export uses all nonzero current balances, including preperiod charges and signed balances.                                                                                                                                                                                               |
| `financial.unallocatedMinor`                                                                                               | Current payments minus executed refunds and allocations across all time; sample is payment, executed-refund and allocation rows.                                                                                                                                                                                                                                                                     |
| `financial.accountBalanceMinor`                                                                                            | Current charges minus payments plus executed refunds across all time; sample is contributing charge, payment and executed-refund rows.                                                                                                                                                                                                                                                               |
| `vaccinations.clinicAdministrations`, `vaccinations.historyEntries`, `vaccinations.outsideEntries`                         | Original registrations created in the period with their latest saved revision. Clinic administrations, recorded history, and outside-clinic subset remain distinct. Samples are their matching registration counts.                                                                                                                                                                                  |
| `vaccinations.recommendations`                                                                                             | Latest saved non-superseded recommendations created in the period. Sample is matching recommendations. A recommendation is not an administration.                                                                                                                                                                                                                                                    |

For counts and sums, a denominator is not applicable (`null`). `unknownCount=0`
means that metric does not use unresolved classifications; it is not a claim of
complete clinical documentation. Only the booking outcome rate and waiting
statistics expose unresolved denominator candidates. Their invalid/unresolved
rows are counted explicitly. A zero denominator returns `value=null` and
`availability=no_denominator`; the UI/export shows unavailable rather than a
measured zero. Queue and finance metric exports include unit, denominator,
sample, unresolved and excluded columns.

## Tables and units

Daily, status and visit-type counts partition the full period data. Diagnosis
counts use latest saved records and deduplicate label plus stage per visit (or
per standalone record); their scope uses visit arrival or standalone record
creation. They are counts, not prevalence rates, and cannot be added to obtain
unique patients. Missing optional diagnoses are not inferred.

Staff finished visits count distinct `visit.finish` audit resources per actor in
the audit period. Staff record counts include all created records and revisions,
including drafts; they do not imply finished visits or signed care. Vaccination
product rows group name, brand, dose amount/unit and legacy unit. Saved dose
amounts are displayed without conversion; legacy quantities retain their saved
units and missing units are not invented. Receipts by method count payment rows
and sum their minor units.

Money in summary/metric exports is integer EGP minor units (100 = EGP 1);
transaction-detail money is explicitly labelled EGP and formatted to two decimal
places. CSV includes a UTF-8 BOM, a padded metadata/title row, then headers and
data. Formula-like cells are prefixed with an apostrophe for spreadsheet safety.

Legacy scalar `noShowRate` retains its former noncancelled-booking denominator,
and legacy empty waiting averages remain zero for existing clients. New clients
must consume `metricResults` for rate/availability semantics. The UI uses this
canonical contract when present and supports older report responses.
