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

  test(`${lang} checkbox preview keeps the complete title, toggle and help side by side`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const field = {
      id: "checkbox-preview",
      nameAr: "نتيجة فحص البطن",
      nameEn: "Abdominal examination result",
      unit: "cm",
      helpAr: "أكد تسجيل نتيجة الفحص",
      helpEn: "Confirm the examination result was recorded",
      type: "checkbox",
      enabled: true,
      required: true,
    };
    const name = ar ? field.nameAr : field.nameEn;
    await examinationSettingsFixture(page, lang, "/staff/admin/examination", {
      examinationFields: [field],
    });
    const settings = page.locator(".examination-settings");
    await settings.getByRole("button", { name, exact: true }).click();
    const preview = settings.locator(".examination-field-preview");
    await expect(preview.getByRole("checkbox", { name })).toBeDisabled();
    await expect(preview.locator(".examination-boolean-label")).toHaveText(
      `${name} · ${ar ? "سنتيمتر" : "cm"} *`,
    );
    await expect(
      preview.getByText(ar ? field.helpAr : field.helpEn),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const row = preview.locator(".examination-boolean");
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      const { aligned, ordered, fits } = await row.evaluate((element) => {
        const [title, toggle, help] = Array.from(element.children, (child) =>
          child.getBoundingClientRect(),
        );
        const center = (rect: DOMRect) => rect.top + rect.height / 2;
        const rtl = getComputedStyle(element).direction === "rtl";
        return {
          aligned: [title, help].every(
            (rect) => Math.abs(center(rect) - center(toggle)) < 1,
          ),
          ordered: rtl
            ? title.left >= toggle.right && toggle.left >= help.right
            : title.right <= toggle.left && toggle.right <= help.left,
          fits: [element, ...element.children].every(
            (child) => child.scrollWidth <= child.clientWidth + 1,
          ),
        };
      });
      expect({ aligned, ordered, fits }, `${width}px preview`).toEqual({
        aligned: true,
        ordered: true,
        fits: true,
      });
    }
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
