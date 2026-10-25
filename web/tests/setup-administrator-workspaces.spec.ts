import { test, expect } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} single workspace switcher opens, dismisses and selects at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        role: "admin",
        permissions: ["*"],
        path: "/staff/admin",
        lang,
      });
      const ar = lang === "ar";
      const header = page.locator("header.system-header");
      const trigger = header.getByRole("button", {
        name: ar ? "تبديل المساحة" : "Switch workspace",
        exact: true,
      });
      const choices = header.getByRole("group", {
        name: ar ? "المساحات المتاحة" : "Available workspaces",
      });
      await expect(header.locator(".workspace-switch")).toHaveCount(1);
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await trigger.press("Enter");
      await expect(choices).toBeVisible();
      await expect(choices.getByRole("button")).toHaveCount(2);
      await expect(
        choices.getByRole("button", {
          name: ar ? "فتح مساحة الإدارة" : "Open administration workspace",
          exact: true,
        }),
      ).toHaveCount(0);
      const doctor = choices.getByRole("button", {
        name: ar ? "فتح مساحة الطبيب" : "Open doctor workspace",
        exact: true,
      });
      await expect(doctor).toBeFocused();
      const bounds = await choices.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath("workspace-switcher-open.png"),
        fullPage: false,
      });
      await page.keyboard.press("Escape");
      await expect(choices).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(choices).toBeVisible();
      await trigger.click();
      await expect(choices).not.toBeVisible();
      await trigger.click();
      await header.locator(".clinic-header-name").click();
      await expect(choices).not.toBeVisible();
      await trigger.press("ArrowDown");
      await expect(doctor).toBeFocused();
      await trigger.click();
      await expect(choices).not.toBeVisible();
      await trigger.press("ArrowUp");
      await expect(
        choices.getByRole("button", {
          name: ar ? "فتح مساحة الاستقبال" : "Open reception workspace",
          exact: true,
        }),
      ).toBeFocused();
      await page.keyboard.press("Home");
      await expect(doctor).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(
        choices.getByRole("button", {
          name: ar ? "فتح مساحة الاستقبال" : "Open reception workspace",
          exact: true,
        }),
      ).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/workspace=doctor/);
      await expect(page.locator(".doctor-home")).toBeVisible();
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(fixture.mutations).toEqual([]);
    });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} setup administrator switches between all staff workspaces without changing account authority`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const fixture = await receptionFixture(page, {
      role: "admin",
      permissions: ["*"],
      path: "/staff/admin",
      lang,
    });
    const ar = lang === "ar";
    const header = page.locator("header.system-header");
    await header
      .getByRole("button", {
        name: ar ? "تبديل المساحة" : "Switch workspace",
        exact: true,
      })
      .click();
    await header
      .getByRole("button", {
        name: ar ? "فتح مساحة الطبيب" : "Open doctor workspace",
        exact: true,
      })
      .click();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await expect(page).toHaveURL(/workspace=doctor/);
    await page.reload();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await page
      .locator(".doctor-app-cards")
      .getByRole("button", {
        name: ar ? "الكشف على المرضى" : "Clinical workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical\?workspace=doctor$/);
    await expect(header).toHaveAttribute("data-doctor", "true");
    await header.locator(".system-header-workspace-home").click();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await page
      .locator(".doctor-app-cards")
      .getByRole("button", { name: ar ? "المرضى" : "Patients", exact: true })
      .click();
    await expect(page).toHaveURL(/\/staff\/patients\?workspace=doctor$/);
    await expect(page.locator(".doctor-patients")).toBeVisible();
    await page.reload();
    await expect(header).toHaveAttribute("data-doctor", "true");
    await expect(page.locator(".doctor-patients")).toBeVisible();
    await header.locator(".system-header-workspace-home").click();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await header
      .getByRole("button", {
        name: ar ? "تبديل المساحة" : "Switch workspace",
        exact: true,
      })
      .click();
    await header
      .getByRole("button", {
        name: ar ? "فتح مساحة الاستقبال" : "Open reception workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/workspace=reception/);
    await expect(header).toHaveAttribute("data-reception", "true");
    await expect(
      page.locator(".reception-app-cards .reception-app-card").first(),
    ).toBeVisible();
    await page.reload();
    await expect(header).toHaveAttribute("data-reception", "true");
    await page.goBack();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await header
      .getByRole("button", {
        name: ar ? "تبديل المساحة" : "Switch workspace",
        exact: true,
      })
      .click();
    await header
      .getByRole("button", {
        name: ar ? "فتح مساحة الإدارة" : "Open administration workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/admin$/);
    await expect(header).toHaveAttribute("data-header-surface", "admin");
    expect(fixture.mutations).toHaveLength(0);
    await page.setViewportSize({ width: 390, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
    await page.screenshot({
      path: test.info().outputPath(`administrator-workspaces-${lang}.png`),
      fullPage: true,
    });
  });
}

test("workspace query cannot switch an assistant or a restricted administrator into clinical work", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    role: "assistant",
    permissions: ["patients.read"],
    path: "/staff/dashboard?workspace=doctor",
  });
  await expect(page.locator("header.system-header")).toHaveAttribute(
    "data-reception",
    "true",
  );
  await expect(page).not.toHaveURL(/workspace=/);
  await receptionFixture(page, {
    role: "admin",
    permissions: ["reports.read"],
    path: "/staff/dashboard?workspace=doctor",
  });
  await expect(page).toHaveURL(/\/staff\/admin/);
  await expect(
    page.locator("header.system-header .workspace-switch"),
  ).toHaveCount(0);
  await expect(
    page
      .locator("header.system-header")
      .getByRole("button", { name: "Open doctor workspace", exact: true }),
  ).toHaveCount(0);
});
