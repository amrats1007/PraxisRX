import { expect, test, type Page } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    clientTime?: string;
    permissions?: string[];
  } = {},
) {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.clock.install({
    time: new Date(options.clientTime || "2026-10-13T09:00:00Z"),
  });
  const f = await receptionFixture(page, {
    permissions: options.permissions || ["*"],
    lang: options.lang,
  });
  const reads: string[] = [];
  await page.route("**/api/v1/staff/appointments?**", async (route) => {
    const url = new URL(route.request().url());
    const selectedDay = url.searchParams.get("day") || "";
    reads.push(selectedDay);
    await route.fulfill({
      json: {
        data: ["Nour", "Maya"].map((name, index) => ({
          id: `booking-${selectedDay}-${index}`,
          patientId: `patient-${index}`,
          canonicalPatientId: `patient-${index}`,
          patientName: `${name} ${selectedDay}`,
          startAt: `${selectedDay}T${index === 0 ? "09" : "10"}:00:00Z`,
          endAt: `${selectedDay}T${index === 0 ? "09" : "10"}:20:00Z`,
          status: "scheduled",
          visitType: "exam",
          priority: "normal",
          source: "phone",
          notes: "Synthetic booking details",
          version: 3,
        })),
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const panel = page.locator(".reception-booking-panel");
  await expect(panel).toBeVisible();
  await openReceptionFilters(page, "appointments", options.lang);
  return {
    ...f,
    panel,
    reads,
    date: page.getByLabel(
      options.lang === "ar" ? "تاريخ المواعيد" : "Appointment date",
      { exact: true },
    ),
  };
}

test("default bookings use tomorrow from the server Cairo day despite a wrong device date", async ({
  page,
}) => {
  const f = await fixture(page, { clientTime: "2030-03-01T09:00:00Z" });
  await expect(f.date).toHaveValue("2026-10-14");
  await expect(f.panel).toContainText("Nour 2026-10-14");
  await expect.poll(() => f.reads.at(-1)).toBe("2026-10-14");
  expect(f.mutations).toHaveLength(0);
});

for (const [clientTime, tomorrow] of [
  ["2026-04-23T20:30:00Z", "2026-04-24"],
  ["2026-10-29T20:30:00Z", "2026-10-30"],
  ["2026-12-31T10:00:00Z", "2027-01-01"],
])
  test(`booking-only tomorrow advances the Cairo calendar to ${tomorrow} without queue reads`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      clientTime,
      permissions: ["appointments.manage"],
    });
    await expect(f.date).toHaveValue(tomorrow);
    await expect(f.panel).toContainText(`Nour ${tomorrow}`);
    expect(f.requests.some((path) => path.includes("/reception/day"))).toBe(
      false,
    );
    expect(f.mutations).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} historical bookings keep the date selection and expose only read-only details`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    await f.date.fill("2026-10-12");
    await expect(f.panel).toContainText("Nour 2026-10-12");
    await f.pushEvent("reception.queue.changed");
    await expect(f.date).toHaveValue("2026-10-12");
    await expect(f.panel).toContainText("Maya 2026-10-12");
    const note =
      lang === "ar"
        ? "حجوزات الأيام السابقة للعرض فقط."
        : "Past bookings are read-only.";
    await expect(f.panel).toContainText(note);
    await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(0);
    await expect(
      f.panel.getByRole("button", {
        name: lang === "ar" ? "مراجعة / تعديل" : "Review booking",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      f.panel.getByRole("button", {
        name: lang === "ar" ? "إلغاء الموعد" : "Cancel appointment",
        exact: true,
      }),
    ).toHaveCount(0);
    await f.panel
      .getByRole("button", { name: "Nour 2026-10-12", exact: true })
      .click();
    const history = page.locator("#reception-booking-history-dialog");
    await expect(history).toBeVisible();
    await expect(history).toContainText("Nour 2026-10-12");
    await expect(history).toContainText("Synthetic booking details");
    await expect(
      history.locator(
        "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
      ),
    ).toHaveCount(0);
    await expect(page.locator("#reception-registration-dialog")).toHaveCount(0);
    await expect(page.locator("#reception-cancel-booking-dialog")).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await f.panel
      .getByRole("button", {
        name: lang === "ar" ? "عرض الحجز" : "View booking",
        exact: true,
      })
      .last()
      .click();
    await expect(history).toContainText("Maya 2026-10-12");
    expect(f.mutations).toHaveLength(0);
  });

test("today remains editable when selected explicitly", async ({ page }) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(2);
  const review = f.panel.getByRole("button", {
    name: "Review booking",
    exact: true,
  });
  await expect(review).toHaveCount(2);
  await review.first().click();
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  await expect(page.locator("#reception-booking-history-dialog")).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await f.panel
    .getByRole("button", { name: "Cancel appointment", exact: true })
    .first()
    .click();
  await expect(page.locator("#reception-cancel-booking-dialog")).toBeVisible();
  expect(f.mutations).toHaveLength(0);
});

test("the untouched default follows tomorrow when the server operating day advances", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect(f.date).toHaveValue("2026-10-14");
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(f.date).toHaveValue("2026-10-15");
  await expect(f.panel).toContainText("Nour 2026-10-15");
  expect(f.mutations).toHaveLength(0);
});

test("server rollover closes an old edit dialog and leaves its explicitly selected day read-only", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await f.panel
    .getByRole("button", { name: "Nour 2026-10-13", exact: true })
    .click();
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(page.locator("#reception-registration-dialog")).toHaveCount(0);
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(f.panel).toContainText("Past bookings are read-only.");
  await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(0);
  await expect(
    f.panel.getByRole("button", { name: "Review booking", exact: true }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("booking-only default advances after Cairo midnight without a queue request", async ({
  page,
}) => {
  const f = await fixture(page, {
    clientTime: "2026-10-13T20:59:00Z",
    permissions: ["appointments.manage"],
  });
  await expect(f.date).toHaveValue("2026-10-14");
  await page.clock.runFor(61000);
  await expect(f.date).toHaveValue("2026-10-15");
  await expect(f.panel).toContainText("Nour 2026-10-15");
  expect(f.requests.some((path) => path.includes("/reception/day"))).toBe(
    false,
  );
  expect(f.mutations).toHaveLength(0);
});

test("a cancellation dialog closes when its selected day becomes historical", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await f.panel
    .getByRole("button", { name: "Cancel appointment", exact: true })
    .first()
    .click();
  await expect(page.locator("#reception-cancel-booking-dialog")).toBeVisible();
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(page.locator("#reception-cancel-booking-dialog")).toHaveCount(0);
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(
    f.panel.getByRole("button", { name: "Cancel appointment", exact: true }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("rollover closes a retained booking advance after its editor has already closed", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await f.panel
    .getByRole("button", { name: "Nour 2026-10-13", exact: true })
    .click();
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#reception-registration-dialog")).toHaveCount(0);
  const collect = page.getByRole("button", {
    name: "Collect booking advance",
    exact: true,
  });
  await expect(collect).toBeVisible();
  await collect.click();
  const advance = page.getByRole("dialog", {
    name: "Booking advance",
    exact: true,
  });
  await expect(advance).toBeVisible();
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(advance).toHaveCount(0);
  await expect(collect).toHaveCount(0);
  await expect(page.locator(".reception-selection")).toContainText(
    "Nour 2026-10-13",
  );
  expect(f.mutations).toHaveLength(0);
});
