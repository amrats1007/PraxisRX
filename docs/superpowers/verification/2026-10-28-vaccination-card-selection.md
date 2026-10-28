# Vaccination card selection indicator

The shared administration catalog's selected-button rules applied an inset accent to the inner vaccine button. Its RTL rule overrode the component's shadow reset and drew a vertical line over text. Removed vaccine buttons from the two shared selected-item selectors; the outer vaccine card continues to show selection with its border and background. Existing focus outlines remain unchanged.

- Frontend and embedded-server builds, formatting and scoped whitespace checks passed. The existing frontend bundle-size warning remains.
- All four existing Arabic/English compact-card cases passed in Chromium and WebKit. Coverage includes 320px/390px/1440px layouts, selection, long labels, unsaved drafts and list scrolling. Selected Arabic card screenshots were inspected at 320px and 1440px, plus English desktop; the overlapping line is absent.
- Browser evidence: `web/test-results/vaccination-card-selection-20261028/`.

Activated `.local/vaccination-card-selection-20261028/clinic-server.exe` after consistent snapshots and isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed. Verified PID 21192, frontend/health HTTP 200, and served `/assets/index-DllOGMUw.js` plus `/assets/index-BEATI_Ac.css` exactly matching the tested build. Binary SHA-256: `82E8AE7464671CDBF0B21E785EF3E43CBF25AF38665250341AB77E8DC8777AFC`.

Runtime evidence is under `.local/vaccination-card-selection-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
