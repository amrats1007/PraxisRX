import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const lang of ["ar", "en"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${lang} ${theme} desk view and arrangement buttons keep neutral hover and keyboard focus`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
        theme,
      });
      const buttons = page.locator(".reception-view-buttons button");
      await expect(buttons).toHaveCount(5);
      const dark = theme === "dark";
      const background = dark ? "rgb(55, 65, 81)" : "rgb(229, 231, 235)";
      const border = dark ? "rgb(107, 114, 128)" : "rgb(156, 163, 175)";
      const color = dark ? "rgb(243, 244, 246)" : "rgb(55, 65, 81)";
      const focus = dark ? "rgb(156, 163, 175)" : "rgb(107, 114, 128)";
      const pressed = await buttons.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("aria-pressed")),
      );
      for (const button of await buttons.all()) {
        await button.hover();
        await expect(button).toHaveCSS("background-color", background);
        await expect(button).toHaveCSS("border-top-color", border);
        await expect(button).toHaveCSS("color", color);
        await expect(button.locator("svg")).toHaveCSS("color", color);
      }
      await buttons.nth(1).hover();
      await page
        .locator(".reception-layout-tools")
        .screenshot({ path: test.info().outputPath("hover.png") });
      await page.mouse.move(0, 0);
      await page.keyboard.press("Tab");
      for (const button of await buttons.all()) {
        await button.focus();
        await expect(button).toHaveCSS("background-color", background);
        await expect(button).toHaveCSS("outline-color", focus);
        await expect(button).toHaveCSS("color", color);
      }
      expect(
        await buttons.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("aria-pressed")),
        ),
      ).toEqual(pressed);
      expect(fixture.mutations).toHaveLength(0);
    });
  }
}
