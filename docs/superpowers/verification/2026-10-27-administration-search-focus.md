# Administration search focus

Reproduced the screenshot's inner rectangle in the existing directory-search browser flow. The search wrapper already has a `:focus-within` outline, while the administration-wide `:focus-visible` rule also outlines its inner text input. Editable inputs can match `:focus-visible` after pointer interaction, producing both outlines.

Added a scoped exception in `web/src/administration-design.css` that removes the inner search input's outline. The wrapper retains its existing focus indicator for pointer and keyboard focus; other administration controls keep their current outlines.

`npm run build`, formatting and whitespace checks passed. Frozen assets: `.local/administration-search-focus-20261027/dist/`, `index-BcHqZaVU.css` and `index-BNa2EG5h.js`. The existing directory-search regression passed in Chromium and WebKit (**two passed**), including filtering, the no-match state and clearing the search to restore all 43 applications. No test source was added or changed for this narrow CSS fix.

Visually compared the focused search before and after through the captured browser traces. Evidence: `.local/administration-search-focus-20261027/before.png`, `after-chromium.jpeg` and `after-webkit.jpeg`. Traces are under `web/test-results/administration-search-focus-{before,after}/`. The updated scoped rule is served by the existing frontend at `http://localhost:5173/` with HTTP 200. This was a frontend-only change using synthetic browser fixtures; backend processes, stored data, keys, version and installers were unchanged.
