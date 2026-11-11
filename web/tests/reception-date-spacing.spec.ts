import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({
  serviceWorkers: "block",
  baseURL: "http://127.0.0.1:8080",
  locale: "en-GB",
});

for (const lang of ["ar", "en"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${lang} ${theme} booking date shows the complete clinic format beside the calendar button`, async ({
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
      await date.fill(lang === "ar" ? "2026/10/20" : "20/10/2026");
      await date.blur();
      await expect(date).toHaveValue(
        lang === "ar" ? "2026/10/20" : "20/10/2026",
      );
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const inputBox = (await date.boundingBox())!;
      const picker = date.locator("..").getByRole("button");
      const pickerBox = (await picker.boundingBox())!;
      expect(inputBox.width).toBeGreaterThanOrEqual(120);
      expect(inputBox.x + inputBox.width + 3).toBeLessThanOrEqual(pickerBox.x);
      await date
        .locator("..")
        .screenshot({ path: test.info().outputPath("booking-date.png") });
      await picker.click();
      await page.keyboard.press("Escape");
      expect(errors).toEqual([]);
      expect(fixture.mutations).toHaveLength(0);
    });
  }
}
