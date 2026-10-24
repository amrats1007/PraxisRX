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

test("the app manifest provides correctly sized 192 and 512 pixel install icons", async ({
  request,
}) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.id).toBe("/");
  expect(manifest.related_applications).toEqual([
    {
      platform: "webapp",
      url: "/manifest.webmanifest",
      id: new URL("/", response.url()).href,
    },
  ]);
  expect(manifest.prefer_related_applications).toBe(false);
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(
      (entry: { sizes: string; purpose?: string }) =>
        entry.sizes === `${size}x${size}` &&
        (!entry.purpose || entry.purpose.split(" ").includes("any")),
    );
    expect(icon, `Manifest needs a ${size}x${size} install icon`).toBeTruthy();
    const image = await request.get(icon.src);
    expect(image.ok()).toBe(true);
    const bytes = await image.body();
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(size);
    expect(bytes.readUInt32BE(20)).toBe(size);
  }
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
  await expect(
    page.getByRole("heading", { name: "Clinic setup", exact: true }),
  ).toBeVisible();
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

test("an install prompt received before React mounts remains available to the install control", async ({
  page,
}) => {
  let releaseMain!: () => void;
  const heldMain = new Promise<void>((resolve) => (releaseMain = resolve));
  let mainRequested!: () => void;
  const mainRequest = new Promise<void>((resolve) => (mainRequested = resolve));
  await page.route(
    /\/(?:src\/main\.tsx|assets\/index-[^/]+\.js)(?:\?|$)/,
    async (route) => {
      mainRequested();
      await heldMain;
      await route.continue();
    },
  );
  const navigation = page.goto("/");
  try {
    await Promise.race([mainRequest, navigation]);
    await expect(page.locator("#root")).toBeEmpty();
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
  } finally {
    releaseMain();
  }
  await navigation;
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await expect(install).toBeVisible();
  expect(await page.evaluate(() => (window as any).installPrompts)).toBe(0);
  await install.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).installPrompts))
    .toBe(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a rejected browser install prompt leaves the control usable", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Clinic setup", exact: true }),
  ).toBeVisible();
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

test("a dismissed prompt is consumed and a later browser prompt can be used", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Clinic setup", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    (window as any).installPrompts = 0;
    (window as any).offerInstall = () => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(event, {
        prompt: async () => {
          (window as any).installPrompts++;
          (window as any).installPromptHadUserActivation =
            navigator.userActivation.isActive;
        },
        userChoice: Promise.resolve({ outcome: "dismissed" }),
      });
      window.dispatchEvent(event);
    };
    (window as any).offerInstall();
  });
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await install.click();
  await expect(install).toBeEnabled();
  expect(await page.evaluate(() => (window as any).installPrompts)).toBe(1);
  expect(
    await page.evaluate(() => (window as any).installPromptHadUserActivation),
  ).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await install.click();
  await expect(
    page.getByRole("dialog", { name: "Install app", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).installPrompts)).toBe(1);
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window as any).offerInstall());
  await install.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).installPrompts))
    .toBe(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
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
    const header = page.locator("header.system-header");
    await expect(header).toBeVisible();
    await expect(header.locator(".brand-name")).toHaveText("PraxisRX");
    await expect(header.locator(".brand-name")).toHaveAttribute("dir", "ltr");
    await expect(page.locator(".clinic-label strong")).toHaveText(
      lang === "ar" ? "عيادة الاختبار" : "Test clinic",
    );
    await header
      .getByRole("button", {
        name: lang === "ar" ? "القائمة" : "Menu",
        exact: true,
      })
      .click();
    const sidebar = page.locator(".sidebar.show");
    await expect(sidebar).toBeVisible();
    await expect
      .poll(() =>
        header.evaluate((element) => {
          const symbol = element
            .querySelector(".brand-symbol")!
            .getBoundingClientRect();
          const name = element
            .querySelector(".brand-name")!
            .getBoundingClientRect();
          return symbol.right < name.left;
        }),
      )
      .toBe(true);
    const close = sidebar.locator(".mobile-close");
    await expect(close).toBeVisible();
    await expect
      .poll(async () => (await close.boundingBox())!.x)
      .toBeGreaterThanOrEqual(0);
    await expect
      .poll(async () => {
        const closeBox = (await close.boundingBox())!;
        return closeBox.x + closeBox.width;
      })
      .toBeLessThanOrEqual(320);
    await close.click();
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
