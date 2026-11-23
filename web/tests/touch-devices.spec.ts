import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { bookingRequestFixture } from "./booking-request-fixture";

// Runs only in the touch device projects (iPhone/iPad on WebKit, Android
// phone/tablet on Chromium); see playwright.config.ts. Every interaction is a
// real tap so touch-only code paths run.
test.use({ serviceWorkers: "block" });

const expected = (page: Page) =>
  page.viewportSize()!.width < 600 ? "phone" : "tablet";

async function expectTouchShell(page: Page) {
  await expect(page.locator("html")).toHaveAttribute(
    "data-device",
    expected(page),
  );
  const nav = page.locator(".touch-nav");
  await expect(nav).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
    "No sideways page scroll",
  ).toBeLessThanOrEqual(1);
  // Every tab label is shown in full.
  expect(
    await nav
      .locator(".touch-tab-label")
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.scrollWidth > label.clientWidth + 1)
          .map((label) => label.textContent),
      ),
  ).toEqual([]);
}

async function expectFullMoreSheet(page: Page, ar: boolean) {
  await page
    .locator(".touch-nav")
    .getByRole("button", { name: ar ? "المزيد" : "More", exact: true })
    .tap();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  // Groups keep their full height; the sheet body scrolls instead.
  expect(
    await sheet
      .locator(".touch-sheet-group")
      .evaluateAll(
        (groups) =>
          groups.filter((group) => group.scrollHeight > group.clientHeight + 1)
            .length,
      ),
  ).toBe(0);
  await sheet
    .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
    .tap();
  await expect(sheet).toBeHidden();
}

// Viewport screenshots only: a full-page capture in Chromium's mobile
// emulation drops the touch emulation (pointer: coarse), which turns the app
// into its desktop layout for the rest of the test.
async function shot(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({
      path: test.info().outputPath(`${name}.png`),
    }),
    contentType: "image/png",
  });
}

test("reception queue shows every badge without paging arrows", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, { permissions: ["*"], lang: "ar" });
  await expect(page.locator(".reception-desk")).toBeVisible();
  await expectTouchShell(page);
  const strips = page.locator(".reception-badge-strip");
  if (await strips.count()) {
    await expect(strips.first()).toHaveAttribute("data-wrap", "");
    await expect(page.locator(".reception-badge-arrow")).toHaveCount(0);
  }
  // Queue filters span the panel: two even columns on phones, one row of
  // four on tablets.
  const counts = page.locator(".reception-queue-panel .reception-queue-counts");
  const header = page.locator(".reception-queue-panel > header");
  const [countsBox, headerBox] = [
    (await counts.boundingBox())!,
    (await header.boundingBox())!,
  ];
  expect(countsBox.width).toBeGreaterThan(headerBox.width - 60);
  await shot(page, "reception");
  await expectFullMoreSheet(page, true);
});

test("guardian portal pages fit the screen", async ({ page }) => {
  await guardianWorkspaceFixture(page, {
    lang: "ar",
    path: "/guardian/home",
    twoChildren: true,
  });
  await expect(page.locator("main")).toBeVisible();
  await expectTouchShell(page);
  await shot(page, "guardian-home");
  for (const [label, name] of [
    ["المرضى", "guardian-children"],
    ["السجل", "guardian-records"],
  ] as const) {
    await page
      .locator(".touch-nav")
      .getByRole("button", { name: label, exact: true })
      .tap();
    await expect(page.locator("main")).toBeVisible();
    await expectTouchShell(page);
    await shot(page, name);
  }
  await expectFullMoreSheet(page, true);
});

test("guardian booking times form a grid of time-only slots", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  // Twelve five-minute slots on the chosen day.
  await page.route("**/api/v1/guardian/appointments/slots?**", (route) =>
    route.fulfill({
      json: {
        data: Array.from({ length: 12 }, (_, index) => ({
          startAt: new Date(Date.UTC(2030, 0, 14, 8, index * 5)).toISOString(),
          priceMinor: 20000,
        })),
      },
    }),
  );
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("نوع الزيارة", { exact: true }).selectOption("consult");
  const slots = page.locator(".slots button");
  await expect(slots).toHaveCount(12);
  await expectTouchShell(page);
  const boxes = await slots.evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return {
        top: Math.round(box.top),
        height: box.height,
        text: button.textContent || "",
        label: button.getAttribute("aria-label") || "",
      };
    }),
  );
  const perRow = boxes.filter((box) => box.top === boxes[0].top).length;
  expect(perRow).toBeGreaterThanOrEqual(3);
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    // The visible text is the time; the accessible name keeps the date.
    expect(box.text).not.toContain("2030");
    expect(box.label).toContain(box.text.trim());
  }
  await slots.nth(4).tap();
  await expect(slots.nth(4)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".guardian-booking-summary")).toBeVisible();
  await shot(page, "guardian-booking");
});

test("administration tabs are short and the More sheet lists every app", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    role: "admin",
    permissions: ["*"],
    path: "/staff/admin",
    lang: "ar",
  });
  await expect(page.locator("main")).toBeVisible();
  await expectTouchShell(page);
  await expect(page.locator(".touch-nav .touch-tab-label").first()).toHaveText(
    "الإدارة",
  );
  await shot(page, "admin-home");
  await expectFullMoreSheet(page, true);
});
