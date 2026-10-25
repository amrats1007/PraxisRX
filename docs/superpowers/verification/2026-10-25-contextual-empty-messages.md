# Contextual empty messages — 2026-10-25

## Delivered

- Replaced the generic Arabic and English no-data placeholder with contextual messages in clinical screens, patient files, guardian views, reception, reports, finance, messages, notifications, and administration settings.
- Added a typed catalogue with 174 bilingual contexts. Direct helper calls and shared `Empty` / `Rows` renderers must select a context, preventing accidental generic fallbacks in new callers.
- Empty searches describe missing matches; missing setup explains the relevant configuration. Clinical messages distinguish unrecorded details from recorded negative assessments. Guardian views describe information available to display rather than claiming restricted or pending records do not exist.
- History with more pages describes the loaded subset and offers older data. Collection refund copy refers to visits in the selected period rather than implying the refund execution date controls the list.
- Existing empty-state markers, compact-summary sizing, draft behavior, diagnosis heading, wrapped room badges, patient selection, permissions, resource paths and data commands remain in place. Queue filters are passed to its message selector without changing request filters.

## Verification

- Production TypeScript/Vite build passed after the review adjustments. Existing large-chunk advisory remains.
- Static TypeScript AST audit found 72 two-argument helper calls, 17 contextual `Empty` renderers, 32 contextual tables and 174 unique bilingual keys. No missing context, duplicate key, parse error or old generic source message remains.
- Scoped Prettier and diff checks passed.
- **86 representative Chromium/WebKit cases passed** across Arabic/English, light/dark themes and mobile/desktop sizes. Coverage includes empty settings, waiting lists, patient contacts, patient-file layouts, family merging, guardian home and financial navigation, clinical summaries and stable patient-switch geometry, missing follow-up configuration, and recorded versus unknown medical assessments.
- **12 additional Chromium/WebKit cases passed** for the final history-pagination, guardian clinical-display and collection-message adjustments, bringing the total to **98 distinct passing cases**. The existing pagination journey now starts with a page containing only the current visit, verifies the loaded-subset message, then loads two older pages and full visit details.
- Arabic mobile dark patient-file and English desktop dark settings screenshots were visually inspected. Empty text stays centered and wraps within its panel.
- Independent domain review identified and resolved selection/filter, pagination and guardian-visibility wording issues. Re-review confirmed the clinical pagination and guardian fixes.

Evidence is under `.local/contextual-empty-messages-20261025/`: original per-domain snapshots, `audit.json`, the representative browser run in `final/`, and targeted review checks in `review-fixes/`.

Verification covers local frontend builds and synthetic browser fixtures. No installer build, clinic-host deployment, version change, or database mutation was performed.
