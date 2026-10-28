# Clinic services editor

The user requested improvement of Services inside Clinic identity and delegated design decisions with `نفّذ المناسب`.

Improve the existing bilingual service collection within the current administration design. Use a concise summary of total, visible and hidden services, compact service rows with clearly labeled Arabic/English fields, explicit public-visibility wording, descriptive Add service and Remove controls, and an informative empty state. Focus the new Arabic field after adding a service. Retain compact spacing, RTL/LTR, light/dark themes and a stacked mobile layout.

Use the existing grouped-settings approach from the approved administration design. A separate catalog/detail screen adds navigation overhead to this small collection; adding prices, booking links or new service attributes would change the existing data contract and is outside this improvement.

Keep the current CommandForm Edit/Save/Cancel scope and resource/application locks. Keep create, edit and delete grants distinct, including removal of an unsaved row by its creator. Preserve existing service IDs and extension metadata, omit UI-only IDs from new service payloads, and send only the services section with its authoritative version. Retain clinic identity, contacts and branding. No real clinic mutation, installer refresh, version change, dependency change or backend/schema change is required.

Implementation details are delegated to the implementer. The user authorized direct execution; no additional design or execution confirmation is needed.
