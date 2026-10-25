import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440]) {
    test(`reception ${lang} patients application shows the simplified basic profile at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const fixture = await receptionFixture(page, {
        permissions: ["*"],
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
        page.locator(".patient-directory").getByRole("heading", {
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        }),
      ).not.toBeVisible();
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator(".doctor-patients")).toBeVisible();
      await expect(page.locator(".patient-file")).toHaveCount(0);
      // Application cards belong to the workspace home, not individual pages.
      await expect(nav).toHaveCount(0);
      await page
        .getByRole("button", { name: patient.name, exact: true })
        .click();
      await expect(page.locator(".patient-profile")).toContainText("2046");
      await expect(page.locator(".patient-profile")).toContainText(
        patient.phone,
      );
      const profile = page.locator(".patient-profile");
      await expect(profile.locator(".card-title")).toHaveCount(0);
      await expect(profile.locator(":scope > .muted")).toHaveCount(0);
      await expect(profile.locator(".row-actions")).toHaveCount(0);
      await expect(profile.locator("details")).toHaveCount(0);
      await expect(
        profile.getByRole("button", {
          name:
            lang === "ar" ? "التواصل وأولياء الأمور" : "Contacts and guardians",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        profile.getByRole("button", {
          name: lang === "ar" ? "البيانات الأساسية" : "Basic details",
          exact: true,
        }),
      ).toBeVisible();
      await expect(profile.locator(".patient-profile-summary")).toContainText(
        patient.name,
      );
      expect(
        fixture.requests.some((path) =>
          /\/patients\/p1\/(history|duplicates)|\/staff\/(guardians|bindings)/.test(
            path,
          ),
        ),
      ).toBe(false);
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
      await expect(
        profile.getByRole("button", {
          name: lang === "ar" ? "إغلاق ملف الطفل" : "Close patient file",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(profile).toBeVisible();
      await expect(page.locator(".patient-directory")).toBeVisible();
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
