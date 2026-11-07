import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} mouse hints wait a full second and restart when the hovered target changes`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["*"],
      path: "/staff/reception",
    });
    await page.evaluate(() => {
      const panel = document.createElement("div");
      panel.style.cssText = "position:fixed;top:300px;left:20px;z-index:20";
      panel.innerHTML =
        '<button id="delay-first" data-tooltip="First help">First</button><button id="delay-second" data-tooltip="Second help">Second</button>';
      document.body.append(panel);
    });
    const hint = page.getByRole("tooltip");
    await page.clock.pauseAt(new Date());
    await page.locator("#delay-first").hover();
    await page.clock.runFor(999);
    await expect(hint).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(hint).toHaveText("First help");
    await page.locator("#delay-second").hover();
    await page.clock.runFor(500);
    await page.locator("#delay-first").hover();
    await page.clock.runFor(999);
    await expect(hint).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(hint).toHaveText("First help");
    await page.mouse.move(0, 0);
    await expect(hint).toHaveCount(0);
    await page.locator("#delay-second").hover();
    await page.clock.runFor(500);
    await page.mouse.move(0, 0);
    await page.clock.runFor(1000);
    await expect(hint).toHaveCount(0);
  });

  for (const focused of [false, true])
    test(`${lang} mouse hints close immediately on leave with focus ${focused}`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      await receptionFixture(page, {
        lang,
        permissions: ["*"],
        path: "/staff/reception",
      });
      await page.evaluate(() => {
        const button = document.createElement("button");
        button.id = "leave-hint";
        button.textContent = "Hint action";
        button.dataset.tooltip = "Help on hover";
        button.style.cssText = "position:fixed;top:300px;left:20px;z-index:20";
        document.body.append(button);
      });
      const trigger = page.locator("#leave-hint");
      const hint = page.getByRole("tooltip");
      await trigger.hover();
      await expect(hint).toHaveText("Help on hover");
      if (focused) {
        await trigger.click();
        // WebKit does not focus buttons on a mouse click by default.
        await trigger.focus();
        await expect(trigger).toBeFocused();
      }
      // Freeze timers to prove leaving does not depend on a delayed close.
      await page.clock.pauseAt(new Date());
      await page.mouse.move(0, 0);
      await expect(hint).toHaveCount(0);
      if (focused) await expect(trigger).toBeFocused();
      await expect(trigger).not.toHaveAttribute("aria-describedby");
      await trigger.hover();
      await page.clock.runFor(1000);
      await expect(hint).toHaveText("Help on hover");
    });

  test(`${lang} leaving the window cancels visible and pending mouse hints`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["*"],
      path: "/staff/reception",
    });
    const trigger = page
      .locator(".preference-controls button[aria-pressed]")
      .first();
    await trigger.hover();
    const hint = page.getByRole("tooltip");
    await expect(hint).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(hint).toHaveCount(0);
    await page.mouse.move(0, 0);
    await page.clock.pauseAt(new Date());
    await trigger.hover();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.clock.runFor(1000);
    await expect(hint).toHaveCount(0);
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} existing accessible instructions remain authoritative while a hint is visible`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["*"],
      path: "/staff/reception",
    });
    const language = page
      .locator(".preference-controls button[aria-description]")
      .first();
    const description = await language.getAttribute("aria-description");
    await language.focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await expect(language).toHaveAccessibleDescription(description!);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} system hints use the notes card design at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await serveRegistrationBuild(page);
      await receptionFixture(page, {
        lang,
        theme: lang === "en" ? "dark" : "light",
        permissions: ["*"],
        path: "/staff/reception",
      });
      const trigger = page
        .locator(".preference-controls button[aria-pressed]")
        .first();
      await expect(trigger).toBeVisible();
      const label = await trigger.getAttribute("aria-label");
      await trigger.hover();
      const hint = page.getByRole("tooltip");
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText(label!);
      await expect(hint).toHaveClass(/system-tooltip-surface/);
      await expect(hint).toHaveCSS("border-top-width", "1px");
      await expect(hint).toHaveCSS("border-inline-start-width", "3px");
      await expect(hint).toHaveCSS(
        lang === "ar" ? "border-right-width" : "border-left-width",
        "3px",
      );
      await expect(hint).toHaveCSS(
        lang === "ar" ? "border-left-width" : "border-right-width",
        "1px",
      );
      const teal = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--teal)";
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      await expect(hint).toHaveCSS("border-inline-start-color", teal);
      await expect(hint).toHaveCSS("border-radius", "12px");
      await expect(trigger).not.toHaveAttribute("title");
      await expect(trigger).toHaveAttribute(
        "aria-describedby",
        (await hint.getAttribute("id")) as string,
      );
      const bounds = await hint.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(8);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width - 8);
      await page.screenshot({
        path: info.outputPath(`system-hint-${lang}-${width}.png`),
      });
      await page.keyboard.press("Escape");
      await expect(hint).toHaveCount(0);
      await page.mouse.move(0, 0);
      await trigger.focus();
      await expect(hint).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(hint).toHaveCount(0);
    });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} long dynamic hints wrap, scroll and preserve descriptions and actions`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["*"],
      path: "/staff/reception",
    });
    const text = `\n  ${lang === "ar" ? "تعليمات إضافية" : "Additional instructions"}\n20 kg · ABC-123 · 27/10/2026\n${"ملاحظات طويلة mixed English text\n".repeat(50)}${"UnbrokenText".repeat(50)}`;
    await page.evaluate((text) => {
      const description = document.createElement("span");
      description.id = "existing-help";
      description.hidden = true;
      description.textContent = "Original description";
      const button = document.createElement("button");
      button.id = "dynamic-hint";
      button.textContent = "?";
      button.setAttribute("aria-label", "Dynamic hint");
      button.setAttribute("aria-describedby", "existing-help");
      button.dataset.tooltip = text;
      button.style.cssText =
        "position:fixed;bottom:12px;right:12px;width:40px;height:40px;z-index:10";
      button.addEventListener(
        "click",
        () =>
          (button.dataset.clicks = String(
            Number(button.dataset.clicks || 0) + 1,
          )),
      );
      document.body.append(description, button);
    }, text);
    const trigger = page.locator("#dynamic-hint"),
      hint = page.getByRole("tooltip"),
      body = hint.locator(".system-tooltip-content");
    await trigger.focus();
    await expect(hint).toHaveText(text);
    expect(await body.textContent()).toBe(text);
    await expect(trigger).toHaveAttribute(
      "aria-describedby",
      /^existing-help\s/,
    );
    const bounds = await hint.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(8);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(792);
    expect(bounds!.height).toBeLessThanOrEqual(320);
    expect(
      await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await trigger.press("Alt+ArrowDown");
    await expect(body).toBeFocused();
    const pageY = await page.evaluate(() => scrollY);
    await body.hover();
    await page.mouse.wheel(0, 350);
    await expect
      .poll(() => body.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    expect(await page.evaluate(() => scrollY)).toBe(pageY);
    await page.screenshot({
      path: info.outputPath(`long-system-hint-${lang}.png`),
    });
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-describedby", "existing-help");
    await trigger.click();
    await expect(trigger).toHaveAttribute("data-clicks", "1");
    await trigger.evaluate((el) => (el as HTMLElement).blur());
    await trigger.focus();
    await expect(hint).toBeVisible();
    await trigger.evaluate((el) =>
      el.setAttribute("data-tooltip", "Updated help"),
    );
    await expect(hint).toHaveText("Updated help");
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await expect(hint).toHaveCount(0);
    await trigger.evaluate((el) => (el as HTMLElement).blur());
    await trigger.focus();
    await expect(hint).toBeVisible();
    await trigger.evaluate((el) => el.remove());
    await expect(hint).toHaveCount(0);
  });

  test(`${lang} modal, nested, disabled and SVG hints stay above their dialog`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 800 });
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang,
      permissions: ["*"],
      path: "/staff/reception",
    });
    await page.evaluate(() => {
      const dialog = document.createElement("dialog");
      dialog.id = "hint-dialog";
      dialog.setAttribute("aria-label", "Hint dialog");
      dialog.style.cssText = "width:360px;max-width:90vw;padding:24px";
      dialog.innerHTML =
        '<button id="modal-help" data-tooltip="Dialog control help">Dialog control</button><button id="disabled-help" disabled data-tooltip="Why disabled">Disabled</button><div id="outer-help" data-tooltip="Outer help" style="padding:24px"><span id="inner-help" data-tooltip="Inner help">Nested detail</span></div><svg width="180" height="50"><circle id="svg-help" cx="30" cy="25" r="10" role="button" tabindex="0" aria-label="Measurement point" data-tooltip="27/10/2026 · 20 kg" /></svg>';
      document.body.append(dialog);
      dialog.showModal();
    });
    const dialog = page.getByRole("dialog", { name: "Hint dialog" }),
      hint = page.getByRole("tooltip");
    await page.locator("#modal-help").focus();
    await expect(hint).toHaveText("Dialog control help");
    expect(await hint.evaluate((el) => el.closest("dialog")?.id)).toBe(
      "hint-dialog",
    );
    expect(await hint.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    await expect(hint).toBeVisible();
    const top = await hint.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
      );
    });
    expect(top).toBe(true);
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.locator("#disabled-help").hover();
    await expect(hint).toHaveText("Why disabled");
    await page.locator("#inner-help").hover();
    await expect(hint).toHaveText("Inner help");
    await page.locator("#outer-help").hover({ position: { x: 3, y: 3 } });
    await expect(hint).toHaveText("Outer help");
    await page.locator("#svg-help").focus();
    await expect(hint).toHaveText("27/10/2026 · 20 kg");
    await page.locator("#svg-help").press("Alt+ArrowDown");
    await expect(hint.locator(".system-tooltip-content")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#svg-help")).toBeFocused();
    await expect(hint).toHaveCount(0);
    await page.locator("#modal-help").focus();
    await expect(hint).toBeVisible();
    await dialog.evaluate((el) => (el as HTMLDialogElement).close());
    await expect(hint).toHaveCount(0);
  });
}

test.describe("touch hints", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 800 },
  });
  test("long press reveals help, normal taps keep their action, and movement cancels help", async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      lang: "ar",
      permissions: ["*"],
      path: "/staff/reception",
    });
    await page.evaluate(() => {
      const button = document.createElement("button");
      button.id = "touch-help";
      button.textContent = "Touch action";
      button.dataset.tooltip = "تعليمات اللمس";
      button.style.cssText = "position:fixed;top:300px;left:20px;z-index:20";
      button.addEventListener(
        "click",
        () =>
          (button.dataset.clicks = String(
            Number(button.dataset.clicks || 0) + 1,
          )),
      );
      document.body.append(button);
    });
    const trigger = page.locator("#touch-help"),
      hint = page.getByRole("tooltip");
    await trigger.tap();
    await expect(trigger).toHaveAttribute("data-clicks", "1");
    await page.keyboard.press("Escape");
    await trigger.dispatchEvent("pointerdown", {
      pointerType: "touch",
      clientX: 30,
      clientY: 310,
      bubbles: true,
    });
    await expect(hint).toHaveText("تعليمات اللمس");
    await trigger.dispatchEvent("pointerup", {
      pointerType: "touch",
      bubbles: true,
    });
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await trigger.dispatchEvent("pointerdown", {
      pointerType: "touch",
      clientX: 30,
      clientY: 310,
      bubbles: true,
    });
    await trigger.dispatchEvent("pointermove", {
      pointerType: "touch",
      clientX: 30,
      clientY: 350,
      bubbles: true,
    });
    await page.waitForTimeout(650);
    await expect(hint).toHaveCount(0);
    await trigger.dispatchEvent("pointerup", {
      pointerType: "touch",
      bubbles: true,
    });
    await expect(trigger).toHaveAttribute("data-clicks", "1");
  });
});

test("hint shortcuts preserve ordinary arrows and native field validation", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    lang: "en",
    permissions: ["*"],
    path: "/staff/reception",
  });
  await page.evaluate(() => {
    // Isolate shortcut handling from the page scroll that dismisses hints.
    document.documentElement.style.overflow = "hidden";
    const panel = document.createElement("div");
    panel.style.cssText = "position:fixed;top:300px;left:20px;z-index:20";
    panel.innerHTML =
      '<button id="arrow-action" data-tooltip="Arrow help">Arrow action</button><select id="hint-select" aria-label="Hint select" data-tooltip="Selection help"><option>a</option><option>b</option></select><input id="hint-input" aria-label="Required name" data-tooltip="Name guidance" required pattern=".*\\S.*" />';
    document.body.append(panel);
    for (const el of panel.querySelectorAll("button, select, input"))
      el.addEventListener("keydown", (event) => {
        if ((event as KeyboardEvent).key === "ArrowDown") {
          (el as HTMLElement).dataset.prevented = String(
            event.defaultPrevented,
          );
          (el as HTMLElement).dataset.keys = String(
            Number((el as HTMLElement).dataset.keys || 0) + 1,
          );
        }
      });
  });
  const button = page.locator("#arrow-action"),
    select = page.locator("#hint-select"),
    input = page.locator("#hint-input"),
    hint = page.getByRole("tooltip");
  await button.focus();
  await expect(hint).toBeVisible();
  await button.press("ArrowDown");
  await expect(button).toHaveAttribute("data-prevented", "false");
  await select.focus();
  await expect(hint).toHaveText("Selection help");
  await select.press("ArrowDown");
  await expect(select).toHaveAttribute("data-prevented", "false");
  await select.press("Alt+ArrowDown");
  await expect(select).toHaveAttribute("data-prevented", "false");
  await page.keyboard.press("Escape");
  await input.focus();
  await expect(hint).toHaveText("Name guidance");
  await input.fill("   ");
  expect(
    await input.evaluate((el) => (el as HTMLInputElement).checkValidity()),
  ).toBe(false);
  await input.fill("Valid name");
  expect(
    await input.evaluate((el) => (el as HTMLInputElement).checkValidity()),
  ).toBe(true);
  await input.press("Alt+ArrowDown");
  await expect(input).toHaveAttribute("data-prevented", "false");
  await expect(input).toBeFocused();
});
