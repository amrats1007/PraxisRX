import { expect, test, type Locator } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

// Resolve a theme token where the buttons render so overrides are honoured.
const token = (tools: Locator, name: string) =>
  tools.evaluate((element, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    element.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);

for (const lang of ["ar", "en"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${lang} ${theme} only the selected desk view and arrangement buttons are tinted`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
        theme,
      });
      const tools = page.locator(".reception-layout-tools");
      const buttons = page.locator(".reception-view-buttons button");
      await expect(buttons).toHaveCount(5);
      const surface = await token(tools, "--surface");
      const tint = await token(tools, "--teal-soft");
      const teal = await token(tools, "--teal");
      const text = await token(tools, "--text");
      expect(tint).not.toBe(surface);
      const pressed = await buttons.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("aria-pressed")),
      );
      // One desk view and one arrangement are selected.
      expect(pressed.filter((value) => value === "true")).toHaveLength(2);
      await page.mouse.move(0, 0);
      for (const [index, button] of (await buttons.all()).entries()) {
        const selected = pressed[index] === "true";
        await expect(button).toHaveCSS(
          "background-color",
          selected ? tint : surface,
        );
        if (selected) {
          await expect(button).toHaveCSS("border-top-color", teal);
          await expect(button).toHaveCSS("color", teal);
        }
      }
      for (const [index, button] of (await buttons.all()).entries()) {
        const selected = pressed[index] === "true";
        await button.hover();
        // Hover never makes an unselected choice look selected.
        await expect(button).toHaveCSS(
          "background-color",
          selected ? tint : surface,
        );
        await expect(button).toHaveCSS("color", selected ? teal : text);
      }
      await page.mouse.move(0, 0);
      await page
        .locator(".reception-layout-tools")
        .screenshot({ path: test.info().outputPath("buttons.png") });
      for (const [index, button] of (await buttons.all()).entries()) {
        await button.focus();
        await expect(button).toHaveCSS(
          "background-color",
          pressed[index] === "true" ? tint : surface,
        );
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
