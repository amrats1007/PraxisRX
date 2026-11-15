/** Only settings forms participate; clinical workflows own their drafts. */
export function hasUnsavedSettings() {
  return !!document.querySelector(
    '.administration-application form[data-unsaved="true"]',
  );
}

let pending = false;
export async function confirmLeaveSettings(lang: string): Promise<boolean> {
  if (!hasUnsavedSettings()) return true;
  if (pending) return false;
  pending = true;
  try {
    return await new Promise<boolean>((resolve) => {
      window.dispatchEvent(
        new CustomEvent("praxisrx-confirm-leave-settings", {
          detail: { lang, resolve },
        }),
      );
    });
  } finally {
    pending = false;
  }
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
