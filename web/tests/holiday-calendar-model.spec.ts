import { test, expect } from "@playwright/test";
import {
  availabilityPath,
  calendarDays,
  currentHolidayDay,
  holidaySelection,
} from "../src/scheduling/holiday-calendar-model";
import { eventScopes, resourceScope } from "../src/shared/event-scopes";

test("calendar includes six complete Monday-first weeks across month and year boundaries", () => {
  const days = calendarDays("2027-01-15");
  expect(days).toHaveLength(42);
  expect(days[0]).toBe("2026-12-28");
  expect(days[41]).toBe("2027-02-07");
  expect(new Set(days).size).toBe(42);
});

test("availability requests isolate actions and guardian reads never request staff rules", () => {
  expect(
    availabilityPath("staff", "followupBooking", "2026-10-23", "2026-11-30"),
  ).toBe(
    "/staff/holidays/availability?from=2026-10-23&to=2026-11-30&action=followupBooking",
  );
  expect(
    availabilityPath("guardian", "guardianRequest", "2026-10-23", "2026-10-24"),
  ).toBe(
    "/guardian/holidays/availability?from=2026-10-23&to=2026-10-24&action=guardianRequest",
  );
  expect(() =>
    availabilityPath("guardian", "bookingApproval", "2026-10-23", "2026-10-24"),
  ).toThrow();
});

test("holiday selection uses requested action result, preserves past-date minimum, and tolerates absent availability", () => {
  const availability = {
    action: "receptionBooking" as const,
    dayBasis: "workday" as const,
    workdayConfigured: true,
    today: "2026-10-24",
    operatingDay: "2026-10-23",
    days: [
      { date: "2026-10-23", holiday: true, allowed: true },
      { date: "2026-10-24", holiday: true, allowed: false },
    ],
  };
  expect(currentHolidayDay(availability)).toBe("2026-10-23");
  expect(currentHolidayDay({ ...availability, dayBasis: "calendar" })).toBe(
    "2026-10-24",
  );
  expect(holidaySelection(availability, "2026-10-23")).toEqual({
    minimum: "2026-10-24",
    forbidden: true,
    holiday: true,
  });
  expect(holidaySelection(availability, "2026-10-24").forbidden).toBe(true);
  expect(holidaySelection(availability, "2026-10-22").forbidden).toBe(true);
  expect(holidaySelection(null, "2026-10-24").forbidden).toBe(false);
});

test("holiday availability refreshes on sanitized holiday events and existing settings events", () => {
  expect(resourceScope("/guardian/holidays/availability?from=2026-10-23")).toBe(
    "holiday-availability",
  );
  expect(eventScopes("holiday.calendar.changed")).toContain(
    "holiday-availability",
  );
  expect(eventScopes("settings.update")).toContain("holiday-availability");
});

test("timed civil-day calendars request availability for any allowed portion of a workday", () => {
  expect(
    availabilityPath(
      "staff",
      "bookingApproval",
      "2026-10-07",
      "2026-10-07",
      true,
    ),
  ).toBe(
    "/staff/holidays/availability?from=2026-10-07&to=2026-10-07&action=bookingApproval&mode=timed",
  );
});
