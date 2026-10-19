import { expect, type Locator, type Page } from "@playwright/test";

export async function cancelledMenu(page: Page, row: Locator, ar: boolean) {
  const label = ar ? "مزيد من الإجراءات" : "More actions";
  await row.locator(`summary[aria-label="${label}"]`).click();
  const menu = page.getByRole("group", { name: label, exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.locator("button:enabled")).toHaveCount(1);
  await expect(
    menu.getByRole("button", {
      name: ar ? "تعديل الزيارة" : "Edit visit",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    menu.getByRole("button", {
      name: ar ? "إلغاء الزيارة" : "Cancel visit",
      exact: true,
    }),
  ).toBeDisabled();
  return menu;
}

export async function confirmRestore(
  page: Page,
  trigger: Locator,
  requests: unknown[],
  ar: boolean,
  booking: boolean,
) {
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: ar ? "تأكيد إرجاع الزيارة" : "Confirm visit restoration",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    ar ? (booking ? "محجوز" : "منتظر") : booking ? "Booked" : "Waiting",
  );
  expect(requests).toHaveLength(0);
  await dialog
    .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await trigger.click();
  await expect(dialog).toBeVisible();
  if (ar) await dialog.screenshot({ path: testScreenshotPath(booking) });
  await dialog
    .getByRole("button", {
      name: ar ? "تأكيد الإرجاع" : "Confirm restore",
      exact: true,
    })
    .click();
}

function testScreenshotPath(booking: boolean) {
  return `../.local/restore-confirmation-20261019/${booking ? "booking" : "queue"}-confirmation.png`;
}
