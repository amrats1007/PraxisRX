# Requested tests on prescriptions

Include the non-cancelled requested tests belonging to the prescription's own visit. The user explicitly selected the current visit rather than all pending patient tests. Print names and optionally the entered request instructions, never results or attachments. Exclude restricted orders from shareable print artifacts.

Use System settings > Print layouts, the existing owner of prescription output. Each layout controls inclusion, placement before medicines/after medicines/after general instructions, optional custom heading, request instructions, numbering/bullets, divider, spacing, font, size, alignment and text direction. Existing published templates keep their current behavior; adding the section requires saving and publishing a revision through the existing workflow.

Approaches considered: a global switch would not support different paper layouts; copying orders into prescription records would become stale. The implementation decision is to resolve visit orders on the server for clinical previews and print issuance, using the same formatting and page allocator. Administration previews use temporary entered examples. No new dependency, schema migration, or clinic-data change is required.

An empty test list adds no heading or blank section. Long content continues across sheets within the existing bounds. Historical prescriptions use their stored visit ID. A record without a visit does not pull patient-wide orders. Stored print artifacts remain immutable when orders later change. Preview context requires clinical/record read permission and a matching patient/visit or saved record.
