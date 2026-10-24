import { expect, test } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await serveRegistrationBuild(page);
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

for (const lang of ["ar", "en"]) {
  test(`${lang} an already installed PWA disables installation in an ordinary browser tab and after reload`, async ({
    page,
  }) => {
    await page.addInitScript((language) => {
      localStorage.setItem("praxisrx-language", language);
      Object.defineProperty(navigator, "getInstalledRelatedApps", {
        configurable: true,
        value: async () => [
          {
            platform: "webapp",
            id: location.origin + "/",
            url: location.origin + "/manifest.webmanifest",
          },
        ],
      });
    }, lang);
    await page.goto("/");
    expect(
      await page.evaluate(
        () => matchMedia("(display-mode: standalone)").matches,
      ),
    ).toBe(false);
    const installed = page.getByRole("button", {
      name: lang === "ar" ? "التطبيق مثبت" : "App installed",
      exact: true,
    });
    await expect(installed).toBeDisabled();
    await page.reload();
    await expect(installed).toBeDisabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("focus refreshes installation and removal without losing the current draft", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).installedApps = [];
    Object.defineProperty(navigator, "getInstalledRelatedApps", {
      configurable: true,
      value: async () => (window as any).installedApps,
    });
  });
  await page.goto("/");
  const install = page.getByRole("button", {
    name: "Install app",
    exact: true,
  });
  await expect(install).toBeEnabled();
  await page.locator('[name="username"]').fill("retained-draft");
  await install.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => {
    (window as any).installedApps = [
      {
        platform: "webapp",
        id: location.origin + "/",
        url: location.origin + "/manifest.webmanifest",
      },
    ];
    dispatchEvent(new Event("focus"));
  });
  await expect(
    page.getByRole("button", { name: "App installed", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[name="username"]')).toHaveValue("retained-draft");
  await page.evaluate(() => {
    (window as any).installedApps = [];
    dispatchEvent(new Event("focus"));
  });
  await expect(install).toBeEnabled();
});

for (const scenario of ["unsupported", "rejected", "unrelated"]) {
  test(`${scenario} installed-app checks retain a usable install control`, async ({
    page,
  }) => {
    await page.addInitScript((mode) => {
      Object.defineProperty(navigator, "getInstalledRelatedApps", {
        configurable: true,
        value:
          mode === "unsupported"
            ? undefined
            : async () => {
                if (mode === "rejected") throw Error("Unavailable");
                return [
                  { platform: "play", id: "other.app" },
                  {
                    platform: "webapp",
                    id: location.origin + "/other-app",
                    url: location.origin + "/another-manifest.json",
                  },
                ];
              },
      });
    }, scenario);
    await page.goto("/");
    const install = page.getByRole("button", {
      name: "Install app",
      exact: true,
    });
    await expect(install).toBeEnabled();
    await install.click();
    await expect(
      page.getByRole("dialog", { name: "Install app", exact: true }),
    ).toBeVisible();
  });
}

test("a pending detection cannot undo an appinstalled event", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "getInstalledRelatedApps", {
      configurable: true,
      value: () =>
        new Promise((resolve) => {
          (window as any).finishDetection = resolve;
        }),
    });
  });
  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).finishDetection))
    .toBe("function");
  await page.evaluate(() => {
    dispatchEvent(new Event("appinstalled"));
    (window as any).finishDetection([]);
  });
  await expect(
    page.getByRole("button", { name: "App installed", exact: true }),
  ).toBeDisabled();
});
