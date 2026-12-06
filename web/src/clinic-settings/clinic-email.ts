import type { Row } from "../shared/api";
import type { Lang } from "../shared/i18n";

export function clinicEmails(current: Row = {}): string[] {
  if (Array.isArray(current.emails))
    return current.emails.filter(
      (email: unknown): email is string => typeof email === "string",
    );
  return typeof current.email === "string" && current.email
    ? [current.email]
    : [];
}

export function validClinicEmail(email: string): boolean {
  return (
    email.length <= 254 &&
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/.test(
      email,
    ) &&
    !email.startsWith(".") &&
    !email.includes("..") &&
    !email.includes(".@")
  );
}

export function clinicEmailValue(drafts: string[], lang: Lang, current?: Row) {
  const emails = drafts.map((email) => email.trim()).filter(Boolean);
  if (emails.length > 20 || emails.some((email) => !validClinicEmail(email)))
    throw Error(
      lang === "ar"
        ? "أدخل بريدًا إلكترونيًا صالحًا لكل عنوان، بحد أقصى 20 عنوانًا."
        : "Enter a valid email address in each field, up to 20 addresses.",
    );
  // An unchanged legacy address does not migrate unrelated contact settings.
  if (
    current &&
    !Array.isArray(current.emails) &&
    emails.length <= 1 &&
    (emails[0] || "") === String(current.email || "").trim()
  )
    return { email: current.email };
  if (!current && !emails.length) return {};
  return { emails, email: emails[0] || "" };
}
