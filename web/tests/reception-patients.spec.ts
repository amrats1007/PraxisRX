import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440]) {
    test(`reception ${lang} patients application opens the directory and full file at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const fixture = await receptionFixture(page, {
        permissions: ["patients.read", "appointments.manage"],
        lang,
        path: "/staff/dashboard",
      });
      const patient = {
        id: "p1",
        patientNumber: "2046",
        name: "Synthetic directory child",
        dob: "2023-05-01",
        gender: "female",
        phone: "01000000001",
        address: "Synthetic address",
        version: 1,
      };
      await page.route("**/api/v1/staff/patients?**", (route) =>
        route.fulfill({ json: { data: [patient] } }),
      );
      await page.route("**/api/v1/staff/patients/p1", (route) =>
        route.fulfill({ json: { data: patient } }),
      );
      const nav = page.getByRole("navigation", {
        name: lang === "ar" ? "تطبيقات الاستقبال" : "Reception applications",
        exact: true,
      });
      await nav
        .getByRole("button", {
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(/\/staff\/patients$/);
      await expect(
        page.getByRole("heading", {
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator(".doctor-patients")).toBeVisible();
      await expect(page.locator(".patient-file")).toHaveCount(0);
      await expect(nav.locator('[aria-current="page"]')).toContainText(
        lang === "ar" ? "المرضى" : "Patients",
      );
      await page
        .getByRole("button", { name: patient.name, exact: true })
        .click();
      await expect(page.locator(".patient-profile")).toContainText("2046");
      await expect(page.locator(".patient-profile")).toContainText(
        patient.phone,
      );
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "فتح السجل السريري" : "Open clinical record",
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`reception-patients-${lang}-${width}.png`),
        fullPage: true,
      });
      await page.reload();
      await expect(page).toHaveURL(/\/staff\/patients$/);
      await page
        .getByRole("button", { name: patient.name, exact: true })
        .click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "فتح ملف المريض" : "Open patient file",
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(/\/staff\/patient-file$/);
      await expect(page.locator(".patient-file-header")).toContainText(
        patient.name,
      );
      await expect(page.locator(".patient-file-header")).toContainText("2046");
      expect(fixture.mutations).toHaveLength(0);
    });
  }

test("reception does not expose the patients application without registry read permission", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["queue.read"],
    path: "/staff/dashboard",
  });
  const nav = page.locator(".reception-app-cards");
  await expect(
    nav.getByRole("button", { name: "Patients", exact: true }),
  ).toHaveCount(0);
  await page.goto("/staff/patients");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".doctor-patients")).toHaveCount(0);
});
