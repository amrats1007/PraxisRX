import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} horizontal lists remain beside each other with the booking date control at laptop widths`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1846, height: 1000 });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, { permissions: ["*"], lang });
    await page.evaluate(() => document.fonts.ready);
    const arrangement = page.getByRole("group", {
      name: lang === "ar" ? "ترتيب القائمتين" : "List Arrangement",
      exact: true,
    });
    await arrangement
      .getByRole("button", {
        name: lang === "ar" ? "أفقي" : "Horizontal",
        exact: true,
      })
      .click();
    for (const width of [1846, 1640, 1630, 1500, 1490, 1480, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(async () => {
          const queue = await page
            .locator(".reception-queue-panel")
            .boundingBox();
          const booking = await page
            .locator(".reception-booking-panel")
            .boundingBox();
          return (
            !!queue &&
            !!booking &&
            Math.abs(queue.y - booking.y) < 1 &&
            (queue.x + queue.width <= booking.x + 1 ||
              booking.x + booking.width <= queue.x + 1)
          );
        })
        .toBe(true);
      const g = await geometry(page);
      expect(g.overflow).toBe(false);
      for (const header of g.headers) {
        for (const control of [
          header.title,
          header.actions,
          ...header.controls,
        ]) {
          expect(control.x).toBeGreaterThanOrEqual(header.header.x - 1);
          expect(control.right).toBeLessThanOrEqual(header.header.right + 1);
          expect(control.y).toBeGreaterThanOrEqual(header.header.y - 1);
          expect(control.bottom).toBeLessThanOrEqual(header.header.bottom + 1);
        }
      }
      await expect(
        page.getByLabel(lang === "ar" ? "تاريخ قائمة الانتظار" : "Queue date", {
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        page.getByLabel(lang === "ar" ? "تاريخ الحجز" : "Booking Date", {
          exact: true,
        }),
      ).toBeVisible();
      if ([1846, 1440].includes(width))
        await page.locator(".reception-panels").screenshot({
          path: test.info().outputPath(`horizontal-${lang}-${width}.png`),
        });
    }
    expect(
      f.mutations.filter(
        (mutation) => !mutation.path.endsWith("/reception/preferences"),
      ),
    ).toHaveLength(0);
  });
}

async function geometry(page: Page) {
  return page.locator(".reception-panels").evaluate((el) => {
    const rect = (selector: string) =>
      el.querySelector(selector)!.getBoundingClientRect().toJSON();
    const headers = [".reception-queue-panel", ".reception-booking-panel"].map(
      (panel) => ({
        panel: rect(panel),
        header: rect(`${panel} > header`),
        padding:
          parseFloat(
            getComputedStyle(el.querySelector(`${panel} > header`)!)
              .paddingInlineStart,
          ) +
          parseFloat(
            getComputedStyle(el.querySelector(`${panel} > header`)!)
              .paddingInlineEnd,
          ),
        gap: parseFloat(
          getComputedStyle(el.querySelector(`${panel} > header`)!).columnGap,
        ),
        title: rect(`${panel} > header > h2`),
        middle: rect(
          `${panel} ${panel.includes("queue") ? ".reception-queue-counts" : ".reception-booking-header-controls"}`,
        ),
        actions: rect(`${panel} .reception-panel-header-actions`),
        controls: [
          ...el.querySelectorAll(
            `${panel} > header .reception-counts > button, ${panel} > header .numeric-date-control > :is(input[type="text"], button)`,
          ),
        ].map((control) => control.getBoundingClientRect().toJSON()),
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
          Math.max(...values.map((value) => value.panelWidth)) -
            Math.min(...values.map((value) => value.panelWidth)),
        ).toBeGreaterThan(100);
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

function expectSingleHeaderRow(
  g: Awaited<ReturnType<typeof geometry>>,
  rtl: boolean,
) {
  expect(g.overflow).toBe(false);
  expect(g.headers[0].panel.y).toBeCloseTo(g.headers[1].panel.y, 0);
  for (const header of g.headers) {
    const center = header.title.y + header.title.height / 2;
    for (const control of [header.actions, ...header.controls])
      expect(
        Math.abs(control.y + control.height / 2 - center),
      ).toBeLessThanOrEqual(1);
    const left = rtl ? header.actions : header.title;
    const right = rtl ? header.title : header.actions;
    expect(header.middle.x).toBeGreaterThanOrEqual(left.right);
    expect(header.middle.right).toBeLessThanOrEqual(right.x);
  }
}

function expectTwoHeaderRows(g: Awaited<ReturnType<typeof geometry>>) {
  expect(g.overflow).toBe(false);
  expect(g.headers[0].panel.y).toBeCloseTo(g.headers[1].panel.y, 0);
  for (const header of g.headers) {
    expect(
      Math.abs(
        header.actions.y +
          header.actions.height / 2 -
          header.title.y -
          header.title.height / 2,
      ),
    ).toBeLessThanOrEqual(1);
    expect(header.middle.y).toBeGreaterThanOrEqual(header.title.bottom);
    for (const control of header.controls) {
      expect(control.x).toBeGreaterThanOrEqual(header.header.x);
      expect(control.right).toBeLessThanOrEqual(header.header.right);
      expect(
        Math.abs(
          control.y +
            control.height / 2 -
            header.middle.y -
            header.middle.height / 2,
        ),
      ).toBeLessThanOrEqual(1);
    }
  }
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} combined desk clamps both lists after being hidden`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const viewport = { width: 1894, height: 900 };
    const permissions = ["*"];
    const bounds = (deskPage: Page) =>
      deskPage.getByRole("separator").evaluate((separator) => ({
        min: separator.getAttribute("aria-valuemin"),
        max: separator.getAttribute("aria-valuemax"),
      }));
    const standalone = await page.context().newPage();
    await standalone.setViewportSize(viewport);
    await serveRegistrationBuild(standalone);
    await receptionFixture(standalone, { permissions, lang });
    await expect(standalone.locator(".reception-queue-counts")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await standalone.evaluate(() => document.fonts.ready);
    const expected = await bounds(standalone);
    await standalone.close();

    await page.setViewportSize(viewport);
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions,
      lang,
      workflowMode: "combined",
      path: "/staff/clinical",
    });
    const booking = page.getByRole("tab", {
      name: ar ? "الحجز والتسجيل" : "Booking & Registration",
    });
    const exam = page.getByRole("tab", {
      name: ar ? "الكشف" : "Examination",
      exact: true,
    });
    const panels = page.locator(".reception-panels");
    await expect(panels).toBeHidden();
    await expect(page.locator(".reception-queue-counts")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await page.evaluate(() => document.fonts.ready);
    await booking.click();
    const separator = page.getByRole("separator");
    await expect(separator).toBeVisible();
    await expect.poll(() => bounds(page)).toEqual(expected);

    await exam.click();
    await expect(panels).toBeHidden();
    await page.setViewportSize({ ...viewport, width: 1920 });
    await page.setViewportSize(viewport);
    await page.evaluate(() =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
    );
    await booking.click();
    await expect.poll(() => bounds(page)).toEqual(expected);
    const area = (await panels.boundingBox())!;
    for (const edge of [0.01, 0.99]) {
      const handle = (await separator.boundingBox())!;
      const y = handle.y + handle.height / 2;
      await page.mouse.move(handle.x + handle.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width * (ar ? 1 - edge : edge), y);
      await page.mouse.up();
      await expect(separator).toHaveAttribute(
        "aria-valuenow",
        (edge < 0.5 ? expected.min : expected.max)!,
      );
      expectSingleHeaderRow(await geometry(page), ar);
    }
  });
}

for (const lang of ["ar", "en"]) {
  test(`${lang} dragging and keyboard resizing stop immediately before either header wraps`, async ({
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
    await page.evaluate(() => document.fonts.ready);
    const panels = (await page.locator(".reception-panels").boundingBox())!;
    for (const share of [1, 99]) {
      const box = (await separator.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + 25);
      await page.mouse.down();
      await page.mouse.move(
        panels.x +
          panels.width * (lang === "ar" ? 1 - share / 100 : share / 100),
        box.y + 25,
        { steps: 8 },
      );
      await page.mouse.up();
      await expect(separator).toHaveAttribute(
        "aria-valuenow",
        (await separator.getAttribute(
          share === 1 ? "aria-valuemin" : "aria-valuemax",
        ))!,
      );
      const g = await geometry(page);
      expectSingleHeaderRow(g, lang === "ar");
      const narrow = g.headers[share === 1 ? 0 : 1];
      const spare =
        narrow.header.width -
        narrow.padding -
        2 * narrow.gap -
        narrow.title.width -
        narrow.middle.width -
        narrow.actions.width;
      expect(spare).toBeGreaterThanOrEqual(-1);
      expect(spare).toBeLessThanOrEqual(panels.width / 100 + 3);
      await page.locator(".reception-panels").screenshot({
        path: test.info().outputPath(`resizing-${lang}-${share}.png`),
      });
    }
    const maximum = Number(await separator.getAttribute("aria-valuemax"));
    await separator.press(lang === "ar" ? "ArrowLeft" : "ArrowRight");
    await expect(separator).toHaveAttribute("aria-valuenow", String(maximum));
    await separator.press(lang === "ar" ? "ArrowRight" : "ArrowLeft");
    await expect(separator).toHaveAttribute(
      "aria-valuenow",
      String(maximum - 1),
    );
    const booking = page.locator(".reception-booking-panel");
    const middle = booking.locator(".reception-booking-header-controls");
    await expect(
      middle.getByRole("group", {
        name: lang === "ar" ? "حالة الحجز" : "Booking Status",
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
      .locator(".reception-booking-statuses")
      .getByRole("button", {
        name: lang === "ar" ? /حجز$/ : /Booked$/,
        exact: true,
      })
      .click();
    expect(f.mutations).toHaveLength(0);
    await page
      .locator(".reception-panels")
      .screenshot({ path: test.info().outputPath(`resizing-${lang}.png`) });
  });

  test(`${lang} viewport resize fits the measured headers and stacks only when both cannot fit`, async ({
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
    await page.setViewportSize({ width: 1280, height: 1000 });
    const separator = page.getByRole("separator");
    await expect(separator).toBeVisible();
    await expect(async () => {
      expectTwoHeaderRows(await geometry(page));
    }).toPass({ timeout: 5000 });
    await page.setViewportSize({ width: 900, height: 1000 });
    await expect(separator).toBeHidden();
    let g = await geometry(page);
    expect(g.headers[1].panel.y).toBeGreaterThan(g.headers[0].panel.bottom);
    expect(g.overflow).toBe(false);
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
    expectSingleHeaderRow(await geometry(page), lang === "ar");
    expect(f.mutations).toHaveLength(0);
  });
}
