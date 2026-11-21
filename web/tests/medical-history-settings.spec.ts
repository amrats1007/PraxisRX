import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
async function fixture(page: Page, lang: string, app = "medical-history") {
  await serveRegistrationBuild(page);
  const permissions = ["settings.manage", "settings.create", "settings.delete"];
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const writes: any[] = [];
  const settings: any = {
    clinicalMasterData: {
      examinationFields: [
        {
          id: "exam",
          nameAr: "الفحص",
          nameEn: "Examination",
          type: "text",
          enabled: true,
        },
      ],
      diagnoses: [
        {
          id: "d1",
          nameAr: "تشخيص اختبار",
          nameEn: "Test diagnosis",
          enabled: true,
        },
      ],
      medicalHistoryFields: [
        {
          id: "general",
          nameAr: "الحالة العامة",
          nameEn: "General condition",
          type: "text",
          enabled: true,
          required: false,
        },
        {
          id: "allergy",
          nameAr: "الحساسية",
          nameEn: "Allergies",
          type: "allergies",
          enabled: true,
          required: false,
        },
        {
          id: "condition",
          nameAr: "الأمراض المزمنة",
          nameEn: "Chronic Conditions",
          type: "chronic_conditions",
          enabled: true,
          required: false,
        },
      ],
    },
    _versions: { clinicalMasterData: 2 },
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: any = [];
    if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "admin",
          name: "Test admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (
      path.endsWith("/staff/settings/clinicalMasterData") &&
      route.request().method() === "PUT"
    ) {
      const body = route.request().postDataJSON();
      writes.push(body);
      settings.clinicalMasterData = body.value;
      settings._versions.clinicalMasterData++;
      data = {
        value: body.value,
        version: settings._versions.clinicalMasterData,
      };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/" + app);
  return { writes, settings };
}
for (const lang of ["ar", "en"]) {
  test(`${lang} medical history settings configure fixed radio choices and preserve other catalogs`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, lang),
      card = page.locator(".medical-history-settings"),
      editor = card.locator(".examination-definition");
    await expect(card.locator(":scope > .card-title")).toHaveCount(0);
    const rows = card.locator(".admin-table tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(
      card.getByRole("heading", {
        name: ar ? "اختر بندًا من القائمة" : "Select a Field",
      }),
    ).toBeVisible();
    await rows.first().locator(".row-select").click();
    await expect(
      editor
        .getByLabel(ar ? "نوع الإدخال" : "Input Type")
        .locator('option[value="allergies"]'),
    ).toHaveCount(0);
    await expect(
      editor.getByLabel(ar ? "اسم البند بالعربية" : "Arabic Field Label"),
    ).toBeDisabled();
    await card
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await card
      .getByRole("button", {
        name: ar ? "إضافة بند" : "Add Field",
        exact: true,
      })
      .click();
    await editor
      .getByLabel(ar ? "اسم البند بالعربية" : "Arabic Field Label")
      .fill("تاريخ الولادة");
    await editor
      .getByLabel(ar ? "اسم البند بالإنجليزية" : "English Field Label")
      .fill("Birth History");
    await editor
      .getByLabel(ar ? "نوع الإدخال" : "Input Type")
      .selectOption("radio");
    await editor
      .getByRole("checkbox", { name: ar ? "مطلوب" : "Required", exact: true })
      .check();
    for (let i = 1; i <= 2; i++) {
      await editor
        .getByRole("button", {
          name: ar ? "إضافة اختيار" : "Add Choice",
          exact: true,
        })
        .click();
      await editor
        .getByLabel((ar ? "الاختيار بالعربية " : "Arabic Choice ") + i)
        .fill("اختيار " + i);
      await editor
        .getByLabel((ar ? "الاختيار بالإنجليزية " : "English Choice ") + i)
        .fill("Choice " + i);
    }
    const originalCard = card.locator(".admin-table tbody tr").filter({
      hasText: ar ? "الحالة العامة" : "General condition",
    });
    await originalCard.getByRole("button", { name: /لأسفل|Move Down/ }).click();
    await expect(
      editor.getByLabel(ar ? "اسم البند بالعربية" : "Arabic Field Label"),
    ).toHaveValue("تاريخ الولادة");
    await originalCard.getByRole("button", { name: /لأعلى|Move Up/ }).click();
    await card
      .locator(".admin-table tbody tr")
      .filter({ hasText: ar ? "تاريخ الولادة" : "Birth History" })
      .getByRole("button", { name: /لأعلى|Move Up/ })
      .click();
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(f.writes[0].version).toBe(2);
    expect(f.writes[0].value.examinationFields).toEqual([
      {
        id: "exam",
        nameAr: "الفحص",
        nameEn: "Examination",
        type: "text",
        enabled: true,
      },
    ]);
    expect(f.writes[0].value.diagnoses).toEqual(
      f.settings.clinicalMasterData.diagnoses,
    );
    expect(
      f.writes[0].value.medicalHistoryFields.filter((field: any) =>
        ["allergies", "chronic_conditions"].includes(field.type),
      ),
    ).toEqual([
      expect.objectContaining({ id: "allergy", required: false }),
      expect.objectContaining({ id: "condition", required: false }),
    ]);
    expect(f.writes[0].value.medicalHistoryFields[0]).toMatchObject({
      nameAr: "تاريخ الولادة",
      nameEn: "Birth History",
      type: "radio",
      required: true,
      enabled: true,
      options: [
        { nameAr: "اختيار 1", nameEn: "Choice 1" },
        { nameAr: "اختيار 2", nameEn: "Choice 2" },
      ],
    });
    await page.reload();
    await rows.first().locator(".row-select").click();
    await expect(
      editor.getByLabel(ar ? "نوع الإدخال" : "Input Type"),
    ).toHaveValue("radio");
    await expect(
      editor.getByLabel(ar ? "نوع الإدخال" : "Input Type"),
    ).toBeDisabled();
  });
}
for (const width of [390, 768, 1440])
  test(`medical history settings fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fixture(page, "ar");
    await expect(page.locator(".medical-history-settings")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".medical-history-settings").screenshot({
      path: test.info().outputPath(`examination-settings-${width}.png`),
    });
  });
