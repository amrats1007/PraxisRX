import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
test("guardian submits a request without the booking notice", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { guardian: true });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(
    page.getByText(
      "Booking request awaiting clinic review; the time is unconfirmed",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expectFieldHints(page.locator("body"));
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page
    .getByLabel("Chief Complaint", { exact: true })
    .fill("New parent complaint");
  await page
    .getByRole("button", { name: "Send Booking Request", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/guardian/booking-requests");
  expect(fixture.posts[0].body).toMatchObject({
    patientId: "child",
    chiefComplaint: "New parent complaint",
  });
  // The guardian asks for a day; the clinic team sets the time.
  expect(fixture.posts[0].body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(fixture.posts[0].body).not.toHaveProperty("startAt");
  expect(fixture.posts[0].body).not.toHaveProperty("source");
  await expect(
    page
      .locator(".guardian-confirmed-bookings")
      .getByText("نورا محمد", { exact: true }),
  ).toHaveCount(0);
});
test("guardian Arabic booking uses visit labels and no booking notice", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(
    page.getByText("طلب حجز بانتظار مراجعة العيادة؛ الوقت غير مؤكد", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expectFieldHints(page.locator("body"));
  await expect(
    page.getByRole("button", { name: "حجز زيارة", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const name of [
    "طلب حجز زيارة",
    "الحجوزات المؤكدة",
    "طلبات حجز الزيارة",
  ]) {
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByText("تابع الطلبات التي أرسلتها ولم تراجعها العيادة بعد."),
  ).toBeVisible();
  await expect(
    page.locator(".guardian-confirmed-bookings .card-title-subtitle"),
  ).toHaveText("تظهر هنا الزيارات المؤكدة للتاريخ المختار.");
  const history = page.locator(".guardian-booking-history");
  const summary = history.locator("summary");
  await expect(
    summary.getByText("سجل طلبات حجز الزيارة", { exact: true }),
  ).toBeVisible();
  await expect(
    history.getByText("اطّلع على حالة طلبات حجز الزيارة السابقة."),
  ).toHaveCount(0);
  await summary.click();
  await expect(history).toHaveAttribute("open", "");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page
      .locator(".touch-nav")
      .getByRole("button", { name: "حجز زيارة", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});
test("approved legacy booking remains confirmed and cancellable", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, {
    guardian: true,
    legacy: true,
  });
  const calendar = page.locator(".guardian-confirmed-bookings");
  await expect(calendar.getByText("نورا محمد", { exact: true })).toBeVisible();
  await calendar
    .getByRole("button", { name: "Cancel Appointment", exact: true })
    .click();
  await page.getByLabel("Reason", { exact: true }).fill("Family cancellation");
  await page
    .getByRole("button", { name: "Confirm Cancellation", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/guardian/appointments/legacy/cancel");
});

test("guardian patient pagination has one control and reaches additional linked patients", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.route("**/api/v1/guardian/children?**", (route) => {
    const more = !new URL(route.request().url()).searchParams.has("offset");
    return route.fulfill({
      json: {
        data: {
          patients: [
            {
              id: more ? "child" : "second",
              name: more ? "First Child" : "Second Child",
              verified: true,
            },
          ],
          requests: [],
          patientsHasMore: more,
        },
      },
      headers: { "X-Has-More": String(more), "X-Page-Limit": "25" },
    });
  });
  await page.reload();
  const pagination = page.locator(
    ".guardian-booking-requests form .pagination button",
  );
  await expect(pagination).toHaveCount(1);
  await pagination.click();
  await page.locator(".patient-picker select").selectOption("second");
  await expect(page.locator(".patient-picker select")).toHaveValue("second");
});

test("guardian requests a day without choosing a time; the clinic team sets it", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(page.locator(".slots, .booking-slot-field")).toHaveCount(0);
  await expect(page.getByText("Booking Time", { exact: true })).toHaveCount(0);
  const send = page.getByRole("button", {
    name: "Send Booking Request",
    exact: true,
  });
  await expect(send).toBeDisabled();
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await expect(send).toBeEnabled();
});

test("guardian can request today only until the clinic opens in Cairo", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    now: "2030-01-13T22:58:00Z",
    schedule: {
      weeklyHours: [
        { day: 1, opens: "01:00", closes: "10:00" },
        { day: 2, opens: "02:00", closes: "10:00" },
        { day: 3, opens: "02:00", closes: "10:00" },
      ],
    },
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page.clock.pauseAt(new Date("2030-01-13T22:59:59Z"));
  const send = page.getByRole("button", { name: "Send Booking Request" });
  await expect(page.getByRole("textbox", { name: "Date" })).toHaveValue(
    "14/01/2030",
  );
  await expect(send).toBeEnabled();

  await page.clock.runFor(1_000);
  await expect(send).toBeDisabled();
  await expect(
    page.getByText(/today’s booking requests have closed/i),
  ).toBeVisible();
  await page.getByRole("button", { name: /Next Open Day/ }).click();
  await expect(send).toBeEnabled();

  const date = page.getByRole("textbox", { name: "Date" });
  await date.fill("16/01/2030");
  await date.press("Tab");
  await send.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].body.day).toBe("2030-01-16");

  await date.fill("14/01/2030");
  await date.press("Tab");
  await page.clock.fastForward(23 * 60 * 60 * 1_000);
  await expect(send).toBeDisabled();
  await expect(page.getByText(/the selected day has passed/i)).toBeVisible();
  await page.getByRole("button", { name: /Next Open Day/ }).click();
  await expect(date).toHaveValue("15/01/2030");
  await expect(send).toBeEnabled();
});
