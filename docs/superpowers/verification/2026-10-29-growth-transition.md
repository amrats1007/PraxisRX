# Growth reference transition annotation — 2026-10-29

## Requested result

Mark and explain the 24-month transition on length/height and BMI charts while preserving the original reference values.

## Implementation

- GrowthPlot shows a dotted guide at the exact 24-month x coordinate, a visible age label, and an Arabic/English explanatory note linked through `aria-describedby`.
- The annotation requires the matching WHO table pair for the metric and sex, with both sides of 24 months in view. Height additionally requires recumbent/standing metadata. It is not inferred for custom WHO copies, CDC BMI, other metrics, or clipped infant/recent viewports.
- The reference curves and their paths/scales remain unchanged. The marker is layered above curves/trajectory and below measurement circles. Its transparent hit area prevents label/guide clicks from previewing an edit, including at a curve intersection.

## Verification

- Initial RED reproduced the absent transition marker.
- Review RED reproduced a curve-intersection click changing an unsaved height preview from 83 to 87.9; the marker layering/hit area corrected it. Follow-up independent review found no remaining actionable findings.
- `npm.cmd run build -- --outDir ../.local/growth-transition-20261029/final-dist` passed. Final assets: `index-BGWjwVN3.js`, `index-Dl3gErvE.css`. Existing bundle-size advisory remains.
- Reference/model tests: **54 passed (3.5s)** in `growth-model.spec.ts` and `growth-standards-model.spec.ts`.
- Final focused Chromium browser checks: **8 passed (52.9s)**, including Arabic/English annotations, marker position, accessible description, label/intersection clicks in edit mode, unchanged measurements/no writes, custom/CDC/range exclusions, existing curve geometry and save/read-only behavior.
- An earlier browser run had 7 passes and one test-setup failure: switching metrics reset its viewport to the age range ending at 24. The exclusion test now explicitly selects the full reference before expecting the transition; no product behavior was changed for this test correction.
- Inspected Arabic light and English dark screenshots at 1440px/390px for both metrics. Caption wraps without page overflow; label stays within the plot. Evidence: `.local/growth-transition-20261029/final-browser-checks/`.
- Prettier and focused `git diff --check` passed.
- `growth-model.ts` and `growth-reference-data.json` have no Git diff. The reference data SHA-256 before and after is **B34A28DFF65B069E7ACE56DE356DA1F5412C2D678CF8A9F458DB74835710A17F**.

Verification used an isolated compiled build and synthetic browser fixtures. This focused follow-up was verified on Chromium; it does not supersede the Firefox/WebKit limitations recorded in the earlier workspace verification. No clinic data, installer or deployment was changed.
