import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
test("guardian submits a request and sees unconfirmed wording", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { guardian: true });
  await expect(
    page.getByText(
      "Booking request awaiting clinic review; the time is unconfirmed",
      { exact: true },
    ),
  ).toBeVisible();
  await page.locator(".patient-picker select").selectOption("child");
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
test("guardian Arabic request clearly states that time is not confirmed", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  await expect(
    page.getByText("طلب حجز بانتظار مراجعة العيادة؛ الوقت غير مؤكد", {
      exact: true,
    }),
  ).toBeVisible();
  await page.locator(".patient-picker select").selectOption("child");
  await expectFieldHints(page.locator("body"));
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
  // No time list or "Booking Time" section; the page notice says the time
  // stays unconfirmed until the clinic reviews the request.
  await expect(page.locator(".slots, .booking-slot-field")).toHaveCount(0);
  await expect(page.getByText("Booking Time", { exact: true })).toHaveCount(0);
  await expect(page.locator(".guardian-booking-notice")).toHaveText(
    "Booking request awaiting clinic review; the time is unconfirmed",
  );
  const send = page.getByRole("button", {
    name: "Send Booking Request",
    exact: true,
  });
  await expect(send).toBeDisabled();
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await expect(send).toBeEnabled();
});
