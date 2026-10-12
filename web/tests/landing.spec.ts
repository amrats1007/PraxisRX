import { test, expect, type Page } from "@playwright/test";

// Public homepage checks exercise the frontend with synthetic API responses.
test.use({ serviceWorkers: "block" });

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
    clinic?: Record<string, unknown>;
    policies?: Record<string, unknown>[];
    staffOrigin?: string;
    guardianOrigin?: string;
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
        },
      },
    }),
  );
  if (options.logoAvailable) {
    await page.route("**/api/v1/public/branding/*", (route) =>
      route.fulfill({
        path: "public/brand/praxisrx-symbol-light.png",
        contentType: "image/png",
      }),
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
    homepage.getByRole("heading", { name: "Clinic services", exact: true }),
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
  test(`${lang} homepage shows enabled services and expands the localized published policy`, async ({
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
        name: lang === "ar" ? "خدمات العيادة" : "Clinic services",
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
    ).toBeVisible();

    const title = lang === "ar" ? "خصوصية العيادة" : "Clinic privacy";
    const policy = homepage.locator("details").filter({ hasText: title });
    const content = policy.locator(".policy-text");
    await expect(policy).toHaveCount(1);
    await expect(content).not.toBeVisible();
    await policy.locator("summary").click();
    await expect(content).toBeVisible();
    await expect(content).toContainText(
      lang === "ar" ? "سطر ثانٍ من السياسة." : "Second policy line.",
    );
    await expect(
      homepage.locator("details").filter({
        hasText: lang === "ar" ? "Clinic privacy" : "خصوصية العيادة",
      }),
    ).toHaveCount(0);
    await policy.locator("summary").click();
    await expect(content).not.toBeVisible();

    if (testInfo.project.name === "chromium") {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({
        path: `test-results/landing-preview/desktop-${lang}.png`,
        fullPage: true,
      });
    }
  });
}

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

for (const external of ["guardian", "staff"] as const) {
  test(`homepage preserves the configured external ${external} portal URL`, async ({
    page,
  }, testInfo) => {
    const localOrigin = new URL(testInfo.project.use.baseURL as string).origin;
    await landing(page, {
      staffOrigin:
        external === "staff" ? "https://staff.example.test" : localOrigin,
      guardianOrigin:
        external === "guardian" ? "https://guardian.example.test" : localOrigin,
    });
    const homepage = page.locator(".landing");
    await expect(homepage.locator(`a[href$="/${external}"]`)).toHaveAttribute(
      "href",
      external === "guardian"
        ? "https://guardian.example.test/guardian"
        : "https://staff.example.test/staff",
    );
  });
}

test("Arabic mobile homepage keeps contacts and hours readable without horizontal overflow", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await landing(page, { lang: "ar" });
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
  await expect(hours).toHaveText("09:00 – 13:00");
  const positions = await hours.evaluate((element) => {
    const positions: Record<string, number> = {};
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      for (const time of ["09:00", "13:00"]) {
        const index = node.textContent?.indexOf(time) ?? -1;
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + time.length);
        positions[time] = range.getBoundingClientRect().x;
      }
    }
    return positions;
  });
  expect(positions["09:00"]).toBeLessThan(positions["13:00"]);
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

test("uploaded clinic logo remains legible in its image frame", async ({
  page,
}) => {
  await landing(page, { clinic: { logo }, logoAvailable: true });
  const image = page.getByRole("img", {
    name: "Synthetic children's clinic logo",
    exact: true,
  });
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  expect(
    await image.evaluate((element) => getComputedStyle(element).objectFit),
  ).toBe("contain");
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
    "/brand/praxisrx-symbol-dark.png",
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
