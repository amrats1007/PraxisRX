export function fileDate(value: string) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((p) => p.type === name)?.value;
  return `${part("day")}/${part("month")}/${part("year")}`;
}
export function fileDateTime(value: string, lang: string) {
  const date = fileDate(value);
  if (date === "—") return date;
  return `${date} ${fileTime(value, lang)}`;
}
export function fileTime(value: string, lang: string) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
