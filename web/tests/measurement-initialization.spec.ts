import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const defaults = {
  fields: [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief complaint",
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
      nameEn: "Length / height",
      unit: "cm",
      type: "number",
      required: false,
      protected: true,
    },
    {
      key: "headCircumference",
      nameAr: "محيط الرأس",
      nameEn: "Head circumference",
      unit: "cm",
      type: "number",
      required: false,
      protected: true,
    },
    {
      key: "bmi",
      nameAr: "مؤشر كتلة الجسم",
      nameEn: "Body mass index",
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
  await page.goto("/staff/admin/vitals");
  await expect(page.locator(".vitals-settings-form")).toBeVisible();
}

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
    for (const name of ar
      ? ["الوزن", "الطول / القامة", "محيط الرأس", "مؤشر كتلة الجسم"]
      : ["Weight", "Length / height", "Head circumference", "Body mass index"])
      await expect(
        fixed.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: ar ? "الشكوى" : "Complaint", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(form.locator('[name="nameAr"]')).toHaveValue(
      "الشكوى الرئيسية",
    );
    await expect(form.locator('[name="nameEn"]')).toHaveValue(
      "Chief complaint",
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
      .getByRole("tab", { name: ar ? "القياسات" : "Measurements", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "إضافة قياس" : "Add measurement",
        exact: true,
      })
      .click();
    const details = page.locator(".vitals-settings-details");
    await details.locator('[name="nameAr"]').fill("درجة إضافية");
    await details.locator('[name="nameEn"]').fill("Additional score");
    await details.locator('[name="unit"]').fill("points");
    await page.getByRole("button", { name: save, exact: true }).click();
    await expect(
      page.getByRole("button", { name: edit, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.reload();
    await page
      .getByRole("tab", { name: ar ? "القياسات" : "Measurements", exact: true })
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
