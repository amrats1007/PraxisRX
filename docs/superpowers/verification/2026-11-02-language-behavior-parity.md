# Arabic / English behavior parity — 2026-11-02

## Scope and reference

Follow-up to the text/layout audit: compare action availability, access checks,
search matching, duplicate detection, and saved payload semantics for the same
data and grants in both languages. The referenced [chat](thread://01a1992f-5cb4-7f83-bcb2-dc8e0176f7dd?hostId=local)
reported empty clinical summaries offering Details/View only when English
placeholder text overflowed. Its existing placeholder-text fix was inspected.

Reviewed the shared shell/helpers, clinical and prescription flows, reception,
patient files/merge, guardian portal, messaging, finance/reports, administration,
settings, permissions, and notification flows. A TypeScript scan identified 222
locale/presentation-dependent branch candidates across all 271 source TS/TSX
files; source-flow review distinguished label/direction changes from business
decisions. Direction-specific styles were also checked for control hiding.

## Corrections

### Clinical detail actions

`ClinicalSummaryValue` now requires explicit `hasData`, derived by each caller
from its source data and read access. Display text and text overflow cannot
override absent/unavailable data. This covers missing/whitespace values,
permission messages, no-item assessments, and saved content whose wording
happens to match a placeholder. Existing populated-content overflow behavior
and explicit detail actions remain available. Removing source data also closes
an open detail dialog and prevents it reopening automatically on later data.

Clinical result View requires an available current-visit saved result; historical
or unlinked results do not activate an empty current-visit dialog. A legacy test
that explicitly expected opening an empty result dialog was updated to the
requested no-data action rule, retaining its populated-result/read-only checks.
Measurement values `0` and `false` remain populated data.

### Account search

Account search previously indexed only the current interface language's role
and workspace names. The same query could hide matching accounts and their
actions after switching language. Both role-name aliases and both workspace
labels are now indexed, preserving existing status/group filters and grants.

### Test-order duplicate detection

The picker Add path and direct Save-without-Add path previously compared manual
input only with the selected test's display-language name. Entering its other
language's name could create a second test order. Both paths now use the same
normalized exact alias match across Arabic/English names, preserving distinct
manual tests and existing display snapshots/payload structure.

## Verification

- Four new summary availability/lifecycle tests failed before the source fix.
- 40 Chromium/WebKit helper and investigation-selection checks passed, including
  both input languages and both Add/direct-Save paths.
- 16 real-component integration checks passed. Each compares Arabic/English
  action vectors for missing, whitespace, denied access, saved-none, recorded
  without items, historical results, current results, and populated data. They
  exercise real dialogs, `0`/`false`, no protected reads, and no unwanted writes.
- Three dictionary/literal-key/empty-state integrity checks passed.
- Production build passed, including TypeScript and the 31-application catalog.
- Changed source and new/extended focused tests passed formatting/diff checks.
- 20 Chromium/WebKit account and existing production clinical workflow checks
  passed, including search actions, paginated current-visit results, vaccination
  selection, and populated/none allergy and chronic-condition assessments.

All 79 selected checks passed. Larger production workflow checks used the local
15-second assertion / 90-second test budget documented in the preceding audit.

No backend authorization policy, clinic data, installed runtime, or deployment
was changed. Prior local changes, including the independent registration reset
work, were preserved. This is source review plus targeted synthetic-data
verification; it does not claim every possible live-data combination was tested.
