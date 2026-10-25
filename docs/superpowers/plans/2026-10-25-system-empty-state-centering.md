# System empty-state centering

The user requested horizontal and vertical centering of the existing “لا توجد بيانات...” message throughout the system. Reuse its Arabic/English text and keep populated content, permissions, loading/error states and print layout intact.

- Audit direct JSX placeholders and shared renderers, including computed clinical summaries, table cells and grouped states with icons/actions.
- Apply one explicit presentation marker and shared screen stylesheet. Empty regions fill their available content area; compact summary values retain their existing row geometry. Preserve table semantics and group accompanying controls.
- Reproduce a left-aligned placeholder with browser geometry, then check both axes in settings, reception and patient files. Verify clinical summaries, merge family states, populated-content behavior, mobile/RTL/dark mode, formatting and the production build.

Completed. Verification: [system empty-state centering](../verification/2026-10-25-system-empty-state-centering.md).
