import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function geometry(page: Page) {
  return page.locator(".reception-panels").evaluate((el) => {
    const rect = (selector: string) =>
      el.querySelector(selector)!.getBoundingClientRect().toJSON();
    const headers = [".reception-queue-panel", ".reception-booking-panel"].map(
      (panel) => ({
        panel: rect(panel),
        header: rect(`${panel} > header`),
        title: rect(`${panel} > header > h2`),
        middle: rect(
          `${panel} ${panel.includes("queue") ? ".reception-queue-counts" : ".reception-booking-header-controls"}`,
        ),
        actions: rect(`${panel} .reception-panel-header-actions`),
      }),
    );
    return {
      headers,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
}

for (const lang of ["ar", "en"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`${lang} ${theme} dragging across compact widths keeps header edges and title sizing stable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1920, height: 1000 });
      await serveRegistrationBuild(page);
      await receptionFixture(page, {
        permissions: ["queue.read", "appointments.manage"],
        lang,
      });
      await page.evaluate(async (value) => {
        document.documentElement.dataset.theme = value;
        await document.fonts.ready;
      }, theme);
      const separator = page.getByRole("separator");
      await expect(separator).toBeVisible();
      const panels = (await page.locator(".reception-panels").boundingBox())!;
      const samples: any[][] = [];
      for (const share of [
        32, 38, 40, 42, 50, 58, 60, 62, 68, 62, 60, 58, 50, 42, 40, 38, 32,
      ]) {
        const handle = (await separator.boundingBox())!;
        await page.mouse.move(handle.x + handle.width / 2, handle.y + 20);
        await page.mouse.down();
        await page.mouse.move(
          panels.x +
            panels.width * (lang === "ar" ? 1 - share / 100 : share / 100),
          handle.y + 20,
        );
        await page.mouse.up();
        await page.evaluate(() => new Promise(requestAnimationFrame));
        samples.push(
          await page.locator(".reception-panel").evaluateAll(
            (elements, rtl) =>
              elements.map((panel) => {
                const title = panel.querySelector("header > h2")!,
                  actions = panel.querySelector(
                    ".reception-panel-header-actions",
                  )!,
                  svg = title.querySelector("svg")!,
                  p = panel.getBoundingClientRect(),
                  t = title.getBoundingClientRect(),
                  a = actions.getBoundingClientRect();
                return {
                  panelWidth: p.width,
                  actionInset: rtl ? a.left - p.left : p.right - a.right,
                  titleInset: rtl ? p.right - t.right : t.left - p.left,
                  titleFont: getComputedStyle(title).fontSize,
                  titleGap: getComputedStyle(title).gap,
                  titleIconWidth: svg.getBoundingClientRect().width,
                  actionsWidth: a.width,
                };
              }),
            lang === "ar",
          ),
        );
      }
      await test.info().attach("header-resize-geometry", {
        body: JSON.stringify(samples, null, 2),
        contentType: "application/json",
      });
      for (let index = 0; index < 2; index++) {
        const values = samples.map((sample) => sample[index]);
        expect(
          Math.min(...values.map((value) => value.panelWidth)),
        ).toBeLessThan(740);
        expect(
          Math.max(...values.map((value) => value.panelWidth)),
        ).toBeGreaterThan(740);
        for (const key of [
          "actionInset",
          "titleInset",
          "titleIconWidth",
          "actionsWidth",
        ]) {
          const range = values.map((value) => value[key]);
          expect(
            Math.max(...range) - Math.min(...range),
            `${index} ${key}: ${JSON.stringify(values)}`,
          ).toBeLessThan(0.6);
        }
        expect(new Set(values.map((value) => value.titleFont)).size).toBe(1);
        expect(new Set(values.map((value) => value.titleGap)).size).toBe(1);
      }
    });
  }
}

function expectIntact(g: Awaited<ReturnType<typeof geometry>>, rtl: boolean) {
  expect(g.overflow).toBe(false);
  for (const h of g.headers) {
    expect(h.title.height, JSON.stringify(h)).toBeLessThan(40);
    const left = rtl ? h.actions : h.title,
      right = rtl ? h.title : h.actions;
    expect(h.middle.x + h.middle.width / 2).toBeCloseTo(
      h.panel.width <= 740
        ? (left.right + right.x) / 2
        : h.header.x + h.header.width / 2,
      0,
    );
    expect(h.middle.y + h.middle.height / 2).toBeCloseTo(
      h.title.y + h.title.height / 2,
      0,
    );
    expect(h.middle.x).toBeGreaterThanOrEqual(left.right);
    expect(h.middle.right).toBeLessThanOrEqual(right.x);
  }
}

for (const lang of ["ar", "en"]) {
  test(`${lang} dragging either extreme and keyboard resizing preserve both header minimums`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      permissions: ["queue.read", "appointments.manage"],
      lang,
    });
    const separator = page.getByRole("separator");
    await expect(separator).toBeVisible();
    const minimums = [Infinity, Infinity];
    for (const side of [8, 1912]) {
      const box = (await separator.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + 25);
      await page.mouse.down();
      await page.mouse.move(side, box.y + 25, { steps: 8 });
      await page.mouse.up();
      const g = await geometry(page);
      expect(g.headers[0].panel.width).toBeGreaterThanOrEqual(560);
      expect(g.headers[1].panel.width).toBeGreaterThanOrEqual(560);
      g.headers.forEach((header, i) => {
        minimums[i] = Math.min(minimums[i], header.panel.width);
      });
      expectIntact(g, lang === "ar");
      await page.locator(".reception-panels").screenshot({
        path: test.info().outputPath(`minimums-${lang}-${side}.png`),
      });
    }
    expect(minimums[0]).toBeLessThanOrEqual(600);
    expect(minimums[1]).toBeLessThanOrEqual(600);
    for (let i = 0; i < 40; i++)
      await separator.press(lang === "ar" ? "ArrowLeft" : "ArrowRight");
    expectIntact(await geometry(page), lang === "ar");
    const booking = page.locator(".reception-booking-panel");
    const middle = booking.locator(".reception-booking-header-controls");
    await expect(
      middle.getByRole("group", {
        name: lang === "ar" ? "حالة الحجز" : "Booking status",
      }),
    ).toBeVisible();
    await booking
      .getByRole("button", {
        name: lang === "ar" ? /ملغى$/ : /Cancelled$/,
        exact: true,
      })
      .click();
    await expect(
      booking.getByRole("button", {
        name: lang === "ar" ? /ملغى$/ : /Cancelled$/,
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await booking
      .getByRole("button", {
        name: lang === "ar" ? /محجوز$/ : /Booked$/,
        exact: true,
      })
      .click();
    expect(f.mutations).toHaveLength(0);
    await page
      .locator(".reception-panels")
      .screenshot({ path: test.info().outputPath(`minimums-${lang}.png`) });
  });

  test(`${lang} viewport resize clamps saved widths and stacks lists when both minimums cannot fit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      permissions: ["queue.read", "appointments.manage"],
      lang,
    });
    f.setPreferences({ ...f.preferences(), queueShare: 65 });
    await page.reload();
    await page.setViewportSize({ width: 1440, height: 1000 });
    const separator = page.getByRole("separator");
    await expect(separator).toBeVisible();
    await expect
      .poll(async () => (await geometry(page)).headers[1].panel.width)
      .toBeGreaterThanOrEqual(560);
    expectIntact(await geometry(page), lang === "ar");
    await page.setViewportSize({ width: 1100, height: 1000 });
    await expect(separator).toBeHidden();
    let g = await geometry(page);
    expect(g.headers[1].panel.y).toBeGreaterThan(g.headers[0].panel.bottom);
    expectIntact(g, lang === "ar");
    await page.setViewportSize({ width: 390, height: 1000 });
    await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
    g = await geometry(page);
    expect(g.overflow).toBe(false);
    const middle = page.locator(".reception-booking-header-controls");
    await expect(
      middle.getByRole("button", {
        name: lang === "ar" ? /ملغى$/ : /Cancelled$/,
        exact: true,
      }),
    ).toBeVisible();
    await page.setViewportSize({ width: 1920, height: 1000 });
    await expect(separator).toBeVisible();
    expectIntact(await geometry(page), lang === "ar");
    expect(f.mutations).toHaveLength(0);
  });
}
