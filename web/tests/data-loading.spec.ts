import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import {
  registrationDesignFixture,
  serveRegistrationBuild,
} from "./helpers/registration-design-fixture";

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

for (const lang of ["ar", "en"] as const) {
  test(`${lang} health checks and live refresh keep the loaded page quiet and current`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, { permissions: ["*"], lang });
    const rows = page.locator(".reception-queue-panel tbody");
    const indicators = page.locator(
      ".global-data-loading, .dialog-data-loading",
    );
    await expect(rows).toContainText("Little Nour");
    await expect(indicators).toHaveCount(0);
    let healthReads = 0;
    let releaseHealth!: () => void;
    const health = new Promise<void>((resolve) => {
      releaseHealth = resolve;
    });
    await page.route("**/api/v1/setup", async (route) => {
      healthReads++;
      await health;
      await route.fallback();
    });
    await page.clock.runFor(16000);
    await expect.poll(() => healthReads).toBeGreaterThan(0);
    await page.clock.runFor(300);
    await expect(indicators).toHaveCount(0);
    await expect(rows).toContainText("Little Nour");

    let refreshReads = 0;
    let releaseRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    await page.route("**/api/v1/staff/reception/day?**", async (route) => {
      refreshReads++;
      await refresh;
      await route.fallback();
    });
    f.setDay({
      ...f.day(),
      rows: f
        .day()
        .rows.map((row: any, index: number) =>
          index === 0 ? { ...row, patientName: "Updated Nour" } : row,
        ),
    });
    f.pushEvent("visit.queue");
    await expect.poll(() => refreshReads).toBeGreaterThan(0);
    await page.clock.runFor(300);
    await expect(indicators).toHaveCount(0);
    await expect(rows).toContainText("Little Nour");
    releaseRefresh();
    releaseHealth();
    await expect(rows).toContainText("Updated Nour");
    await expect(indicators).toHaveCount(0);
    expect(f.mutations).toHaveLength(0);
  });

  test(`${lang} periodic holiday refresh preserves a modal draft, focus and layout without flashing`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await registrationDesignFixture(page, {
      lang,
      permissions: ["*"],
    });
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("Nour");
    await search
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    const notes = dialog.getByLabel(f.ar ? "ملاحظات" : "Organizational notes", {
      exact: true,
    });
    await notes.fill("Unsaved draft must stay here");
    await expect(notes).toHaveValue("Unsaved draft must stay here");
    await expect(
      page.locator(".global-data-loading, .dialog-data-loading"),
    ).toHaveCount(0);
    const before = await notes.boundingBox();
    let reads = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/api/v1/staff/holidays/availability?**",
      async (route) => {
        reads++;
        await held;
        await route.fallback();
      },
    );
    await page.clock.runFor(31000);
    await expect.poll(() => reads).toBeGreaterThan(0);
    await page.clock.runFor(300);
    await expect(
      page.locator(".global-data-loading, .dialog-data-loading"),
    ).toHaveCount(0);
    await expect(
      dialog.getByText(f.ar ? "جار تحميل البيانات..." : "Loading data...", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(notes).toHaveValue("Unsaved draft must stay here");
    await expect(notes).toBeFocused();
    expect(await notes.boundingBox()).toEqual(before);
    release();
    await expect(notes).toHaveValue("Unsaved draft must stay here");
    expect(f.mutations).toHaveLength(0);
  });
}
