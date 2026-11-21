import { test, expect } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
test.use({ serviceWorkers: "block" });
for (const lang of ["ar", "en"] as const)
  test(`${lang} clinical Growth uses ordinary visits without legacy growth requests`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions: ["patients.read", "clinical.read", "records.print"],
      role: "doctor",
      path: "/staff/clinical",
      lang,
    });
    await page.route("**/api/v1/staff/patients?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "synthetic-child",
              name: "طفل تجريبي / Synthetic child",
              dob: "2024-01-01",
              gender: "male",
              patientNumber: "1",
            },
          ],
        },
      }),
    );
    const growthRequests: string[] = [];
    page.on("request", (request) => {
      if (
        /\/growth(?:[/?]|$)|growth-packs|measurement-events/.test(request.url())
      )
        growthRequests.push(request.url());
    });
    await page.route("**/api/v1/staff/growth-standards", (route) =>
      route.fulfill({
        json: {
          data: {
            value: {
              defaultReference: "who",
              defaultMetric: "weight",
              references: [],
            },
            version: 0,
          },
        },
      }),
    );
    await page.route("**/api/v1/staff/visits?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "synthetic-visit",
              patientId: "synthetic-child",
              patientName: "طفل تجريبي / Synthetic child",
              patientNumber: "1",
              patientDob: "2024-01-01",
              status: "in_room",
              priority: "normal",
              arrivedAt: "2025-07-01T09:00:00Z",
              observations: {},
              version: 1,
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/patients/synthetic-child", (route) =>
      route.fulfill({
        json: {
          data: {
            id: "synthetic-child",
            name: "طفل تجريبي / Synthetic child",
            dob: "2024-01-01",
            gender: "male",
            patientNumber: "1",
          },
        },
      }),
    );
    await page.reload();
    await page
      .locator('.clinical-room-list [data-visit-id="synthetic-visit"]')
      .click();
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", {
        name: lang === "ar" ? "النمو" : "Growth",
        exact: true,
      })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator(".growth-panel")).toBeVisible();
    await expect(panel.locator(".growth-toolbar select")).toHaveCount(3);
    expect(growthRequests).toEqual([]);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: test.info().outputPath(`growth-${lang}-wide.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`growth-${lang}-narrow.png`),
      fullPage: true,
    });
  });
