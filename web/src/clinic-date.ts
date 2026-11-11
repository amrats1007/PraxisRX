/** Gregorian numeric dates follow the interface language; domain values stay ISO. */
export const clinicDatePattern = (lang = "en") =>
  lang === "ar" ? "YYYY/MM/DD" : "DD/MM/YYYY";
export function validISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function numericDate(value: string, lang = "en") {
  if (!validISODate(value)) return "";
  return lang === "ar"
    ? value.replaceAll("-", "/")
    : `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}
export function parseNumericDate(value: string, lang = "en") {
  const digits = value.replace(/[٠-٩]/g, (d) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(d)),
  );
  const match = (
    lang === "ar"
      ? /^(\d{4})\/(\d{2})\/(\d{2})$/
      : /^(\d{2})\/(\d{2})\/(\d{4})$/
  ).exec(digits);
  if (!match) return "";
  const iso =
    lang === "ar"
      ? `${match[1]}-${match[2]}-${match[3]}`
      : `${match[3]}-${match[2]}-${match[1]}`;
  return validISODate(iso) ? iso : "";
}
