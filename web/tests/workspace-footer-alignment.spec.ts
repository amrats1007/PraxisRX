import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

const workspaces = [
  {
    label: "reception",
    role: "assistant",
    portal: "staff",
    path: "/staff/reception",
  },
  {
    label: "clinical",
    role: "doctor",
    portal: "staff",
    path: "/staff/dashboard",
  },
  {
    label: "administration",
    role: "admin",
    portal: "staff",
    path: "/staff/admin",
  },
  {
    label: "guardian",
    role: "guardian",
    portal: "guardian",
    path: "/guardian/home",
  },
];

for (const lang of ["ar", "en"])
  for (const width of [390, 1920])
    for (const workspace of workspaces)
      test(`${workspace.label} footer follows content edges in ${lang} at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        if (workspace.portal === "guardian")
          await page.routeWebSocket("**/api/v1/guardian/events", () => {});
        await receptionFixture(page, {
          permissions: ["*"],
          lang,
          ...workspace,
        });
        const main = page.locator("main.workspace-main");
        const footer = page.locator(".workspace > footer.attribution");
        await expect(main).toBeVisible();
        await expect(footer.locator(".footer-overview")).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const edges = await main.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            left: rect.left + parseFloat(style.paddingLeft),
            right: rect.right - parseFloat(style.paddingRight),
          };
        });
        const content = (await footer
          .locator(".footer-overview")
          .boundingBox())!;
        expect(Math.abs(content.x - edges.left)).toBeLessThanOrEqual(1);
        expect(
          Math.abs(content.x + content.width - edges.right),
        ).toBeLessThanOrEqual(1);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (lang === "ar" && test.info().project.name === "chromium")
          await page.screenshot({
            path: `../.local/reception-simplification-20261015/${workspace.label}-${width}.png`,
            fullPage: true,
          });
      });
