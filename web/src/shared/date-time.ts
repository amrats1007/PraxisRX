/** Every date shown together with a time is joined by a middle dot, system-wide. */
export const DATE_TIME_SEPARATOR = " · ";

export function joinDateTime(date: string, time: string) {
  return `${date}${DATE_TIME_SEPARATOR}${time}`;
}

// Clinic wall time for <input type="datetime-local">. The input has no time
// zone, and the browser would otherwise read it in the device's zone: a
// workstation or tablet not set to Cairo would show and save shifted times.
const clinicWallClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function clinicWallParts(instant: number) {
  const parts = Object.fromEntries(
    clinicWallClock
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: String(Number(parts.hour) % 24).padStart(2, "0"),
    minute: parts.minute,
    second: parts.second,
  };
}

/** "YYYY-MM-DDTHH:mm" in clinic time for a stored instant, on any device. */
export function clinicDateTimeInputValue(value: string) {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return "";
  const p = clinicWallParts(instant);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The instant (ISO, UTC) of a clinic wall time from a datetime-local input. */
export function clinicDateTimeInstant(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    value,
  );
  if (!match) return new Date(value).toISOString();
  const [, year, month, day, hour, minute, second = "0"] = match;
  const wall = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
  const offset = (instant: number) => {
    const p = clinicWallParts(instant);
    return (
      Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) -
      Math.floor(instant / 1000) * 1000
    );
  };
  // A second pass settles the offset when the wall time is near a DST change.
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString();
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
