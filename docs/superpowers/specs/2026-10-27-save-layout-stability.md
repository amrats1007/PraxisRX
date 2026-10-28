# Stable page layout during saving

Saving must not temporarily move the page or its active form up/down. Reproduce the reported diagnosis save, then fix the shared source of displacement wherever it is used. Delayed loading feedback must stay outside document flow both before and after its presentation delay. Background refresh should retain existing forms and drafts.

Preserve request handling, data-lock checks, authorization, validation, success/error feedback, keyboard operation, navigation and intentional post-save results. Do not compensate for layout defects with an unconditional scroll-to-top or scroll restoration that overrides a user's navigation. Inspect page and dialog contexts, fast/slow reads and create/update saves. Keep unrelated workspace changes, stored records, keys, product version and installers intact.
