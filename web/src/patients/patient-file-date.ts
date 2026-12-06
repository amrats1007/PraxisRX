import { numericDate } from "../clinic-settings/clinic-date";
import { joinDateTime } from "../shared/date-time";
export function fileDate(value: string, lang = "en") {
  if (!value || Number.isNaN(new Date(value).getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((p) => p.type === name)?.value;
  return numericDate(`${part("year")}-${part("month")}-${part("day")}`, lang);
}
export function fileDateTime(value: string, lang: string) {
  const date = fileDate(value, lang);
  if (date === "—") return date;
  return joinDateTime(date, fileTime(value, lang));
}
export function fileTime(value: string, lang: string) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
