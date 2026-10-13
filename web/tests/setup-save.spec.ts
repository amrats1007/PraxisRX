import { test, expect } from "@playwright/test";

// These tests fulfill API requests with synthetic responses. A production
// service worker can bypass page.route and reach the real fixture server.
test.use({ serviceWorkers: "block" });

test("clinic identity defers replacement-logo upload until save and retains the English address", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  let settings: any = {
    clinic: {
      nameAr: "عيادة",
      nameEn: "Clinic",
      specialtyAr: "أطفال",
      specialtyEn: "Pediatrics",
      address: "القاهرة",
      addressEn: "Old English address",
      phone: "01012345678",
    },
    _versions: { clinic: 1 },
  };
  const mutations: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") mutations.push(path);
    let data: any = {};
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: settings.clinic, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "test",
          name: "Doctor",
          portal: "staff",
          permissions: ["*"],
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (path.endsWith("/branding/logo"))
      data = { url: "/api/v1/public/branding/replacement" };
    else if (path.endsWith("/staff/settings/clinic"))
      settings = {
        clinic: req.postDataJSON().value,
        _versions: { clinic: settings._versions.clinic + 1 },
      };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/clinic?section=identity");
  await page
    .locator('input[type="file"]')
    .setInputFiles("public/brand/praxisrx-symbol-light.png");
  await expect(page.locator(".logo-picker-preview img")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  expect(mutations).toEqual([]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => mutations)
    .toEqual(["/api/v1/staff/branding/logo", "/api/v1/staff/settings/clinic"]);
  expect(settings.clinic).toMatchObject({
    addressEn: "Old English address",
    logo: "/api/v1/public/branding/replacement",
  });
  await page.goto("/staff/admin/clinic?section=contact");
  await page
    .locator('[name="addressEn"]')
    .fill("New English address\nSecond floor");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => mutations)
    .toEqual([
      "/api/v1/staff/branding/logo",
      "/api/v1/staff/settings/clinic",
      "/api/v1/staff/settings/clinic",
    ]);
  expect(settings.clinic).toMatchObject({
    addressEn: "New English address\nSecond floor",
    logo: "/api/v1/public/branding/replacement",
  });
});

test("public address follows the selected language with legacy fallback", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith("/setup")
          ? { required: false, development: true }
          : {
              clinic: {
                address: "العنوان العربي",
                addressEn: "English address",
              },
              policies: [],
            },
      },
    }),
  );
  await page.goto("/");
  await expect(page.locator(".clinic-address")).toHaveText("English address");
  await page.locator(".public-header .lucide-globe").locator("..").click();
  await expect(page.locator(".clinic-address")).toHaveText("العنوان العربي");
});

test("clinic slogans retain saved values on unrelated edits and can be edited or cleared", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  let settings: any = {
    clinic: {
      nameAr: "عيادة",
      nameEn: "Clinic",
      sloganAr: "رعاية طفلك تبدأ هنا",
      sloganEn: "Your child's care starts here",
      physicianNameAr: "طبيب العيادة",
      physicianNameEn: "Clinic physician",
      address: "القاهرة",
      phone: "01012345678",
    },
    _versions: { clinic: 1 },
  };
  const saves: any[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: any = {};
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: settings.clinic, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "test",
          name: "Doctor",
          portal: "staff",
          permissions: ["*"],
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (path.endsWith("/staff/settings/clinic")) {
      saves.push(request.postDataJSON());
      settings = {
        clinic: saves.at(-1).value,
        _versions: { clinic: settings._versions.clinic + 1 },
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/clinic?section=identity");
  const arabicSlogan = page.getByLabel("Clinic slogan in Arabic", {
    exact: true,
  });
  const englishSlogan = page.getByLabel("Clinic slogan in English", {
    exact: true,
  });
  await expect(arabicSlogan).toHaveValue("رعاية طفلك تبدأ هنا");
  await expect(englishSlogan).toHaveValue("Your child's care starts here");
  await page.locator('[name="nameEn"]').fill("Updated clinic");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].value).toMatchObject({
    nameEn: "Updated clinic",
    sloganAr: "رعاية طفلك تبدأ هنا",
    sloganEn: "Your child's care starts here",
    physicianNameAr: "طبيب العيادة",
    physicianNameEn: "Clinic physician",
  });
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await arabicSlogan.fill("");
  await englishSlogan.fill("Growing together");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1].value).toMatchObject({
    sloganAr: "",
    sloganEn: "Growing together",
    physicianNameAr: "طبيب العيادة",
    physicianNameEn: "Clinic physician",
  });
  await page.reload();
  await expect(arabicSlogan).toHaveValue("");
  await expect(englishSlogan).toHaveValue("Growing together");
});

test("setup previews the selected logo and uploads it only when saving the complete form", async ({
  page,
}) => {
  const calls: { path: string; body?: any; token?: string }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST") {
      calls.push({
        path,
        body: path.endsWith("/setup") ? request.postDataJSON() : undefined,
        token: request.headers()["x-setup-token"],
      });
      if (path.endsWith("/branding"))
        return route.fulfill({
          json: { data: { url: "/api/v1/public/branding/test-logo" } },
        });
      return route.fulfill({
        status: 400,
        json: {
          error: { code: "invalid_input", message: "Synthetic save rejected" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: path.endsWith("/setup")
          ? { required: true, development: false }
          : [],
      },
    });
  });
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .setInputFiles("public/brand/praxisrx-symbol-light.png");
  await expect(page.locator(".logo-picker-preview img")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  expect(calls).toEqual([]);
  await expect(
    page.getByRole("button", { name: "رفع الشعار", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("سلوجان العيادة بالعربية", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("سلوجان العيادة بالإنجليزية", { exact: true }),
  ).toBeVisible();
  for (const [name, value] of Object.entries({
    token: "test-token",
    nameAr: "عيادة الاختبار",
    nameEn: "Test clinic",
    sloganAr: "معاً لنمو صحي",
    sloganEn: "Growing healthy together",
    specialtyAr: "طب الأطفال",
    specialtyEn: "Pediatrics",
    address: "القاهرة",
    doctorName: "طبيب الاختبار",
    physicianNameEn: "Test doctor",
    username: "testdoctor",
    password: "SyntheticPassword123!",
    duration: "15",
    price: "100",
    urgentPrice: "150",
  }))
    await page.locator(`[name="${name}"]`).fill(value);
  await page.locator('input[type="tel"]').fill("01012345678");
  // The first weekly row is Sunday; opening hours are required only when enabled.
  const day = page.locator(".clinic-hours-row").first();
  await day.getByRole("checkbox").check();
  await day.locator('input[type="time"]').nth(0).fill("09:00");
  await day.locator('input[type="time"]').nth(1).fill("17:00");
  await page
    .getByLabel("الحد اليومي لجميع حجوزات البوابة", { exact: true })
    .fill("12");
  await page
    .getByLabel("الحد الإجمالي لحجوزات البوابة القادمة", { exact: true })
    .fill("50");
  await page
    .getByLabel("الحد اليومي لحجوزات البوابة لنوع الزيارة كشف", { exact: true })
    .fill("8");
  await page.locator('button[type="submit"]').click();
  expect(calls).toEqual([]);
  expect(
    await page
      .locator('[name="addressEn"]')
      .evaluate((input: HTMLTextAreaElement) => input.validity.valueMissing),
  ).toBe(true);
  await page.locator('[name="addressEn"]').fill("Cairo");
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic save rejected",
  );
  expect(calls.map((call) => call.path)).toEqual([
    "/api/v1/setup/branding",
    "/api/v1/setup",
  ]);
  expect(calls[0].token).toBe("test-token");
  const payload = calls[1].body;
  expect(payload.clinic).toMatchObject({
    sloganAr: "معاً لنمو صحي",
    sloganEn: "Growing healthy together",
    addressEn: "Cairo",
    logo: "/api/v1/public/branding/test-logo",
    physicianNameAr: "طبيب الاختبار",
  });
  expect(payload.schedule.visitTypes[0]).toMatchObject({
    durationMinutes: 15,
    urgentDurationMinutes: 15,
    priceMinor: 10000,
    urgentPriceMinor: 15000,
  });
  expect(payload.vitals.fields.every((v: any) => v.required)).toBe(true);
  expect(payload.schedule.portalLimits).toEqual({
    daily: 12,
    total: 50,
    visitTypes: [{ visitType: payload.schedule.visitTypes[0].id, daily: 8 }],
  });
  await page.locator('[name="sloganAr"]').fill("");
  await page.locator('[name="sloganEn"]').fill("");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => calls.length).toBe(3);
  expect(calls[2].path).toBe("/api/v1/setup");
  expect(calls[2].body.clinic).toMatchObject({ sloganAr: "", sloganEn: "" });
});

for (const [lang, theme, width] of [
  ["ar", "light", 1366],
  ["en", "light", 1366],
  ["ar", "dark", 390],
  ["en", "dark", 390],
] as const) {
  test(`setup remains readable at ${width}px in ${lang} ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(
      ({ lang, theme }) => {
        localStorage.setItem("praxisrx-language", lang);
        localStorage.setItem("praxisrx-theme", theme);
      },
      { lang, theme },
    );
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: {
          data: new URL(route.request().url()).pathname.endsWith("/setup")
            ? { required: true, development: true }
            : [],
        },
      }),
    );
    await page.goto("/");
    await expect(page.locator("#setup-admin")).toBeVisible();
    await expect(
      page.locator('#setup-admin [name="doctorName"]'),
    ).toBeVisible();
    await expect(page.locator('[name="urgentDuration"]')).toHaveCount(0);
    for (const checkbox of await page
      .locator(".setup-measurements input")
      .all())
      await expect(checkbox).toBeChecked();
    for (const row of (await page.locator(".clinic-hours-row").all()).slice(
      0,
      3,
    )) {
      await row.getByRole("checkbox").check();
      await row.locator('input[type="time"]').nth(0).fill("09:00");
      await row.locator('input[type="time"]').nth(1).fill("17:00");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const footer = await page.locator("footer.attribution").boundingBox();
    const save = await page.locator('button[type="submit"]').boundingBox();
    expect(footer!.y).toBeGreaterThan(save!.y + save!.height);
    await page.evaluate(() => {
      document.activeElement instanceof HTMLElement &&
        document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({
      path: `test-results/setup-review/setup-${lang}-${theme}-${width}-${test.info().project.name}.png`,
      fullPage: true,
    });
    if (lang === "ar" && width === 1366)
      await page.screenshot({
        path: `test-results/setup-review/setup-desktop-top-${test.info().project.name}.png`,
      });
  });
}
