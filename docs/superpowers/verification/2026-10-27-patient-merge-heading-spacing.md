# Patient merge heading spacing — 2026-10-27

The merge application overrode the reception shell's top padding to 10px. Removed only that declaration from `patient-merge.css`, allowing the existing shared responsive spacing to apply. Bottom spacing, page contents and merge behavior are unchanged.

Measured the distance from the system header's bottom to the page-heading banner's top in the real production build with synthetic API responses:

| Width | Reception / patient file | Merge before | Merge after |
| --- | ---: | ---: | ---: |
| 1440px | 20px | 10px | 20px |
| 390px | 14px | 10px | 14px |

Both Arabic/English and Chromium/WebKit matched across all 24 page measurements; no horizontal overflow. The measurement compared reception, patient file and merge using the same shell, account and viewport. Arabic desktop screenshot visually reviewed. Evidence: `.local/patient-merge-heading-spacing-20261027/{before,after}.json` and screenshots.

`npm run build`, scoped Prettier check and `git diff --check` passed. Development CSS returned HTTP 200 with the top override absent. Final assets: `index-j-8dTEfC.css` and `index-BJwy7crp.js`. Existing bundle-size advisory remains.

Existing merge comparison layout checks: **12 passed** across Chromium/WebKit at 1487px, 768px, 390px and 320px, including Arabic/English and light/dark variants. These open and review the selected pair, retain confirmation controls and check for horizontal overflow without submitting a merge. Artifacts: `web/test-results/patient-merge-heading-spacing/`.

No backend, clinic-data, release-version or installer change. Verification uses local synthetic browser fixtures; no clinic-device deployment is claimed.
