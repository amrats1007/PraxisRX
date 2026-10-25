# Chronic Condition Free Text

Date: 2026-10-25

The chronic-condition name input no longer references the diagnosis datalist. It remains a required text input; the allergen datalist and the separate diagnosis tab retain their existing behavior. No data model or backend validation change was needed because condition names are already stored as free text.

Validation: the production web build passed (`index-Cl1ThaeM.js`), as did Prettier and the scoped diff check. Both existing Arabic/English condition-row browser cases passed (16.4s), including manual names, required-name validation, add-row gating and saving. No new tests were added for this small attribute change.

The new local development executable is active. Isolated preflight and post-start comparisons verified 82 protected tables with no changes: accounts, patients, visits, settings and runtime key retained; integrity OK and zero foreign-key errors. Backup: `.local/chronic-condition-free-text-20261025/pre-restart-20261025184720.db`. Served JavaScript/CSS hashes match the verified build; embedded frontend and Vite returned 200, and unauthenticated staff health returned 401. No sessions were invalidated.
