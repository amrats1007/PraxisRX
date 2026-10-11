import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function setup(page: Page, language: "ar" | "en" = "en") {
  const requests: any[] = [];
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    language,
  );
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      requests.push(request.postDataJSON());
      return route.fulfill({
        status: 400,
        json: {
          error: { code: "invalid_input", message: "Synthetic save rejected" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: new URL(request.url()).pathname.endsWith("/setup")
          ? { required: true, development: true }
          : [],
      },
    });
  });
  await page.goto("/");
  for (const [name, value] of Object.entries({
    nameAr: "عيادة الاختبار",
    nameEn: "Test clinic",
    specialtyAr: "طب الأطفال",
    specialtyEn: "Pediatrics",
    address: "القاهرة",
    addressEn: "Cairo",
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
  const sunday = page.locator(".clinic-hours-row").first();
  await sunday.getByRole("checkbox").check();
  await sunday.locator('input[type="time"]').nth(0).fill("09:00");
  await sunday.locator('input[type="time"]').nth(1).fill("17:00");
  return requests;
}

async function addVisit(
  page: Page,
  language: "ar" | "en",
  nameAr: string,
  nameEn: string,
) {
  const add = page.getByRole("button", {
    name: language === "ar" ? "إضافة نوع زيارة" : "Add visit type",
    exact: true,
  });
  await expect(add).toBeVisible();
  await add.click();
  const row = page.locator(".setup-visit-type").last();
  await row.locator('input[type="text"]').nth(0).fill(nameAr);
  await row.locator('input[type="text"]').nth(1).fill(nameEn);
  await row.locator('input[type="number"]').nth(0).fill("10");
  await row.locator('input[type="number"]').nth(1).fill("0");
  await row.locator('input[type="number"]').nth(2).fill("50.50");
  return row;
}

for (const language of ["ar", "en"] as const) {
  test(`${language} setup saves multiple visit types with independent fees and stable quota references`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: language === "ar" ? 390 : 1366,
      height: 900,
    });
    const requests = await setup(page, language);
    const row = await addVisit(page, language, "متابعة", "Follow-up");
    const normalLimit =
      language === "ar"
        ? "الحد اليومي للزيارات العادية لنوع الزيارة متابعة يوم الأحد"
        : "Sunday normal limit: Follow-up";
    const urgentLimit =
      language === "ar"
        ? "الحد اليومي للزيارات العاجلة لنوع الزيارة متابعة يوم الأحد"
        : "Sunday urgent limit: Follow-up";
    const portalLimit =
      language === "ar"
        ? "الحد اليومي لحجوزات البوابة لنوع الزيارة متابعة"
        : "Daily portal limit for visit type Follow-up";
    await page.getByLabel(normalLimit, { exact: true }).fill("4");
    await page.getByLabel(urgentLimit, { exact: true }).fill("2");
    await page.getByLabel(portalLimit, { exact: true }).fill("0");
    await row.locator('input[type="text"]').nth(0).fill("متابعة الطفل");
    await row.locator('input[type="text"]').nth(1).fill("Child follow-up");
    await expect(
      page.getByLabel(
        language === "ar"
          ? "الحد اليومي للزيارات العادية لنوع الزيارة متابعة الطفل يوم الأحد"
          : "Sunday normal limit: Child follow-up",
        { exact: true },
      ),
    ).toHaveValue("4");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText(
      "Synthetic save rejected",
    );
    expect(requests).toHaveLength(1);
    const types = requests[0].schedule.visitTypes;
    expect(types).toHaveLength(2);
    expect(types[0]).toMatchObject({
      nameAr: "كشف",
      nameEn: "Consultation",
      durationMinutes: 15,
      urgentDurationMinutes: 15,
      priceMinor: 10000,
      urgentPriceMinor: 15000,
      enabled: true,
    });
    expect(types[1]).toMatchObject({
      nameAr: "متابعة الطفل",
      nameEn: "Child follow-up",
      durationMinutes: 10,
      urgentDurationMinutes: 10,
      priceMinor: 0,
      urgentPriceMinor: 5050,
      enabled: true,
    });
    expect(types[1].id).not.toBe(types[0].id);
    expect(requests[0].schedule.dailyLimits).toEqual([
      {
        day: 0,
        visitTypes: [{ visitType: types[1].id, normal: 4, urgent: 2 }],
      },
    ]);
    expect(requests[0].schedule.portalLimits).toEqual({
      visitTypes: [{ visitType: types[1].id, daily: 0 }],
    });
    await page.locator('button[type="submit"]').click();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests[1].schedule).toEqual(requests[0].schedule);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(language === "ar" ? 390 : 1366);
  });
}

test("removing an added type retains the other drafts and drops its booking quotas", async ({
  page,
}) => {
  const requests = await setup(page);
  await addVisit(page, "en", "تطعيم", "Vaccination");
  const vaccination = page.getByRole("group", {
    name: "Vaccination",
    exact: true,
  });
  await page
    .getByLabel("Sunday normal limit: Vaccination", { exact: true })
    .fill("3");
  await page
    .getByLabel("Daily portal limit for visit type Vaccination", {
      exact: true,
    })
    .fill("1");
  await addVisit(page, "en", "متابعة", "Follow-up");
  await vaccination
    .getByRole("button", { name: "Remove visit type", exact: true })
    .click();
  await expect(page.locator(".setup-visit-type")).toHaveCount(2);
  await expect(
    page.getByLabel("Sunday normal limit: Vaccination", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[name="duration"]')).toHaveValue("15");
  await expect(page.locator('[name="username"]')).toHaveValue("testdoctor");
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].schedule.visitTypes.map((row: any) => row.nameEn)).toEqual(
    ["Consultation", "Follow-up"],
  );
  expect(requests[0].schedule.dailyLimits).toEqual([]);
  expect(requests[0].schedule.portalLimits).toEqual({});
});

test("an incomplete added visit type prevents setup from saving", async ({
  page,
}) => {
  const requests = await setup(page);
  await page
    .getByRole("button", { name: "Add visit type", exact: true })
    .click();
  const row = page.locator(".setup-visit-type").last();
  await row.locator('input[type="text"]').nth(0).fill("متابعة");
  await page.locator('button[type="submit"]').click();
  expect(
    await row
      .locator('input[type="text"]')
      .nth(1)
      .evaluate((input: HTMLInputElement) => input.validity.valueMissing),
  ).toBe(true);
  expect(requests).toHaveLength(0);
});

test("whitespace-only visit names are rejected before the setup request", async ({
  page,
}) => {
  const requests = await setup(page);
  await addVisit(page, "en", "   ", "   ");
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole("alert")).toContainText(
    "Enter the visit type name in Arabic and English",
  );
  expect(requests).toHaveLength(0);
});
