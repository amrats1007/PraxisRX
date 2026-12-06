import { numericDate } from "../../src/clinic-settings/clinic-date";
// Existing workflow fixtures have no configured holidays. Keep their API
// contracts complete; holiday-specific tests supply their own denied days.
import type { Locator } from "@playwright/test";
export async function fillRegistrationTime(scope: Locator, value: string) {
  const date = scope.locator('.holiday-date-time input[type="text"]');
  const lang =
    (await date.getAttribute("placeholder")) === "YYYY/MM/DD" ? "ar" : "en";
  await date.fill(numericDate(value.slice(0, 10), lang));
  await scope
    .locator('.holiday-date-time input[type="time"]')
    .fill(value.slice(11));
}
export function allAllowedHolidayAvailability(url: URL, today: string) {
  const from = url.searchParams.get("from") || today;
  const to = url.searchParams.get("to") || from;
  const dates: string[] = [];
  const date = new Date(`${from}T12:00:00Z`);
  while (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) <= to &&
    dates.length < 93
  ) {
    dates.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return {
    action: url.searchParams.get("action"),
    dayBasis: "calendar",
    workdayConfigured: false,
    today,
    operatingDay: today,
    days: dates.map((date) => ({ date, holiday: false, allowed: true })),
    ...(url.searchParams.has("startAt")
      ? { interval: { allowed: true, day: from } }
      : {}),
  };
}
