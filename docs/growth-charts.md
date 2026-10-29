# Growth charts in PraxisRX

The doctor Growth tab plots ordinary visit observations. It does not create a
second measurement store, calculate a child's percentile/z-score, derive BMI,
or revive the retired growth/report/event endpoints or permission grants.

## Offline references

`web/src/growth-reference-data.json` contains 30 sex-specific LMS tables from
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
- Display ranges cover the age range, recent 12 months, or full reference.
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
- A changed visit version requires cancellation/review before resubmission.
  Failed writes retain the draft. An unconfirmed connection failure requires
  reloading and reviewing the server record rather than blindly resubmitting.
