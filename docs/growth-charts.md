# Growth charts in PraxisRX

The doctor Growth tab plots ordinary visit observations and derives percentile
and Z-score results for supported official references. It does not create a
second measurement store, derive BMI, or revive retired growth/report/event
endpoints or permission grants.

## Percentile and Z-score calculations

The score summary follows the inspected point, otherwise the selected visit's
measurement (or latest measurement in patient-file mode). It never substitutes
a previous visit's score for a missing selected-visit measurement. The history
also shows both scores, reference edition and unavailable reasons. Draft
scores are explicitly marked **Unsaved preview**, recompute while editing and
revert on cancellation. Switching references never changes observations.

`web/src/growth/growth-score-data.json` is a separate exact-age package with 20 tables.
Original publisher bytes and a source manifest are retained under
`internal/growth/data/score-sources/`; Git does not normalize those CSV/SAS
files. Each source has its URL and SHA-256. WHO source/program acquisition time
is recorded; previously acquired CDC bytes are identified as cached sources,
not claimed as freshly downloaded. Reproduce/verify without network:

```
python scripts/build-growth-scores.py --verify
```

The packaged calculation rules are:

- **WHO-Source-Day-v1**: WHO 2006 daily LMS from CDC's `WHOref_d.csv`, following
  its pinned `who-source-code.sas`. Integer age days use the measurement's Cairo
  calendar date. The source program supports days 0–730; the application also
  requires a date before the second calendar birthday. Weight/BMI tails at
  absolute Z >=3 use the source SD2–SD3 distance transformation; height and head
  circumference retain ordinary LMS. WHO source extreme-value thresholds show
  a measurement-review prompt, not a diagnosis. WHO charts after age two remain
  viewable but scores are unavailable; the UI explains selecting CDC instead.
- **CDC-LMS-Linear-v1**: the age-month axis is elapsed local calendar days /
  (365.25/12). As in CDC's program, that axis also selects the family: infant
  tables below 24.0, child tables from 24.0 (day 731). A second birthday
  reached in 730 days is therefore scored on the infant table instead of being
  refused; CDC BMI and standing height begin the next day. Exact source knots
  retain original coefficients; other ages linearly interpolate L/M/S. The
  original source knots, rather than synthetic chart endpoints or legacy
  half-month bin lookup, govern clinical numeric output. CDC infant-table
  results are explicitly labelled legacy comparisons. Age 20 and above is
  unavailable; head circumference stops before the third birthday.
  For standard CDC BMI above P95, output **>95** without numeric Z/percentile.
- Both algorithms use full double precision; rounding is display-only (Z two
  decimals, percentile one). Extreme percentile displays use `<0.1` / `>99.9`
  instead of misleading rounded 0/100. At L=0 the logarithmic LMS form is used.
- Unknown/estimated birth date, unknown reference sex, invalid input, missing
  or incompatible height posture and out-of-domain age never produce a score.
  No extrapolation, silent posture conversion, sex inference, corrected-age
  substitution, parameter averaging between references, or inversion of custom
  P3/P10/P50/P90/P97 curves is performed. Custom references remain curve-only.
- BMI output uses the already recorded BMI observation; it does not create BMI
  from separately recorded height and weight. When the same visit records
  weight (kg) and length/height (cm), a BMI more than 0.5 kg/m² from
  weight / height² shows a non-blocking review prompt with the implied value,
  in intake, in arrival registration and in the Growth tab. Nothing is
  recalculated or saved automatically. New BMI pairing/confirmation and
  preterm-eligibility workflows, stored computation snapshots, automatic
  WHO/CDC reference selection, and scored print reports are outside this change.

Monthly chart curves retain their existing display age convention; the score
uses the exact-day convention above. The UI explains the visual approximation
and exposes reference, measurement-age days, algorithm, age axis and L/M/S for
review. Changing demographics recalculates these derived results; this is not
a persisted historical calculation snapshot.

Validation includes the independent CDC published 9-month boy example
(9.7 kg, Z about 0.207), normal quantiles, WHO daily medians, independently
evaluated source tail fixtures, dates/birthdays, sex/posture/domain refusals,
custom references and BMI limits. Numerical tests do not assert clinical-source
approval or licensing clearance. Source-policy review remains a separate
release responsibility.

Primary algorithm references: [CDC LMS data and published example](https://www.cdc.gov/growthcharts/cdc-data-files.htm),
[CDC WHO source program and daily data](https://www.cdc.gov/growth-chart-training/hcp/computer-programs/sas-who.html).

## Offline references

`web/src/growth/growth-reference-data.json` contains 30 sex-specific LMS tables from
WHO 2006, WHO 2007 and CDC 2000. Every table records its official source URL,
SHA-256, age limits in months and length/height posture. No remote requests are
made when the chart is used. Reference lines are P3, P10, P50, P90 and P97,
computed from the published LMS values; monthly reference nodes are connected
linearly. These lines are visual reference curves, not patient classifications.
The CDC infant 24-month endpoint interpolates LMS values between the published
23.5- and 24.5-month nodes, so the curve reaches its declared boundary.

| Indicator                  | WHO                                                           | CDC selected age ranges                     |
| -------------------------- | ------------------------------------------------------------- | ------------------------------------------- |
| Weight for age             | 0–60 months (2006), 61–120 (2007)                             | 0–24 infant table, 24–240 older-child table |
| Length/height for age      | 0–24 recumbent, 24–60 standing (2006), 61–228 standing (2007) | 0–24 recumbent, 24–240 standing             |
| Head circumference for age | 0–60 months                                                   | 0–36 months                                 |
| BMI for age                | 0–24 and 24–60 (2006), 61–228 (2007)                          | 24–240 months                               |

The 60-month node of WHO 2006 also anchors the transition to the 61-month WHO
2007 node. Length and standing height remain separate curve segments at age
two; a measurement with an incompatible or missing posture is retained in the
record and explicitly flagged rather than silently converted or relabelled.
Clinicians can review the raw value and posture in the measurement editor.
An existing observation without posture requires explicit selection before
saving. An explicit posture that differs from the curve convention remains
editable numerically and is preserved; the point is omitted with an explanation.

When a WHO length/height or BMI viewport includes both sides of 24 months, a
labelled vertical guide and visible bilingual explanation identify the change
from recumbent-length to standing-height reference tables. The original curves
remain separate and retain their published values. The chart description links
to the explanation for assistive technology, and clicking the marker cannot edit
a measurement. CDC length/height uses the same paired-table marker with its own
approximately 0.8 cm explanation. CDC BMI has a separate **reference starts at 24
months** marker when that starting boundary is visible; no infant CDC BMI table
or reference step is inferred. The unavailable-age message also states this
minimum age for an infant encounter. No official explanation is inferred for
custom references. Paired transitions are hidden when either side is clipped;
the BMI start marker is hidden when the viewport starts after 24 months.

Source pages: [WHO standards](https://www.who.int/tools/child-growth-standards),
[WHO 5–19 reference](https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators),
[CDC LMS data and equations](https://www.cdc.gov/growthcharts/cdc-data-files.htm).
Rebuild with `python scripts/build-growth-references.py` (requires openpyxl and
network access); verify against downloaded official files with `--verify`.
The maintainer cache is `.local/growth-reference-sources`, outside the product.

## Growth references & standards settings

Administration → Medical setup → Growth references & standards
(`/staff/admin/growth-standards`) shows the official sources, editions and age
limits, and stores the system-wide default reference and measurement type.
The initial defaults are WHO and weight when no configuration has been saved.
Official WHO/CDC tables are read-only. An administrator can copy an official
reference or create a custom reference, then edit its name, source, edition and
enabled state. Enabled custom references appear in the doctor Growth selector.

Each custom table selects a measurement type, sex and, for length/height, posture.
Its editable rows contain age in months and P3, P10, P50, P90 and P97 values in
the measurement's standard unit. Rows are sorted by age when saved; each table
requires at least two distinct ages between 0 and 240 months, positive finite
values and ordered centiles. Matching tables cannot overlap except at a shared
endpoint. Custom curves join the supplied centiles linearly, including when a
viewport boundary falls between sparse rows. Unsupported age, sex, measurement
or posture combinations show an explicit unavailable message.

The existing versioned `growthStandards` setting stores the configuration; no
clinical measurement table or growth-specific permission is added. Its existing
settings create/edit/delete permissions also govern nested reference, table and
row changes. Application closure, auditing and optimistic concurrency remain
enforced. The narrowly scoped `GET /staff/growth-standards` returns only the
configuration and version for the clinical chart. Invalid stored configuration
is reported explicitly rather than silently replaced with defaults.

The editor retains an unsaved draft after a refresh error or conflicting write.
A conflict or uncertain write requires explicitly loading and reviewing the
current configuration before saving again. Reference changes never rewrite
patient measurements. The original source and edition of a copied reference
remain editable metadata of the custom copy; its official source is unchanged.

## Measurement and editing contract

### Reading the Growth workspace

- Four overview cards show saved measurements for the selected encounter. A missing
  encounter value is labelled as unrecorded; it is never replaced with an older
  value. In the patient file, cards show each metric's latest saved measurement.
- Raw differences compare strictly earlier saved measurements, with the same
  posture for length/height. Elapsed days use Cairo calendar dates. These are
  descriptive values, not growth-velocity interpretations or classifications.
- Selecting a card changes the displayed metric. The measurement history and
  chart share a selected point; a history selection outside the displayed range
  expands the chart to the full reference. Out-of-reference age or posture
  measurements remain inspectable in the history with an explanation.
- Ages show decimal months before two years (matching the chart axis) and
  completed years and months from two years, with Arabic plural forms (شهر
  واحد، شهران، 5 أشهر، سنتان و6 أشهر). Day counts use the same rules.
- Display ranges cover the age range, recent 12 months, or full reference.
  Without a selected visit the chart opens at the latest measurement's age,
  or at the patient's current age when nothing is recorded.
  Reference lines use distinct line patterns; current, selected and draft points
  have separate visual states.
- Chart inspection is the default. Explicitly enabling **Edit on chart** permits
  a chart click to preview a value at the encounter's fixed age. Numeric entry
  remains available under the existing permissions. Overview cards always show
  saved values, while the editor and history identify unsaved previews.

- The saved system defaults are the initial selections. Changing either selector redraws
  existing values without writing to the server. No chart choice is saved as a
  clinical measurement; values can be viewed on either reference later.
- All pages of visit history are loaded, deduplicated by visit/version and
  ordered by measurement time. Missing, cancelled, nonnumeric and wrong-unit
  measurements never become zero-valued or inferred points.
- Age is based on birth date and the Cairo calendar date of each observation;
  fractional months use monthly birthdays with end-of-month clamping. For a new
  observation, the selected visit arrival is its initial measurement timestamp.
  An existing observation keeps its actual timestamp when corrected.
- Clicking the chart changes only the current measurement value at its fixed
  age. The numeric input offers keyboard access and precise correction. Drafts
  are isolated by actor, patient, visit and metric in the existing draft store.
- Save uses the existing versioned `POST /staff/visits/{id}/observations`,
  retaining chief complaint, other observations, linked values, measurement
  time and posture. Existing create/edit permissions and intake/clinical closure
  gates remain authoritative; the existing physician correction-reason
  convention records the chart edit in observation history.
- Values must be greater than zero and at most 300 kg (weight), 250 cm
  (length/height), 100 cm (head circumference) or 100 kg/m² (BMI), in
  intake, on the chart and on the server. The server applies these rules to
  new or changed observations only, so an unchanged value saved under earlier
  rules (such as a height without posture) does not block correcting another
  measurement; changing that value requires the current rules.
- A changed visit version requires cancellation/review before resubmission.
  Failed writes retain the draft. An unconfirmed connection failure requires
  reloading and reviewing the server record rather than blindly resubmitting.
