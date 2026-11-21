import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const [lang, width] of [
  ["ar", 1440],
  ["ar", 390],
  ["en", 1440],
] as const) {
  test(`${lang} ${width} room-entry footer cancels without admission and confirms once`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, { lang, permissions: ["*"] });
    const visit = {
      ...f.day().rows[0],
      readiness: { preparationStatus: "complete" },
    };
    f.setDay({ ...f.day(), rows: [visit] });
    const admissions: any[] = [];
    await page.route(
      `**/api/v1/staff/visits/${visit.visitId}/room-entry`,
      (route) => {
        admissions.push(route.request().postDataJSON());
        return route.fulfill({
          json: {
            data: { ...visit, status: "in_room", version: visit.version + 1 },
          },
        });
      },
    );
    await page.reload();
    const ar = lang === "ar";
    const label = ar ? "دخول الغرفة" : "Enter Room";
    const trigger = page
      .locator(".reception-queue-panel")
      .getByRole("button", { name: label, exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: label, exact: true });
    const footer = dialog.locator(".reception-preparation-footer");
    const cancel = footer.getByRole("button", {
      name: ar ? "إلغاء" : "Cancel",
      exact: true,
    });
    const confirm = footer.getByRole("button", { name: label, exact: true });
    await expect(cancel).toBeVisible();
    await expect(confirm).toBeVisible();
    await expect(footer).toHaveCount(1);
    const cancelBox = (await cancel.boundingBox())!;
    const confirmBox = (await confirm.boundingBox())!;
    expect(cancelBox.height).toBeGreaterThanOrEqual(44);
    expect(confirmBox.height).toBeGreaterThanOrEqual(44);
    expect(cancelBox.y).toBeCloseTo(confirmBox.y, 0);
    await expect(confirm).not.toHaveCSS(
      "background-color",
      await cancel.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    await dialog.screenshot({
      path: test.info().outputPath("room-entry-footer.png"),
    });
    await cancel.click();
    await expect(dialog).toHaveCount(0);
    expect(admissions).toHaveLength(0);
    await trigger.click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(admissions).toEqual([{ version: visit.version }]);
  });
}
