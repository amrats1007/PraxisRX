import { expect, test } from "@playwright/test";
import { readdirSync } from "node:fs";
import {
  registrationDesignFixture,
  serveRegistrationBuild,
} from "./helpers/registration-design-fixture";
import { preparationFixture, row } from "./reception-preparation-fixture";

test.use({ serviceWorkers: "block" });

const definitions = [
  {
    key: "chiefComplaint",
    nameAr: "الشكوى الرئيسية",
    nameEn: "Chief Complaint",
    unit: "",
    required: true,
  },
  {
    key: "headCircumference",
    nameAr: "محيط الرأس",
    nameEn: "Head Circumference",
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
  test(`${lang} registration groups height with its configured posture and saves them together`, async ({
    page,
  }) => {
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
                key: "height",
                nameAr: "الطول",
                nameEn: "Height",
                unit: "cm",
                required: true,
                defaultPosture: "recumbent",
              },
            ],
            visitTypes: [{ id: "exam", requiredFields: ["height"] }],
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
        json: { data: { ...body, id: "height-visit", version: 1 } },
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
    await dialog
      .locator(".registration-intake-details > summary")
      .first()
      .click();
    const height = dialog.getByRole("group", {
      name: ar ? "الطول ووضع القياس" : "Height and Posture",
      exact: true,
    });
    await expect(
      height.getByLabel(ar ? "وضع قياس الطول" : "Height Posture", {
        exact: true,
      }),
    ).toHaveValue("recumbent");
    await height
      .getByLabel(ar ? "الطول" : "Height", { exact: true })
      .fill("96");
    await height
      .getByLabel(ar ? "وضع قياس الطول" : "Height Posture", { exact: true })
      .selectOption("standing");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes[0].observations).toMatchObject({
      height: { value: 96, unit: "cm", posture: "standing" },
    });
    expect(writes[0].observations).not.toHaveProperty("posture");
  });
  test(`${lang} registration reads configured fields and visit-type requirements and submits custom values`, async ({
    page,
  }) => {
    const f = await registrationDesignFixture(page, {
      lang,
      extraPermissions: ["visits.intake", "visits.intake.create"],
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
    const head = dialog.getByLabel(ar ? "محيط الرأس" : "Head Circumference", {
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
      ar ? "وضع قياس الطول" : "Height Posture",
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
        nameEn: "Oxygen Saturation",
        unit: "%",
        required: false,
      },
    ];
    f.pushEvent("settings.update");
    await expect(
      dialog.getByLabel(ar ? "تشبع الأكسجين" : "Oxygen Saturation", {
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
    await preparationFixture(page, [
      "queue.read",
      "visits.intake",
      "visits.intake.create",
      "visits.intake.delete",
    ]);
    await serveRegistrationBuild(page);
    const stylesheet = readdirSync("dist/assets").find((name) =>
      name.endsWith(".css"),
    );
    await page.addStyleTag({ url: `/assets/${stylesheet}` });
    await page.evaluate((value) => {
      (window as any).preparationLanguage(value);
      document.documentElement.lang = value;
      document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
    }, lang);
    let fields = structuredClone(definitions),
      version = 3,
      complaint = "",
      observations: Record<string, any> = {};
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
                chiefComplaint: complaint,
                observations,
                requirements: ["chiefComplaint", "headCircumference", "pulse"],
                fields,
                observationHistory: [],
              },
            },
          },
        }),
    );
    await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
      const body = route.request().postDataJSON();
      writes.push(body);
      complaint = body.chiefComplaint;
      observations = body.observations;
      version++;
      return route.fulfill({ json: { data: { ...row, version } } });
    });
    const menu = page
      .locator(".reception-queue-panel details.reception-action-menu")
      .first();
    await menu.locator(":scope > summary").click();
    await page
      .getByRole("button", {
        name: ar ? "الشكوى والقياسات" : "Complaint and Measurements",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".modal-subtitle")).toHaveText(
      ar
        ? "الشكوى الرئيسية والقياسات قبل الكشف"
        : "Chief complaint and measurements before the consultation",
    );
    await expect(
      dialog.getByRole("button", {
        name: ar ? "إلغاء" : "Cancel",
        exact: true,
      }),
    ).toHaveCount(0);
    const head = dialog.getByLabel(
      ar ? "محيط الرأس · سنتيمتر" : "Head Circumference · cm",
      { exact: true },
    );
    const pulse = dialog.getByLabel(ar ? "النبض · نبضة/دقيقة" : "Pulse · bpm", {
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
        nameEn: "Oxygen Saturation",
        unit: "%",
        required: false,
      },
    ];
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(
      dialog.getByLabel(
        ar ? "تشبع الأكسجين · بالمائة" : "Oxygen Saturation · %",
        {
          exact: true,
        },
      ),
    ).toBeVisible();
    await head.fill("49");
    await dialog
      .getByLabel(ar ? "الشكوى الرئيسية" : "Chief Complaint", { exact: true })
      .fill(ar ? "شكوى محفوظة للاختبار" : "Saved synthetic complaint");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].observations).toMatchObject({
      headCircumference: { value: 49, unit: "cm" },
    });
    expect(writes[0].observations).not.toHaveProperty("pulse");
    fields = [
      ...fields,
      {
        key: "height",
        nameAr: "الطول",
        nameEn: "Height",
        unit: "cm",
        required: false,
        linkedFields: [
          {
            key: "instrument",
            type: "text",
            nameAr: "أداة القياس",
            nameEn: "Instrument",
          },
        ],
      } as any,
    ];
    observations.height = {
      value: 100,
      unit: "cm",
      posture: "recumbent",
      linkedValues: { instrument: "Infant board" },
    };
    await menu.locator(":scope > summary").click();
    await page
      .getByRole("button", {
        name: ar ? "الشكوى والقياسات" : "Complaint and Measurements",
        exact: true,
      })
      .click();
    const footer = dialog.locator(".reception-preparation-footer");
    await expect(head).toHaveValue("49");
    await expect(dialog.locator(".measurement-clear")).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        footer.getByRole("button", {
          name: ar ? "تعديل" : "Edit",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        footer.getByRole("button", {
          name: ar ? "إلغاء" : "Cancel",
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      await dialog.screenshot({
        path: test.info().outputPath(`complaint-dialog-${lang}-${width}.png`),
      });
    }
    await footer
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await head.fill("51");
    await footer
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(head).toHaveValue("49");
    await expect(head).toBeDisabled();
    await expect(
      footer.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeVisible();
    await dialog.locator(".modal-close").click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
  });
}
