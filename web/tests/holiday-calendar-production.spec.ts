import { test, expect } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} production booking calendar is reachable at ${width}px in both themes`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
      const { patient } = await registrationDesignFixture(page, { lang });
      await page.route("**/api/v1/staff/holidays/availability?**", (route) => {
        const data = allAllowedHolidayAvailability(
          new URL(route.request().url()),
          "2026-10-13",
        );
        data.days = data.days.map((entry) => ({
          ...entry,
          holiday: entry.date === "2026-10-14",
          allowed: entry.date !== "2026-10-14",
        }));
        return route.fulfill({ json: { data } });
      });
      const search = page.locator(".reception-patient-search");
      await search.getByRole("combobox").fill("Nour");
      await search
        .getByRole("option")
        .filter({ hasText: patient.name })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByRole("button", {
          name: ar ? "حجز زيارة" : "Book Visit",
          exact: true,
        })
        .click();
      const date = ar ? "التاريخ" : "Date";
      await dialog.getByLabel(date, { exact: true }).fill("2026-10-13");
      const field = dialog
        .locator(".holiday-date-field")
        .filter({ has: page.getByLabel(date, { exact: true }) });
      const inputBox = (await field.locator("input").boundingBox())!;
      const iconBox = (await field
        .locator(".holiday-date-control > button")
        .boundingBox())!;
      expect(iconBox.x).toBeGreaterThanOrEqual(inputBox.x + inputBox.width);
      await dialog
        .getByRole("button", {
          name: ar ? `فتح تقويم ${date}` : `Open ${date} calendar`,
          exact: true,
        })
        .click();
      const calendar = dialog.locator(".holiday-calendar");
      await page.evaluate(() => document.fonts.ready);
      const headings = await calendar
        .locator(".holiday-calendar-grid > :not(button)")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return {
              day: element.textContent,
              lines: range.getClientRects().length,
              textWidth: range.getBoundingClientRect().width,
              cellWidth: element.clientWidth,
            };
          }),
        );
      expect(headings).toHaveLength(7);
      for (const heading of headings) {
        expect
          .soft(heading.lines, `${heading.day} must stay on one line`)
          .toBe(1);
        expect
          .soft(heading.textWidth, `${heading.day} must fit its column`)
          .toBeLessThanOrEqual(heading.cellWidth);
      }
      for (const button of await calendar
        .locator(".holiday-calendar-heading button")
        .all()) {
        expect(
          await button.evaluate((element) => {
            const path = element.querySelector("svg path") as SVGPathElement;
            const matrix = path.getScreenCTM()!;
            const tip = path
              .getPointAtLength(path.getTotalLength() / 2)
              .matrixTransform(matrix);
            const end = path.getPointAtLength(0).matrixTransform(matrix);
            const title = element
              .parentElement!.querySelector("strong")!
              .getBoundingClientRect();
            return element.getBoundingClientRect().x < title.x
              ? tip.x < end.x
              : tip.x > end.x;
          }),
        ).toBe(true);
      }
      await calendar.scrollIntoViewIfNeeded();
      await expect(calendar).toBeInViewport({ ratio: 0.98 });
      await expect(calendar.locator('[data-day="2026-10-14"]')).toBeDisabled();
      await expect(calendar.locator('[data-day="2026-10-15"]')).toBeEnabled();
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
        }, theme);
        await page.screenshot({
          path: test
            .info()
            .outputPath(`calendar-${lang}-${width}-${theme}.png`),
          animations: "disabled",
        });
        await calendar.screenshot({
          path: test
            .info()
            .outputPath(`calendar-detail-${lang}-${width}-${theme}.png`),
          animations: "disabled",
        });
      }
      await calendar.locator('[data-day="2026-10-15"]').click();
      await expect(dialog.getByLabel(date, { exact: true })).toHaveValue(
        "2026-10-15",
      );
      await expect(dialog).toBeVisible();
    });
