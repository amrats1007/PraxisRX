type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isField(target: EventTarget | null): target is Field {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

function fieldLabel(field: Field) {
  const raw =
    field.getAttribute("aria-label") ||
    field.labels?.[0]?.querySelector("span")?.textContent ||
    field.labels?.[0]?.textContent ||
    "";
  return raw.replace(/\s*\*\s*$/, "").replace(/\s+/g, " ").trim();
}

/** Speaks the browser's own failure in the workspace language. */
function genericMessage(field: Field, ar: boolean) {
  const v = field.validity;
  const label = fieldLabel(field);
  const named = (arText: string, enText: string) =>
    label
      ? ar
        ? `«${label}»: ${arText}`
        : `${label}: ${enText}`
      : ar
        ? arText
        : enText;
  if (v.valueMissing)
    return named("هذا الحقل مطلوب.", "This field is required.");
  if (v.badInput || v.typeMismatch || v.patternMismatch)
    return named("أدخل قيمة صحيحة.", "Enter a valid value.");
  if (v.rangeUnderflow && "min" in field)
    return named(
      `أقل قيمة مسموحة هي ${field.min}.`,
      `The minimum allowed value is ${field.min}.`,
    );
  if (v.rangeOverflow && "max" in field)
    return named(
      `أكبر قيمة مسموحة هي ${field.max}.`,
      `The maximum allowed value is ${field.max}.`,
    );
  if (v.stepMismatch)
    return named(
      "أدخل قيمة بخطوة صحيحة.",
      "Enter a value that matches the allowed increment.",
    );
  if (v.tooShort && "minLength" in field)
    return named(
      `أدخل ${field.minLength} أحرف على الأقل.`,
      `Enter at least ${field.minLength} characters.`,
    );
  if (v.tooLong && "maxLength" in field)
    return named(
      `أدخل ${field.maxLength} أحرف على الأكثر.`,
      `Enter at most ${field.maxLength} characters.`,
    );
  return field.validationMessage;
}

export function validationToastMessage(field: Field) {
  if (field.validity.valid) return "";
  const ar = document.documentElement.lang === "ar";
  return field.validity.customError
    ? field.validationMessage
    : genericMessage(field, ar);
}

/**
 * Replaces the browser's native validation bubble with the system toast for
 * every form in the application. Forms set their own messages with
 * setCustomValidity (often from an `invalid` handler), so the message is read
 * after the event finishes dispatching; a submit that fails on several fields
 * announces only the first one and moves focus to it.
 */
export function installValidationToasts(
  notify: (message: string) => void,
): () => void {
  let pending: Field[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    const fields = pending;
    pending = [];
    const field = fields.find((item) => item.isConnected && !item.validity.valid);
    if (!field) return;
    const message = validationToastMessage(field);
    if (message) notify(message);
    if (document.activeElement !== field && !field.disabled)
      field.focus({ preventScroll: false });
  };
  const invalid = (event: Event) => {
    if (!isField(event.target)) return;
    event.preventDefault();
    pending.push(event.target);
    if (timer === undefined) timer = setTimeout(flush, 0);
  };
  window.addEventListener("invalid", invalid, true);
  return () => {
    window.removeEventListener("invalid", invalid, true);
    if (timer !== undefined) clearTimeout(timer);
  };
}
