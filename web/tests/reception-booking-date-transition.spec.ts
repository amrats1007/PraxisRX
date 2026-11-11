import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

async function dateFixture(page: Page, lang: "ar" | "en", width = 1440) {
  await page.setViewportSize({ width, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, { permissions: ["*"], lang });
  const holds = new Map<
    string,
    {
      started: () => void;
      released: Promise<void>;
    }
  >();
  const results = new Map<string, { count: number; error?: string }>();
  await page.route("**/api/v1/staff/appointments?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const day = query.get("day")!;
    const hold = holds.get(day);
    hold?.started();
    if (hold) await hold.released;
    const result = results.get(day) || { count: 3 };
    if (result.error) {
      await route.fulfill({
        status: 503,
        json: {
          error: {
            code: "temporarily_unavailable",
            message: result.error,
          },
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        data:
          query.get("countsOnly") === "true"
            ? { scheduled: result.count, cancelled: 0 }
            : Array.from({ length: result.count }, (_, index) => ({
                id: `${day}-${index}`,
                patientId: `patient-${day}-${index}`,
                patientName: `Booking ${day} child ${index + 1}`,
                bookingDay: day,
                bookingOrder: index + 1,
                status: "scheduled",
                version: 1,
                visitType: "exam",
                priority: "normal",
                source: "staff",
              })),
      },
      headers: { "X-Has-More": "false", "X-Page-Limit": "50" },
    });
  });
  await page.reload();
  const panel = page.locator(".reception-booking-panel");
  await expect(panel.locator("tbody tr")).toHaveCount(3, { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  return {
    ...fixture,
    panel,
    results,
    date: panel.locator(".reception-booking-date"),
    hold(day: string) {
      let started!: () => void;
      let release!: () => void;
      const pending = new Promise<void>((resolve) => (started = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      holds.set(day, { started, released });
      return { pending, release };
    },
  };
}

for (const lang of ["en", "ar"] as const)
  for (const width of [1440, 390])
    test(`${lang} ${width}px changing the booking date keeps the list visible and blocks stale actions`, async ({
      page,
    }) => {
      const f = await dateFixture(page, lang, width);
      const height = (await f.panel.boundingBox())!.height;
      const previous = `Booking ${f.day().day} child 1`;
      const held = f.hold("2026-10-20");
      f.results.set("2026-10-20", { count: 2 });
      try {
        await f.date.fill(lang === "ar" ? "2026/10/20" : "20/10/2026");
        await held.pending;
        await page.evaluate(async () => {
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
        await expect(f.panel.locator("table")).toBeVisible();
        await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText(
          "3",
        );
        await expect(
          f.panel.getByText(previous, { exact: true }),
        ).toBeVisible();
        expect((await f.panel.boundingBox())!.height).toBeGreaterThanOrEqual(
          height - 1,
        );
        await expect(
          f.panel.locator(".reception-list-content"),
        ).toHaveAttribute("inert", "");
        await expect(
          f.panel.locator(".reception-appointment-attendance button").first(),
        ).toBeDisabled();
      } finally {
        held.release();
      }
      await expect(f.panel.locator("tbody tr")).toHaveCount(2);
      await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText(
        "2",
      );
      await expect(f.panel).toContainText("Booking 2026-10-20 child 1");
      await expect(f.panel).not.toContainText(previous);
      await expect(
        f.panel.locator(".reception-list-content"),
      ).not.toHaveAttribute("inert", "");
      await expect(f.date).toHaveValue(
        lang === "ar" ? "2026/10/20" : "20/10/2026",
      );
      expect(f.mutations).toEqual([]);
    });

test("rapid booking date changes keep the latest day when an earlier response arrives later", async ({
  page,
}) => {
  const f = await dateFixture(page, "en");
  const first = f.hold("2026-10-20");
  const latest = f.hold("2026-10-21");
  try {
    await f.date.fill("20/10/2026");
    await first.pending;
    await f.date.fill("21/10/2026");
    await latest.pending;
    await expect(f.panel).toContainText(`Booking ${f.day().day} child 1`);
    latest.release();
    await expect(f.panel).toContainText("Booking 2026-10-21 child 1");
    const oldResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith("/appointments") &&
        url.searchParams.get("day") === "2026-10-20"
      );
    });
    first.release();
    await (await oldResponse).finished();
    await expect(f.panel).toContainText("Booking 2026-10-21 child 1");
    await expect(f.panel).not.toContainText("Booking 2026-10-20 child 1");
    await expect(f.date).toHaveValue("21/10/2026");
  } finally {
    first.release();
    latest.release();
  }
  expect(f.mutations).toEqual([]);
});

test("empty and failed booking dates settle explicitly and the failed day can be retried", async ({
  page,
}) => {
  const f = await dateFixture(page, "en");
  f.results.set("2026-10-20", { count: 0 });
  await f.date.fill("20/10/2026");
  await expect(f.panel.locator(".reception-empty")).toBeVisible();
  await expect(f.panel.locator("table")).toHaveCount(0);
  f.results.set("2026-10-21", {
    count: 0,
    error: "Synthetic booking date unavailable",
  });
  await f.date.fill("21/10/2026");
  await expect(f.panel.getByRole("alert")).toContainText(
    "Synthetic booking date unavailable",
  );
  f.results.set("2026-10-21", { count: 1 });
  await f.panel.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(f.panel).toContainText("Booking 2026-10-21 child 1");
  await expect(f.panel.getByRole("alert")).toHaveCount(0);
  expect(f.mutations).toEqual([]);
});
