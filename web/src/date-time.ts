/** Every date shown together with a time is joined by a middle dot, system-wide. */
export const DATE_TIME_SEPARATOR = " · ";

export function joinDateTime(date: string, time: string) {
  return `${date}${DATE_TIME_SEPARATOR}${time}`;
}

/** Formats the date and the time separately so the locale's own joiner ("," / "،") never appears. */
export function formatDateTime(
  value: Date,
  locale: string,
  {
    dateStyle = "medium",
    timeStyle = "short",
    timeZone = "Africa/Cairo",
  }: Pick<
    Intl.DateTimeFormatOptions,
    "dateStyle" | "timeStyle" | "timeZone"
  > = {},
) {
  return joinDateTime(
    new Intl.DateTimeFormat(locale, { dateStyle, timeZone }).format(value),
    new Intl.DateTimeFormat(locale, { timeStyle, timeZone }).format(value),
  );
}
