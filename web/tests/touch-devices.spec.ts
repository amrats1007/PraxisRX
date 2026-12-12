import { expect, test as base, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
import { bookingRequestFixture } from "./booking-request-fixture";
import { designVisit, doctorFixture } from "./helpers/doctor-workspace-fixture";

// Runs only in the touch device projects (iPhone/iPad on WebKit, Android
// phone/tablet on Chromium); see playwright.config.ts. Every interaction is a
// real tap so touch-only code paths run.
const test = base.extend<{ offlineShellAvailable: boolean }>({
  offlineShellAvailable: [true, { option: true }],
  page: async ({ page, offlineShellAvailable }, use) => {
    // These fixtures route requests inside the browser, so a real service
    // worker cannot fetch the shell. Control registration without a server.
    await page.addInitScript((available) => {
      const registration = Object.assign(new EventTarget(), { active: {} });
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          register: async () => {
            if (!available) throw new Error("Offline shell unavailable");
            return registration;
          },
        },
      });
    }, offlineShellAvailable);
    await use(page);
  },
});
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
  await expect(page.locator("#startup-screen")).toBeHidden({ timeout: 15000 });
  await test.info().attach(name, {
    body: await page.screenshot({
      path: test.info().outputPath(`${name}.png`),
      scale: "css",
    }),
    contentType: "image/png",
  });
}

test("reception queue shows every badge without paging arrows", async ({
  page,
}) => {
  if (expected(page) === "phone") {
    await page.setViewportSize({ width: 342, height: 668 });
  }
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
    prepareDay: (day) => ({
      ...day,
      counts: { ...day.counts, waiting: 128 },
    }),
  });
  await expect(page.locator(".reception-desk")).toBeVisible();
  await expectTouchShell(page);
  const strips = page.locator(".reception-badge-strip");
  if (await strips.count()) {
    await expect(strips.first()).toHaveAttribute("data-wrap", "");
    await expect(page.locator(".reception-badge-arrow")).toHaveCount(0);
  }
  const counts = page.locator(".reception-queue-panel .reception-queue-counts");
  const header = page.locator(".reception-queue-panel > header");
  const statusButtons = counts.getByRole("button");
  await expect(statusButtons).toHaveCount(4);
  await expect(counts.locator('button[data-status="waiting"] b')).toHaveText(
    "128",
  );
  const [countsBox, headerBox] = [
    (await counts.boundingBox())!,
    (await header.boundingBox())!,
  ];
  expect(countsBox.width).toBeGreaterThan(headerBox.width - 60);
  const bounds = await statusButtons.evaluateAll((buttons) =>
    buttons.map((button) => {
      const { top, left, right, height } = button.getBoundingClientRect();
      return {
        top,
        left,
        right,
        height,
        overflow: button.scrollWidth - button.clientWidth,
      };
    }),
  );
  const tops = bounds.map(({ top }) => top);
  expect(
    Math.max(...tops) - Math.min(...tops),
    "All four queue status buttons share one row",
  ).toBeLessThanOrEqual(1);
  for (const { left, right, height, overflow } of bounds) {
    expect(left).toBeGreaterThanOrEqual(countsBox.x - 1);
    expect(right).toBeLessThanOrEqual(countsBox.x + countsBox.width + 1);
    expect(height).toBeGreaterThanOrEqual(44);
    expect(overflow).toBeLessThanOrEqual(1);
  }
  const bookingDate = page.locator(".reception-booking-date");
  await expect(bookingDate).toBeVisible();
  const dateBox = (await bookingDate.boundingBox())!;
  expect(dateBox.height).toBeGreaterThanOrEqual(26);
  expect(dateBox.height).toBeLessThanOrEqual(30);
  const calendar = page.getByRole("button", { name: "فتح تقويم تاريخ الحجز" });
  await expect(calendar).toBeVisible();
  const target = (await calendar.boundingBox())!;
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
  expect(
    Math.abs(target.y + target.height / 2 - (dateBox.y + dateBox.height / 2)),
  ).toBeLessThanOrEqual(1);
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
  await touchTab(page, "المرضى").tap();
  await expect(page.locator(".guardian-child-card")).toHaveCount(2);
  await expect(page.locator("main")).not.toHaveAttribute("aria-busy", "true");
  await expectTouchShell(page);
  await shot(page, "guardian-children");
  if (expected(page) === "phone") {
    const records = page
      .locator(".guardian-child-card")
      .first()
      .getByRole("button", { name: /^السجلات الطبية للمريض/ });
    await expect(records).toBeInViewport({ ratio: 1 });
    await records.tap();
  } else {
    await touchTab(page, "السجل").tap();
  }
  await expect(page).toHaveURL(/\/guardian\/records/);
  await expect(page.locator(".guardian-records")).toBeVisible();
  await expectTouchShell(page);
  await shot(page, "guardian-records");
  await expectFullMoreSheet(page, true);
});

test("guardian application navigation does not slide the page vertically", async ({
  page,
  browserName,
}) => {
  const ar = browserName === "webkit";
  await guardianWorkspaceFixture(page, { lang: ar ? "ar" : "en" });
  const main = page.locator("main.family-workspace");
  await expect(page.locator(".guardian-home")).toBeVisible();
  await expect(main).not.toHaveAttribute("data-touch-enter", "");
  await main.evaluate((node) => {
    node.addEventListener("animationstart", (event) => {
      if (event.target !== node) return;
      const translates = node.getAnimations().some((animation) => {
        const effect = animation.effect;
        return (
          effect instanceof KeyframeEffect &&
          effect.getKeyframes().some((frame) => {
            const transform = frame.transform;
            return (
              typeof transform === "string" &&
              transform !== "none" &&
              new DOMMatrixReadOnly(transform).m42 !== 0
            );
          })
        );
      });
      if (translates) node.dataset.verticalPageMotion = "true";
    });
  });

  await touchTab(page, ar ? "المرضى" : "Patients").tap();
  await expect(page.locator(".guardian-child-card")).toBeVisible();
  await expect(main).not.toHaveAttribute("data-touch-enter", "");

  await touchTab(page, ar ? "المزيد" : "More").tap();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: ar ? "الرسائل" : "Messages", exact: true })
    .tap();
  await expect(page).toHaveURL(/\/guardian\/messages$/);
  await expect(main).toHaveAttribute("aria-label", ar ? "الرسائل" : "Messages");
  await expect(main).not.toHaveAttribute("data-touch-enter", "");
  await expect(main).not.toHaveAttribute("data-vertical-page-motion", "true");
});

test("guardian landscape uses the whole tablet without a sidebar", async ({
  page,
  browserName,
}) => {
  test.skip(expected(page) === "phone", "Tablet rotation");
  await page.setViewportSize({ width: 768, height: 1024 });
  await guardianWorkspaceFixture(page, {
    lang: browserName === "webkit" ? "en" : "ar",
    path: "/guardian/records",
  });
  await expect(page.locator(".guardian-records")).toBeVisible();
  for (const screen of [
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(screen);
    await expectTouchShell(page);
    for (const region of [
      page.locator("header.system-header"),
      page.locator(".app-shell > .workspace"),
    ]) {
      const box = (await region.boundingBox())!;
      expect(Math.abs(box.x)).toBeLessThanOrEqual(1);
      expect(box.width).toBeGreaterThanOrEqual(screen.width - 1);
    }
  }
  await shot(page, "guardian-tablet-landscape");
});

test("guardian sign-in fields and submit fit the first screen on a small phone", async ({
  page,
  browserName,
}) => {
  test.skip(expected(page) !== "phone", "Small phone");
  await page.setViewportSize({ width: 320, height: 568 });
  await guardianWorkspaceFixture(page, {
    lang: browserName === "webkit" ? "en" : "ar",
    authenticated: false,
  });
  await expect(page.locator("#startup-screen")).toBeHidden();
  const login = page.locator(".portal-login-card");
  for (const control of [
    "[name=username]",
    "[name=password]",
    "button[type=submit]",
  ])
    await expect(login.locator(control)).toBeInViewport({ ratio: 1 });
  await shot(page, "guardian-phone-sign-in");
});

test("guardian booking request on touch asks for a day without a time grid", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("نوع الزيارة", { exact: true }).selectOption("consult");
  await expectTouchShell(page);
  // The clinic team sets the time, so there is no slot grid to tap.
  await expect(page.locator(".slots button")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "إرسال طلب الحجز", exact: true }),
  ).toBeEnabled();
  const historyCalendar = page.getByRole("button", {
    name: "فتح تقويم تاريخ الحجوزات المؤكدة",
  });
  await expect(historyCalendar).toBeVisible();
  const target = (await historyCalendar.boundingBox())!;
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
  await shot(page, "guardian-booking");
});

test("collection report range shows both complete dates on narrow phones", async ({
  page,
}) => {
  test.skip(expected(page) !== "phone", "Narrow phone");
  await page.setViewportSize({ width: 320, height: 568 });
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    lang: "ar",
    role: "admin",
    permissions: ["*"],
    path: "/staff/admin/collections",
  });
  const dates = page
    .getByRole("region", { name: "تقرير التحصيل والزيارات" })
    .getByRole("textbox", { name: /^(من|إلى)$/ });
  await expect(dates).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 568 });
    for (const date of await dates.all()) {
      const { available, textWidth } = await date.evaluate(
        (input: HTMLInputElement) => {
          const style = getComputedStyle(input);
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d")!;
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          return {
            available:
              input.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight),
            textWidth: context.measureText(input.value).width,
          };
        },
      );
      expect(textWidth, "A complete date is set").toBeGreaterThan(60);
      expect(
        available,
        `Space for the complete date at ${width}px`,
      ).toBeGreaterThanOrEqual(textWidth);
    }
    if (width === 320) {
      const calendars = page.getByRole("button", {
        name: /^فتح تقويم (من|إلى)$/,
      });
      await expect(calendars).toHaveCount(2);
      for (const calendar of await calendars.all()) {
        const target = (await calendar.boundingBox())!;
        expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(
          44,
        );
      }
      await shot(page, "reports-narrow-phone");
    }
  }
});

test("administration tabs are short and the More sheet lists every app", async ({
  page,
}) => {
  const tablet = page.viewportSize()!.width >= 600;
  if (tablet) await page.setViewportSize({ width: 700, height: 900 });
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    role: "admin",
    permissions: ["*"],
    path: "/staff/admin",
    lang: "ar",
  });
  await expect(page.locator("main")).toBeVisible();
  await expectTouchShell(page);
  await expect(page.locator(".administration-welcome")).toBeHidden();
  const tools = page
    .locator(".administration-grid")
    .first()
    .getByRole("button");
  const first = (await tools.nth(0).boundingBox())!;
  const second = (await tools.nth(1).boundingBox())!;
  if (tablet) expect(first.y).toBeCloseTo(second.y);
  else expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  await expect(page.locator(".touch-nav .touch-tab-label").first()).toHaveText(
    "الإدارة",
  );
  await shot(page, "admin-home");
  await expectFullMoreSheet(page, true);
});

const touchTab = (page: Page, name: string) =>
  page.locator(".touch-nav").getByRole("button", { name, exact: true });

/** The doctor in the room with a weight already taken and two more fields. */
async function doctorInRoom(page: Page, lang: "ar" | "en" = "ar") {
  await doctorFixture(page, { lang, visit: designVisit });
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

async function selectRoomPatient(page: Page) {
  const room = page.locator(
    `.clinical-room-option[data-visit-id="${designVisit.id}"]`,
  );
  await expect(room).toBeVisible({ timeout: 15000 });
  await expect(page.locator("main")).not.toHaveAttribute("aria-busy", "true");
  if ((await room.getAttribute("aria-pressed")) !== "true") await room.tap();
  await expect(room).toHaveAttribute("aria-pressed", "true", {
    timeout: 15000,
  });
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
  await selectRoomPatient(page);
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
  const plan = page.locator(".clinical-plan-summary");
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

test("visit sections opens a distant clinical tab and returns focus to the chooser", async ({
  page,
  browserName,
}) => {
  const ar = browserName !== "webkit";
  const title = ar ? "أقسام الكشف" : "Visit Sections";
  const target = ar ? "الفحوصات" : "Tests";
  await doctorInRoom(page, ar ? "ar" : "en");
  await touchTab(page, ar ? "الكشف" : "Visit").tap();
  await selectRoomPatient(page);
  const sections = page.getByRole("button", { name: title, exact: true });
  await sections.tap({ timeout: 7000 });
  const chooser = page.getByRole("dialog", { name: title });
  await expect(chooser).toBeVisible();
  await shot(page, "visit-sections");
  await chooser.getByRole("button", { name: target, exact: true }).tap();
  await expect(chooser).toBeHidden();
  await expect(sections).toBeFocused();
  await expect(
    page
      .getByRole("navigation", {
        name: ar ? "أقسام رعاية المريض" : "Patient Care Sections",
      })
      .getByRole("button", { name: target, exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test.describe("when offline preparation fails", () => {
  test.use({ offlineShellAvailable: false });

  test("the notice can be dismissed and keeps the current reception position", async ({
    page,
  }) => {
    test.skip(expected(page) !== "phone", "Small touch view");
    await page.clock.install();
    await serveRegistrationBuild(page);
    await receptionFixture(page, { lang: "en", permissions: ["*"] });
    const search = page.locator(".reception-patient-search");
    await expect(search).toBeVisible();
    const before = (await search.boundingBox())!.y;
    await page.clock.runFor(14_100);
    const notice = page.getByText(
      "The app could not be prepared for offline use.",
      { exact: false },
    );
    await expect(notice).toBeVisible();
    expect((await search.boundingBox())!.y).toBeCloseTo(before, 0);
    await page.getByRole("button", { name: "Dismiss Notification" }).tap();
    await expect(notice).toBeHidden();
  });
});

test("More closes from its close button, the backdrop, and the account row", async ({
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
  await expect(sheet).toBeVisible();
  await page.touchscreen.tap(4, 4);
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
    width: 960,
    height: Math.min(width, height),
  });
  await doctorInRoom(page);
  await touchTab(page, "الكشف").tap();
  await page
    .locator(`.clinical-room-option[data-visit-id="${designVisit.id}"]`)
    .tap();
  await expect(
    page.locator('.clinical-room-option[aria-pressed="true"]'),
  ).toHaveAttribute("data-visit-id", designVisit.id);
  await expect(
    page.locator(".clinical-patient-summary").getByText("Routine follow-up"),
  ).toBeVisible();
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
  const tabs = page.locator(".clinical-workflow-tabs > button");
  expect((await tabs.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectTouchShell(page);
  await shot(page, "doctor-tablet-landscape");
});

for (const lang of ["ar", "en"] as const) {
  test(`More keeps keyboard focus in the menu and returns it to navigation (${lang})`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, { lang, permissions: ["*"] });
    const label = lang === "ar" ? "المزيد" : "More";
    const more = touchTab(page, label);
    await more.focus();
    await more.press("Enter");
    const menu = page.getByRole("dialog", { name: label, exact: true });
    const close = menu.getByRole("button", {
      name: lang === "ar" ? "إغلاق" : "Close",
      exact: true,
    });
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(
      await menu.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
  });
}

test("tablet More shows applications side by side", async ({ page }) => {
  test.skip(page.viewportSize()!.width < 600, "Tablets only");
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    role: "admin",
    permissions: ["*"],
    path: "/staff/admin",
    lang: "ar",
  });
  await touchTab(page, "المزيد").tap();
  const menu = page.getByRole("dialog", { name: "المزيد" });
  await expect(menu).toBeVisible();
  const pane = menu.locator(".touch-sheet");
  await expect(pane).toBeInViewport({ ratio: 1 });
  const [first, second] = await menu
    .locator(".touch-sheet-group")
    .first()
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.slice(0, 2).map((button) => {
        const box = button.getBoundingClientRect();
        return {
          top: box.top,
          left: box.left,
          right: box.right,
          height: box.height,
        };
      }),
    );
  expect(first.top).toBeCloseTo(second.top, 0);
  expect(first.left >= second.right || second.left >= first.right).toBe(true);
  expect(Math.min(first.height, second.height)).toBeGreaterThanOrEqual(44);
  await shot(page, "admin-tablet-more");
});

test("a short landscape screen keeps navigation compact and tappable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await serveRegistrationBuild(page);
  await receptionFixture(page, { lang: "en", permissions: ["*"] });
  await expectTouchShell(page);
  const nav = page.locator(".touch-nav");
  const bar = (await nav.boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(56);
  expect(
    (await touchTab(page, "More").boundingBox())!.height,
  ).toBeGreaterThanOrEqual(44);
  const header = page.locator(".system-header.topbar");
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
  await expect.poll(async () => (await header.boundingBox())?.y).toBeCloseTo(0);
  await header.locator(".notifications > button").tap();
  const notifications = header.locator(".notification-panel");
  await expect(notifications).toBeVisible();
  const panel = (await notifications.boundingBox())!;
  expect(panel.y + panel.height).toBeLessThanOrEqual(bar.y);
  await notifications.locator(".notification-close").tap();
  await touchTab(page, "More").tap();
  const menu = page.getByRole("dialog", { name: "More" });
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("button", { name: "Close", exact: true }),
  ).toBeInViewport();
  await expect(menu.locator(".touch-sheet")).toBeInViewport({ ratio: 1 });
});

test("phone reception keeps patient actions together and opens a tappable form", async ({
  page,
}) => {
  test.skip(page.viewportSize()!.width >= 600, "Phones only");
  await page.setViewportSize({ width: 320, height: 568 });
  await serveRegistrationBuild(page);
  await receptionFixture(page, { lang: "en", permissions: ["*"] });

  const search = page.locator(".reception-patient-search");
  const create = search.getByRole("button", {
    name: "New Patient",
    exact: true,
  });
  const options = search.locator("summary");
  await expect(create).toBeEnabled();
  const createBox = (await create.boundingBox())!;
  const optionsBox = (await options.boundingBox())!;
  expect(Math.abs(createBox.y - optionsBox.y)).toBeLessThanOrEqual(1);
  expect(createBox.x + createBox.width).toBeLessThanOrEqual(optionsBox.x);
  await options.tap();
  await expect(search.locator(".reception-display-options")).toHaveAttribute(
    "open",
    "",
  );
  expect((await options.boundingBox())!.y).toBeCloseTo(optionsBox.y);

  await create.tap();
  const dialog = page.locator("#reception-registration-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const close = dialog.locator(".modal-close");
  await expect(close).toBeFocused();
  const closeBox = (await close.boundingBox())!;
  expect(Math.min(closeBox.height, closeBox.width)).toBeGreaterThanOrEqual(44);
  await expect(dialog.locator(".reception-dialog-footer")).toBeInViewport({
    ratio: 1,
  });
  const actions = dialog.locator(".registration-footer-actions > button");
  expect(
    await actions.evaluateAll((buttons) =>
      buttons
        .filter((button) => {
          const bounds = button.getBoundingClientRect();
          const content = document.createRange();
          content.selectNodeContents(button);
          const label = content.getBoundingClientRect();
          return label.left < bounds.left + 4 || label.right > bounds.right - 4;
        })
        .map((button) => button.textContent),
    ),
  ).toEqual([]);
  await shot(page, "reception-phone-registration");
  await close.tap();
  await expect(dialog).toBeHidden();
});

for (const lang of ["ar", "en"] as const) {
  test(`More searches accessible administration applications (${lang})`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      role: "admin",
      permissions: ["*"],
      path: "/staff/admin",
      lang,
      theme: ar ? "light" : "dark",
    });
    const more = touchTab(page, ar ? "المزيد" : "More");
    await more.tap();
    const menu = page.getByRole("dialog", { name: ar ? "المزيد" : "More" });
    const search = menu.getByRole("searchbox", {
      name: ar ? "البحث في التطبيقات" : "Search Applications",
    });
    await expect(search).toBeVisible();
    await shot(page, "administration-more");
    await search.fill("unmatched application");
    await expect(menu.getByRole("status")).toBeVisible();
    await expect(menu.locator(".touch-sheet-apps button")).toHaveCount(0);
    const title = ar ? "ساعات العمل" : "Working Hours";
    await search.fill(ar ? "سَاعات" : "working hours");
    const result = menu.getByRole("button", { name: title, exact: true });
    await expect(menu.locator(".touch-sheet-apps button")).toHaveCount(1);
    await result.tap();
    await expect(menu).toBeHidden();
    await expect(page.locator("main")).toHaveAccessibleName(title);

    await more.tap();
    await expect(search).toHaveValue("");
    await expect(result).toHaveAttribute("aria-current", "page");
  });
}

test("doctor home shows the banner above shortcuts on phones and tablets", async ({
  page,
}) => {
  const phone = page.viewportSize()!.width < 600;
  if (phone) await page.setViewportSize({ width: 390, height: 720 });
  await doctorInRoom(page);
  const intro = page.locator(".doctor-home > .workspace-page-heading");
  await expect(intro).toHaveCSS("border-top-width", "2px");
  await expect(
    intro.getByRole("heading", { name: "مساحة الطبيب" }),
  ).toBeVisible();
  await expect(intro.locator("time")).toBeVisible();
  const shortcuts = page.getByRole("navigation", { name: "تطبيقات الطبيب" });
  const primary = shortcuts.getByRole("button", {
    name: "الكشف على المرضى",
    exact: true,
  });
  await expect(primary).toBeInViewport();
  const banner = (await intro.boundingBox())!;
  const first = (await primary.boundingBox())!;
  expect(first.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  expect(first.height).toBeGreaterThanOrEqual(44);
  const bookingHeaderGaps = () =>
    page.locator(".doctor-home-bookings > header").evaluate((header) => {
      const title = header.querySelector("h2")!.getBoundingClientRect();
      const date = header
        .querySelector(".numeric-date-control")!
        .getBoundingClientRect();
      const icon = header
        .querySelector(":scope > svg")!
        .getBoundingClientRect();
      return {
        startGap: title.left - date.right,
        endGap: date.left - icon.right,
        verticalOffset: Math.abs(
          icon.top + icon.height / 2 - date.top - date.height / 2,
        ),
      };
    });
  if (phone) {
    const second = (await shortcuts.getByRole("button").nth(1).boundingBox())!;
    expect(first.width).toBeCloseTo(second.width, 0);
    expect(first.x).toBeCloseTo(second.x, 0);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    expect(second.y + second.height - first.y).toBeLessThanOrEqual(190);
    await expect(
      page.locator(".doctor-home-bookings > header .numeric-date-control"),
    ).toBeVisible();
    const gaps = await bookingHeaderGaps();
    expect(gaps.startGap).toBeGreaterThanOrEqual(10);
    expect(gaps.endGap).toBeGreaterThanOrEqual(10);
    expect(Math.abs(gaps.startGap - gaps.endGap)).toBeLessThanOrEqual(1);
    expect(gaps.verticalOffset).toBeLessThanOrEqual(1);
  }
  await shot(page, phone ? "doctor-phone-home" : "doctor-tablet-home");
  if (phone) {
    await page.locator(".doctor-home-bookings").screenshot({
      path: test.info().outputPath("doctor-phone-bookings.png"),
    });
    await page.setViewportSize({ width: 320, height: 720 });
    const narrowGaps = await bookingHeaderGaps();
    expect(narrowGaps.startGap).toBeGreaterThanOrEqual(0);
    expect(narrowGaps.endGap).toBeGreaterThanOrEqual(0);
    expect(
      Math.abs(narrowGaps.startGap - narrowGaps.endGap),
    ).toBeLessThanOrEqual(1);
    expect(narrowGaps.verticalOffset).toBeLessThanOrEqual(1);
  }
});

test("placeholder select keeps at least 16px text size on touch devices", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  const visitType = page.getByLabel("نوع الزيارة", { exact: true });
  await expect(visitType).toBeVisible();
  const hasPlaceholder = await visitType.evaluate((el) =>
    el.matches("select:has(> option[data-field-placeholder]:checked)"),
  );
  expect(hasPlaceholder).toBe(true);
  const selectFontSize = await visitType.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).fontSize),
  );
  expect(selectFontSize).toBeGreaterThanOrEqual(16);
});

test("NumericDateInput safely formats digits and handles blocked showPicker on touch", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, { lang: "en", permissions: ["*"] });
  await page
    .locator(".reception-heading-actions")
    .getByRole("button", { name: "New Patient", exact: true })
    .tap();
  const dialog = page.getByRole("dialog", {
    name: "Register Patient",
    exact: true,
  });
  await expect(dialog).toBeVisible();

  await dialog
    .getByRole("radio", { name: "Use Date of Birth", exact: true })
    .tap();
  const dob = dialog.getByLabel("Date of Birth", { exact: true });
  await dob.tap();
  await dob.pressSequentially("12052020");
  await expect(dob).toHaveValue("12/05/2020");

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluate(() => {
    HTMLInputElement.prototype.showPicker = () => {
      throw new DOMException("blocked", "NotAllowedError");
    };
  });
  await dialog.getByRole("button", { name: /Open .*calendar/i }).tap();
  expect(errors).toEqual([]);
  await expect(dialog).toBeVisible();
});

test("public landing header stays single-row at 320px without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await serveRegistrationBuild(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { data: {} } }),
  );
  await page.route("**/api/v1/setup", (route) =>
    route.fulfill({ json: { data: { required: false, development: true } } }),
  );
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: {
        data: {
          configured: true,
          clinic: {
            nameAr: "عيادة اختبار الأطفال",
            nameEn: "Synthetic children's clinic",
            phone: "+201000000001",
            services: [],
          },
          schedule: {
            opens: "09:00",
            closes: "17:00",
            days: [0],
            weeklyHours: [],
          },
          visitTypes: [],
          paymentChannels: [],
          refundPolicy: {},
          policies: [],
          guardianPortalEnabled: true,
        },
      },
    }),
  );
  await page.goto("/");
  const header = page.locator(".system-header.public-header");
  await expect(header).toBeVisible();
  const metrics = await page.evaluate(() => {
    const h = document.querySelector(".system-header.public-header")!;
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      height: h.getBoundingClientRect().height,
    };
  });
  expect(metrics.overflow).toBeLessThanOrEqual(0);
  expect(metrics.height).toBeLessThanOrEqual(72);
  await shot(page, "landing-320-verified");
});

test("opening account profile from More pushes history and supports browser back", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    lang: "en",
    permissions: ["*"],
    path: "/staff/reception",
  });
  await touchTab(page, "More").tap();
  const account = page.locator(".touch-sheet-account");
  await expect(account).toBeVisible();
  await account.tap();
  await expect(page.locator(".account-profile")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".account-profile")).toHaveCount(0);
  await expect(page.locator(".touch-nav")).toBeVisible();
});

test("admin registration policy sticky save bar clears bottom navigation", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    role: "admin",
    lang: "en",
    permissions: ["*"],
    path: "/staff/admin",
  });
  await page.route("**/api/v1/staff/settings", (route) =>
    route.fulfill({
      json: {
        data: {
          clinic: { nameAr: "عيادة", nameEn: "Synthetic clinic" },
          schedule: { weeklyHours: [], visitTypes: [] },
          security: {},
          registrationPolicy: { blockBookingWithOpenVisit: true },
          _versions: { registrationPolicy: 1 },
        },
      },
    }),
  );
  await page.goto("/staff/admin/registration-policy");
  const actions = page.locator(".registration-policy-form .form-actions");
  const nav = page.locator(".touch-nav");
  await expect(actions).toBeVisible();
  await expect(nav).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 120));
  const actionsBox = (await actions.boundingBox())!;
  const navBox = (await nav.boundingBox())!;
  expect(actionsBox.y + actionsBox.height).toBeLessThanOrEqual(navBox.y + 1);
  await shot(page, "admin-registration-policy");
});

test("guardian messages composer and thread remain usable in phone landscape", async ({
  page,
}) => {
  test.skip(expected(page) !== "phone", "Phone landscape check");
  await page.setViewportSize({ width: 667, height: 375 });
  await guardianWorkspaceFixture(page, { lang: "en" });
  const messages = Array.from({ length: 8 }, (_, index) => ({
    id: `m-${index}`,
    seq: index + 1,
    authorId: "synthetic-guardian",
    authorPortal: "guardian",
    body: `Landscape message ${index + 1}`,
    createdAt: "2026-10-12T08:00:00Z",
    own: index % 2 === 0,
  }));
  await page.route(/\/api\/v1\/guardian\/messages(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: {
          conversation: { id: "thread-land", lastSeq: 8 },
          children: [],
          messages,
          hasMore: false,
          readSeq: 8,
          counterpartReadSeq: 0,
          unread: 0,
        },
      },
    }),
  );
  await page.goto("/guardian/messages");
  const thread = page.locator(".message-thread");
  const composerInput = page.locator(".message-composer textarea");
  await expect(thread).toBeVisible();
  await expect(composerInput).toBeVisible();
  await expect(composerInput).toBeInViewport();
  const threadBox = (await thread.boundingBox())!;
  expect(threadBox.height).toBeGreaterThanOrEqual(180);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, "guardian-messages-landscape");
});

test("touch reorder grip opens tappable Move Up, Move Down, Confirm, and Cancel controls", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    lang: "en",
    permissions: ["*"],
    prepareDay: (day) => ({
      ...day,
      rows: [
        day.rows[0],
        {
          ...day.rows[0],
          id: "appointment:a2",
          visitId: "v2",
          patientId: "p2",
          patientName: "Little Adam",
          queueOrder: 2,
          slotAt: "2026-10-13T09:20:00Z",
          arrivedAt: "2026-10-13T08:55:00Z",
        },
      ],
    }),
  });
  const grip = page.locator(".reception-queue-panel .reception-reorder-grip").first();
  await expect(grip).toBeEnabled();
  await grip.tap();
  const controls = page.locator(".reception-queue-panel .reception-reorder-controls");
  await expect(controls).toBeVisible();
  const moveDown = controls.getByRole("button", { name: "Move Down", exact: true });
  const confirm = controls.getByRole("button", { name: "Confirm Move", exact: true });
  const cancelBtn = controls.getByRole("button", { name: "Cancel", exact: true });
  for (const btn of [moveDown, confirm, cancelBtn]) {
    const box = (await btn.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(confirm).toBeDisabled();
  await moveDown.tap();
  await expect(confirm).toBeEnabled();
  await cancelBtn.tap();
  await expect(controls).toHaveCount(0);
});
