import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

// These tests fulfill API requests with synthetic responses. A production
// service worker can bypass page.route and reach the real fixture server.
test.use({ serviceWorkers: "block" });

const setupActor = {
  id: "synthetic-setup-administrator",
  name: "Synthetic setup administrator",
  portal: "staff",
  workspaceRole: "admin",
  permissions: ["*"],
  mustChangePassword: false,
};

type SetupCall = { path: string; body?: any; token?: string };

async function initialSetupFixture(
  page: Page,
  { development = false, rejectedSaves = 0 } = {},
) {
  const calls: SetupCall[] = [];
  let completed = false;
  let clinic: any = {};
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
      if (rejectedSaves-- > 0)
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: "invalid_input",
              message: "Synthetic save rejected",
            },
          },
        });
      completed = true;
      clinic = request.postDataJSON().clinic;
      return route.fulfill({
        json: { data: { actor: setupActor, csrf: "synthetic-csrf" } },
      });
    }
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: !completed, development };
    else if (path.endsWith("/public/clinic")) data = { clinic, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = { actor: setupActor, csrf: "synthetic-csrf" };
    else if (path.endsWith("/staff/dashboard"))
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
        room: null,
      };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/");
  await expect(page.locator(".setup-page")).toBeVisible();
  await expectFieldHints(page.locator(".setup-page"));
  return calls;
}

async function fillInitialSetup(page: Page, englishAddress = "Cairo") {
  for (const [name, value] of Object.entries({
    token: "test-token",
    nameAr: "عيادة الاختبار",
    nameEn: "Test clinic",
    sloganAr: "معاً لنمو صحي",
    sloganEn: "Growing healthy together",
    specialtyAr: "طب الأطفال",
    specialtyEn: "Pediatrics",
    address: "القاهرة",
    addressEn: englishAddress,
    doctorName: "طبيب الاختبار",
    physicianNameEn: "Test doctor",
    username: "testdoctor",
    password: "SyntheticPassword123!",
  }))
    await page.locator(`[name="${name}"]`).fill(value);
  await page.locator('#setup-contact input[type="tel"]').fill("01012345678");
  const sunday = page.locator(".clinic-hours-row").first();
  await sunday.getByRole("checkbox").check();
  await sunday.locator('input[type="time"]').nth(0).fill("09:00");
  await sunday.locator('input[type="time"]').nth(1).fill("17:00");
}

function expectDeferredSetupRules(payload: any) {
  expect(payload.schedule).toEqual({
    days: [0],
    opens: "09:00",
    closes: "17:00",
    weeklyHours: [{ day: 0, opens: "09:00", closes: "17:00" }],
  });
  expect(payload).not.toHaveProperty("vitals");
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} initial setup saves optional bilingual clinic services and retains drafts after rejection`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem("praxisrx-language", value),
      lang,
    );
    const calls = await initialSetupFixture(page, { rejectedSaves: 1 });
    await fillInitialSetup(page);
    const section = page.locator("#setup-services");
    await expect(section).toContainText(
      lang === "ar" ? "خدمات العيادة" : "Clinic Services",
    );
    const add = section.getByRole("button", {
      name: lang === "ar" ? "إضافة خدمة" : "Add Service",
      exact: true,
    });
    await add.click();
    await add.click();
    const rows = section.getByRole("group");
    for (const [index, nameAr, nameEn] of [
      [0, " فحص حديثي الولادة ", " Newborn care "],
      [1, " متابعة النمو ", " Growth monitoring "],
    ] as const) {
      await rows.nth(index).locator('input[type="text"]').nth(0).fill(nameAr);
      await rows.nth(index).locator('input[type="text"]').nth(1).fill(nameEn);
    }
    await rows.nth(1).getByRole("checkbox").uncheck();
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText(
      "Synthetic save rejected",
    );
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).locator('input[type="text"]').nth(1)).toHaveValue(
      " Growth monitoring ",
    );
    await expect(rows.nth(1).getByRole("checkbox")).not.toBeChecked();
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".setup-page")).toHaveCount(0);
    expect(calls).toHaveLength(2);
    for (const call of calls)
      expect(call.body.clinic.services).toEqual([
        { nameAr: "فحص حديثي الولادة", nameEn: "Newborn care", enabled: true },
        { nameAr: "متابعة النمو", nameEn: "Growth monitoring", enabled: false },
      ]);
  });

  test(`${lang} initial setup saves each contact description in its own language`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem("praxisrx-language", value),
      lang,
    );
    const calls = await initialSetupFixture(page);
    await fillInitialSetup(page);
    const descriptions = {
      ar: lang === "ar" ? "الوصف بالعربية" : "Description in Arabic",
      en: lang === "ar" ? "الوصف بالإنجليزية" : "Description in English",
    };
    const first = page.locator(".clinic-phone-row").first();
    await first.getByLabel(descriptions.ar, { exact: true }).fill(" استقبال ");
    await first
      .getByLabel(descriptions.en, { exact: true })
      .fill(" Reception ");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "إضافة وسيلة إتصال" : "Add Contact Method",
        exact: true,
      })
      .click();
    const second = page.locator(".clinic-phone-row").nth(1);
    await second.locator('input[type="tel"]').fill("+201011223344");
    await second
      .getByRole("combobox", {
        name: lang === "ar" ? "نوع وسيلة الإتصال" : "Contact Method Type",
        exact: true,
      })
      .selectOption("whatsapp");
    await second
      .getByLabel(descriptions.en, { exact: true })
      .fill("Appointment messages");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".setup-page")).toHaveCount(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.clinic.phones).toEqual([
      {
        number: "+20 1012345678",
        kind: "mobile",
        labelAr: "استقبال",
        labelEn: "Reception",
      },
      {
        number: "+20 1011223344",
        kind: "whatsapp",
        labelEn: "Appointment messages",
      },
    ]);
  });
}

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
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (path.endsWith("/branding/logo"))
      data = { url: "/api/v1/public/branding/replacement" };
    else if (path.endsWith("/staff/settings/clinic"))
      settings = {
        clinic: req.postDataJSON().section
          ? { ...settings.clinic, ...req.postDataJSON().value }
          : req.postDataJSON().value,
        _versions: { clinic: settings._versions.clinic + 1 },
      };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/clinic?section=identity");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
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
  await page.getByRole("button", { name: "Edit", exact: true }).click();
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
      specialtyAr: "أطفال",
      specialtyEn: "Pediatrics",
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
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (path.endsWith("/staff/settings/clinic")) {
      saves.push(request.postDataJSON());
      settings = {
        clinic: saves.at(-1).section
          ? { ...settings.clinic, ...saves.at(-1).value }
          : saves.at(-1).value,
        _versions: { clinic: settings._versions.clinic + 1 },
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/clinic?section=identity");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const arabicSlogan = page.getByLabel("Clinic Slogan in Arabic", {
    exact: true,
  });
  const englishSlogan = page.getByLabel("Clinic Slogan in English", {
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
  });
  expect(settings.clinic).toMatchObject({
    physicianNameAr: "طبيب العيادة",
    physicianNameEn: "Clinic physician",
  });
  await expect(arabicSlogan).toBeDisabled();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await arabicSlogan.fill("");
  await englishSlogan.fill("Growing together");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1].value).toMatchObject({
    sloganAr: "",
    sloganEn: "Growing together",
  });
  expect(settings.clinic).toMatchObject({
    physicianNameAr: "طبيب العيادة",
    physicianNameEn: "Clinic physician",
  });
  await page.reload();
  await expect(arabicSlogan).toHaveValue("");
  await expect(englishSlogan).toHaveValue("Growing together");
});

for (const width of [1440, 900, 390])
  test(`setup logo preview keeps its place and size after choosing an image at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await initialSetupFixture(page);
    const preview = page.locator(".logo-picker-preview");
    await preview.scrollIntoViewIfNeeded();
    const box = () =>
      preview.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const picker = element.closest(".logo-picker")!.getBoundingClientRect();
        // Relative to the picker so page scrolling cannot hide a shift.
        return {
          x: Math.round(rect.left - picker.left),
          y: Math.round(rect.top - picker.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      });
    const before = await box();
    await page
      .locator('input[type="file"]')
      .setInputFiles("public/brand/praxisrx-symbol-light.png");
    await expect(preview.locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(page.locator(".logo-file-name")).toBeVisible();
    expect(await box()).toEqual(before);
    await page
      .getByRole("button", { name: "إلغاء اختيار الصورة", exact: true })
      .click();
    await expect(preview.locator("img")).toHaveCount(0);
    expect(await box()).toEqual(before);
  });

test("setup previews the selected logo and uploads it only when saving the complete form", async ({
  page,
}) => {
  const calls = await initialSetupFixture(page, { rejectedSaves: 1 });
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
    page.getByLabel("شعار العيادة بالعربية", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("شعار العيادة بالإنجليزية", { exact: true }),
  ).toBeVisible();
  await fillInitialSetup(page, "");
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
  expectDeferredSetupRules(payload);
  await expect(page.locator('button[type="submit"]')).toBeEnabled();
  await expect(page.locator('[name="username"]')).toHaveValue("testdoctor");
  await expect(page.locator(".logo-picker-preview img")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await page.locator('[name="sloganAr"]').fill("");
  await page.locator('[name="sloganEn"]').fill("");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => calls.length).toBe(3);
  expect(calls[2].path).toBe("/api/v1/setup");
  expect(calls[2].body.clinic).toMatchObject({ sloganAr: "", sloganEn: "" });
  expect(calls[2].body.clinic.logo).toBe("/api/v1/public/branding/test-logo");
  expectDeferredSetupRules(calls[2].body);
  await expect(page.locator(".setup-page")).toHaveCount(0);
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Synthetic save rejected" }),
  ).toHaveCount(0);
});

for (const development of [false, true]) {
  test(`${development ? "development" : "production"} setup completes without a logo or deferred configuration`, async ({
    page,
  }) => {
    const calls = await initialSetupFixture(page, { development });
    await expect(
      page.getByText("شعار العيادة", { exact: true }),
    ).toBeVisible();
    await fillInitialSetup(page);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".setup-page")).toHaveCount(0);
    await expect(page.locator(".app-shell")).toBeVisible();
    expect(calls.map((call) => call.path)).toEqual(["/api/v1/setup"]);
    expect(calls[0].body.clinic).not.toHaveProperty("logo");
    expect(calls[0].body.clinic).not.toHaveProperty("services");
    expect(calls[0].body.clinic).toMatchObject({
      nameAr: "عيادة الاختبار",
      nameEn: "Test clinic",
      addressEn: "Cairo",
    });
    expectDeferredSetupRules(calls[0].body);
  });
}

test("setup without a logo retains entered details after rejection and completes on retry", async ({
  page,
}) => {
  const calls = await initialSetupFixture(page, { rejectedSaves: 1 });
  await fillInitialSetup(page);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic save rejected",
  );
  await expect(page.locator('button[type="submit"]')).toBeEnabled();
  await expect(page.locator('[name="nameEn"]')).toHaveValue("Test clinic");
  await expect(page.locator('[name="addressEn"]')).toHaveValue("Cairo");
  await expect(page.locator('[name="username"]')).toHaveValue("testdoctor");
  await page.locator('[name="nameEn"]').fill("Corrected clinic");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator(".setup-page")).toHaveCount(0);
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Synthetic save rejected" }),
  ).toHaveCount(0);
  expect(calls.map((call) => call.path)).toEqual([
    "/api/v1/setup",
    "/api/v1/setup",
  ]);
  expect(calls[1].body.clinic.nameEn).toBe("Corrected clinic");
  for (const call of calls) {
    expect(call.body.clinic).not.toHaveProperty("logo");
    expectDeferredSetupRules(call.body);
  }
});

test("removing an incomplete optional service allows setup to complete", async ({
  page,
}) => {
  const calls = await initialSetupFixture(page);
  await fillInitialSetup(page);
  const section = page.locator("#setup-services");
  await section
    .getByRole("button", { name: "إضافة خدمة", exact: true })
    .click();
  const row = section.getByRole("group");
  const rowBox = (await row.boundingBox())!;
  const addBox = (await section
    .getByRole("button", { name: "إضافة خدمة", exact: true })
    .boundingBox())!;
  expect(addBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height);
  await row.locator('input[type="text"]').first().fill("فحص الطفل");
  await page.locator('button[type="submit"]').click();
  expect(calls).toHaveLength(0);
  await row.getByRole("button", { name: "حذف الخدمة 1", exact: true }).click();
  await expect(section.getByRole("group")).toHaveCount(0);
  await page.locator('button[type="submit"]').click();
  await expect(page.locator(".setup-page")).toHaveCount(0);
  expect(calls).toHaveLength(1);
  expect(calls[0].body.clinic).not.toHaveProperty("services");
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
    await expect(
      page.locator("#setup-visits, #setup-booking, #setup-clinical"),
    ).toHaveCount(0);
    await expect(page.locator(".setup-outline nav a")).toHaveCount(6);
    await page.locator("#setup-services button").click();
    await expect(
      page.locator("#setup-services").getByRole("group"),
    ).toHaveCount(1);
    await expect(
      page.locator(
        '.setup-outline a[href="#setup-visits"], .setup-outline a[href="#setup-booking"], .setup-outline a[href="#setup-clinical"]',
      ),
    ).toHaveCount(0);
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

for (const lang of ["ar", "en"] as const) {
  test(`${lang} initial setup keeps clinic emails and administrator contacts separate across failed saves`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem("praxisrx-language", value),
      lang,
    );
    const calls = await initialSetupFixture(page, { rejectedSaves: 1 });
    await fillInitialSetup(page);
    const administrator = page.locator("#setup-admin");
    const administratorPhone = administrator.getByRole("textbox", {
      name: lang === "ar" ? "رقم الهاتف" : "Phone Number",
      exact: true,
    });
    const administratorEmail = administrator.getByRole("textbox", {
      name: lang === "ar" ? "البريد الإلكتروني" : "Email",
      exact: true,
    });
    await expect(administratorPhone).toBeVisible();
    await expect(administratorEmail).toBeVisible();
    await expect(administratorPhone).not.toHaveAttribute("required");
    await expect(administratorEmail).not.toHaveAttribute("required");
    await administratorPhone.fill(" +201022334455 ");
    await administratorEmail.fill("admin@example.test");
    await administrator.screenshot({
      path: test.info().outputPath(`setup-administrator-${lang}-desktop.png`),
    });
    const email = page.locator('#setup-contact input[type="email"]');
    await expect(email).toHaveCount(1);
    await expect(email).toBeEnabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await email.fill("reception@example.test");
    const add = page.getByRole("button", {
      name: lang === "ar" ? "إضافة بريد إلكتروني" : "Add Email Address",
      exact: true,
    });
    await add.click();
    await email.nth(1).fill("doctor@example.test");
    await add.click();
    await email.nth(2).fill("remove@example.test");
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "حذف البريد الإلكتروني 3" : "Remove Email Address 3",
        exact: true,
      })
      .click();
    await email.nth(1).scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`setup-emails-${lang}.png`),
    });
    await email.nth(1).fill("invalid-address");
    await page.locator('button[type="submit"]').click();
    expect(calls).toHaveLength(0);
    await email.nth(1).fill("doctor@example.test");
    await administratorEmail.fill("invalid-address");
    await page.locator('button[type="submit"]').click();
    expect(calls).toHaveLength(0);
    await administratorEmail.fill("admin@example.test");
    await administrator.screenshot({
      path: test.info().outputPath(`setup-administrator-${lang}-mobile.png`),
    });
    await page.locator('button[type="submit"]').click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0].body.clinic.emails).toEqual([
      "reception@example.test",
      "doctor@example.test",
    ]);
    expect(calls[0].body.clinic.email).toBe("reception@example.test");
    expect(calls[0].body.phone).toBe("+20 1022334455");
    expect(calls[0].body.email).toBe("admin@example.test");
    await expect(administratorPhone).toHaveValue("1022334455");
    await expect(administratorEmail).toHaveValue("admin@example.test");
    await expect(email.nth(1)).toHaveValue("doctor@example.test");
    await page.locator('button[type="submit"]').click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].body.clinic.emails).toEqual(calls[0].body.clinic.emails);
    expect(calls[1].body.phone).toBe("+20 1022334455");
    expect(calls[1].body.email).toBe("admin@example.test");
    await expect(page.locator(".setup-page")).toHaveCount(0);
  });
}
