/** Only settings forms participate; clinical workflows own their drafts. */
export function hasUnsavedSettings() {
  return !!document.querySelector(
    '.administration-application form[data-unsaved="true"]',
  );
}

export function confirmLeaveSettings(lang: string) {
  return (
    !hasUnsavedSettings() ||
    window.confirm(
      lang === "ar"
        ? "توجد تعديلات غير محفوظة. هل تريد تجاهلها ومغادرة الصفحة؟"
        : "You have unsaved changes. Discard them and leave this page?",
    )
  );
}

export function settingsFormSnapshot(form: HTMLFormElement) {
  return JSON.stringify(
    Array.from(new FormData(form), ([name, value]) => [
      name,
      typeof value === "string"
        ? value
        : [value.name, value.size, value.name ? value.lastModified : 0],
    ]),
  );
}
