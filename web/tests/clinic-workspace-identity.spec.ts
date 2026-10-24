import { expect, test } from "@playwright/test";
import {
  serveRegistrationBuild,
  registrationDesignFixture,
} from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} clinic branding replaces the internal header across workspaces and follows language`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, { permissions: ["*"], lang });
    const clinic = {
      nameAr: "عيادة الاختبار",
      nameEn: "Synthetic Clinic",
      logo: "/test-clinic.svg",
    };
    await page.route("**/test-clinic.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>',
      }),
    );
    await page.route("**/api/v1/public/clinic", (route) =>
      route.fulfill({
        json: {
          data: {
            clinic,
            guardianPortalEnabled: true,
            visitTypes: [],
            policies: [],
          },
        },
      }),
    );
    for (const [role, portal, path] of [
      ["doctor", "staff", "/staff/dashboard"],
      ["assistant", "staff", "/staff/reception"],
      ["admin", "staff", "/staff/admin"],
      ["guardian", "guardian", "/guardian/home"],
    ]) {
      await page.route(`**/api/v1/${portal}/auth/me`, (route) =>
        route.fulfill({
          json: {
            data: {
              actor: {
                id: role,
                name: "Synthetic account",
                portal,
                workspaceRole: role === "guardian" ? undefined : role,
                permissions: ["*"],
                mustChangePassword: false,
              },
              csrf: "test",
              policiesAcknowledged: true,
            },
          },
        }),
      );
      await page.goto(path);
      const header = page.locator("header.system-header");
      await expect(header.locator(".clinic-header-name")).toHaveText(
        lang === "ar" ? clinic.nameAr : clinic.nameEn,
      );
      await expect(header.locator(".clinic-header-logo")).toHaveAttribute(
        "src",
        clinic.logo,
      );
      await expect(header.locator(".system-brand")).toHaveCount(0);
      await header
        .getByRole("button", {
          name: lang === "ar" ? "اللغة" : "Language",
          exact: true,
        })
        .click();
      await expect(header.locator(".clinic-header-name")).toHaveText(
        lang === "ar" ? clinic.nameEn : clinic.nameAr,
      );
      await header
        .getByRole("button", {
          name: lang === "ar" ? "Language" : "اللغة",
          exact: true,
        })
        .click();
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(width);
        if (test.info().project.name === "chromium")
          await header.screenshot({
            path: test.info().outputPath(`clinic-${role}-${lang}-${width}.png`),
          });
      }
    }
    clinic.logo = "/missing-clinic.svg";
    await page.route("**/missing-clinic.svg", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.reload();
    await expect(page.locator("header .clinic-header-logo")).toHaveCount(0);
    await expect(page.locator("header .clinic-header-name")).toHaveText(
      lang === "ar" ? clinic.nameAr : clinic.nameEn,
    );
    await expect(
      page.locator("header .clinic-header-mark > svg"),
    ).toBeVisible();
    await expect(page.locator("header .system-brand")).toHaveCount(0);
    await page.route("**/api/v1/staff/auth/me", (route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: "unauthorized", message: "Sign in" } },
      }),
    );
    await page.goto("/staff");
    await expect(page.locator("header.system-header .brand-name")).toHaveText(
      "PraxisRX",
    );
  });

  test(`${lang} reception applications live on home and the workspace title returns there`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, { permissions: ["*"], lang });
    const cards = page.locator(".reception-app-cards");
    await expect(cards).toHaveCount(0);
    await page
      .locator("header.system-header")
      .getByRole("button", {
        name: lang === "ar" ? "مساحة الاستقبال" : "Reception workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(
      page.locator(".reception-home").locator(".reception-app-cards"),
    ).toBeVisible();
    if (test.info().project.name === "chromium")
      await page.locator(".reception-home").screenshot({
        path: test.info().outputPath(`reception-home-${lang}.png`),
      });
    await expect(
      cards.getByRole("button", {
        name: lang === "ar" ? "المرضى" : "Patients",
        exact: true,
      }),
    ).toBeVisible();
    await cards
      .getByRole("button", {
        name: lang === "ar" ? "المرضى" : "Patients",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/patients$/);
    await expect(cards).toHaveCount(0);
    await page.goBack();
    await expect(cards).toBeVisible();
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} complaint and measurements share one arrival section while booking shows only complaint`, async ({
    page,
  }) => {
    const f = await registrationDesignFixture(page, {
      lang,
      extraPermissions: ["visits.intake"],
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تسجيل/حجز زيارة" : "Register / book visit",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("combobox", {
        name: lang === "ar" ? "البحث عن المريض" : "Search patient",
        exact: true,
      })
      .fill("Nour");
    await dialog
      .getByRole("listbox")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const intake = dialog.locator(".registration-intake-details");
    await expect(intake).toHaveCount(1);
    await expect(intake.locator(":scope > summary")).toContainText(
      lang === "ar" ? "الشكوى والقياسات" : "Complaint and measurements",
    );
    await intake.locator(":scope > summary").click();
    const complaint = intake.getByLabel(
      lang === "ar" ? "الشكوى الرئيسية" : "Chief complaint",
      { exact: true },
    );
    await complaint.fill("Synthetic complaint");
    await intake
      .getByLabel(lang === "ar" ? "الوزن" : "Weight", { exact: true })
      .fill("12");
    if (test.info().project.name === "chromium")
      await intake.screenshot({
        path: test.info().outputPath(`intake-arrival-${lang}.png`),
      });
    await dialog
      .getByRole("button", {
        name: lang === "ar" ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    await expect(complaint).toHaveValue("Synthetic complaint");
    await expect(intake.locator("input, select")).toHaveCount(1);
    if (test.info().project.name === "chromium")
      await intake.screenshot({
        path: test.info().outputPath(`intake-booking-${lang}.png`),
      });
    await dialog
      .getByRole("button", {
        name: lang === "ar" ? "تسجيل زيارة" : "Register visit",
        exact: true,
      })
      .click();
    await expect(
      intake.getByLabel(lang === "ar" ? "الوزن" : "Weight", { exact: true }),
    ).toHaveValue("12");
    expect(f.mutations).toEqual([]);
  });
}
