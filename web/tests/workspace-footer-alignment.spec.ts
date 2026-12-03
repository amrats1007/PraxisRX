import { test, expect, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function contentEdges(page: Page) {
  return page.locator("main.workspace-main").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      left: rect.left + parseFloat(style.paddingLeft),
      right: rect.right - parseFloat(style.paddingRight),
    };
  });
}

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

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1920])
    for (const workspace of workspaces)
      test(`${workspace.label} footer follows content edges in ${lang} at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        if (workspace.portal === "guardian") {
          await page.routeWebSocket("**/api/v1/guardian/events", () => {});
          await guardianWorkspaceFixture(page, { lang, path: workspace.path });
        } else {
          await receptionFixture(page, {
            permissions: ["*"],
            lang,
            ...workspace,
          });
        }
        const main = page.locator("main.workspace-main");
        const footer = page.locator(".workspace > footer.attribution");
        await expect(main).toBeVisible();
        await expect(footer.locator(".footer-overview")).toBeVisible();
        if (width === 390) {
          const rights = footer.locator(".footer-copyright");
          await expect(rights).toHaveCSS(
            "text-align",
            workspace.portal === "guardian" ? "end" : "start",
          );
          await expect(rights).toHaveCSS(
            "direction",
            lang === "ar" ? "rtl" : "ltr",
          );
        }
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const edges = await contentEdges(page);
        if (["reception", "administration"].includes(workspace.label)) {
          const reference = await page.context().newPage();
          try {
            await reference.setViewportSize({ width, height: 900 });
            await serveRegistrationBuild(reference);
            await receptionFixture(reference, {
              permissions: ["*"],
              lang,
              ...workspaces.find((item) => item.label === "clinical")!,
            });
            const doctor = await contentEdges(reference);
            expect(Math.abs(edges.left - doctor.left)).toBeLessThanOrEqual(1);
            expect(Math.abs(edges.right - doctor.right)).toBeLessThanOrEqual(1);
          } finally {
            await reference.close();
          }
        }
        if (workspace.portal === "staff") {
          const header = await page
            .locator(".system-header")
            .evaluate((element) => {
              const rect = element.getBoundingClientRect(),
                style = getComputedStyle(element);
              return {
                left: rect.left + parseFloat(style.paddingLeft),
                right: rect.right - parseFloat(style.paddingRight),
              };
            });
          expect(Math.abs(header.left - edges.left)).toBeLessThanOrEqual(1);
          expect(Math.abs(header.right - edges.right)).toBeLessThanOrEqual(1);
        }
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
