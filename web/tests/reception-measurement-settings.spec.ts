import { expect, test } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";
import { preparationFixture, row } from "./reception-preparation-fixture";

test.use({ serviceWorkers: "block" });

const definitions = [
  {
    key: "chiefComplaint",
    nameAr: "الشكوى الرئيسية",
    nameEn: "Chief complaint",
    unit: "",
    required: true,
  },
  {
    key: "headCircumference",
    nameAr: "محيط الرأس",
    nameEn: "Head circumference",
    unit: "cm",
    required: true,
  },
  {
    key: "pulse",
    nameAr: "النبض",
    nameEn: "Pulse",
    unit: "bpm",
    required: false,
  },
  {
    key: "customScore",
    nameAr: "الدرجة المخصصة",
    nameEn: "Custom score",
    unit: "points",
    required: false,
  },
];

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  test(`${lang} registration reads configured fields and visit-type requirements and submits custom values`, async ({
    page,
  }) => {
    const f = await registrationDesignFixture(page, {
      lang,
      extraPermissions: ["visits.intake"],
    });
    let fields = structuredClone(definitions);
    await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
      route.fulfill({
        json: {
          data: {
            fields,
            visitTypes: [{ id: "exam", requiredFields: ["pulse"] }],
          },
        },
      }),
    );
    const writes: any[] = [];
    await page.route("**/api/v1/staff/visits", (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      writes.push(body);
      return route.fulfill({
        json: { data: { ...body, id: "configured-visit", version: 1 } },
      });
    });
    const search = page
      .locator(".reception-patient-search")
      .getByRole("combobox");
    await search.fill("Nour");
    await page
      .locator(".reception-patient-search")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .locator(".registration-intake-details > summary")
      .first()
      .click();
    const head = dialog.getByLabel(ar ? "محيط الرأس" : "Head circumference", {
      exact: true,
    });
    const pulse = dialog.getByLabel(ar ? "النبض" : "Pulse", { exact: true });
    const score = dialog.getByLabel(ar ? "الدرجة المخصصة" : "Custom score", {
      exact: true,
    });
    await expect(head).toBeVisible();
    await expect(pulse).toBeVisible();
    await expect(score).toBeVisible();
    for (const label of [
      ar ? "الطول" : "Height",
      ar ? "درجة الحرارة" : "Temperature",
      ar ? "وضع قياس الطول" : "Height posture",
    ])
      await expect(dialog.getByLabel(label, { exact: true })).toHaveCount(0);
    const required = ar ? "مطلوب للدخول" : "Required for entry";
    await expect(head.locator("..")).toContainText(required);
    await expect(pulse.locator("..")).toContainText(required);
    await expect(score.locator("..")).toContainText(
      ar ? "اختياري" : "Optional",
    );
    // A settings event updates a clean registration form without reopening it.
    fields = [
      ...fields,
      {
        key: "oxygenSaturation",
        nameAr: "تشبع الأكسجين",
        nameEn: "Oxygen saturation",
        unit: "%",
        required: false,
      },
    ];
    f.pushEvent("settings.update");
    await expect(
      dialog.getByLabel(ar ? "تشبع الأكسجين" : "Oxygen saturation", {
        exact: true,
      }),
    ).toBeVisible();
    await head.fill("50");
    await pulse.fill("90");
    await score.fill("0");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].observations).toMatchObject({
      headCircumference: { value: 50, unit: "cm" },
      pulse: { value: 90, unit: "bpm" },
      customScore: { value: 0, unit: "points" },
    });
    expect(Object.keys(writes[0].observations).sort()).toEqual([
      "customScore",
      "headCircumference",
      "pulse",
    ]);
  });

  test(`${lang} complaint dialog follows configured fields and saved requirements while allowing partial intake`, async ({
    page,
  }) => {
    await preparationFixture(page, ["queue.read", "visits.intake"]);
    await page.evaluate(
      (value) => (window as any).preparationLanguage(value),
      lang,
    );
    let fields = structuredClone(definitions),
      version = 3;
    const writes: any[] = [];
    await page.route(
      "**/api/v1/staff/reception/visits/visit-a/preparation",
      (route) =>
        route.fulfill({
          json: {
            data: {
              visit: { ...row, version },
              intake: {
                version,
                chiefComplaint: "",
                observations: {},
                requirements: ["chiefComplaint", "headCircumference", "pulse"],
                fields,
                observationHistory: [],
              },
            },
          },
        }),
    );
    await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
      writes.push(route.request().postDataJSON());
      version++;
      return route.fulfill({ json: { data: { ...row, version } } });
    });
    const menu = page
      .locator(".reception-queue-panel details.reception-action-menu")
      .first();
    await menu.locator(":scope > summary").click();
    await page
      .getByRole("button", {
        name: ar ? "الشكوى والقياسات" : "Complaint and measurements",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const head = dialog.getByLabel(
      (ar ? "محيط الرأس" : "Head circumference") + " · cm",
      { exact: true },
    );
    const pulse = dialog.getByLabel((ar ? "النبض" : "Pulse") + " · bpm", {
      exact: true,
    });
    await expect(head).toBeVisible();
    await expect(pulse).toBeVisible();
    await expect(head.locator("..")).toContainText(
      ar ? "مطلوب للدخول" : "Required for entry",
    );
    await expect(pulse.locator("..")).toContainText(
      ar ? "مطلوب للدخول" : "Required for entry",
    );
    await expect(
      dialog.locator('[name="height"], [name="temperature"], [name="posture"]'),
    ).toHaveCount(0);
    // The open, untouched dialog follows configuration updates as well.
    fields = [
      ...fields,
      {
        key: "oxygenSaturation",
        nameAr: "تشبع الأكسجين",
        nameEn: "Oxygen saturation",
        unit: "%",
        required: false,
      },
    ];
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(
      dialog.getByLabel((ar ? "تشبع الأكسجين" : "Oxygen saturation") + " · %", {
        exact: true,
      }),
    ).toBeVisible();
    await head.fill("49");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].observations).toMatchObject({
      headCircumference: { value: 49, unit: "cm" },
    });
    expect(writes[0].observations).not.toHaveProperty("pulse");
  });
}
