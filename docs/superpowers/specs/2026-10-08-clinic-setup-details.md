# Clinic setup details

The user requests multiline Arabic/English specialty and qualifications, multiline clinic address with an optional Google Maps link, multiple typed phone numbers, weekday-specific opening/closing times, height before temperature in intake selection, automatic first consultation names, clearer labels, and stable footer placement.

Persist specialty and address newlines in the existing clinic JSON. Add `mapsUrl` and `phones` (`number`, `kind`, optional `label`), while retaining the first number in legacy `phone`. Accept HTTPS location URLs without credentials; no external service request or map embedding is required. Phone kinds are mobile, landline, WhatsApp and other, with an optional custom label.

Add `weeklyHours` entries (`day`, `opens`, `closes`, Sunday=0). A nonempty list is authoritative; omitted days are closed. Absent weekly hours retain legacy days/opens/closes behavior. Preserve the existing same-day closing-after-opening rule, scheduled-end booking and attendance-time charging. Settings JSON requires no database migration.

Initial setup creates one stable UUID visit type named `كشف` / `Consultation`. The user enters its ordinary/urgent duration and fees. Existing visit IDs and additional settings types remain unchanged. Height moves before temperature; required weight/temperature defaults stay the same.

Shared Setup/Settings editors support both languages, themes, keyboard input and small screens. Public/login contact display preserves newlines, shows typed contacts, safe location links and weekly hours. Optional print template clinic fields use saved defaults and preserve line breaks. Published templates gain no new mandatory fields.

The footer remains in normal document flow. Short pages fill the viewport before the footer; long pages place it after the content without covering controls. Copyright text and the previous license-link/favicon decisions remain intact.

Validation uses synthetic isolated data, full Go/browser checks and both canonical Windows installer architectures. Version remains 1.0.0. No services, real clinic data, authentication defaults or target-host storage policies change.
