import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  test(`${lang} concurrent reception panels share one loading message until the last read settles`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    await serveRegistrationBuild(page);
    const fixture = await receptionFixture(page, { permissions: ["*"], lang });
    await expect(page.locator(".reception-queue-panel tbody")).toContainText(
      "Little Nour",
    );
    const pending: { path: string; release: () => Promise<void> }[] = [];
    await page.route(
      /\/api\/v1\/staff\/(?:reception\/day|appointments)\?/,
      async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get("countsOnly") === "true")
          return route.fallback();
        await new Promise<void>((resolve) => {
          pending.push({
            path: url.pathname,
            release: async () => {
              await route.fulfill({
                json: {
                  data: url.pathname.endsWith("/day") ? fixture.day() : [],
                },
              });
              resolve();
            },
          });
        });
      },
    );
    await page.reload();
    await expect.poll(() => pending.length).toBeGreaterThanOrEqual(2);
    const indicators = page.locator('[role="status"]:visible').filter({
      hasText:
        lang === "ar" ? /^جار تحميل البيانات\.\.\.$/ : /^Loading data\.\.\.$/,
    });
    await expect(indicators).toHaveCount(1);
    await page.screenshot({
      path: test.info().outputPath(`single-loading-${lang}.png`),
      fullPage: true,
    });
    const first = pending.findIndex((item) => item.path.endsWith("/day"));
    await pending.splice(first, 1)[0].release();
    await expect(indicators).toHaveCount(1);
    for (const item of pending.splice(0)) await item.release();
    await expect(indicators).toHaveCount(0);
    await expect(page.locator(".reception-queue-panel tbody")).toContainText(
      "Little Nour",
    );
    expect(fixture.mutations).toHaveLength(0);
  });
