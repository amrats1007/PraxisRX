# Growth workspace verification — 2026-10-29

## Delivered scope

- Saved measurement overview cards with explicit current-visit missing/unavailable states, age/date/unit/posture and raw comparison to a strictly earlier compatible measurement.
- Linked chart/history selection, age/recent-12-month/full-reference ranges and differentiated reference/current/selected/draft states.
- Explicit chart-edit activation; saved overview values stay separate from unsaved previews. Existing observation save/version/permission/closure/network handling is retained.
- Historical missing height posture is described as unrecorded in both history and point details.
- Shared patient-file mode remains read-only; administration reference previews retain their existing GrowthPlot interface defaults.

## Verification setup

Browser fixtures use synthetic data and route the compiled application locally; no clinic API/data or existing browser session is changed.

The first cross-browser attempt was stopped after another concurrent build replaced `web/dist` during a fixture read (`ENOENT dist/index.html`). Final browser checks use an isolated immutable build through `PRAXISRX_E2E_BUILD_DIR=C:\MiskTech\PraxisRX-Pediatrics\.local\growth-workspace-20261029\final-dist`.

## Evidence

- RED confirmed the absent explicit chart-edit control before implementation.
- Overview model RED/GREEN covers historical/future timestamps, missing current values, matching height posture, manual BMI, Cairo calendar days and saved-but-unavailable observations.
- Arabic/English missing-posture detail tests reproduced the incorrect Standing/وقوف fallback before correction.
- `npm.cmd run build -- --outDir ../.local/growth-workspace-20261029/final-dist` passed (TypeScript and Vite). Bundle: `index-BbV6bkZd.js`, `index-Dp6S3T_D.css`. Existing bundle-size advisory remains; the external output folder is intentionally retained.
- Final JavaScript SHA-256: `554F78D36E850306F3CEE001C12C274FE7FA63B0C196678E2ECE70D359E6D603`.
- Model regression: **63 passed (12.8s)** across `growth-overview-model.spec.ts`, `growth-model.spec.ts` and `growth-standards-model.spec.ts`.
- Patient-file regression: **2 passed (2.0m)** on Chromium and WebKit for `clinical-only growth uses visit demographics without a registry lookup or editor`.
- Prettier check passed for all eight changed/new frontend/test files; focused `git diff --check` passed.
- Independent code review found a missing-posture detail fallback; it was reproduced and corrected. Follow-up review found no remaining actionable findings.
- Visual inspection confirmed Arabic light and English dark wide/narrow layouts, clear selection/current states and no page-width overflow. A new RED/GREEN regression preserves the range when the selected history point is already visible.

## Earlier checks and corrections

- Legend marker attributes initially duplicated curve selectors; the two custom-reference browser checks caught this. Legend markers now use `data-legend-percentile`, retaining `data-percentile` for actual curves.
- The rejection-retention test expected a panel-local alert, but the existing operation-feedback helper now renders the same error through a global Toast. The snapshot confirmed the message and retained draft. Its locator now checks the visible page alert while retaining the value/cancellation assertions.
- Firefox could not complete reliably in this environment. The interrupted three-browser run recorded SWGL framebuffer/Windows integration errors and context teardown timeouts in `en official reference is read-only and copying saves an independent custom reference` and `ar clinical Growth uses ordinary visits without legacy growth requests`. This does not establish Firefox acceptance.

## Browser coverage and remaining limitations

The Chromium/WebKit parallel run was interrupted after repeated WebKit failures
before the requested panel mounted. A subsequent serial WebKit smoke also failed
the same two component-readiness checks, unchanged:

- `ar official reference is read-only and copying saves an independent custom reference`
- `en growth overview compares saved measurements while keeping draft previews separate`

The interrupted WebKit run additionally failed these readiness checks:

- `ar clinical Growth uses ordinary visits without legacy growth requests`
- `read-only settings and a closed application keep custom tables inspectable without writes`
- `Arabic growth standards table stays within the page at 768px` and `1440px`
- `ar chart inspection is read-only until chart editing is explicitly enabled`
- `ar growth overview chart and history remain usable on wide and narrow screens`
- `en growth overview chart and history remain usable on wide and narrow screens`

Independent trace review found clinical failures still showing Intake as the
pressed tab and empty patient summaries. The trace contained no
`/staff/growth-standards` request, although GrowthPanel issues that request on
mount. Admin snapshots likewise stopped in shell/loading states before the
settings component mounted. Completed mock API requests returned 200. These
artifacts locate the failures upstream of the new Growth behavior; they do not
establish the underlying scheduling cause conclusively. No timeout increases or
unrelated shell changes were made. Full WebKit and Firefox acceptance remains
unverified.

The independent final Chromium run passed **51 tests (5.4m)** across
`growth-tab.spec.ts`, `growth-tab-availability.spec.ts` and
`growth-standards-settings.spec.ts`, with exit code 0. Together with the model
regression and patient-file checks, **116 test executions passed**. Scope is
focused Growth checks, not the entire application suite.

Final Arabic light and English dark wide/narrow screenshots are under
`.local/growth-workspace-20261029/chromium-final/`; the separately inspected
screenshots under `final-browser-checks/` use the same final build. Browser traces,
failed readiness snapshots and model evidence remain in the adjacent folders.

## Boundaries

No automatic BMI, patient percentile/z-score, clinical classification, reference persistence, new endpoint/schema, installer rebuild, commit or publication is introduced by this task. Unrelated working-tree changes are preserved.
