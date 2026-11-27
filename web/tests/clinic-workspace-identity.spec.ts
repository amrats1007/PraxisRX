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
        json: { error: { code: "unauthorized", message: "Sign In" } },
      }),
    );
    await page.goto("/staff");
    await expect(page.locator("header.system-header .brand-name")).toHaveText(
      "PraxisRX",
    );
  });

  test(`${lang} guardian page heading shows the date like the team portal`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, { permissions: ["*"], lang });
    await page.route("**/api/v1/public/clinic", (route) =>
      route.fulfill({
        json: {
          data: {
            clinic: {},
            guardianPortalEnabled: true,
            visitTypes: [],
            policies: [],
          },
        },
      }),
    );
    await page.route("**/api/v1/guardian/auth/me", (route) =>
      route.fulfill({
        json: {
          data: {
            actor: {
              id: "guardian",
              name: "Synthetic account",
              portal: "guardian",
              permissions: ["*"],
              mustChangePassword: false,
            },
            csrf: "test",
            policiesAcknowledged: true,
          },
        },
      }),
    );
    await page.goto("/guardian/home");
    const heading = page.locator(".workspace-page-heading").first();
    await page.setViewportSize({ width: 1280, height: 900 });
    const menu = page.locator(".sidebar nav button");
    await expect(menu).toHaveText(
      lang === "ar"
        ? ["الرئيسية", "المرضى", "المواعيد", "السجلات الطبية"]
        : ["Home", "Patients", "Appointments", "Medical Records"],
    );
    const sidebarBox = (await page.locator(".sidebar").boundingBox())!;
    const headerBox = (await page
      .locator("header.system-header")
      .boundingBox())!;
    expect(sidebarBox.y).toBe(0);
    expect(sidebarBox.height).toBe(900);
    if (lang === "ar")
      expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(sidebarBox.x);
    else expect(headerBox.x).toBeGreaterThanOrEqual(sidebarBox.width);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        heading.locator(".page-heading-actions .administration-heading-date"),
      ).toBeVisible();
      await expect(
        heading.locator(".administration-heading-date > svg"),
      ).toHaveCount(1);
      await expect(heading.locator(".page-heading-eyebrow")).toHaveCount(0);
      if (test.info().project.name === "chromium")
        await heading.screenshot({
          path: test.info().outputPath(`guardian-heading-${lang}-${width}.png`),
        });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const backHome = heading.locator(".page-heading-home");
    await expect(backHome).toHaveCount(0);
    await page
      .locator("header.system-header")
      .getByRole("button", {
        name: lang === "ar" ? "الملف الشخصي" : "My Profile",
        exact: true,
      })
      .click();
    await expect(backHome).toBeVisible();
    await expect(heading.locator(".administration-heading-date")).toHaveCount(
      0,
    );
    // The guardian menu stays on the profile page with nothing marked current,
    // and the page and footer sit beside it.
    await expect(menu).toHaveCount(4);
    await expect(page.locator(".sidebar nav button.active")).toHaveCount(0);
    const profileSidebar = (await page.locator(".sidebar").boundingBox())!;
    expect(profileSidebar.y).toBe(0);
    expect(profileSidebar.height).toBe(900);
    for (const selector of [
      ".app-shell > .workspace",
      ".workspace > .attribution",
    ]) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(Math.round(box.width + profileSidebar.width)).toBe(1280);
      if (lang === "ar")
        expect(box.x + box.width).toBeLessThanOrEqual(profileSidebar.x + 1);
      else expect(box.x).toBeGreaterThanOrEqual(profileSidebar.width - 1);
    }
    if (test.info().project.name === "chromium")
      await page.screenshot({
        path: test.info().outputPath(`guardian-profile-page-${lang}.png`),
      });
    if (test.info().project.name === "chromium")
      await heading.screenshot({
        path: test.info().outputPath(`guardian-profile-heading-${lang}.png`),
      });
    await backHome.click();
    await expect(page).toHaveURL(/\/guardian\/home$/);
    await expect(backHome).toHaveCount(0);
    // A menu item opened from the profile leaves the profile for that page.
    await page
      .locator("header.system-header")
      .getByRole("button", {
        name: lang === "ar" ? "الملف الشخصي" : "My Profile",
        exact: true,
      })
      .click();
    await expect(backHome).toBeVisible();
    await menu.nth(2).click();
    await expect(page).toHaveURL(/\/guardian\/appointments$/);
    await expect(menu.nth(2)).toHaveClass(/active/);
    await expect(page.locator(".app-shell[data-account]")).toHaveCount(0);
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
        name: lang === "ar" ? "مساحة الاستقبال" : "Reception Workspace",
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
      extraPermissions: ["visits.intake", "visits.intake.create"],
    });
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("Nour");
    await search
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const dialog = page.getByRole("dialog");
    const intake = dialog.locator(".registration-intake-details");
    await expect(intake).toHaveCount(1);
    await expect(intake.locator(":scope > summary")).toContainText(
      lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
    );
    await intake.locator(":scope > summary").click();
    const complaint = intake.getByLabel(
      lang === "ar" ? "الشكوى الرئيسية" : "Chief Complaint",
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
        name: lang === "ar" ? "حجز زيارة" : "Book Visit",
        exact: true,
      })
      .click();
    await expect(complaint).toHaveValue("Synthetic complaint");
    await expect(intake.locator("input, select, textarea")).toHaveCount(1);
    if (test.info().project.name === "chromium")
      await intake.screenshot({
        path: test.info().outputPath(`intake-booking-${lang}.png`),
      });
    await dialog
      .getByRole("button", {
        name: lang === "ar" ? "تسجيل زيارة" : "Register Visit",
        exact: true,
      })
      .click();
    await expect(
      intake.getByLabel(lang === "ar" ? "الوزن" : "Weight", { exact: true }),
    ).toHaveValue("12");
    expect(f.mutations).toEqual([]);
  });
}
