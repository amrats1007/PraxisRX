# نظام تصميم موحّد لكل تطبيقات مساحة الإدارة

Date: 2026-10-26
Status: Approved by the user on 2026-10-26: «اعتمد ونفّذ على كل التطبيقات». Implemented. Scoped source, workflow and visual verification completed; the Firefox automation cleanup limitation is recorded in the verification report.

Implementation note: the starting catalog contained 44 applications. A concurrent source change retired the standalone `allergens` application during implementation, leaving 43 active applications. Preserve that independent change; unification and final coverage follow the current active catalog and do not restore the retired route. Historical allergen setting data remains preserved in shared catalog payloads.

## المقصود والنتيجة المطلوبة

طلب المستخدم تحسين وتطوير **كل** تطبيقات مساحة الإدارة، بحيث يشعر عند الدخول إلى أي تطبيق أنه داخل نفس المنتج: نفس الهوية، والروح، وترتيب المعلومات، وطريقة التعامل مع العناصر المشتركة. المطلوب معالجة شاملة، بدل الحاجة إلى طلب تحسين كل تطبيق منفردًا.

المقترح هو تطوير الهوية الموجودة: خطوط عربية وإنجليزية واضحة، لون الإدارة الحالي، أسطح هادئة، حدود خفيفة، وأيقونات Lucide. تتشارك التطبيقات نفس المكوّنات والقواعد، ويختلف محتواها بحسب وظيفتها.

This document records the unified design approved by the user for all 44 administration applications.

## Evidence from the starting source

- At the starting audit, `web/src/administration-model.ts` registered 44 applications in eight groups; `web/tests/administration-applications.spec.ts` independently listed the same public directory. The current 43-application inventory below retains the concurrent retirement recorded above.
- `administration-application.tsx` already shares breadcrumbs, the PageHeading banner, section navigation and access boundaries. Most inconsistency is inside the body.
- `workspace-shell.css` currently normalizes body card shadows and action gaps, but does not define a complete shared content system.
- Vitals, medications, examination and medical history use different list/editor widths, row anatomy, selection styles and spacing. Diagnoses/allergens/investigations still use repeated inline editors.
- Finance, inventory and reports largely use generic `Card`, `Rows` and `CommandForm`; print templates, notifications and system health have separate richer interfaces.
- `Stock` uses a two-column wrapper for independent products/receipts views even when only one child is present. The result can reserve unused horizontal space.
- Report filters fetch immediately when the dates change. This behavior must remain explicit and consistent with the current workflow.
- Some existing selectors also style doctor/clinical screens. In particular `examination-settings.css` mixes administration builder and encounter entry rules; `.clinical-history-row` is shared by catalogs, patient demographics and clinical history. New administration rules must be scoped.
- The worktree contains substantial pre-existing changes. Implementation must preserve them and evaluate changes against the starting state.

## Approaches

1. **Shared administration components and patterns — recommended.** Preserve the existing palette, shell, routes and workflows; establish a small set of shared content primitives and migrate every application to them. This directly addresses recurring divergence. It requires more work than a stylesheet pass, but future changes can improve all consumers together.
2. **A visual stylesheet pass only.** Faster and useful as a migration aid, but it cannot reconcile inconsistent content structure, selection state or placement of actions. It is insufficient as the final result for this request.

A new unrelated visual identity and 44 independent redesigns work against the stated goal and are excluded. The recommendation is approach 1, with scoped CSS used to support the migration.

## Visual contract

- Retain the existing administration accent through `--workspace-accent`, current theme colors, Noto Sans Arabic / Inter, and Lucide icons.
- Use the existing design tokens for font sizes, 4/8/12/16/24/32 px spacing, 48 px inputs, 44 px main action targets and 12 px cards. Compact controls may use the existing 40 px token where density requires it.
- Use one panel anatomy: optional title/description, optional contextual actions, body, and a predictable form action area. Avoid decorative nested cards for ordinary field grouping.
- Use one search/filter toolbar anatomy, one selected state, one status vocabulary, one empty state anatomy and one alert hierarchy.
- Keep one clear application title. Show subsection headings when they explain distinct content; suppress repeated copies of the same title.
- Reuse one section navigation style for application sections and relevant internal subviews. Preserve navigation semantics; do not label navigation links as ARIA tabs unless the associated tab behavior is implemented.
- Primary actions use the administration accent. Secondary actions use a neutral surface. Destructive actions use the existing danger color and explicit localized labels. Do not use color alone to convey state.
- Preserve current permission visibility rules: a control may be absent or disabled according to its existing access policy. Unification does not grant access or force every state to display an identical button set.
- Use logical CSS properties for RTL/LTR. Arabic is the primary reading flow, with English values, codes, units, addresses and numeric fields retaining their correct text direction.
- Maintain visible keyboard focus, labeled fields, readable wrapping, adequate contrast and reduced-motion support. Status and selection must have text/semantic cues as well as color.

## Three shared content patterns

### 1. Catalog or record list with details

For medication/clinical catalogs and accounts/roles where a selected item is edited:

```text
Application banner and section navigation
Contextual summary, when real data supports it
----------------------------------------------------
Search + list actions  | Selected item title + status
Selectable item list   | Grouped, labeled fields
Selection + item state | Contextual actions / guidance
----------------------------------------------------
Actions belonging to this form and its current state
```

Use a shared list/editor layout with a consistent bounded list column, selected indicator, item name/metadata hierarchy and an explicit no-selection state. On narrow screens stack content without page overflow; keep the selected item and editor context understandable. Specialized nested content such as medication doses, examination choices and vaccine schedules remains available.

Do not impose a selected-record model on small settings that are naturally edited together. Repeated editable collections may use the shared collection row pattern within one form, with consistent add/remove controls.

### 2. Grouped settings form

For identity, security, workday/booking, capacities, workflow rules, payment channels and backup configuration:

- Begin with a concise description only where it adds information beyond the application banner.
- Group related fields with section headings and muted help text; use one consistent grid and spacing scale.
- Make the current mode understandable: view, edit, unsaved draft, saving, saved or error. Continue using the existing form-state infrastructure and authoritative versions.
- Place Edit/Save/Cancel consistently for each independent form. Keep all actions explicitly associated with that form; do not move a submit button away from its form without an explicit form association.
- For long forms, keep actions reachable without a sticky overlay obscuring inputs or focused controls. Account for the existing system header and footer when using sticky positioning.
- Shared setting keys continue to retain fields owned by sibling applications. Vitals sections continue to share their existing draft/save scope.

### 3. Operational table, report or status view

For financial activity, stock, reports, backup status and system health:

- Use one toolbar pattern for current search, date filters and available actions.
- Use shared table surfaces, header cells, row density, localized numeric alignment, selection and empty/loading/error states.
- Wide tables may scroll inside a labeled region. The document itself must fit the viewport.
- Single-purpose product and receipt forms occupy the available content width; no empty grid tracks.
- Preserve report date semantics, immediate fetch behavior, exports, financial units, inventory units and existing drilldowns.
- Summaries must use actual available data; do not invent dashboard metrics or fetch extra protected resources for decoration.
- System health can retain status groups and storage gauges using the common panel and status primitives.

## Dialogs and specialized views

- Use the existing modal mechanism with consistent title, description, body spacing and action order, while preserving focus management and permission checks.
- Propagate administration design scope to dialogs rendered through portals. A descendant-only `.administration-application` selector alone will not style a portal mounted elsewhere.
- Print templates retain their paper-white, mm-based document preview, image/reference handling, scrolling and physical-test/publication sequence. Common editor chrome may change; printed document layout and renderer behavior are outside the redesign.
- Notifications retain rule/category/account/channel distinctions, delivery history, local preview and effective-state messaging; unify presentation without flattening these workflows.
- Recovery, restore, export and secret configuration retain their current disclosures and verification steps. Visual redesign does not execute these operations.

## Exhaustive coverage

Every listed application and its existing child sections must be checked. Completion cannot be based only on a representative sample.

| Group | Applications | Main shared pattern |
| --- | --- | --- |
| Clinic & booking (6) | `clinic`, `hours`, `visit-types`, `registration-sources`, `daily-capacity`, `portal-capacity` | Grouped settings and repeated collection rows |
| Team & security (4) | `team`, `administrators`, `roles`, `security` | List/details and grouped settings |
| Clinical setup (9 active) | `vitals`, `growth-standards`, `medications`, `examination`, `medical-history`, `allergy-conditions`, `vaccinations`, `diagnoses`, `investigations` | List/details and specialized configuration |
| Workflow & policies (2) | `policies`, `notifications` | Lists/details and grouped settings |
| Financial administration (5) | `payment-channels`, `payments`, `charges`, `refunds`, `refund-policy` | Tables, independent forms and grouped settings |
| Inventory (6) | `products`, `stock-receipts`, `containers`, `stock-reconciliation`, `stock-movements`, `expiry-alerts` | Tables/forms and grouped settings |
| Reports (5) | `report-visits`, `report-queue`, `report-finance`, `report-clinical`, `report-stock` | Filters/results |
| Documents & data protection (6) | `print-templates`, `backups-local`, `backups-cloud`, `recovery-package`, `backup-export`, `system-health` | Grouped settings, editor/preview and status views |

The current total is **43** active applications, following the concurrent retirement recorded above (44 at the starting audit). No growth functionality is added: `growth-standards` was already present in the current catalog and route. Preserve the current implementation rather than restoring retired clinical growth workflows.

## Implementation boundaries and ownership

- Extend the administration shell deliberately and introduce reusable administration primitives and a scoped stylesheet, rather than append broad overrides to unrelated global UI.
- Keep `Card`, `Rows`, `CommandForm`, `SavedSettingBoundary`, `ApplicationScope`, mutation boundaries and data-lock behavior authoritative. Adapt their composition or administration context as needed; do not duplicate their data/permission logic.
- Migrate app-specific CSS values to shared tokens, retaining only layout rules justified by specialized content. Remove obsolete administration-specific rules when migrated so import order does not become the design system.
- Do not change endpoints, database schema, setting keys, payload semantics, role/application grants, locks, optimistic versioning, clinical calculations, money conversion, inventory reconciliation, printing or notification delivery.
- Do not add applications, new business features or dashboard metrics. Do not remove existing functionality.
- Do not edit reception/doctor/guardian presentation incidentally through shared selectors.
- Preserve the distinct medication catalog/item lock scopes; medical-history/allergy field partitions; official read-only growth references; ordered definitions and unknown extension fields. Account and role forms retain their existing access matrices and account creation/recovery behavior.
- Preserve financial request isolation, minor-unit calculations and refund gates; stock lot/quantity/reason rules and selected container versions; notification effective-state rules; cloud secret handling; health refresh/staleness and certificate confirmation gates.
- Preserve pre-existing uncommitted work. No commit, push, installer rebuild or production/data operation is implied by design approval.

## Acceptance and verification

1. Maintain a coverage checklist for every current ID and child section, noting the shared pattern and any justified specialist surface (43 active applications at completion).
2. Verify every current canonical route, directory/search, section navigation and browser back/refresh with synthetic fixtures and existing permission checks.
3. Review every application at desktop size and every layout pattern at 320/390/768/1440 px, Arabic/English and light/dark. Add per-app narrow-layout checks for existing data-heavy tables and special editors; review all changed dialogs.
4. Exercise the meaningful workflow for each edited family: search/select/add/edit/save/cancel, retained hidden setting fields, shared drafts, selection after save, errors, loading, empty data and long content.
5. Run the production TypeScript/Vite build and relevant existing suites for administration applications, settings preservation, application access, headings, forms, catalogs, notifications, finance, stock and printing. Add targeted regression cases for newly changed behavior or observed layout defects; avoid tests that merely mirror class names.
6. Confirm no protected resource fetch or mutation occurs merely to render decorative summaries. Test read-only/closed/offline access behavior using existing fixtures.
7. Record actual screenshots and results in a verification document. Report pre-existing failures separately; do not describe focused tests as whole-system or clinic-device acceptance.
8. Finish with an independent code/visual review against this contract and the full application coverage checklist. A shared header alone does not satisfy completion.

## Proposed choices left to implementation

Exact component names, small responsive breakpoints, whether a particular compact collection uses list/details or repeated rows, and technically safe action placement are implementation choices within this contract. Preserve recognizable existing arrangements where they already meet the common system. Any material functional or identity change requires a new explicit request.

