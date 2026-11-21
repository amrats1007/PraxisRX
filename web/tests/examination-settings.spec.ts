import { test, expect } from "@playwright/test";
import { examinationSettingsFixture } from "./helpers/examination-settings-fixture";

test.use({ serviceWorkers: "block" });
for (const lang of ["ar", "en"]) {
  test(`${lang} examination settings configure fixed radio choices and preserve other catalogs`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await examinationSettingsFixture(page, lang),
      card = page.locator(".examination-settings"),
      editor = card.locator(".examination-definition");
    const rows = card.getByRole("table").getByRole("row");
    await expect(
      card.getByRole("heading", {
        name: ar ? "اختر بندًا من القائمة" : "Select a Field",
      }),
    ).toBeVisible({ timeout: 5000 });
    await rows.nth(1).getByRole("button").first().click();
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
      .fill("فحص الصدر");
    await editor
      .getByLabel(ar ? "اسم البند بالإنجليزية" : "English Field Label")
      .fill("Chest examination");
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
    await card
      .locator(".admin-table tbody tr")
      .filter({ hasText: ar ? "فحص الصدر" : "Chest examination" })
      .getByRole("button", { name: /لأعلى|Move Up/ })
      .click();
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(f.writes[0].version).toBe(2);
    expect(f.writes[0].value.diagnoses).toEqual(
      f.settings.clinicalMasterData.diagnoses,
    );
    expect(f.writes[0].value.examinationFields[0]).toMatchObject({
      nameAr: "فحص الصدر",
      nameEn: "Chest examination",
      type: "radio",
      required: true,
      enabled: true,
      options: [
        { nameAr: "اختيار 1", nameEn: "Choice 1" },
        { nameAr: "اختيار 2", nameEn: "Choice 2" },
      ],
    });
    await page.reload();
    await rows.nth(1).getByRole("button").first().click();
    await expect(
      editor.getByLabel(ar ? "نوع الإدخال" : "Input Type"),
    ).toHaveValue("radio");
    await expect(
      editor.getByLabel(ar ? "نوع الإدخال" : "Input Type"),
    ).toBeDisabled();
  });
}
for (const width of [390, 768, 1440])
  test(`examination settings fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await examinationSettingsFixture(page, "ar");
    await expect(page.locator(".examination-settings")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".examination-settings").screenshot({
      path: test.info().outputPath(`examination-settings-${width}.png`),
    });
  });
