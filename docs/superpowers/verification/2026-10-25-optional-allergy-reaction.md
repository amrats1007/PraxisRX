# Optional Allergy Reaction

Date: 2026-10-25

The allergy reaction field is optional. Required markers, HTML validation and add-row gating now depend on the allergen name only. The backend accepts missing, empty and whitespace-only reactions on section creation and revision. Allergen names remain required; chronic-condition requirements and independent section saves remain in place.

Regression tests failed first for the required reaction marker in both languages and `allergy_reaction_required` on the API. After the change, the focused clinic tests passed (17.949s), including missing/blank reaction create and update, required names, independent sections, stale versions and preserved profile revisions.

The browser tests cover adding and saving two allergies with empty reactions while rejecting missing/whitespace names and blocking an extra row until the names are complete.

Web production build passed (JavaScript `index---OYAfvM.js`, unchanged CSS `index--_tD1r4A.css`); only the existing bundle-size advisory remained. All 10 focused Chromium browser cases passed (45.3s), including the bilingual allergy/condition required-row tests and independent section/create-only regressions. Prettier and the scoped diff whitespace checks passed. The development executable built successfully.

Local activation passed an isolated preflight and post-start retention comparison of 82 protected tables: no data changes, 2 accounts/7 patients/7 visits retained, settings and runtime key unchanged, integrity OK and zero foreign-key errors. A backup was taken at `.local/allergy-reaction-optional-20261025/pre-restart-20261025184320.db`. The candidate is active, served asset hashes match the verified build, dashboard/Vite returned 200, and unauthenticated staff health returned 401. No sessions were invalidated. Browser tests use synthetic fixtures; this is local development activation.
