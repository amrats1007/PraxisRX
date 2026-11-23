import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { bookingRequestFixture } from "./booking-request-fixture";
import { designVisit, doctorFixture } from "./helpers/doctor-workspace-fixture";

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
  // The tab bar sits along the bottom edge on phones and tablets alike.
  const bar = (await nav.boundingBox())!;
  const screen = page.viewportSize()!;
  expect(
    Math.abs(bar.y + bar.height - screen.height),
    "Tab bar at the bottom",
  ).toBeLessThanOrEqual(1);
  expect(bar.width, "Tab bar across the screen").toBeGreaterThanOrEqual(
    screen.width - 1,
  );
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

const touchTab = (page: Page, name: string) =>
  page.locator(".touch-nav").getByRole("button", { name, exact: true });

/** The doctor in the room with a weight already taken and two more fields. */
async function doctorInRoom(page: Page) {
  await doctorFixture(page, { lang: "ar", visit: designVisit });
  const fields = [
    { key: "weight", type: "number", unit: "kg", enabled: true },
    { key: "temperature", type: "number", unit: "°C", enabled: true },
  ].map((field) => ({
    ...field,
    nameAr: field.key === "weight" ? "الوزن" : "الحرارة",
    nameEn: field.key === "weight" ? "Weight" : "Temperature",
  }));
  await page.route("**/api/v1/staff/reception/visits/*/preparation*", (route) =>
    route.fulfill({
      json: {
        data: {
          visit: designVisit,
          intake: {
            fields,
            observations: designVisit.observations,
            requirements: [],
          },
        },
      },
    }),
  );
}

test("doctor visit works like an app screen", async ({ page }) => {
  const phone = page.viewportSize()!.width < 600;
  await doctorInRoom(page);
  await expectTouchShell(page);
  // Live counts on the tabs: one waiting (Home), one in the room (Visit).
  await expect(
    touchTab(page, "الرئيسية").locator(".touch-tab-badge"),
  ).toHaveText("1");
  await expect(touchTab(page, "الكشف").locator(".touch-tab-badge")).toHaveText(
    "1",
  );
  // A screen opened from another one gets Back; a tab does not.
  const back = page
    .locator("header.system-header")
    .getByRole("button", { name: "رجوع", exact: true });
  await expect(back).toHaveCount(0);
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", { name: "الكشف على المرضى", exact: true })
    .tap();
  await expect(back).toBeVisible();
  await page
    .locator(`.clinical-room-option[data-visit-id="${designVisit.id}"]`)
    .tap();
  await expect(
    page.locator('.clinical-room-option[aria-pressed="true"]'),
  ).toHaveAttribute("data-visit-id", designVisit.id);
  // Every summary value is shown in full, never cut to one line.
  await expect(
    page.locator(".clinical-patient-summary").getByText("Routine follow-up"),
  ).toBeVisible();
  expect(
    await page
      .locator(
        ".clinical-patient-summary .clinical-summary-preview, .clinical-overview-result-counts",
      )
      .evaluateAll((items) =>
        items
          .filter(
            (item) =>
              (item as HTMLElement).offsetParent &&
              item.scrollWidth > item.clientWidth + 1,
          )
          .map((item) => item.textContent),
      ),
  ).toEqual([]);
  // Phones fold the summary to the essentials; the rest is one tap away.
  const overview = page.locator(".clinical-overview");
  const plan = page.locator(".clinical-encounter-summary-row");
  if (phone) {
    await expect(overview).toHaveAttribute("data-touch-summary", "folded");
    await expect(page.locator(".clinical-allergies")).toBeVisible();
    await expect(plan).toBeHidden();
    await page
      .getByRole("button", { name: "عرض الملخص كاملًا", exact: true })
      .tap();
    await expect(plan).toBeVisible();
  } else {
    await expect(overview).not.toHaveAttribute("data-touch-summary", /.+/);
    await expect(plan).toBeVisible();
  }
  await shot(page, "doctor-visit");
  // Measurements step with − and + at each reading's precision.
  await page.getByRole("button", { name: "تعديل", exact: true }).first().tap();
  const weight = page.getByRole("spinbutton", { name: "الوزن" });
  await expect(weight).toHaveValue("14");
  const more = page.getByRole("button", { name: "زيادة الوزن", exact: true });
  await more.tap();
  await more.tap();
  await expect(weight).toHaveValue("14.2");
  await page.getByRole("button", { name: "إنقاص الوزن", exact: true }).tap();
  await expect(weight).toHaveValue("14.1");
  await shot(page, "doctor-steppers");
  // Back returns to the screen the visit was opened from.
  await back.tap();
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(back).toHaveCount(0);
});

test("the More sheet closes from its close button and the account row", async ({
  page,
}) => {
  await doctorInRoom(page);
  const sheet = page.getByRole("dialog", { name: "المزيد" });
  await touchTab(page, "المزيد").tap();
  await expect(sheet).toBeVisible();
  // A mouse or pen click (pointer capture on the sheet head must not swallow it).
  await sheet.getByRole("button", { name: "إغلاق", exact: true }).click();
  await expect(sheet).toBeHidden();
  await touchTab(page, "المزيد").tap();
  await sheet.locator(".touch-sheet-account").tap();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "الملف الشخصي" }).first(),
  ).toBeVisible();
});

test("tablet landscape shows the patient beside the visit", async ({
  page,
}) => {
  test.skip(page.viewportSize()!.width < 600, "Tablets only");
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({
    width: Math.max(width, height),
    height: Math.min(width, height),
  });
  await doctorInRoom(page);
  await touchTab(page, "الكشف").tap();
  await page
    .locator(`.clinical-room-option[data-visit-id="${designVisit.id}"]`)
    .tap();
  await expect(page.locator(".clinical-patient-summary")).toBeVisible();
  const panels = (await page
    .locator(".clinical-patient-panels")
    .boundingBox())!;
  const visit = (await page.locator(".clinical-tabbed-surface").boundingBox())!;
  // Side by side (either order: Arabic puts the patient on the right).
  expect(
    panels.x + panels.width <= visit.x + 1 ||
      visit.x + visit.width <= panels.x + 1,
  ).toBe(true);
  expect(Math.abs(panels.y - visit.y)).toBeLessThan(4);
  await shot(page, "doctor-tablet-landscape");
});
