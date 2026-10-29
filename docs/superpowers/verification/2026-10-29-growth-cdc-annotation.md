# CDC growth reference annotations — 2026-10-29

## Scope

Extended the 24-month explanations to CDC using its own reference metadata:

- CDC length/height uses the same-sex recumbent/standing table pair and explains the approximately 0.8 cm reference difference when both sides of 24 months are visible.
- CDC BMI marks the **start** of its reference at 24 months, including when that boundary is the left edge of the chart. It does not invent an infant BMI table, a step or a recumbent-to-standing BMI transition.
- The infant encounter's existing unavailable-age message now explicitly states CDC BMI's minimum age. Editing remains unavailable there.
- Official annotations are not inferred for custom CDC copies; viewports starting after the boundary omit the BMI start marker. WHO behavior is retained.

The copy was checked against [CDC methods and development](https://www.cdc.gov/growthcharts/2000GrowthChart-US.pdf) (length/stature difference) and [CDC data files](https://www.cdc.gov/growthcharts/cdc-data-files.htm) (BMI ages 2–20 years).

## Verification

- RED reproduced the missing CDC height annotation before implementation.
- TypeScript/Vite build passed using the isolated `.local/growth-cdc-annotation-20261029/dist` build. Assets: `index-Css5pP-M.js`, `index-BszxXhYN.css`; existing bundle-size advisory remains.
- Reference/model checks: **54 passed (4.1s)**.
- Focused Chromium browser checks: **12 passed (1.3m)**, covering CDC and WHO explanations, exact marker positions, protected marker clicks, raw measurement retention/no writes, custom reference exclusions, infant BMI unavailability, recent range exclusion, existing curve geometry and save/read-only regressions.
- Inspected Arabic light and English dark screenshots at wide/narrow widths. CDC BMI's marker sits at the left reference boundary with a clear start label; no page overflow was reported. Evidence is under `.local/growth-cdc-annotation-20261029/browser-checks/`.
- Independent review found no actionable findings. Prettier and focused `git diff --check` passed.
- `growth-model.ts` and `growth-reference-data.json` have no Git diff. Reference data SHA-256 remains **B34A28DFF65B069E7ACE56DE356DA1F5412C2D678CF8A9F458DB74835710A17F**.

Checks used synthetic fixtures and preserved the original reference values and clinical save behavior. This follow-up was checked on Chromium; it does not supersede earlier Firefox/WebKit verification limitations. No clinic data or deployment was changed.
