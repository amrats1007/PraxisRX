export type HolidayAction =
  | "directVisit"
  | "receptionBooking"
  | "attendance"
  | "guardianRequest"
  | "followupBooking"
  | "bookingApproval"
  | "reschedule";
export type HolidayDay = {
  date: string;
  holiday: boolean;
  allowed: boolean;
  holidayNames?: string[];
  actions?: Record<HolidayAction, boolean>;
};
export type HolidayAvailability = {
  action: HolidayAction;
  dayBasis: "workday" | "calendar";
  workdayConfigured: boolean;
  today: string;
  operatingDay: string;
  days: HolidayDay[];
  interval?: { allowed: boolean; day: string; holidayNames?: string[] };
};
export function calendarDays(day: string): string[] {
  const first = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  if (!Number.isFinite(first.getTime())) return [];
  first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, offset) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
}
export function availabilityPath(
  portal: "staff" | "guardian",
  action: HolidayAction,
  from: string,
  to: string,
  timed = false,
) {
  if (portal === "guardian" && action !== "guardianRequest")
    throw new Error("Guardian availability only supports guardianRequest");
  return `/${portal}/holidays/availability?${new URLSearchParams({ from, to, action, ...(timed ? { mode: "timed" } : {}) })}`;
}
export function currentHolidayDay(data: HolidayAvailability | null): string {
  return data
    ? data.dayBasis === "workday" && data.workdayConfigured
      ? data.operatingDay
      : data.today
    : "";
}
export function holidaySelection(
  data: HolidayAvailability | null,
  day: string,
) {
  // Booking dates retain the Cairo civil-day minimum even while yesterday's
  // operating day remains active. Holiday checks for actual now are separate.
  const minimum = data?.today || "";
  const current = data?.days?.find((entry) => entry.date === day);
  return {
    minimum,
    forbidden:
      !!day && ((!!minimum && day < minimum) || current?.allowed === false),
    holiday: current?.holiday === true,
  };
}
