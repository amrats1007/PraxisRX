import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const defaults = {
  fields: [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief Complaint",
      required: true,
      unit: "",
    },
    {
      key: "weight",
      nameAr: "الوزن",
      nameEn: "Weight",
      unit: "kg",
      type: "number",
      required: true,
      protected: true,
    },
    {
      key: "height",
      nameAr: "الطول / القامة",
      nameEn: "Length / Height",
      unit: "cm",
      type: "number",
      required: false,
      protected: true,
    },
    {
      key: "headCircumference",
      nameAr: "محيط الرأس",
      nameEn: "Head Circumference",
      unit: "cm",
      type: "number",
      required: false,
      protected: true,
    },
    {
      key: "bmi",
      nameAr: "مؤشر كتلة الجسم",
      nameEn: "Body Mass Index",
      unit: "kg/m²",
      type: "number",
      required: false,
      protected: true,
    },
  ],
};

async function unsavedMeasurementFixture(page: Page, lang: "ar" | "en") {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const permissions = ["settings.create", "settings.manage", "settings.delete"];
  let version = 0;
  let value: any = structuredClone(defaults);
  const writes: any[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة الاختبار", nameEn: "Fixture clinic" },
        policies: [],
        visitTypes: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "measurement-admin",
          name: "Synthetic administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture-csrf",
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/staff/settings"))
      data = { vitals: value, _versions: { vitals: version } };
    else if (
      path.endsWith("/staff/settings/vitals") &&
      route.request().method() === "PUT"
    ) {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (
        body.version !== version ||
        !body.value.fields.some((field: any) => field.key === "chiefComplaint")
      ) {
        await route.fulfill({
          status: 400,
          json: {
            error: {
              code: "invalid_configuration",
              message: "Invalid measurement configuration",
            },
          },
        });
        return;
      }
      value = body.value;
      for (const field of value.fields)
        if (!field.key) field.key = "measurement_assigned_once";
      version++;
      data = { value, version };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/vitals?section=complaint");
  await expect(page.locator(".vitals-settings-form")).toBeVisible();
  return { writes };
}

for (const { lang, width, theme } of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 390, theme: "light" },
  { lang: "ar", width: 320, theme: "light" },
] as const)
  test(`fixed measurement cards stay in Measurements and fit compact cards at ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      theme,
    );
    const f = await unsavedMeasurementFixture(page, lang);
    const catalog = page.locator(".vitals-system-catalog");
    await expect(catalog).toHaveCount(0);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await expect(
      page.locator(".vitals-settings-form .vitals-system-catalog"),
    ).toBeVisible();
    const cards = catalog.locator("li");
    await expect(cards).toHaveCount(4);
    for (const card of await cards.all()) {
      const box = (await card.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(200);
      expect(box.width).toBeLessThanOrEqual(228);
      expect(box.height).toBeLessThanOrEqual(190);
      expect(box.height).toBeLessThan(box.width);
    }
    const height = cards.filter({
      has: page.getByRole("heading", {
        name: ar ? "الطول / القامة" : "Length / Height",
        exact: true,
      }),
    });
    const details = height.getByRole("button", {
      name: ar ? "عرض التفاصيل" : "View Details",
      exact: true,
    });
    await details.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      ar ? "وضع قياس الطول" : "Height Posture",
    );
    await expect(dialog).toContainText(
      ar ? "واقف / مستلقي" : "Standing / Recumbent",
    );
    await expect(dialog).toContainText("height");
    await expect(dialog.getByRole("switch")).toHaveCount(2);
    await expect(
      dialog.locator('[data-detail="requirement"]').getByRole("switch"),
    ).not.toBeChecked();
    await expect(
      dialog.locator('[data-detail="comparison"]').getByRole("switch"),
    ).toBeChecked();
    if (width < 600) {
      const comparisonField = dialog.locator('[data-detail="comparison"]');
      await expect(comparisonField).toHaveCSS("grid-column-start", "1");
      await expect(comparisonField).toHaveCSS("grid-column-end", "-1");
      await expect(dialog.locator('[data-detail="requirement"]')).toHaveCSS(
        "grid-column-end",
        "-1",
      );
    }
    await expect(
      dialog.locator(
        'input:not([role="switch"]),select,textarea,[type=submit]',
      ),
    ).toHaveCount(0);
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const content = dialog.locator(".modal-content");
    await content.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(
      dialog.getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true }),
    ).toBeInViewport();
    await expect(
      dialog.getByRole("button", { name: ar ? "تم" : "Done", exact: true }),
    ).toBeInViewport();
    await content.evaluate((el) => {
      el.scrollTop = 0;
    });
    await dialog.screenshot({
      path: testInfo.outputPath(`fixed-dialog-${width}-${lang}-${theme}.png`),
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(details).toBeFocused();
    await details.click();
    await dialog
      .getByRole("button", { name: ar ? "تم" : "Done", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(details).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath(`fixed-${width}-${lang}-${theme}.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", { name: ar ? "الشكوى" : "Complaint", exact: true })
      .click();
    await expect(catalog).toHaveCount(0);
    expect(f.writes).toEqual([]);
  });

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const save = ar ? "حفظ" : "Save";
  const edit = ar ? "تعديل" : "Edit";
  test(`${lang} unsaved measurement baseline can be saved without editing a default`, async ({
    page,
  }) => {
    await unsavedMeasurementFixture(page, lang);
    const form = page.locator(".vitals-settings-form");
    const fixed = page.locator(".vitals-system-catalog");
    await expect(fixed).toHaveCount(0);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    for (const name of ar
      ? ["الوزن", "الطول / القامة", "محيط الرأس", "مؤشر كتلة الجسم"]
      : ["Weight", "Length / Height", "Head Circumference", "Body Mass Index"])
      await expect(
        fixed.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", { name: ar ? "الشكوى" : "Complaint", exact: true })
      .click();
    await expect(
      page.locator(".administration-app-navigation").getByRole("button", {
        name: ar ? "الشكوى" : "Complaint",
        exact: true,
      }),
    ).toHaveAttribute("aria-current", "page");
    await expect(form.locator('[name="nameAr"]')).toHaveValue(
      "الشكوى الرئيسية",
    );
    await expect(form.locator('[name="nameEn"]')).toHaveValue(
      "Chief Complaint",
    );
    await expect(
      form.getByRole("button", { name: edit, exact: true }),
    ).toHaveCount(0);
    await expect(
      form.getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true }),
    ).toHaveCount(0);
    await expect(
      form.getByRole("button", { name: save, exact: true }),
    ).toBeEnabled();
    await form.getByRole("button", { name: save, exact: true }).click();
    await expect(
      form.getByRole("button", { name: edit, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.reload();
    await expect(
      form.getByRole("button", { name: edit, exact: true }),
    ).toBeVisible({ timeout: 15000 });
  });

  test(`${lang} first custom measurement survives save and reload with its assigned identity`, async ({
    page,
  }) => {
    await unsavedMeasurementFixture(page, lang);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "إضافة قياس" : "Add Measurement",
        exact: true,
      })
      .click();
    const details = page.locator(".vitals-settings-details");
    await details.locator('[name="nameAr"]').fill("درجة إضافية");
    await details.locator('[name="nameEn"]').fill("Additional score");
    await details.locator('[name="unit"]').selectOption("points");
    await page.getByRole("button", { name: save, exact: true }).click();
    await expect(
      page.getByRole("button", { name: edit, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.reload();
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await page
      .locator(".vitals-settings-option")
      .filter({ hasText: "Additional score" })
      .click();
    await expect(details.locator('[name="key"]')).toHaveValue(
      "measurement_assigned_once",
    );
    await expect(details.locator('[name="nameEn"]')).toHaveValue(
      "Additional score",
    );
    await expect(
      page
        .locator(".vitals-settings-option")
        .filter({ hasText: "Additional score" }),
    ).toHaveCount(1);
    await expect(page.locator(".vitals-settings-error")).toHaveCount(0);
  });
}
