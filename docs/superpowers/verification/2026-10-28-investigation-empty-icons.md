# Investigation empty-state icons

Removed the two decorative icons inside the ordered and external test results empty states in the clinical workspace, as marked in the user's screenshot. Removed their unused CSS rule. Section headings, empty-state messages and data behavior remain unchanged.

- Frontend and embedded-server builds passed; the existing frontend bundle-size warning remains.
- All four existing Arabic investigations workspace cases passed in Chromium and WebKit at 390px and 1440px. These cover populated results, empty states, capture forms and overflow. Inspected the desktop empty-state screenshot; both marked icons are absent.
- Formatting passed. Browser evidence: `web/test-results/investigation-empty-icons-20261028/`.
- Activated `.local/investigation-empty-icons-20261028/clinic-server.exe`, PID 3976, after consistent backups and isolated preflight. Both retention checks verified unchanged schema and all 82 protected tables, including settings, sessions, two users, thirteen patients and eighteen visits. Runtime key, integrity and foreign keys passed.
- Runtime and served-asset verification: `.local/investigation-empty-icons-20261028/served-verification.json`. Binary SHA-256: `249B7B212417FA9DB4D4A711AC04790B39414FCA47D24B1E1531C8BF5E26967B`.

No clinical records were edited for testing. No installer, production service, commit or push changed.
