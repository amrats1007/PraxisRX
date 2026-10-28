# System field placeholders

Audit all JSX field declarations and configured field renderers across staff, guardian and public/setup flows. Every text-like input and textarea must have a meaningful placeholder, retaining existing custom examples and copy. Shared Field derives a default from its visible label and input type; native fields use the same pure helper with their existing localized label. Search prompts must not repeat Search/Search or بحث/بحث. Do not use internal database names as user-facing hints.

Replace bare dash/empty select prompts with a localized Choose label where there is already an empty option. Preserve meaningful All/None/No role choices and every option value, disabled/hidden state and selected default. Controls without placeholder support (checkbox/radio, file, range/color, hidden/buttons and native date/time/month/week) retain native affordances and accessible labels; do not invent fake values or add options to populated selects.

No DOM placeholder injection, value mutation, validation/default/autofill changes, API changes, extra form layout or date parsing. Keep the existing placeholder-direction observer and keyboard/read-only behavior. Preserve prior workspace changes, clinic data, release version and installers.
