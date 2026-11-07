import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", viewport: { width: 1366, height: 800 } });

async function openSetup(page: Page, lang: "ar" | "en") {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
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
  await page.goto("/");
  await expect(page.locator(".setup-outline")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function expectCurrentStep(page: Page, id: string) {
  const current = page.locator('.setup-outline a[aria-current="step"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute("href", `#${id}`);
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} setup highlights the current step while scrolling down and back up`, async ({
    page,
  }) => {
    await openSetup(page, lang);
    await expectCurrentStep(page, "setup-token");
    const steps = [
      "setup-token",
      "setup-identity",
      "setup-contact",
      "setup-hours",
      "setup-services",
      "setup-admin",
    ];
    for (const id of [...steps.slice(1), ...steps.slice(0, -1).reverse()]) {
      await page
        .locator(`#${id}`)
        .evaluate((section) =>
          window.scrollBy(0, section.getBoundingClientRect().top - 24),
        );
      await expectCurrentStep(page, id);
    }
    // A long section stays current while its heading is above the viewport.
    await page
      .locator("#setup-identity")
      .evaluate((section) =>
        window.scrollBy(0, section.getBoundingClientRect().bottom - 300),
      );
    await expectCurrentStep(page, "setup-identity");
    // Reading does not add hash entries to browser history.
    expect(new URL(page.url()).hash).toBe("");
  });

  test(`${lang} setup keeps anchor navigation and tracks later scrolling and layout changes`, async ({
    page,
  }) => {
    await openSetup(page, lang);
    await page.locator('.setup-outline a[href="#setup-services"]').click();
    await expectCurrentStep(page, "setup-services");
    await page.screenshot({
      path: test.info().outputPath(`setup-current-services-${lang}.png`),
    });
    // Growing the form above the viewport moves the current reading position.
    await page.evaluate(() => {
      const identity = document.getElementById("setup-identity")!;
      document.documentElement.style.overflowAnchor = "none";
      identity.style.minHeight = `${window.scrollY + window.innerHeight}px`;
    });
    await expectCurrentStep(page, "setup-identity");
    await page.evaluate(() => {
      document.getElementById("setup-identity")!.style.minHeight = "";
    });
    await expectCurrentStep(page, "setup-services");
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expectCurrentStep(page, "setup-admin");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectCurrentStep(page, "setup-token");
    await page.screenshot({
      path: test.info().outputPath(`setup-current-step-${lang}.png`),
    });
  });
}
