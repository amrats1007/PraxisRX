# Patient profile edit action at the bottom

Moved the existing Edit action to the bottom of the selected patient's Basic details card using the existing flex column: `margin-block-start: auto` and `flex-shrink: 0` on `.patient-directory-profile-header`. Contacts remain before the action. When content exceeds the card, the normal card scrolling remains available; no fixed overlay or extra height was introduced.

The button, permissions, edit/save flow, and previous-visits tab are unchanged. The shared directory styling applies in reception and physician patient views.

Verification: production build and formatting passed; scoped whitespace check passed. **10 Chromium/WebKit cases passed** across Arabic/English and 390/1440px. Existing profile cases now also assert that the action container reaches the card's inner bottom, while preserving its width and contact ordering. Edit/save, tab changes, equal panel heights, and read-only access remain covered. Active Vite CSS returned HTTP 200 with the footer margin.

Evidence: `.local/patient-edit-footer-20261027/` and `web/test-results/patient-edit-footer/`. No backend restart, stored-data change, installer build, or version change was required.
