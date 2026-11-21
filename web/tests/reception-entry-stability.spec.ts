import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const [lang, theme] of [
  ["ar", "light"],
  ["ar", "dark"],
  ["en", "light"],
  ["en", "dark"],
] as const) {
  for (const share of [35, 55]) {
    test(`${lang} ${theme} desk entry keeps status filters stable with saved share ${share}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1920, height: 1000 });
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
        theme,
        path: "/staff/dashboard",
      });
      await page.evaluate(() => document.fonts.ready);
      fixture.setPreferences({ ...fixture.preferences(), queueShare: share });
      fixture.setDay({
        ...fixture.day(),
        counts: {
          ...fixture.day().counts,
          waiting: 12,
          inRoom: 9,
          postConsultation: 10,
        },
      });
      let releasePreferences!: () => void;
      let releaseCounts!: () => void;
      const preferencesReady = new Promise<void>((resolve) => {
        releasePreferences = resolve;
      });
      const countsReady = new Promise<void>((resolve) => {
        releaseCounts = resolve;
      });
      await page.route(
        "**/api/v1/staff/reception/preferences",
        async (route) => {
          await preferencesReady;
          await route.fallback();
        },
      );
      await page.route(
        /\/api\/v1\/staff\/(reception\/day|appointments)\?/,
        async (route) => {
          await countsReady;
          if (
            new URL(route.request().url()).searchParams.get("countsOnly") ===
            "true"
          ) {
            await route.fulfill({
              json: { data: { scheduled: 12, cancelled: 3 } },
            });
            return;
          }
          await route.fallback();
        },
      );
      await page.evaluate(() => {
        const state = {
          running: true,
          samples: [] as {
            key: string;
            width: number;
            inset: number;
            panelWidth: number;
            text: string;
          }[][],
        };
        (window as any).headerEntry = state;
        const sample = () => {
          const buttons = Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              ".reception-panel > header .reception-counts > button",
            ),
          );
          const visible = buttons.filter((button) => button.checkVisibility());
          if (visible.length)
            state.samples.push(
              visible.map((button) => {
                const panel = button.closest(".reception-panel")!;
                const p = panel.getBoundingClientRect(),
                  b = button.getBoundingClientRect();
                return {
                  key: `${panel.classList.contains("reception-queue-panel") ? "queue" : "booking"}:${button.dataset.status}`,
                  width: b.width,
                  inset:
                    document.documentElement.dir === "rtl"
                      ? p.right - b.right
                      : b.left - p.left,
                  panelWidth: p.width,
                  text: button.textContent || "",
                };
              }),
            );
          if (state.running) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await page
        .locator(".reception-app-cards")
        .getByRole("button", {
          name:
            lang === "ar" ? "مكتب حجز وتسجيل" : "Booking and Registration Desk",
          exact: true,
        })
        .click();
      const frames = () =>
        page.evaluate(async () => {
          for (let index = 0; index < 8; index++)
            await new Promise(requestAnimationFrame);
        });
      await frames();
      releasePreferences();
      await frames();
      releaseCounts();
      await expect(page.locator(".reception-queue-counts")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      await expect(page.locator(".reception-booking-statuses")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      await frames();
      const samples = await page.evaluate(() => {
        (window as any).headerEntry.running = false;
        return (window as any).headerEntry.samples as {
          key: string;
          width: number;
          inset: number;
          panelWidth: number;
          text: string;
        }[][];
      });
      await page
        .locator(".reception-panels")
        .screenshot({ path: test.info().outputPath("entry.png") });
      await test.info().attach("entry-geometry", {
        body: JSON.stringify(samples, null, 2),
        contentType: "application/json",
      });
      expect(samples.length).toBeGreaterThan(5);
      for (const final of samples.at(-1)!) {
        const values = samples
          .flat()
          .filter((sample) => sample.key === final.key);
        for (const key of ["width", "inset", "panelWidth"] as const) {
          const range = values.map((value) => value[key]);
          expect(
            Math.max(...range) - Math.min(...range),
            `${final.key} ${key}: ${JSON.stringify(values)}`,
          ).toBeLessThan(0.6);
        }
      }
    });
  }
}

test("booking list reads start alongside the waiting list while preferences load", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  // Before the first day snapshot the booking day comes from the device
  // clock; keep it on the fixture's server day so one booking read suffices.
  await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
    path: "/staff/dashboard",
  });
  let releasePreferences!: () => void;
  const preferencesReady = new Promise<void>((resolve) => {
    releasePreferences = resolve;
  });
  await page.route("**/api/v1/staff/reception/preferences", async (route) => {
    await preferencesReady;
    await route.fallback();
  });
  const reads: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/staff/reception/day") reads.push("queue");
    else if (url.pathname === "/api/v1/staff/appointments")
      reads.push(
        url.searchParams.get("countsOnly") === "true"
          ? "booking-counts"
          : "booking-list",
      );
  });
  await page
    .locator(".reception-app-cards")
    .getByRole("button", { name: "Booking and Registration Desk", exact: true })
    .click();
  // The saved arrangement is still loading; neither list may wait for it.
  await expect
    .poll(() => [...new Set(reads)].sort())
    .toEqual(["booking-counts", "booking-list", "queue"]);
  await expect(page.locator(".reception-panel:visible")).toHaveCount(0);
  releasePreferences();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
  await expect(page.locator(".reception-booking-statuses")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  // Revealing the desk must reuse the reads already in flight.
  expect(reads.filter((read) => read === "booking-list")).toHaveLength(1);
  expect(reads.filter((read) => read === "booking-counts")).toHaveLength(1);
});

test("a preference read failure still opens the desk with usable default filters", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
    path: "/staff/dashboard",
  });
  await page.route("**/api/v1/staff/reception/preferences", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: "temporarily_unavailable",
          message: "Preferences temporarily unavailable",
        },
      },
    }),
  );
  await page
    .locator(".reception-app-cards")
    .getByRole("button", { name: "Booking and Registration Desk", exact: true })
    .click();
  await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
  await page.locator('.reception-queue-counts [data-status="in_room"]').click();
  await expect(
    page.locator('.reception-queue-counts [data-status="in_room"]'),
  ).toHaveAttribute("aria-pressed", "true");
});
