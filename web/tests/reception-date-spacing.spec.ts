import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({
  serviceWorkers: "block",
  baseURL: "http://127.0.0.1:8080",
  locale: "en-GB",
});

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Native date-part geometry is inspected through Chromium DevTools.",
);

for (const lang of ["ar", "en"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${lang} ${theme} booking date leaves room between the complete year and calendar icon`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1920, height: 1000 });
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
        theme,
      });
      const date = page.locator(".reception-booking-date");
      await expect(date).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await date.fill("2026-10-20");
      await date.blur();
      const cdp = await page.context().newCDPSession(page);
      const { root } = await cdp.send("DOM.getDocument", {
        depth: -1,
        pierce: true,
      });
      const nodes: (typeof root)[] = [];
      const walk = (node: typeof root) => {
        nodes.push(node);
        for (const child of [
          ...(node.children || []),
          ...(node.shadowRoots || []),
        ])
          walk(child);
      };
      walk(root);
      const input = nodes.find(
        (node) =>
          node.nodeName === "INPUT" &&
          node.attributes?.includes("reception-booking-date"),
      )!;
      nodes.length = 0;
      walk(input);
      const year = nodes.find((node) =>
        node.attributes?.includes("-webkit-datetime-edit-year-field"),
      )!;
      const picker = nodes.find((node) =>
        node.attributes?.includes("-webkit-calendar-picker-indicator"),
      )!;
      expect(
        year,
        JSON.stringify(nodes.map((node) => node.attributes)),
      ).toBeTruthy();
      expect(picker).toBeTruthy();
      const yearBox = (
        await cdp.send("DOM.getBoxModel", { nodeId: year.nodeId })
      ).model.border;
      const iconBox = (
        await cdp.send("DOM.getBoxModel", { nodeId: picker.nodeId })
      ).model.border;
      await date.screenshot({
        path: test.info().outputPath("booking-date.png"),
      });
      await test.info().attach("native-date-geometry", {
        body: JSON.stringify({ yearBox, iconBox }),
        contentType: "application/json",
      });
      expect(Math.max(yearBox[0], yearBox[2]) + 4).toBeLessThanOrEqual(
        Math.min(iconBox[0], iconBox[2]),
      );
      expect(fixture.mutations).toHaveLength(0);
    });
  }
}
