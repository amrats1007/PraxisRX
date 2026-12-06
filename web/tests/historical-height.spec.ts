import { expect, test } from "@playwright/test";
import { preparationFixture, row } from "./reception-preparation-fixture";
import { registrationMeasurements } from "../src/measurements/intake-measurements";

test.use({ serviceWorkers: "block" });
const height = { key: "height", unit: "cm", type: "number" };
const oldHeight = { value: 85, unit: "cm", measuredAt: "2025-01-01T10:00:00Z" };

test("historical height with unknown posture stays exact when another value changes", () => {
  const previous = {
    height: oldHeight,
    weight: { value: 15, unit: "kg", measuredAt: oldHeight.measuredAt },
  };
  const next = registrationMeasurements(
    [height, { key: "weight", unit: "kg" }],
    { height: "85", posture: "", weight: "16" },
    { previous, automaticMetadata: true },
  );
  expect(next.height).toBe(oldHeight);
  expect(next.height).not.toHaveProperty("posture");
  expect(next.height.measuredAt).toBe(oldHeight.measuredAt);
  expect(next.weight.value).toBe(16);
});

test("historical height changes require actual posture and allow an intentional correction", () => {
  expect(() =>
    registrationMeasurements(
      [height],
      { height: "86", posture: "" },
      { previous: { height: oldHeight } },
    ),
  ).toThrow(/posture/i);
  const next = registrationMeasurements(
    [height],
    { height: "86", posture: "recumbent" },
    { previous: { height: oldHeight } },
  );
  expect(next.height).toMatchObject({
    value: 86,
    unit: "cm",
    posture: "recumbent",
  });
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} historical height can remain unknown when saving an unrelated measurement`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await preparationFixture(page, [
      "queue.read",
      "visits.intake",
      "visits.intake.create",
    ]);
    await page.evaluate(
      (value) => (window as any).preparationLanguage(value),
      lang,
    );
    const writes: any[] = [];
    const fields = [
      {
        key: "chiefComplaint",
        nameAr: "الشكوى الرئيسية",
        nameEn: "Chief Complaint",
        required: true,
      },
      {
        ...height,
        nameAr: "الطول / القامة",
        nameEn: "Length / Height",
        required: false,
      },
      {
        key: "weight",
        nameAr: "الوزن",
        nameEn: "Weight",
        unit: "kg",
        required: false,
      },
    ];
    await page.route(
      "**/api/v1/staff/reception/visits/visit-a/preparation",
      (route) =>
        route.fulfill({
          json: {
            data: {
              visit: row,
              intake: {
                version: row.version,
                chiefComplaint: "Test",
                fields,
                requirements: [],
                observations: {
                  height: oldHeight,
                  weight: {
                    value: 15,
                    unit: "kg",
                    measuredAt: oldHeight.measuredAt,
                  },
                },
                observationHistory: [],
              },
            },
          },
        }),
    );
    await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({
        json: { data: { ...row, version: row.version + 1 } },
      });
    });
    await page
      .locator(".reception-queue-panel details.reception-action-menu")
      .first()
      .locator(":scope > summary")
      .click();
    await page
      .getByRole("button", {
        name: ar ? "الشكوى والقياسات" : "Complaint and Measurements",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator('[name="posture"]')).toHaveValue("");
    await dialog
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await dialog.locator('[name="weight"]').fill("16");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].observations.height).toEqual(oldHeight);
    expect(writes[0].observations.weight.value).toBe(16);
  });
}
