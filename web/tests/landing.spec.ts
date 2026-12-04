import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

// Public homepage checks exercise the frontend with synthetic API responses.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

const clinic = {
  nameAr: "عيادة اختبار الأطفال",
  nameEn: "Synthetic children's clinic",
  physicianNameAr: "د. طبيب الاختبار",
  physicianNameEn: "Dr. Synthetic Physician",
  specialtyAr: "طب الأطفال\nمتابعة صحة الطفل",
  specialtyEn: "Pediatrics\nChild health follow-up",
  address: "شارع الاختبار\nالدور الثاني",
  addressEn: "Synthetic street\nSecond floor",
  phone: "+201000000001",
  phones: [
    { number: "+201000000001", kind: "mobile", label: "الاستقبال" },
    { number: "+201000000002", kind: "whatsapp", label: "رسائل العيادة" },
  ],
  mapsUrl: "https://maps.google.com/?q=synthetic-clinic",
  services: [],
};

async function landing(
  page: Page,
  options: {
    lang?: "ar" | "en";
    dark?: boolean;
    logoAvailable?: boolean;
    logoShape?: "wide" | "tall";
    clinic?: Record<string, unknown>;
    policies?: Record<string, unknown>[];
    staffOrigin?: string;
    guardianOrigin?: string;
    guardianPortalEnabled?: boolean;
  } = {},
) {
  await page.addInitScript(
    ({ lang, dark }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", dark ? "dark" : "light");
    },
    { lang: options.lang || "en", dark: options.dark || false },
  );
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 404,
      json: {
        error: { code: "not_found", message: "Unexpected fixture route" },
      },
    }),
  );
  await page.route("**/api/v1/setup", (route) =>
    route.fulfill({ json: { data: { required: false, development: true } } }),
  );
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: {
        data: {
          configured: true,
          clinic: { ...clinic, ...options.clinic },
          schedule: {
            opens: "09:00",
            closes: "17:00",
            days: [0, 2],
            weeklyHours: [
              { day: 0, opens: "09:00", closes: "13:00" },
              { day: 2, opens: "15:00", closes: "20:00" },
            ],
          },
          visitTypes: [],
          paymentChannels: [],
          refundPolicy: {},
          policies: options.policies || [],
          staffOrigin: options.staffOrigin,
          guardianOrigin: options.guardianOrigin,
          guardianPortalEnabled: options.guardianPortalEnabled ?? false,
        },
      },
    }),
  );
  if (options.logoAvailable) {
    await page.route("**/api/v1/public/branding/*", (route) =>
      route.fulfill(
        options.logoShape
          ? {
              contentType: "image/svg+xml",
              body: `<svg xmlns="http://www.w3.org/2000/svg" width="${options.logoShape === "wide" ? 240 : 120}" height="${options.logoShape === "wide" ? 120 : 240}"><rect width="100%" height="100%" fill="#087d7d"/><circle cx="50%" cy="50%" r="30" fill="#ffffff"/></svg>`,
            }
          : {
              path: "public/brand/praxisrx-symbol-light.png",
              contentType: "image/png",
            },
      ),
    );
  }
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name:
        options.lang === "ar"
          ? "عيادة اختبار الأطفال"
          : "Synthetic children's clinic",
      exact: true,
    }),
  ).toBeVisible();
}

test("homepage omits empty policies and services sections", async ({
  page,
}) => {
  await landing(page, {
    clinic: {
      services: [
        { nameAr: "خدمة معطلة", nameEn: "Disabled service", enabled: false },
      ],
    },
  });
  const homepage = page.locator(".landing");
  await expect(
    homepage.getByRole("heading", { name: "Policies", exact: true }),
  ).toHaveCount(0);
  await expect(
    homepage.getByRole("heading", { name: "Clinic Services", exact: true }),
  ).toHaveCount(0);
});

const policies = [
  {
    id: "privacy-ar",
    kind: "privacy",
    language: "ar",
    title: "خصوصية العيادة",
    content: "سياسة خصوصية اصطناعية منشورة.\nسطر ثانٍ من السياسة.",
    version: 4,
    published: true,
  },
  {
    id: "privacy-en",
    kind: "privacy",
    language: "en",
    title: "Clinic privacy",
    content: "Synthetic published privacy policy.\nSecond policy line.",
    version: 4,
    published: true,
  },
];

const logo = "/api/v1/public/branding/11111111-1111-4111-8111-111111111111";

for (const lang of ["ar", "en"] as const) {
  test(`${lang} homepage keeps welcome and clinic slogan above the logo and named clinic identity`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await landing(page, {
      lang,
      logoAvailable: true,
      clinic: {
        logo,
        sloganAr: "معًا لصحة طفلك وطمأنينة أسرتك",
        sloganEn:
          "Together for your child's health and your family's peace of mind",
      },
    });
    const homepage = page.locator(".landing");
    const welcome = homepage.locator(".landing-welcome");
    const slogan = homepage.locator(".landing-slogan");
    const identity = homepage.locator(".landing-identity");
    const title = identity.getByRole("heading", { level: 1 });
    await expect(slogan).toHaveText(
      lang === "ar"
        ? "معًا لصحة طفلك وطمأنينة أسرتك"
        : "Together for your child's health and your family's peace of mind",
    );
    await expect(title).toHaveText(
      lang === "ar" ? clinic.nameAr : clinic.nameEn,
    );
    await expect(
      homepage.getByText(
        lang === "ar" ? clinic.physicianNameAr : clinic.physicianNameEn,
        { exact: true },
      ),
    ).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const welcomeBox = (await welcome.boundingBox())!;
    const sloganBox = (await slogan.boundingBox())!;
    const identityBox = (await identity.boundingBox())!;
    const markBox = (await identity
      .locator(".landing-clinic-mark")
      .boundingBox())!;
    const titleBox = (await title.boundingBox())!;
    const specialtyBox = (await identity
      .locator(".clinic-specialty")
      .boundingBox())!;
    expect(welcomeBox.y + welcomeBox.height).toBeLessThanOrEqual(sloganBox.y);
    expect(sloganBox.y + sloganBox.height).toBeLessThanOrEqual(identityBox.y);
    expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(specialtyBox.y);
    if (lang === "ar")
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(markBox.x);
    else expect(markBox.x + markBox.width).toBeLessThanOrEqual(titleBox.x);
    const descriptionLines = homepage.locator(".landing-description > span");
    await expect(descriptionLines).toHaveCount(2);
    await expect(descriptionLines.nth(0)).toHaveText(
      lang === "ar"
        ? "رعاية المرضى وإدارة العيادة، في مكان واحد."
        : "Patient care and clinic management, in one place.",
    );
    await expect(descriptionLines.nth(1)).toHaveText(
      lang === "ar"
        ? "بوابة لأولياء الأمور وفريق العيادة لمتابعة المواعيد والسجلات الطبية والتواصل بأمان."
        : "A portal for guardians and clinic staff to manage appointments, medical records and secure communication.",
    );
    await expect(homepage.locator(".landing-account-note")).toHaveText(
      lang === "ar"
        ? "اختر البوابة المناسبة للدخول إلى الخدمات المتاحة لحسابك."
        : "Choose your portal to access the services available to your account.",
    );
    const firstSentence = (await descriptionLines.nth(0).boundingBox())!;
    const secondSentence = (await descriptionLines.nth(1).boundingBox())!;
    const actions = (await homepage.locator(".landing-actions").boundingBox())!;
    expect(firstSentence.y + firstSentence.height).toBeLessThanOrEqual(
      secondSentence.y + 0.5,
    );
    expect(secondSentence.y + secondSentence.height).toBeLessThanOrEqual(
      actions.y + 0.5,
    );
    if (testInfo.project.name === "chromium")
      await homepage.locator(".landing-hero").screenshot({
        path: `../.local/clinic-slogan-20261013/hero-${lang}.png`,
      });
  });

  test(`${lang} homepage shows enabled services and omits the dedicated policies section`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await landing(page, {
      lang,
      policies,
      logoAvailable: true,
      clinic: {
        logo,
        services: [
          { nameAr: "التطعيمات", nameEn: "Vaccinations", enabled: true },
          { nameAr: "خدمة معطلة", nameEn: "Disabled service", enabled: false },
        ],
      },
    });
    const homepage = page.locator(".landing");
    await expect(
      homepage.getByRole("heading", {
        name: lang === "ar" ? "خدمات العيادة" : "Clinic Services",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      homepage.getByText(lang === "ar" ? "التطعيمات" : "Vaccinations", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      homepage.getByText(lang === "ar" ? "خدمة معطلة" : "Disabled service", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      homepage.getByRole("heading", {
        name: lang === "ar" ? "السياسات" : "Policies",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(homepage.locator(".landing-policies")).toHaveCount(0);

    if (testInfo.project.name === "chromium") {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({
        path: `test-results/landing-preview/desktop-${lang}.png`,
        fullPage: true,
      });
    }
  });
}

test("homepage without a configured slogan omits the doctor-name replacement", async ({
  page,
}) => {
  await landing(page, { lang: "ar" });
  await expect(page.locator(".landing-slogan")).toHaveCount(0);
  await expect(
    page.locator(".landing").getByText(clinic.physicianNameAr, { exact: true }),
  ).toHaveCount(0);
});

test("homepage omits a policy section when policies exist only in another language", async ({
  page,
}) => {
  await landing(page, {
    lang: "ar",
    policies: policies.filter((policy) => policy.language === "en"),
  });
  await expect(
    page
      .locator(".landing")
      .getByRole("heading", { name: "السياسات", exact: true }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} homepage disables guardian entry and explains availability on hover and keyboard focus`, async ({
    page,
  }) => {
    await landing(page, {
      lang,
      guardianOrigin: "https://guardian.example.test",
    });
    const homepage = page.locator(".landing");
    const guardian = homepage.getByRole("button", {
      name: lang === "ar" ? "بوابة ولي الأمر" : "Guardian Portal",
      exact: true,
    });
    const staff = homepage.getByRole("link", {
      name: lang === "ar" ? "بوابة الفريق" : "Staff Portal",
      exact: true,
    });
    const tooltip = homepage.getByRole("tooltip");
    const availability = lang === "ar" ? "غير متاح" : "Unavailable";
    const homepageURL = page.url();
    await expect(homepage.locator('a[href$="/guardian"]')).toHaveCount(0);
    await expect(guardian).toBeDisabled();
    await expect(guardian).toHaveAccessibleDescription(availability);
    await expect(staff).toHaveAttribute("href", "/staff");
    await expect(tooltip).toBeHidden();
    await staff.focus();
    await page.clock.pauseAt(new Date());
    await guardian.hover();
    await page.clock.runFor(999);
    await expect(tooltip).toBeHidden();
    await page.clock.runFor(1);
    await expect(tooltip).toBeVisible();
    await expect(staff).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await expect(staff).toBeFocused();
    await page.mouse.move(0, 0);
    await guardian.hover();
    await page.clock.runFor(1000);
    await expect(tooltip).toHaveText(availability);
    await expect(tooltip).toBeVisible();
    await guardian.click({ force: true });
    await expect(page).toHaveURL(homepageURL);
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
    await staff.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(guardian).toBeFocused();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(homepageURL);
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await page.keyboard.press("Tab");
    await expect(guardian).not.toBeFocused();
  });
}

test("homepage preserves the configured external staff portal URL", async ({
  page,
}, testInfo) => {
  const localOrigin = new URL(testInfo.project.use.baseURL as string).origin;
  await landing(page, {
    staffOrigin: "https://staff.example.test",
    guardianOrigin: localOrigin,
  });
  await expect(page.locator('.landing a[href$="/staff"]')).toHaveAttribute(
    "href",
    "https://staff.example.test/staff",
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} enabled guardian portal offers the configured entry link`, async ({
    page,
  }) => {
    await landing(page, {
      lang,
      guardianPortalEnabled: true,
      staffOrigin: new URL(test.info().project.use.baseURL as string).origin,
      guardianOrigin: "https://guardian.example.test",
    });
    const entry = page.locator(".landing").getByRole("link", {
      name: lang === "ar" ? "بوابة ولي الأمر" : "Guardian Portal",
      exact: true,
    });
    await expect(entry).toHaveAttribute(
      "href",
      "https://guardian.example.test/guardian",
    );
    await expect(entry).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(".landing-guardian-tooltip")).toHaveCount(0);
  });
  test(`${lang} disabled guardian portal blocks its direct login page`, async ({
    page,
  }) => {
    await landing(page, { lang, guardianPortalEnabled: false });
    await page.goto("/guardian");
    await expect(
      page.getByRole("heading", {
        name:
          lang === "ar"
            ? "بوابة ولي الأمر غير متاحة حاليًا"
            : "Guardian portal is currently unavailable",
      }),
    ).toBeVisible();
    await expect(
      page.locator('input[name="username"],input[name="password"]'),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", {
        name: lang === "ar" ? "العودة إلى الصفحة الرئيسية" : "Back to Homepage",
      }),
    ).toHaveAttribute("href", "/");
  });
}

test("phone homepage lines services up in two even columns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const names = ["الكشف", "متابعة النمو والتطور", "التطعيمات"];
  await landing(page, {
    lang: "ar",
    clinic: { services: names.map((nameAr) => ({ nameAr, enabled: true })) },
  });
  const list = page.locator(".landing-services ul");
  const [first, second, last] = await Promise.all(
    names.map(async (_, i) => (await list.locator("li").nth(i).boundingBox())!),
  );
  expect(second.y).toBeCloseTo(first.y, 0);
  expect(second.width).toBeCloseTo(first.width, 0);
  expect(second.height).toBeCloseTo(first.height, 0);
  expect(last.width).toBeCloseTo(first.width, 0);
  expect(last.x).toBeCloseTo(first.x, 0);
  // A lone name too long for half the row takes the room it needs.
  await list
    .locator("li")
    .last()
    .evaluate((item) => {
      item.lastChild!.textContent = "استشارات حديثي الولادة والرضاعة الطبيعية";
    });
  const long = (await list.locator("li").last().boundingBox())!;
  const row = (await list.boundingBox())!;
  expect(long.width).toBeGreaterThan(first.width + 20);
  expect(long.width).toBeLessThanOrEqual(row.width + 1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("homepage shows the country code of locally stored clinic numbers", async ({
  page,
}) => {
  const numbers = [
    ["01000000003", "+20 1000000003"],
    ["0502000004", "+20 502000004"],
    ["02 3333 4444", "+20 233334444"],
    ["+20 1000000005", "+20 1000000005"],
    ["+966 500000006", "+966 500000006"],
    ["19000", "19000"],
    ["08001234567", "08001234567"],
  ];
  await landing(page, {
    clinic: { phones: numbers.map(([number]) => ({ number, kind: "other" })) },
  });
  await expect(page.locator(".clinic-phones bdi")).toHaveText(
    numbers.map(([, shown]) => shown),
  );
});

for (const width of [320, 600, 768, 820, 1024, 1280])
  test(`homepage contact section lists clinic emails and marks the map link at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const emails = ["clinic@example.test", "appointments.desk@example.test"];
    await landing(page, { lang: "ar", clinic: { email: emails[0], emails } });
    const contact = page.locator(".landing-contact-panel");
    await expect(contact.locator(".clinic-map-link svg")).toBeVisible();
    const address = (await contact.locator(".clinic-address").boundingBox())!;
    const map = (await contact.locator(".clinic-map-link").boundingBox())!;
    expect(map.x + map.width).toBeLessThanOrEqual(address.x);
    expect(
      Math.abs(address.y + address.height / 2 - map.y - map.height / 2),
    ).toBeLessThan(2);
    for (const email of emails)
      await expect(contact.locator(`a[href="mailto:${email}"]`)).toBeVisible();
    const rows = await contact
      .locator(".clinic-phones li")
      .evaluateAll((items) =>
        items.map((item) => {
          const { top, bottom } = item.getBoundingClientRect();
          return { top, bottom };
        }),
      );
    const gaps = rows.slice(1).map((row, i) => row.top - rows[i].bottom);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0], 0);
    // The days fill their panel, however tall the contact panel beside it is.
    expect(
      await page.locator(".landing-hours-panel").evaluate((panel) => {
        const style = getComputedStyle(panel);
        return (
          panel.getBoundingClientRect().bottom -
          parseFloat(style.paddingBottom) -
          panel.querySelector("dl")!.getBoundingClientRect().bottom
        );
      }),
    ).toBeLessThan(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });

test("Arabic mobile homepage keeps contacts and hours readable without horizontal overflow", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await landing(page, {
    lang: "ar",
    clinic: { sloganAr: "نرافق نمو طفلك ونطمئن أسرتك في كل خطوة" },
  });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page
      .locator(".landing")
      .getByRole("heading", { name: "التواصل وزيارة العيادة", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".clinic-address")).toContainText("الدور الثاني");
  await expect(page.locator('a[href="tel:+201000000001"]')).toBeVisible();
  await expect(
    page.locator('a[href="https://wa.me/201000000002"]'),
  ).toBeVisible();

  const phone = page.locator(".clinic-phones bdi").first();
  await expect(phone).toHaveAttribute("dir", "ltr");
  await expect(phone).toHaveText("+201000000001");
  const phoneBox = await phone.boundingBox();
  const phoneLinkBox = await phone.locator("..").boundingBox();
  expect(phoneBox!.x - phoneLinkBox!.x).toBeLessThan(20);
  const hours = page.locator(".clinic-weekly-hours bdi").first();
  await expect(hours).toHaveAttribute("dir", "ltr");
  await expect(hours).toHaveText("09:00 ص – 01:00 م");
  const tokens = await hours.evaluate((element) => {
    const tokens: { text: string; x: number }[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      for (const match of (node.textContent || "").matchAll(
        /\d{1,2}:\d{2}|[صم]|–/gu,
      )) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        tokens.push({ text: match[0], x: range.getBoundingClientRect().x });
      }
    }
    return tokens;
  });
  expect(tokens.map((token) => token.text)).toEqual([
    "09:00",
    "ص",
    "–",
    "01:00",
    "م",
  ]);
  expect(tokens[1].x).toBeLessThan(tokens[0].x);
  expect(tokens[0].x).toBeLessThan(tokens[2].x);
  expect(tokens[2].x).toBeLessThan(tokens[4].x);
  expect(tokens[4].x).toBeLessThan(tokens[3].x);
  await expect(page.locator(".clinic-weekly-hours")).toContainText("مغلق");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  for (const selector of [
    ".clinic-contact-details",
    ".clinic-weekly-hours",
    ".hero-actions",
  ]) {
    const box = await page.locator(selector).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  }
  if (testInfo.project.name === "chromium") {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: "test-results/landing-preview/mobile.png",
      fullPage: true,
    });
  }
});

test("uploaded clinic logo fills its rounded frame on desktop and mobile", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  for (const lang of ["ar", "en"] as const) {
    for (const width of [1366, 390]) {
      for (const logoShape of ["wide", "tall"] as const) {
        await page.setViewportSize({ width, height: 900 });
        await landing(page, {
          lang,
          clinic: { logo },
          logoAvailable: true,
          logoShape,
        });
        const image = page.locator(".landing-clinic-mark img");
        await expect(image).toBeVisible();
        await expect
          .poll(() =>
            image.evaluate(
              (element) => (element as HTMLImageElement).naturalWidth,
            ),
          )
          .toBeGreaterThan(0);
        const bounds = await image.evaluate((element) => {
          const frame = element.parentElement!;
          const imageBox = element.getBoundingClientRect();
          const frameBox = frame.getBoundingClientRect();
          const frameStyle = getComputedStyle(frame);
          return {
            objectFit: getComputedStyle(element).objectFit,
            overflow: frameStyle.overflow,
            padding: [
              frameStyle.paddingTop,
              frameStyle.paddingRight,
              frameStyle.paddingBottom,
              frameStyle.paddingLeft,
            ],
            left:
              imageBox.left -
              frameBox.left -
              parseFloat(frameStyle.borderLeftWidth),
            top:
              imageBox.top -
              frameBox.top -
              parseFloat(frameStyle.borderTopWidth),
            right:
              frameBox.right -
              imageBox.right -
              parseFloat(frameStyle.borderRightWidth),
            bottom:
              frameBox.bottom -
              imageBox.bottom -
              parseFloat(frameStyle.borderBottomWidth),
          };
        });
        expect(bounds.objectFit).toBe("cover");
        expect(bounds.overflow).toBe("hidden");
        expect(bounds.padding).toEqual(["0px", "0px", "0px", "0px"]);
        for (const edge of [
          bounds.left,
          bounds.top,
          bounds.right,
          bounds.bottom,
        ])
          expect(Math.abs(edge)).toBeLessThan(0.5);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (
          testInfo.project.name === "chromium" &&
          lang === "ar" &&
          width === 1366 &&
          logoShape === "wide"
        ) {
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await page.locator(".landing-hero").screenshot({
            path: "../.local/inclusive-landing-20261013/hero-ar.png",
          });
        }
      }
    }
  }
});

test("broken clinic logo gives way to the decorative clinic fallback", async ({
  page,
}) => {
  await landing(page, { lang: "ar", clinic: { logo } });
  await expect(page.locator(".landing-clinic-mark img")).not.toBeVisible();
  await expect(page.locator(".landing-clinic-mark svg")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "عيادة اختبار الأطفال", exact: true }),
  ).toBeVisible();
});

test("dark homepage retains the framed PraxisRX mark and the clinic fallback", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await landing(page, { lang: "ar", dark: true });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.locator(".public-header .brand-symbol-frame"),
  ).toBeVisible();
  await expect(page.locator(".public-header .brand-symbol")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  await expect(page.locator(".landing-clinic-mark svg")).toBeVisible();
  if (testInfo.project.name === "chromium") {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: "test-results/landing-preview/dark.png",
      fullPage: true,
    });
  }
});
