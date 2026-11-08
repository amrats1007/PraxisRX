import { expect, test } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  for (const kind of ["unit", "linked"] as const) {
    test(`${lang} rejected measurement ${kind} keeps the draft and reveals the affected field for correction`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await registrationDesignFixture(page, {
        lang,
        extraPermissions: ["visits.intake", "visits.intake.create"],
      });
      await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
        route.fulfill({
          json: {
            data: {
              fields: [
                {
                  key: "score",
                  nameAr: "الدرجة",
                  nameEn: "Score",
                  unit: "points",
                  linkedFields:
                    kind === "linked"
                      ? [
                          {
                            key: "method",
                            nameAr: "طريقة القياس",
                            nameEn: "Method",
                            type: "select",
                            options: [
                              {
                                value: "manual",
                                nameAr: "يدوي",
                                nameEn: "Manual",
                              },
                              {
                                value: "automatic",
                                nameAr: "آلي",
                                nameEn: "Automatic",
                              },
                            ],
                          },
                        ]
                      : [],
                },
              ],
              visitTypes: [],
            },
          },
        }),
      );
      const message =
        kind === "linked"
          ? ar
            ? "القياس «الدرجة / طريقة القياس»: حدد اختيارًا من الخيارات المتاحة."
            : 'Measurement "Score / Method": Choose an available option.'
          : ar
            ? "القياس «الدرجة»: الوحدة المطلوبة هي mg؛ الوحدة المرسلة هي points."
            : 'Measurement "Score": Expected unit mg; received points.';
      const writes: any[] = [];
      await page.route("**/api/v1/staff/visits", (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const body = route.request().postDataJSON();
        writes.push(body);
        return writes.length === 1
          ? route.fulfill({
              status: 400,
              json: {
                error: {
                  code: "invalid_observations",
                  message,
                  details: {
                    fieldKey: "score",
                    ...(kind === "linked"
                      ? { reason: "select", linkedFieldKey: "method" }
                      : {
                          reason: "unit",
                          expectedUnit: "mg",
                          actualUnit: "points",
                        }),
                  },
                },
              },
            })
          : route.fulfill({
              json: { data: { ...body, id: "corrected-visit", version: 1 } },
            });
      });
      await page
        .locator(".reception-patient-search")
        .getByRole("combobox")
        .fill("Nour");
      await page
        .locator(".reception-patient-search")
        .getByRole("option")
        .filter({ hasText: f.patient.name })
        .click();
      const dialog = page.getByRole("dialog");
      const details = dialog.locator(".registration-intake-details").first();
      await details.locator(":scope > summary").click();
      const score = dialog.getByRole("spinbutton", {
        name: ar ? "الدرجة" : "Score",
        exact: true,
      });
      await score.fill("22");
      const affected =
        kind === "linked"
          ? dialog.getByLabel(ar ? "طريقة القياس" : "Method", { exact: true })
          : score;
      if (kind === "linked") await affected.selectOption("manual");
      await details.locator(":scope > summary").click();
      await dialog
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toContainText(message);
      await expect(affected).toBeVisible();
      await expect(affected).toBeFocused();
      await expect(score).toHaveValue("22");
      if (kind === "unit") {
        expect(writes).toHaveLength(1);
        return;
      }
      await affected.selectOption("automatic");
      await dialog
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(2);
      expect(writes[1].observations.score).toMatchObject({
        value: 22,
        unit: "points",
        linkedValues: { method: "automatic" },
      });
    });
  }
}
