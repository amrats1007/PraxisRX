import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const)
  test(`${lang} desk disables cancellation and booking edits the clinic switched off`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const fixture = await receptionFixture(page, { permissions: ["*"], lang });
    await page.route("**/api/v1/staff/reception/registration-policy", (route) =>
      route.fulfill({
        json: {
          data: { disableCancellation: true, disableRescheduling: true },
        },
      }),
    );
    await page.reload();
    const cancelReason = ar
      ? "إلغاء الحجوزات والزيارات موقوف من قواعد تسجيل وحجز الزيارات."
      : "Cancellation is turned off in Registration & Booking Rules.";
    const menu = page.locator(".reception-action-menu-items");
    const openMenu = async (panel: string) => {
      await page
        .locator(`${panel} tbody tr`)
        .first()
        .locator("details.reception-action-menu > summary")
        .click();
    };
    const cancelVisit = ar ? "إلغاء الزيارة" : "Cancel Visit";

    await openMenu(".reception-queue-panel");
    const queueCancel = menu.getByRole("button", {
      name: cancelVisit,
      exact: true,
    });
    await expect(queueCancel).toBeDisabled();
    await expect(queueCancel).toHaveAttribute("data-tooltip", cancelReason);
    await page.keyboard.press("Escape");

    await openMenu(".reception-booking-panel");
    const bookingCancel = menu.getByRole("button", {
      name: cancelVisit,
      exact: true,
    });
    await expect(bookingCancel).toBeDisabled();
    await expect(bookingCancel).toHaveAttribute("data-tooltip", cancelReason);
    await menu
      .getByRole("button", {
        name: ar ? "تعديل الزيارة" : "Edit Visit",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeDisabled();
    await expect(dialog.locator("small[role=status]")).toHaveText(
      ar
        ? "تعديل الحجوزات ومواعيدها موقوف من قواعد تسجيل وحجز الزيارات."
        : "Booking edits are turned off in Registration & Booking Rules.",
    );
    expect(fixture.mutations).toHaveLength(0);
  });

test("desk actions stay available when the clinic allows them", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, { permissions: ["*"] });
  await page.route("**/api/v1/staff/reception/registration-policy", (route) =>
    route.fulfill({
      json: {
        data: { disableCancellation: false, disableRescheduling: false },
      },
    }),
  );
  await page.reload();
  await page
    .locator(".reception-booking-panel tbody tr")
    .first()
    .locator("details.reception-action-menu > summary")
    .click();
  const cancel = page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Cancel Visit", exact: true });
  await expect(cancel).toBeEnabled();
  await cancel.click();
  const dialog = page.locator("#reception-cancel-booking-dialog");
  await expect(
    dialog.getByRole("button", { name: "Back", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Confirm Cancellation", exact: true }),
  ).toBeDisabled();
  expect(fixture.mutations).toHaveLength(0);
});

test("desk disables visit edits, reordering and new registrations the clinic switched off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fixture = await receptionFixture(page, { permissions: ["*"] });
  await page.route("**/api/v1/staff/reception/registration-policy", (route) =>
    route.fulfill({
      json: {
        data: {
          disableRegistrationEdit: true,
          disableReorder: true,
          disableBooking: true,
          disableDirectRegistration: true,
        },
      },
    }),
  );
  await page.reload();
  // Queue: Edit Visit says why it is off.
  await page
    .locator(".reception-queue-panel tbody tr")
    .first()
    .locator("details.reception-action-menu > summary")
    .click();
  const edit = page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Edit Visit", exact: true });
  await expect(edit).toBeDisabled();
  await expect(edit).toHaveAttribute(
    "data-tooltip",
    "Visit registration edits are turned off in Registration & Booking Rules.",
  );
  await page.keyboard.press("Escape");
  // Reorder handles are disabled with the reason.
  const grips = page.locator(".reception-reorder-grip");
  for (const grip of await grips.all()) {
    await expect(grip).toBeDisabled();
    await expect(grip).toHaveAttribute(
      "aria-description",
      "Reordering bookings and the queue is turned off in Registration & Booking Rules.",
    );
  }
  // A new walk-in registration cannot be saved and says why.
  await page.route("**/api/v1/staff/patients?search=**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "p1",
            name: "Little Nour",
            dob: "2023-05-01",
            phone: "01000000001",
            address: "Synthetic street",
          },
        ],
      },
    }),
  );
  await page
    .getByRole("combobox", { name: "Find the Patient First", exact: true })
    .fill("Nour");
  await page.getByRole("option").filter({ hasText: "Little Nour" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".registration-policy-blocked")).toHaveText(
    "Direct registration without a booking is turned off in Registration & Booking Rules.",
  );
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await expect(dialog.locator(".registration-policy-blocked")).toHaveText(
    "New bookings are turned off in Registration & Booking Rules.",
  );
  await expect(dialog.locator(".registration-save")).toBeDisabled();
  expect(fixture.mutations).toHaveLength(0);
});
