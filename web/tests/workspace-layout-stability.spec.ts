import { test, expect, type Page, type Route } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  // Headless Chromium hides scrollbars by default; exercise Windows layout behavior.
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
});

async function measureHome(page: Page, workspace: string) {
  return page.locator(`.${workspace}-home`).evaluate((home) => {
    const rect = (element: Element) => {
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const date = home.querySelector(
      ".page-heading-actions :is(time, .staff-home-date)",
    );
    return {
      clientWidth: document.documentElement.clientWidth,
      layoutWidth: rect(document.documentElement).width,
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      date: date?.textContent,
      cards: [...home.querySelectorAll(".home-app-card")].map((card) => ({
        label: card.getAttribute("aria-label"),
        card: rect(card),
        title: rect(card.querySelector("strong")!),
        description: rect(card.querySelector("small")!),
      })),
    };
  });
}

const workspaceLabels = {
  reception: [
    "مساحة الاستقبال",
    "Reception Workspace",
    "Open reception workspace",
  ],
  doctor: ["مساحة الطبيب", "Doctor Workspace", "Open doctor workspace"],
  administration: [
    "مساحة الإدارة",
    "Administration Workspace",
    "Open Administration Workspace",
  ],
} as const;

async function switchWorkspace(
  page: Page,
  workspace: keyof typeof workspaceLabels,
  lang: "ar" | "en",
  phone: boolean,
) {
  const ar = lang === "ar";
  const [arabic, english, desktopEnglish] = workspaceLabels[workspace];
  const header = page.locator("header.system-header");
  const more = ar ? "المزيد" : "More";
  const controls = phone ? page.locator(".touch-nav") : header;
  await controls
    .getByRole("button", {
      name: phone ? more : ar ? "تبديل المساحة" : "Switch Workspace",
      exact: true,
    })
    .click();
  const menu = phone ? page.getByRole("dialog", { name: more }) : header;
  const target = phone
    ? ar
      ? `${arabic} تبديل المساحة`
      : `${english} Switch workspace`
    : ar
      ? `فتح ${arabic}`
      : desktopEnglish;
  await menu.getByRole("button", { name: target, exact: true }).click();
}

for (const workspace of ["reception", "doctor"] as const)
  for (const lang of ["ar", "en"] as const)
    for (const width of [390, 1280, 1920])
      test(`${workspace} ${lang} ${width}px keeps cards and heading stable during workspace entry`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
        await serveRegistrationBuild(page);
        const fixture = await receptionFixture(page, {
          role: "admin",
          permissions: ["*"],
          lang,
          path: "/staff/admin",
        });
        await page.addStyleTag({
          content: "html::-webkit-scrollbar { width: 16px; }",
        });
        await page.evaluate(() => document.fonts.ready);
        const phone = width === 390;
        const evidence = [];
        for (let entry = 0; entry < 2; entry++) {
          let release!: () => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const delay = async (route: Route) => {
            await gate;
            await route.fallback();
          };
          await page.route("**/api/v1/staff/reception/day?**", delay);
          await page.route("**/api/v1/staff/dashboard?**", delay);
          try {
            await switchWorkspace(page, workspace, lang, phone);
            const home = page.locator(`.${workspace}-home`);
            await expect(home.locator(".home-app-card").first()).toBeVisible();
            const before = await measureHome(page, workspace);
            release();
            await expect(
              home.locator(
                workspace === "reception"
                  ? ".reception-home-metrics"
                  : ".staff-home-stats",
              ),
            ).toBeVisible();
            await expect(home.locator(".state[aria-busy=true]")).toHaveCount(0);
            const after = await measureHome(page, workspace);
            evidence.push({ entry, before, after });
            await writeFile(
              testInfo.outputPath("layout-metrics.json"),
              JSON.stringify(evidence, null, 2),
            );
            expect(before.date).toBeTruthy();
            expect(after.date).toBe(before.date);
            expect(after.layoutWidth).toBe(before.layoutWidth);
            expect(after.scrollWidth).toBeLessThanOrEqual(width);
            expect(after.cards.map((card) => card.label)).toEqual(
              before.cards.map((card) => card.label),
            );
            for (let i = 0; i < before.cards.length; i++)
              for (const part of ["card", "title", "description"] as const)
                for (const dimension of ["x", "y", "width", "height"] as const)
                  expect(
                    Math.abs(
                      after.cards[i][part][dimension] -
                        before.cards[i][part][dimension],
                    ),
                    `${before.cards[i].label} ${part}.${dimension}`,
                  ).toBeLessThanOrEqual(1);
          } finally {
            release();
            await page.unroute("**/api/v1/staff/reception/day?**", delay);
            await page.unroute("**/api/v1/staff/dashboard?**", delay);
          }
          await switchWorkspace(page, "administration", lang, phone);
          await expect(page).toHaveURL(/\/staff\/admin$/);
        }
        await writeFile(
          testInfo.outputPath("layout-metrics.json"),
          JSON.stringify(evidence, null, 2),
        );
        expect(fixture.mutations).toEqual([]);
      });

test("reception date remains visible without permission to read the workday", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, {
    permissions: ["patients.read"],
    lang: "ar",
    path: "/staff",
  });
  await expect(page.locator(".reception-home time")).toHaveAttribute(
    "datetime",
    "2026-10-13",
  );
  expect(fixture.requests.some((path) => path.includes("/reception/day"))).toBe(
    false,
  );
});

for (const response of ["error", "overnight"] as const)
  test(`reception calendar date survives a ${response} workday response`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
    await serveRegistrationBuild(page);
    const fixture = await receptionFixture(page, {
      role: "admin",
      permissions: ["*"],
      lang: "ar",
      path: "/staff/admin",
      prepareDay: (day) => ({ ...day, day: "2026-10-12" }),
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/staff/reception/day?**", async (route) => {
      await gate;
      if (response === "error")
        await route.fulfill({
          status: 503,
          json: { error: { code: "UNAVAILABLE", message: "Unavailable" } },
        });
      else await route.fallback();
    });
    try {
      await page
        .locator("header")
        .getByRole("button", { name: "تبديل المساحة", exact: true })
        .click();
      await page
        .locator("header.system-header")
        .getByRole("button", {
          name: "فتح مساحة الاستقبال",
          exact: true,
        })
        .click();
      const date = page.locator(".reception-home time");
      await expect(date).toHaveAttribute("datetime", "2026-10-13");
      const before = await date.textContent();
      release();
      if (response === "error")
        await expect(
          page.locator(".reception-home .state.error"),
        ).toBeVisible();
      else await expect(page.locator(".reception-home-metrics")).toBeVisible();
      await expect(date).toHaveAttribute("datetime", "2026-10-13");
      await expect(date).toHaveText(before!);
      expect(fixture.mutations).toEqual([]);
    } finally {
      release();
    }
  });
