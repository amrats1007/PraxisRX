# Patient details: inline values and organized contacts

The patient details tab now places each label beside its value. Contact cards use four aligned rows (name, relationship, phone, address), subtle dividers, and a softly highlighted name row. Values can wrap within their column on narrow screens.

Only `web/src/patient-file-tabs-design.css` changed for this follow-up. Data sources, labels, contact counts and order, read-only behavior, and explicit LTR values remain unchanged.

## Verification

- `npm run build` passed; generated assets: `index-D9mh3mT4.css`, `index-WLFXqewR.js`.
- Existing patient-file tab cases passed: 10 total across Chromium and WebKit, covering Arabic at 1440/390/320px and English at 1440px dark / 390px light. They check original data, contact labels and values, directions, tab access, absence of writes, and viewport overflow.
- Reviewed the Arabic desktop and 320px screenshots and English dark desktop screenshot. Labels and values share each row; contact details remain legible and ordered.
- Prettier check passed. The active Vite server returned HTTP 200 for the updated stylesheet and included both the inline grid and contact dividers.

Artifacts: `.local/patient-details-inline-20261027/dist-final`, `.local/patient-details-inline-build.log`, and `web/test-results/patient-details-inline/`.

This is a frontend source/build and fixture-browser verification. The backend was not restarted and installers were not rebuilt for this CSS-only follow-up.
