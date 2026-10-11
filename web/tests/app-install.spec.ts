import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith("/setup")
          ? { required: true, development: true }
          : [],
      },
    }),
  );
});

test("an icon-only install control is visible before the browser offers an install prompt", async ({
  page,
}) => {
  await page.goto("/");
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await expect(install).toBeVisible();
  await expect(install).toHaveText("");
  await page.locator('[name="username"]').fill("retained-install-draft");
  await install.click();
  const dialog = page.getByRole("dialog", { name: "Install app", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("browser menu");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(install).toBeFocused();
  await expect(page.locator('[name="username"]')).toHaveValue(
    "retained-install-draft",
  );
});

test("install control invokes the available browser prompt only after a user click", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    (window as any).installPrompts = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt: async () => {
        (window as any).installPrompts++;
      },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    window.dispatchEvent(event);
  });
  expect(await page.evaluate(() => (window as any).installPrompts)).toBe(0);
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await install.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).installPrompts))
    .toBe(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // App installation completion is reported separately from prompt acceptance.
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(
    page.getByRole("button", { name: "App installed", exact: true }),
  ).toBeDisabled();
});

test("a rejected browser install prompt leaves the control usable", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt: async () => {
        throw new Error("Synthetic prompt error");
      },
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(event);
  });
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await install.click();
  await expect(install).toBeEnabled();
  await expect(
    page.getByRole("dialog", { name: "Install app", exact: true }),
  ).toBeVisible();
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} authenticated narrow headers keep all controls within the viewport`, async ({
    page,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem("praxisrx-language", language),
      lang,
    );
    await page.route("**/api/v1/**", (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const data = pathname.endsWith("/setup")
        ? { required: false, development: true }
        : pathname.endsWith("/public/clinic")
          ? {
              clinic: { nameAr: "عيادة الاختبار", nameEn: "Test clinic" },
              policies: [],
            }
          : pathname.endsWith("/staff/auth/me")
            ? {
                actor: {
                  id: "test",
                  name: "Test doctor",
                  portal: "staff",
                  permissions: ["*"],
                  mustChangePassword: false,
                },
                csrf: "test",
              }
            : [];
      return route.fulfill({ json: { data } });
    });
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto("/staff/appointments");
    const header = page.locator("header.topbar");
    await expect(header).toBeVisible();
    await expect(header.locator(".preference-icon")).toHaveCount(3);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const buttons = await header.locator("button").all();
      for (const button of buttons) {
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      for (const button of await header.locator(".preference-icon").all()) {
        const box = (await button.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
  });
}
