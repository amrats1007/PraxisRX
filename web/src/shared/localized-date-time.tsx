import { DATE_TIME_SEPARATOR } from "./date-time";
import { fileDate, fileTime } from "../patients/patient-file-date";
import "./localized-date-time.css";

/** Keep numeric dates readable while ordering date/time in the display language. */
export function LocalizedDateTime({
  value,
  lang,
}: {
  value: string;
  lang: string;
}) {
  const date = fileDate(value, lang);
  if (date === "—") return <span>—</span>;
  const direction = lang === "ar" ? "rtl" : "ltr";
  return (
    <time className="localized-date-time" dateTime={value} dir={direction}>
      <bdi dir="ltr">{date}</bdi>
      <span aria-hidden="true">{DATE_TIME_SEPARATOR}</span>
      <bdi dir={direction}>{fileTime(value, lang)}</bdi>
    </time>
  );
}
