import { test, expect, type Page } from "@playwright/test";
import { preparationFixture, row } from "./reception-preparation-fixture";

test.use({ serviceWorkers: "block" });

const permissions = ["queue.read", "visits.manage", "visits.delete"];

async function showRows(page: Page, rows: any[]) {
  await page.route("**/api/v1/staff/reception/day?*", (route) =>
    route.fulfill({
      json: {
        data: {
          day: "2030-01-14",
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows,
          room: null,
          counts: {
            waiting: rows.length,
            expected: 0,
            inRoom: 0,
            postConsultation: 0,
            previous: 0,
          },
          hasMore: false,
        },
      },
    }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
}

function menu(page: Page) {
  return page.getByRole("group", { name: "More Actions", exact: true });
}

async function openMenu(page: Page) {
  await page
    .locator(".reception-queue-panel tbody tr")
    .filter({ hasText: row.patientName })
    .first()
    .locator("details.reception-action-menu > summary")
    .click();
}

test("waiting booking visit can undo attendance", async ({
  page,
}) => {
  await preparationFixture(page, permissions);
  await showRows(page, [
    {
      ...row,
      appointmentId: "booking-a",
      registrationOrigin: "booking",
    },
  ]);
  const calls: any[] = [];
  await page.route("**/api/v1/staff/visits/visit-a/unarrive", (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({
      json: { data: { id: "booking-a", status: "scheduled", version: 3 } },
    });
  });
  await openMenu(page);
  await menu(page)
    .getByRole("button", { name: "Undo Attendance", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Undo Attendance" });
  await expect(dialog).toBeVisible();
  const footer = dialog.locator(".reception-dialog-footer");
  const [dialogBox, footerBox] = [
    await dialog.boundingBox(),
    await footer.boundingBox(),
  ];
  expect(footerBox!.x).toBeGreaterThanOrEqual(dialogBox!.x);
  expect(footerBox!.x + footerBox!.width).toBeLessThanOrEqual(
    dialogBox!.x + dialogBox!.width + 0.5,
  );
  await dialog
    .getByRole("button", { name: "Confirm Undo", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(calls).toEqual([{ version: row.version }]);
});

test("direct registrations do not offer undoing attendance", async ({
  page,
}) => {
  await preparationFixture(page, permissions);
  await showRows(page, [{ ...row, registrationOrigin: "direct" }]);
  await openMenu(page);
  await expect(menu(page)).toBeVisible();
  await expect(
    menu(page).getByRole("button", { name: "Undo Attendance" }),
  ).toHaveCount(0);
});
