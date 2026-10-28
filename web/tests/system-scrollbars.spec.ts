import { expect, test, type Locator } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({
  serviceWorkers: "block",
  // Do not let Chromium's headless default conceal a missing application rule.
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
});

async function hiddenScrollbar(control: Locator) {
  const result = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    const pseudo = getComputedStyle(element, "::-webkit-scrollbar");
    return {
      width: style.scrollbarWidth,
      webkitDisplay: pseudo.display,
      gutterX:
        (element as HTMLElement).offsetWidth -
        element.clientWidth -
        parseFloat(style.borderLeftWidth || "0") -
        parseFloat(style.borderRightWidth || "0"),
      gutterY:
        (element as HTMLElement).offsetHeight -
        element.clientHeight -
        parseFloat(style.borderTopWidth || "0") -
        parseFloat(style.borderBottomWidth || "0"),
    };
  });
  expect(result.width).toBe("none");
  // Gecko does not expose WebKit pseudo-element styles; standard support is sufficient.
  if (test.info().project.name !== "firefox")
    expect(result.webkitDisplay).toBe("none");
  expect(result.gutterX).toBeLessThanOrEqual(1);
  expect(result.gutterY).toBeLessThanOrEqual(1);
}

for (const width of [1440, 390])
  test.describe(`${width}px hidden scrollbars`, () => {
    test.use({ hasTouch: width === 390 });
    for (const lang of ["ar", "en"] as const)
      test(`${lang} page, nested lists, horizontal content, textarea and modal still scroll`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 800 });
        const fixture = await registrationDesignFixture(page, { lang });
        await page.evaluate(() => {
          const host = document.createElement("section");
          host.id = "scrollbar-probes";
          host.style.cssText =
            "padding:24px;min-height:1800px;display:grid;align-content:start;gap:20px";
          for (const [id, horizontal] of [
            ["scroll-list", false],
            ["scroll-horizontal", true],
          ] as const) {
            const box = document.createElement("div");
            box.id = id;
            box.tabIndex = 0;
            box.dir = "ltr";
            box.style.cssText =
              "width:280px;height:100px;overflow:auto;scrollbar-width:thin;border:1px solid black";
            const content = document.createElement("div");
            content.style.cssText = horizontal
              ? "width:1600px;height:50px"
              : "height:650px";
            content.textContent = "Synthetic scrollable content ".repeat(20);
            box.append(content);
            host.append(box);
          }
          const label = document.createElement("label");
          label.textContent = "Synthetic long text";
          const textarea = document.createElement("textarea");
          textarea.id = "scroll-textarea";
          textarea.placeholder = "Enter synthetic text";
          textarea.style.cssText = "width:280px;height:100px;overflow:auto";
          textarea.value = Array.from(
            { length: 45 },
            (_, i) => `Synthetic line ${i + 1}`,
          ).join("\n");
          label.append(textarea);
          host.append(label);
          document.body.append(host);
        });
        await expect(page.locator("html")).toHaveCSS("scrollbar-width", "none");
        expect(
          await page.evaluate(
            () => innerWidth - document.documentElement.clientWidth,
          ),
        ).toBe(0);
        await page.mouse.move(width / 2, 740);
        await page.mouse.wheel(0, 360);
        await expect
          .poll(() => page.evaluate(() => scrollY))
          .toBeGreaterThan(0);
        await page.evaluate(() => {
          scrollTo(0, 0);
          document.body.tabIndex = -1;
          document.body.focus();
        });
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
        await page.keyboard.press("PageDown");
        await expect
          .poll(() => page.evaluate(() => scrollY))
          .toBeGreaterThan(0);
        for (const id of [
          "scroll-list",
          "scroll-horizontal",
          "scroll-textarea",
        ]) {
          const box = page.locator(`#${id}`);
          await box.scrollIntoViewIfNeeded();
          await hiddenScrollbar(box);
          await box.hover();
          await page.mouse.wheel(
            id === "scroll-horizontal" ? 300 : 0,
            id === "scroll-horizontal" ? 0 : 260,
          );
          await expect
            .poll(() =>
              box.evaluate(
                (element, horizontal) =>
                  horizontal ? element.scrollLeft : element.scrollTop,
                id === "scroll-horizontal",
              ),
            )
            .toBeGreaterThan(0);
        }
        await expect(page.locator("#scroll-textarea")).toHaveValue(
          Array.from({ length: 45 }, (_, i) => `Synthetic line ${i + 1}`).join(
            "\n",
          ),
        );
        await page.locator("#scroll-list").focus();
        await page.locator("#scroll-list").evaluate((el) => {
          el.scrollTop = 0;
        });
        await expect
          .poll(() =>
            page.locator("#scroll-list").evaluate((el) => el.scrollTop),
          )
          .toBe(0);
        await page.keyboard.press("ArrowDown");
        await expect
          .poll(() =>
            page.locator("#scroll-list").evaluate((el) => el.scrollTop),
          )
          .toBeGreaterThan(0);
        await page
          .locator(".reception-patient-search")
          .getByRole("button", {
            name: lang === "ar" ? "مريض جديد" : "New patient",
            exact: true,
          })
          .click();
        const content = page.locator(
          "#reception-registration-dialog .modal-content",
        );
        await expect(content).toBeVisible();
        await hiddenScrollbar(content);
        expect(
          await content.evaluate((el) => el.scrollHeight > el.clientHeight),
        ).toBe(true);
        await content.hover();
        await page.mouse.wheel(0, 320);
        await expect
          .poll(() => content.evaluate((el) => el.scrollTop))
          .toBeGreaterThan(0);
        await content.focus();
        await content.evaluate((el) => {
          el.scrollTop = 0;
        });
        await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBe(0);
        await page.keyboard.press("PageDown");
        await expect
          .poll(() => content.evaluate((el) => el.scrollTop))
          .toBeGreaterThan(0);
        await page.screenshot({
          path: info.outputPath(`hidden-scrollbars-${lang}-${width}.png`),
        });
        await page.keyboard.press("Escape");
        await expect(content).toHaveCount(0);
        // Keep the native touch gesture last: Chromium's gesture scroll latch
        // can otherwise consume a subsequent synthetic mouse-wheel sequence.
        if (width === 390 && info.project.name === "chromium") {
          const list = page.locator("#scroll-list");
          await list.scrollIntoViewIfNeeded();
          await list.evaluate((el) => {
            el.scrollTop = 0;
          });
          const bounds = (await list.boundingBox())!;
          const cdp = await page.context().newCDPSession(page);
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x: bounds.x + 50, y: bounds.y + 80 }],
          });
          for (let step = 1; step <= 5; step++)
            await cdp.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x: bounds.x + 50, y: bounds.y + 80 - step * 12 }],
            });
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
          await expect
            .poll(() => list.evaluate((el) => el.scrollTop))
            .toBeGreaterThan(0);
          await cdp.detach();
        }
        expect(fixture.mutations).toEqual([]);
      });
  });
