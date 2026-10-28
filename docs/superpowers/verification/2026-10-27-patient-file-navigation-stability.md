# Patient-file navigation stability

The Visits tab now remains mounted after its first authorized opening, retaining the selected category and page when the user returns from Patient details. It stays subscribed to live updates and reconnect refreshes. Selecting another patient or changing the access revision creates a new panel; retained results are also discarded after a failed read.

Filter changes retain the current read-only page while its replacement loads, with pagination disabled during the request. Initial pagination waits for both the history response and measurement definitions. Each page still contains at most ten records. The tab content reserves enough space below the current viewport position to prevent document scroll clamping; filter changes no longer trigger a post-load scroll. Unchanged visit tables reuse their rendered details instead of repeating layout measurements during request-state updates.

Verification on the final frozen build:

- `npm run build`, scoped Prettier checks and diff whitespace checks passed.
- All **71** patient-file Chromium cases and **12** shared patient-directory Chromium cases passed. **10** WebKit cases passed for delayed loading, filters, tab retention, error recovery, patient switching and combined pagination.
- Before the fix, the delayed-read regression reproduced premature pagination, disappearance of existing cards, a 275px scroll change on opening Visits, and a 388px change on filtering. The final Arabic/English desktop and mobile samples recorded **0px** scroll movement in both engines, including separately delayed history and measurement-definition responses.
- Returning to Visits caused no extra history request; a live booking update still reached the retained panel while Patient details was visible. Failed reads did not revive obsolete rows during the next filter request, and changing patients discarded the previous patient's retained panel.
- Reviewed final Arabic desktop and 320px Visits screenshots. An intermediate WebKit pagination timeout was investigated before adding reuse of unchanged detail tables; final pagination checks passed.

Evidence and the authoritative frozen assets are under `.local/patient-file-navigation-stability-20261027/`, including `dist-confirmed/`, source hashes, final Chromium logs, browser artifacts and scroll measurements. These are synthetic browser checks; no backend or clinic data changes, installer rebuild, or clinic-device deployment was performed.
