# Recorded vaccination dialog design

The clinical schedule's recorded-vaccination dialog now presents fields in a compact two-column card grid. The vaccine name occupies a larger full-width card, location receives a teal emphasis, and multiline notes span the available width. Labels are muted and values have a clearer visual hierarchy. All configured fields remain rendered, in their existing order, with preserved wrapping and line breaks. Styling is scoped to this dialog; the shared record renderer only gains a field-ID data attribute.

- Production frontend and embedded-server builds passed. The existing frontend bundle-size warning remains.
- Formatting and scoped whitespace checks passed.
- All eight focused Chromium/WebKit cases passed on the first run, covering Arabic/English clinic and outside records, recorded details, saved notes, draft/save/reload behavior and 390px/1440px layouts. Existing fixtures now include canonical vaccine identity and configured dose amount/unit in returned scheduled records. Phone and desktop dialog screenshots were inspected.
- Browser evidence: `web/test-results/recorded-vaccination-design-20261028/`.

Activated `.local/recorded-vaccination-design-20261028/clinic-server.exe` after consistent snapshots and an isolated preflight. Both retention checks preserved all 82 protected tables, schema, settings, sessions, two accounts, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed.

Verified PID 10572, frontend/health HTTP 200, and served `/assets/index-Cp0JlYHf.js` and `/assets/index-XbRQR92O.css` exactly matching the tested build and containing the scoped dialog design. Binary SHA-256: `59FA339D7708156F5555111720B63F935DD8C6792715A6222F53DCFD910A3BBC`.

Runtime evidence is under `.local/recorded-vaccination-design-20261028/`. Existing clinical records were not edited for testing. No installer, production service, commit or push changed.
