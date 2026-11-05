# Reception guardian portal tabs design

Date: 2026-11-04

## Intent

Split the reception Guardian portal into focused tabs so staff can work on one guardian task at a time instead of scrolling through every workflow on one page.

## Goals and constraints

- Provide one tab for each existing workflow: guardian linking, child registration requests, account recovery, and account creation.
- Keep Arabic and English labels and the portal's existing responsive behavior.
- Keep guardian search available where it is used: linking and account recovery.
- Preserve the current permission checks and API behavior; this is a presentation change.
- Keep inactive panels mounted and hide them accessibly, so switching tabs does not discard entered form data or one-time credentials.

## Approaches

- **Four tabs, one per workflow (chosen by the user):** keeps each task distinct and maps directly to the four existing operations. The tab row takes more room, so it should wrap on narrow screens.
- **Two grouped tabs:** combine linking with child requests, and recovery with account creation. This shortens the tab row but leaves two unrelated tasks together in each panel.

## Design

- Start on the guardian-linking tab.
- Use the existing accessible tab pattern from the patient-file UI, with translated labels, selected state, keyboard navigation, and associated tab panels.
- Put the shared guardian search in the linking and recovery panels. Both use the same search state and paginated results.
- Keep child request review and account creation in their respective panels.
- Show tabs and controls only under the same access checks that currently govern their workflows. Do not change any permission or server rules.
- Let the tab row wrap on small screens, following the existing notification-settings tab style.

## Non-goals

- No API, backend, permission catalog, or guardian workflow changes.
- No new guardian operations or changes to existing application navigation.

## Acceptance

- Each workflow appears in its own Arabic/English tab, with only the selected panel visible.
- Existing search, pagination, forms, permission boundaries, and entered state continue to work when changing tabs.
- The tab row and panels fit narrow screens without horizontal page overflow.
