import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function attendanceFixture(
  page: Page,
  uncertain = false,
  options: {
    now?: string;
    bookingDay?: string;
    workdayDay?: string;
    nextDayAt?: string;
  } = {},
) {
  const now = options.now || "2026-10-13T09:00:00Z";
  const bookingDay = options.bookingDay || "2026-10-13";
  await page.clock.install({ time: new Date(now) });
  const f = await receptionFixture(page, { permissions: ["*"] });
  f.setDay({
    ...f.day(),
    day: options.workdayDay || "2026-10-13",
    serverNow: now,
    nextDayAt: options.nextDayAt || "2026-10-13T21:00:00Z",
  });
  const appointment = {
    id: "book-a",
    patientId: "child-a",
    canonicalPatientId: "child-a",
    patientNumber: "41",
    patientName: "Booked child",
    dob: "2023-01-01",
    version: 3,
    status: "scheduled",
    startAt: `${bookingDay}T10:00:00Z`,
    bookingDay,
    visitType: "exam",
    priority: "normal",
    source: "phone",
  };
  let visit: any = null;
  const writes: { body: any; key: string }[] = [],
    reads: URL[] = [],
    applied = new Set<string>();
  await page.route("**/api/v1/staff/reception/day?**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    const rows = visit
      ? [visit]
      : url.searchParams.get("attendedOnly") === "true"
        ? []
        : [
            {
              ...appointment,
              id: "appointment:book-a",
              kind: "expected",
              status: "expected",
              operatingDay: "2026-10-13",
            },
          ];
    return route.fulfill({
      json: {
        data: {
          ...f.day(),
          rows,
          counts: {
            expected: rows.some((row) => row.kind === "expected") ? 1 : 0,
            waiting: visit ? 1 : 0,
            inRoom: 0,
            postConsultation: 0,
            previous: 0,
          },
        },
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.route("**/api/v1/staff/appointments?**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    return route.fulfill({
      json: {
        data:
          visit && url.searchParams.get("status") === "scheduled"
            ? []
            : [
                {
                  ...appointment,
                  ...(visit
                    ? { status: "arrived", visitId: visit.visitId }
                    : {}),
                },
              ],
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.route("**/api/v1/staff/visits", async (route) => {
    const body = route.request().postDataJSON(),
      key = route.request().headers()["idempotency-key"];
    writes.push({ body, key });
    if (uncertain && writes.length === 1) return route.abort("failed");
    applied.add(key);
    visit = {
      ...appointment,
      id: "appointment:book-a",
      kind: "visit",
      appointmentId: "book-a",
      visitId: "visit-a",
      version: 1,
      status: "waiting",
      slotAt: appointment.startAt,
      arrivedAt: "2026-10-13T09:00:00Z",
      operatingDay: "2026-10-13",
      queueOrder: 1,
    };
    await route.fulfill({ json: { data: { ...visit, id: "visit-a" } } });
  });
  await page.reload();
  await expect(
    page
      .locator(".reception-booking-panel")
      .getByRole("button", { name: "Booked child", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  return {
    writes,
    reads,
    applied,
    setDay: f.setDay,
    day: f.day,
    pushEvent: f.pushEvent,
  };
}

for (const bookingDay of ["2026-10-12", "2026-10-14"])
  test(`attendance is disabled for booking date ${bookingDay} outside the active workday`, async ({
    page,
  }) => {
    const f = await attendanceFixture(page, false, { bookingDay });
    await page.getByLabel("Booking Date", { exact: true }).fill(bookingDay);
    const attendance = page
      .locator(".reception-booking-panel")
      .getByRole("button", { name: "Record Attendance", exact: true });
    await expect(attendance).toBeDisabled();
    await expect(attendance).toHaveAttribute(
      "data-tooltip",
      /current clinic workday/i,
    );
    expect(f.writes).toHaveLength(0);
  });

test("after midnight the active workday booking stays selected and attendance remains available", async ({
  page,
}) => {
  const f = await attendanceFixture(page, false, {
    now: "2026-10-26T22:30:00Z", // 01:30 on 27 October in Cairo.
    bookingDay: "2026-10-26",
    workdayDay: "2026-10-26",
    nextDayAt: "2026-10-27T03:00:00Z", // 06:00 Cairo cutoff.
  });
  await expect(page.getByLabel("Booking Date", { exact: true })).toHaveValue(
    "2026-10-26",
  );
  const attendance = page
    .locator(".reception-booking-panel")
    .getByRole("button", { name: "Record Attendance", exact: true });
  await expect(attendance).toBeEnabled();
  await attendance.click();
  await page
    .getByRole("dialog", { name: "Confirm Attendance", exact: true })
    .getByRole("button", { name: "Confirm Attendance", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
});

test("attendance confirmation expires at the workday boundary while the page remains open", async ({
  page,
}) => {
  const f = await attendanceFixture(page, false, {
    now: "2026-10-27T02:59:00Z",
    bookingDay: "2026-10-26",
    workdayDay: "2026-10-26",
    nextDayAt: "2026-10-27T03:00:00Z",
  });
  await page.getByLabel("Booking Date", { exact: true }).fill("2026-10-27");
  await page.getByLabel("Booking Date", { exact: true }).fill("2026-10-26");
  await page
    .locator(".reception-booking-panel")
    .getByRole("button", { name: "Record Attendance", exact: true })
    .click();
  const confirm = page
    .getByRole("dialog", { name: "Confirm Attendance", exact: true })
    .getByRole("button", { name: "Confirm Attendance", exact: true });
  await expect(confirm).toBeEnabled();
  f.setDay({
    ...f.day(),
    day: "2026-10-27",
    serverNow: "2026-10-27T03:00:00Z",
    nextDayAt: "2026-10-28T03:00:00Z",
  });
  await page.clock.runFor(60100);
  await expect(confirm).toBeDisabled();
  expect(f.writes).toHaveLength(0);
});

test("same-day cutoff never enables tomorrow's attendance before Cairo midnight", async ({
  page,
}) => {
  const f = await attendanceFixture(page, false, {
    now: "2026-10-26T20:59:00Z", // 23:59 Cairo, after the 22:00 same-day cutoff.
    bookingDay: "2026-10-27",
    workdayDay: "2026-10-27",
    nextDayAt: "2026-10-27T19:00:00Z",
  });
  await page.getByLabel("Booking Date", { exact: true }).fill("2026-10-27");
  const attendance = page
    .locator(".reception-booking-panel")
    .getByRole("button", { name: "Record Attendance", exact: true });
  await expect(attendance).toBeDisabled();
  expect(f.writes).toHaveLength(0);
  await page.clock.runFor(60100);
  await expect(attendance).toBeEnabled();
});

test("bookings stay outside the queue and enter waiting only after the row attendance icon is pressed", async ({
  page,
}) => {
  const f = await attendanceFixture(page),
    waiting = page.locator(".reception-queue-panel"),
    bookings = page.locator(".reception-booking-panel");
  await expect(
    waiting.getByRole("button", { name: "Booked child", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
  expect(
    f.reads
      .filter((url) => url.pathname.endsWith("/reception/day"))
      .every((url) => url.searchParams.get("attendedOnly") === "true"),
  ).toBeTruthy();
  expect(
    f.reads
      .filter(
        (url) =>
          url.pathname.endsWith("/appointments") &&
          url.searchParams.get("countsOnly") !== "true",
      )
      .every(
        (url) =>
          url.searchParams.get("day") === "2026-10-13" &&
          url.searchParams.get("status") === "scheduled",
      ),
  ).toBeTruthy();
  await bookings
    .getByRole("button", { name: "Record Attendance", exact: true })
    .click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirm Attendance",
    exact: true,
  });
  await expect(confirmation).toContainText("Booked child");
  expect(f.writes).toHaveLength(0);
  await confirmation
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  expect(f.writes).toHaveLength(0);
  await bookings
    .getByRole("button", { name: "Record Attendance", exact: true })
    .click();
  await confirmation
    .getByRole("button", { name: "Confirm Attendance", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body).toEqual({
    patientId: "child-a",
    appointmentId: "book-a",
    appointmentVersion: 3,
  });
  expect(f.writes[0].key).toBeTruthy();
  await expect(
    waiting.locator(".reception-child").filter({ hasText: "Booked child" }),
  ).toBeVisible();
  await expect(
    bookings.getByRole("button", { name: "Booked child", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const rollover of [false, true])
  test(`an uncertain attendance click retries the original command ${rollover ? "across workday rollover" : "without a second visit intent"}`, async ({
    page,
  }) => {
    const f = await attendanceFixture(
        page,
        true,
        rollover
          ? {
              now: "2026-10-14T08:59:00Z",
              nextDayAt: "2026-10-14T09:00:00Z",
            }
          : {},
      ),
      bookings = page.locator(".reception-booking-panel");
    if (rollover) {
      await page.getByLabel("Booking Date", { exact: true }).fill("2026-10-14");
      await page.getByLabel("Booking Date", { exact: true }).fill("2026-10-13");
    }
    await bookings
      .getByRole("button", { name: "Record Attendance", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Confirm Attendance", exact: true })
      .getByRole("button", { name: "Confirm Attendance", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    await expect(
      bookings.getByRole("button", { name: "Retry Same Request", exact: true }),
    ).toBeVisible();
    if (rollover) {
      f.setDay({
        ...f.day(),
        day: "2026-10-14",
        serverNow: "2026-10-14T09:00:00Z",
        nextDayAt: "2026-10-15T09:00:00Z",
      });
      await page.clock.runFor(60100);
      f.pushEvent("workday_rollover");
    }
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("praxisrx-connection", { detail: true }),
      ),
    );
    await bookings
      .getByRole("button", { name: "Retry Same Request", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1]).toEqual(f.writes[0]);
    expect(f.applied.size).toBe(1);
    await expect(
      page
        .locator(".reception-queue-panel")
        .locator(".reception-child")
        .filter({ hasText: "Booked child" }),
    ).toBeVisible();
  });
