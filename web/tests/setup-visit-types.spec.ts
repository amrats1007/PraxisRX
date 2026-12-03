import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const consultation = {
  id: "consultation",
  nameAr: "كشف",
  nameEn: "Consultation",
  enabled: true,
  durationMinutes: 15,
  urgentDurationMinutes: 15,
  priceMinor: 10000,
  urgentPriceMinor: 15000,
};

async function settingsFixture(page: Page, language: "ar" | "en" = "en") {
  await serveRegistrationBuild(page);
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  const requests: any[] = [];
  const settings: any = {
    clinic: { nameAr: "عيادة الاختبار", nameEn: "Test clinic" },
    schedule: {
      days: [0],
      opens: "09:00",
      closes: "17:00",
      weeklyHours: [{ day: 0, opens: "09:00", closes: "17:00" }],
      visitTypes: [{ ...consultation }],
      dailyLimits: [{ day: 0, normal: 12, urgent: 3 }],
      portalLimits: { daily: 6, total: 20 },
    },
    _versions: { clinic: 1, schedule: 1 },
  };
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    language,
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: false };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: settings.clinic,
        policies: [],
        visitTypes: settings.schedule.visitTypes,
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "synthetic-admin",
          name: "Synthetic administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions: [
            "settings.read",
            "settings.create",
            "settings.manage",
            "settings.delete",
          ],
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (
      path.endsWith("/staff/settings/schedule") &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON();
      requests.push(body);
      settings.schedule = body.value;
      settings._versions.schedule += 1;
      data = { value: body.value, version: settings._versions.schedule };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/visit-types");
  await expect(page.locator(".visit-type-select")).toHaveCount(1);
  return { requests, settings };
}

async function addVisit(
  page: Page,
  language: "ar" | "en",
  nameAr: string,
  nameEn: string,
) {
  await page
    .getByRole("button", {
      name: language === "ar" ? "إضافة نوع زيارة" : "Add Visit Type",
      exact: true,
    })
    .click();
  const row = page.locator(".visit-type-details");
  await row.locator('input[type="text"]').nth(0).fill(nameAr);
  await row.locator('input[type="text"]').nth(1).fill(nameEn);
  await row.locator('input[type="number"]').nth(0).fill("10");
  await row.locator('input[type="number"]').nth(1).fill("0");
  await row.locator('input[type="number"]').nth(2).fill("50.50");
  return row;
}

async function save(
  page: Page,
  requests: any[],
  language: "ar" | "en",
  portal = false,
) {
  const label = (ar: string, en: string) =>
    language === "ar"
      ? ar + (portal ? " حدود البوابة" : "")
      : en + (portal ? " Portal Limits" : "");
  const next = requests.length + 1;
  await page
    .getByRole("button", {
      name: label("حفظ", "Save"),
      exact: true,
    })
    .click();
  await expect.poll(() => requests.length).toBe(next);
  await expect(
    page.getByRole("button", {
      name: label("تعديل", "Edit"),
      exact: true,
    }),
  ).toBeVisible();
  return requests[next - 1].value;
}

for (const language of ["ar", "en"] as const) {
  test(`${language} Settings adds visit types after creation and retains their independent fees and booking limits when renamed`, async ({
    page,
  }) => {
    const width = language === "ar" ? 390 : 1366;
    await page.setViewportSize({ width, height: 900 });
    const { requests } = await settingsFixture(page, language);
    await addVisit(page, language, "متابعة", "Follow-Up");
    const added = await save(page, requests, language);
    expect(added.visitTypes).toHaveLength(2);
    expect(added.visitTypes[0]).toEqual(consultation);
    expect(added.visitTypes[1]).toMatchObject({
      nameAr: "متابعة",
      nameEn: "Follow-Up",
      durationMinutes: 10,
      urgentDurationMinutes: 10,
      priceMinor: 0,
      urgentPriceMinor: 5050,
      enabled: true,
    });
    const id = added.visitTypes[1].id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await page.goto("/staff/admin/daily-capacity");
    await page
      .getByRole("button", {
        name: language === "ar" ? "الأحد" : "Sunday",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: language === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await page
      .getByLabel(
        language === "ar"
          ? "الحد اليومي للزيارات العادية لنوع الزيارة متابعة يوم الأحد"
          : "Sunday normal limit: Follow-Up",
        { exact: true },
      )
      .fill("4");
    await page
      .getByLabel(
        language === "ar"
          ? "الحد اليومي للزيارات العاجلة لنوع الزيارة متابعة يوم الأحد"
          : "Sunday urgent limit: Follow-Up",
        { exact: true },
      )
      .fill("2");
    await save(page, requests, language);
    await page.goto("/staff/admin/portal-capacity");
    await page
      .getByRole("button", {
        name: language === "ar" ? "تعديل حدود البوابة" : "Edit Portal Limits",
        exact: true,
      })
      .click();
    await page
      .getByRole("spinbutton", {
        name: language === "ar" ? "متابعة" : "Follow-Up",
        exact: true,
      })
      .fill("0");
    await save(page, requests, language, true);
    await page.goto("/staff/admin/visit-types");
    await page
      .getByRole("button", {
        name: language === "ar" ? "متابعة" : "Follow-Up",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: language === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    const followup = page.locator(".visit-type-details");
    await followup.locator('input[type="text"]').nth(0).fill("متابعة الطفل");
    await followup.locator('input[type="text"]').nth(1).fill("Child follow-up");
    const renamed = await save(page, requests, language);
    expect(renamed.visitTypes[1]).toEqual({
      ...added.visitTypes[1],
      nameAr: "متابعة الطفل",
      nameEn: "Child follow-up",
    });
    expect(renamed.dailyLimits).toEqual([
      {
        day: 0,
        normal: 12,
        urgent: 3,
        visitTypes: [{ visitType: id, normal: 4, urgent: 2 }],
      },
    ]);
    expect(renamed.portalLimits).toEqual({
      daily: 6,
      total: 20,
      visitTypes: [{ visitType: id, daily: 0 }],
    });
    expect(renamed.weeklyHours).toEqual([
      { day: 0, opens: "09:00", closes: "17:00" },
    ]);
    await page.reload();
    await page
      .getByRole("button", {
        name: language === "ar" ? "متابعة الطفل" : "Child follow-up",
        exact: true,
      })
      .click();
    await expect(
      page.locator(".visit-type-details").locator('input[type="text"]').nth(1),
    ).toHaveValue("Child follow-up");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test("cancelling an unsaved visit type retains the saved types and limits", async ({
  page,
}) => {
  const { requests, settings } = await settingsFixture(page);
  const initialLimits = structuredClone({
    dailyLimits: settings.schedule.dailyLimits,
    portalLimits: settings.schedule.portalLimits,
  });
  await addVisit(page, "en", "تطعيم", "Vaccination");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await addVisit(page, "en", "متابعة", "Follow-Up");
  const saved = await save(page, requests, "en");
  expect(saved.visitTypes[0]).toEqual(consultation);
  expect(saved.visitTypes.map((row: any) => row.nameEn)).toEqual([
    "Consultation",
    "Follow-Up",
  ]);
  expect(saved).toMatchObject(initialLimits);
});

test("an incomplete added visit type prevents Settings from saving", async ({
  page,
}) => {
  const { requests } = await settingsFixture(page);
  await page
    .getByRole("button", { name: "Add Visit Type", exact: true })
    .click();
  const row = page.locator(".visit-type-details");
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
