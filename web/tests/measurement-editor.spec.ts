import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const initialFields = [
  {
    key: "chiefComplaint",
    nameAr: "الشكوى الرئيسية",
    nameEn: "Chief complaint",
    required: true,
  },
  {
    key: "weight",
    nameAr: "الوزن",
    nameEn: "Weight",
    unit: "kg",
    required: true,
  },
  {
    key: "height",
    nameAr: "الطول",
    nameEn: "Height",
    unit: "cm",
    required: true,
  },
  {
    key: "method",
    nameAr: "طريقة القياس",
    nameEn: "Measurement method",
    type: "select",
    required: false,
    options: [
      { value: "manual", nameAr: "يدوي", nameEn: "Manual" },
      { value: "automatic", nameAr: "آلي", nameEn: "Automatic" },
    ],
  },
];

async function fixture(
  page: Page,
  permissions: string[],
  lang = "en",
  protectedCatalog = false,
) {
  await serveRegistrationBuild(page);
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  const writes: Record<string, any>[] = [];
  const settings: Record<string, any> = {
    clinic: {
      nameAr: "عيادة اختبار القياسات",
      nameEn: "Measurement fixture clinic",
    },
    schedule: { visitTypes: [] },
    vitals: { fields: structuredClone(initialFields) },
    _versions: { clinic: 1, vitals: 7, schedule: 1 },
  };
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: settings.clinic, policies: [], visitTypes: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "measurement-editor-user",
          name: "Synthetic measurement editor",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (
      route.request().method() === "PUT" &&
      path.endsWith("/staff/settings/vitals")
    ) {
      const body = route.request().postDataJSON();
      writes.push(structuredClone(body));
      const value = structuredClone(body.value);
      for (const [index, field] of value.fields.entries()) {
        if (!field.key) field.key = "measurement_generated_" + index;
        for (const [linkedIndex, linked] of (
          field.linkedFields || []
        ).entries())
          if (!linked.key) linked.key = "linked_generated_" + linkedIndex;
      }
      settings.vitals = value;
      settings._versions.vitals += 1;
      data = { value, version: settings._versions.vitals };
    }
    await route.fulfill({ json: { data } });
  });
  if (protectedCatalog) {
    for (const field of settings.vitals.fields)
      if (["weight", "height"].includes(field.key)) field.protected = true;
    settings.vitals.fields.push(
      {
        key: "headCircumference",
        nameAr: "محيط الرأس",
        nameEn: "Head circumference",
        unit: "cm",
        type: "number",
        protected: true,
      },
      {
        key: "bmi",
        nameAr: "مؤشر كتلة الجسم",
        nameEn: "Body mass index",
        unit: "kg/m²",
        type: "number",
        protected: true,
      },
    );
  }
  await page.goto("/staff/admin/vitals?section=complaint");
  await expect(page.locator(".vitals-settings")).toBeVisible();
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", {
      name:
        lang === "ar"
          ? "القياسات والعلامات الحيوية"
          : "Measurements & vital signs",
      exact: true,
    })
    .click();
  return { writes, settings };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} unit dropdowns share localized fixed units, save codes, and preserve legacy units`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes, settings } = await fixture(
      page,
      ["settings.manage", "settings.create", "settings.delete"],
      lang,
      true,
    );
    const editor = page.locator(".vitals-settings");
    const fixed = structuredClone(
      settings.vitals.fields.filter((field: any) => field.protected),
    );
    for (const [key, label] of [
      ["height", ar ? "سنتيمتر (cm)" : "Centimeter (cm)"],
      ["weight", ar ? "كيلوجرام (kg)" : "Kilogram (kg)"],
      [
        "bmi",
        ar ? "كيلوجرام/متر مربع (kg/m²)" : "Kilogram per square meter (kg/m²)",
      ],
      ["headCircumference", ar ? "سنتيمتر (cm)" : "Centimeter (cm)"],
    ]) {
      const field = fixed.find((entry: any) => entry.key === key);
      await page
        .locator(".vitals-system-card")
        .filter({
          has: page.getByRole("heading", {
            name: field[ar ? "nameAr" : "nameEn"],
            exact: true,
          }),
        })
        .getByRole("button")
        .click();
      await expect(
        page.getByRole("dialog").locator('[data-detail="unit"] dd'),
      ).toHaveText(label);
      await expect(
        page.getByRole("dialog").locator("input,select,textarea"),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    await editor
      .getByRole("button", {
        name: ar ? "إضافة قياس" : "Add measurement",
        exact: true,
      })
      .click();
    await editor.locator('[name="nameAr"]').fill("قياس الوحدة");
    await editor.locator('[name="nameEn"]').fill("Unit measurement");
    const unit = editor.locator('select[name="unit"]');
    await expect(unit.locator('option[value="kg"]')).toHaveText(
      ar ? "كيلوجرام (kg)" : "Kilogram (kg)",
    );
    await expect(unit.locator('option[value="kg/m²"]')).toHaveCount(1);
    await unit.selectOption("mmHg");
    await editor
      .getByRole("button", {
        name: ar ? "إضافة حقل مرتبط" : "Add linked field",
        exact: true,
      })
      .click();
    await editor.locator('[name="linked-0-nameAr"]').fill("تفصيل رقمي");
    await editor.locator('[name="linked-0-nameEn"]').fill("Numeric detail");
    await editor.locator('[name="linked-0-type"]').selectOption("number");
    await editor.locator('[name="linked-0-unit"]').selectOption("mL");
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].value.fields.at(-1)).toMatchObject({
      unit: "mmHg",
      linkedFields: [{ unit: "mL" }],
    });
    expect(
      writes[0].value.fields.filter((field: any) => field.protected),
    ).toEqual(fixed);
    settings.vitals.fields.at(-1).unit = "Retained custom unit";
    await page.reload();
    await editor
      .locator("aside .vitals-settings-option")
      .filter({ hasText: "Unit measurement" })
      .click();
    await expect(unit).toHaveValue("Retained custom unit");
    await expect(
      unit.locator('option[value="Retained custom unit"]'),
    ).toHaveText("Retained custom unit");
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await editor.locator('[name="nameEn"]').fill("Retained unit measurement");
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].value.fields.at(-1).unit).toBe("Retained custom unit");
    await editor
      .locator("aside .vitals-settings-option")
      .filter({ hasText: "Retained unit measurement" })
      .click();
    await expect(unit).toHaveValue("Retained custom unit");
    await editor.locator(".vitals-settings-details").screenshot({
      path: test.info().outputPath(`measurement-unit-options-${lang}.png`),
    });
  });
  test(`${lang} room entry measurement policy saves, reloads, cancels, and retains measurement definitions`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    const { writes } = await fixture(
      page,
      ["settings.manage", "settings.create", "settings.delete"],
      lang,
    );
    const editor = page.locator(".vitals-settings");
    const policy = editor.getByRole("checkbox", {
      name: ar
        ? "السماح بدخول غرفة الكشف قبل استكمال القياسات المطلوبة"
        : "Allow room entry before completing required measurements",
      exact: true,
    });
    const edit = () =>
      editor
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
    const save = () =>
      editor
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
    await expect(policy).toBeDisabled();
    await expect(policy).not.toBeChecked();
    await expect(
      editor.locator('[name="allowRoomEntryWithoutComplaint"]'),
    ).toHaveCount(0);
    await edit();
    await policy.check();
    await editor
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(policy).not.toBeChecked();
    expect(writes).toEqual([]);
    await edit();
    await policy.check();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const section = editor.locator(".vitals-room-entry-policy");
      await expect(section).toBeVisible();
      expect(
        await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await section.screenshot({
        path: testInfo.outputPath(`room-entry-policy-${lang}-${width}.png`),
      });
    }
    await save();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      version: 7,
      value: { allowRoomEntryWithoutMeasurements: true, fields: initialFields },
    });
    await page.reload();
    await expect(policy).toBeChecked();
    await expect(policy).toBeDisabled();
    await edit();
    await policy.uncheck();
    await save();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toMatchObject({
      version: 8,
      value: {
        allowRoomEntryWithoutMeasurements: false,
        fields: initialFields,
      },
    });
    await page.reload();
    await expect(policy).not.toBeChecked();
  });

  test(`${lang} complaint room entry policy is independent, saved, cancelled and restored`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await fixture(
      page,
      ["settings.manage", "settings.create", "settings.delete"],
      lang,
    );
    const editor = page.locator(".vitals-settings");
    const complaint = editor.getByRole("checkbox", {
      name: ar
        ? "السماح بدخول غرفة الكشف بدون إدخال الشكوى"
        : "Allow room entry without entering a complaint",
      exact: true,
    });
    const measurements = editor.locator(
      '[name="allowRoomEntryWithoutMeasurements"]',
    );
    const tabs = page.locator(".administration-app-navigation");
    const complaintTab = tabs.getByRole("button", {
      name: ar ? "الشكوى" : "Complaint",
      exact: true,
    });
    const measurementsTab = tabs.getByRole("button", {
      name: ar ? "القياسات والعلامات الحيوية" : "Measurements & vital signs",
      exact: true,
    });
    const edit = () =>
      editor
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
    const save = () =>
      editor
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
    await complaintTab.click();
    await expect(complaint).toBeDisabled();
    await expect(complaint).not.toBeChecked();
    await expect(measurements).toHaveCount(0);
    await expect(complaintTab).toBeVisible();
    await edit();
    await complaint.check();
    await editor
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(complaint).not.toBeChecked();
    expect(writes).toEqual([]);
    await edit();
    await complaint.check();
    await save();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      version: 7,
      value: { allowRoomEntryWithoutComplaint: true, fields: initialFields },
    });
    expect(writes[0].value.allowRoomEntryWithoutMeasurements).not.toBe(true);
    await page.reload();
    await expect(complaint).toBeChecked();
    await expect(complaint).toBeDisabled();
    await expect(measurements).toHaveCount(0);
    await edit();
    await measurementsTab.click();
    await expect(measurements).toBeVisible();
    await expect(measurements).not.toBeChecked();
    await measurements.check();
    await complaintTab.click();
    await expect(complaint).toBeChecked();
    await complaint.uncheck();
    await save();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toMatchObject({
      version: 8,
      value: {
        allowRoomEntryWithoutComplaint: false,
        allowRoomEntryWithoutMeasurements: true,
        fields: initialFields,
      },
    });
    await page.reload();
    await expect(complaint).not.toBeChecked();
    await expect(measurements).toHaveCount(0);
    await measurementsTab.click();
    await expect(measurements).toBeChecked();
  });

  test(`${lang} measurements have immutable keys, typed linked fields, height posture, and separate complaint management`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await fixture(
      page,
      ["settings.manage", "settings.create", "settings.delete"],
      lang,
    );
    const editor = page.locator(".vitals-settings");
    await expect(editor.locator("aside h2")).toHaveCount(0);
    await expect(editor.locator("aside li")).toHaveCount(3);
    await expect(editor.locator("aside li button")).toHaveCount(3);
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(editor.locator('[name="key"]')).toHaveAttribute(
      "readonly",
      "",
    );
    await editor
      .locator("aside .vitals-settings-option")
      .filter({ hasText: ar ? "الطول" : "Height" })
      .click();
    await expect(editor.locator('[name="type"]')).toBeDisabled();
    await expect(
      editor.getByRole("heading", {
        name: ar ? "وضع قياس الطول" : "Height posture",
        exact: true,
      }),
    ).toBeVisible();
    await editor.locator('[name="defaultPosture"]').selectOption("recumbent");
    await expect(
      editor.getByRole("button", { name: ar ? "حذف" : "Delete", exact: true }),
    ).toBeEnabled();
    await editor
      .getByRole("button", {
        name: ar ? "إضافة حقل مرتبط" : "Add linked field",
        exact: true,
      })
      .click();
    await editor.locator('[name="linked-0-nameAr"]').fill("ملاحظة القياس");
    await editor.locator('[name="linked-0-nameEn"]').fill("Measurement note");
    await page.screenshot({
      path: resolve(
        "../.local/measurement-editor-review-20261018/" + lang + "-desktop.png",
      ),
      fullPage: true,
    });
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "الشكوى" : "Complaint",
        exact: true,
      })
      .click();
    await expect(editor.locator("aside")).toHaveCount(0);
    await expect(editor.locator('[name="key"]')).toHaveCount(0);
    await expect(
      editor.getByRole("button", {
        name: ar ? "إضافة حقل مرتبط" : "Add linked field",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(editor.locator('[name="type"]')).toHaveValue("textarea");
    await expect(
      editor.locator(".vitals-settings-details > header"),
    ).toHaveCount(0);
    await page.screenshot({
      path: resolve(
        "../.local/measurement-editor-review-20261018/" +
          lang +
          "-complaint.png",
      ),
      fullPage: true,
    });
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & vital signs",
        exact: true,
      })
      .click();
    await editor
      .getByRole("button", {
        name: ar ? "إضافة قياس" : "Add measurement",
        exact: true,
      })
      .click();
    await editor.locator('[name="nameAr"]').fill("متابعة مخصصة");
    await editor.locator('[name="nameEn"]').fill("Custom follow-up");
    await editor.locator('[name="type"]').selectOption("text");
    await expect(editor.locator('[name="key"]')).toHaveValue("");
    await expect(editor.locator('[name="key"]')).toHaveAttribute(
      "readonly",
      "",
    );
    await expect(editor.locator('[name="key"]')).toHaveAttribute(
      "placeholder",
      ar ? "ينشأ تلقائيًا عند الحفظ" : "Generated automatically when saved",
    );
    await editor
      .getByRole("button", {
        name: ar ? "إضافة حقل مرتبط" : "Add linked field",
        exact: true,
      })
      .click();
    await editor.locator('[name="linked-0-nameAr"]').fill("الطريقة");
    await editor.locator('[name="linked-0-nameEn"]').fill("Method");
    await editor.locator('[name="linked-0-type"]').selectOption("select");
    await editor
      .getByRole("button", {
        name: ar ? "إضافة خيار" : "Add option",
        exact: true,
      })
      .click();
    await editor.locator('[name="linked-0-optionAr-0"]').fill("يدوي");
    await editor.locator('[name="linked-0-optionEn-0"]').fill("Manual");
    await editor
      .getByRole("button", {
        name: ar ? "إضافة حقل مرتبط" : "Add linked field",
        exact: true,
      })
      .click();
    await editor.locator('[name="linked-1-nameAr"]').fill("التاريخ");
    await editor.locator('[name="linked-1-nameEn"]').fill("Date");
    await editor.locator('[name="linked-1-type"]').selectOption("date");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.screenshot({
      path: resolve(
        "../.local/measurement-editor-review-20261018/" + lang + "-mobile.png",
      ),
      fullPage: true,
    });
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    const fields = writes[0].value.fields;
    expect(fields.find((field: any) => field.key === "chiefComplaint")).toEqual(
      initialFields[0],
    );
    expect(fields.find((field: any) => field.key === "height")).toMatchObject({
      key: "height",
      defaultPosture: "recumbent",
      linkedFields: [{ key: "", type: "text", nameEn: "Measurement note" }],
    });
    expect(fields.at(-1)).toMatchObject({
      key: "",
      type: "text",
      linkedFields: [
        { key: "", type: "select" },
        { key: "", type: "date" },
      ],
    });
    await page.reload();
    await expect(editor).toBeVisible();
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & vital signs",
        exact: true,
      })
      .click();
    await editor
      .locator("aside .vitals-settings-option")
      .filter({ hasText: "Custom follow-up" })
      .click();
    await expect(editor.locator('[name="key"]')).toHaveValue(
      "measurement_generated_4",
    );
  });
}

test("create-only authority can add a measurement and linked/select fields while retained definitions remain locked", async ({
  page,
}) => {
  const { writes } = await fixture(page, ["settings.create"]);
  const editor = page.locator(".vitals-settings");
  await expect(
    editor.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Delete", exact: true }),
  ).toHaveCount(0);
  await editor
    .locator("aside .vitals-settings-option")
    .filter({ hasText: "Measurement method" })
    .click();
  await expect(editor.locator('[name="optionEn-0"]')).toBeDisabled();
  await editor.getByRole("button", { name: "Add option", exact: true }).click();
  await editor.locator('[name="optionAr-2"]').fill("أخرى");
  await editor.locator('[name="optionEn-2"]').fill("Other");
  await editor
    .getByRole("button", { name: "Add linked field", exact: true })
    .click();
  await editor.locator('[name="linked-0-nameAr"]').fill("الملاحظة");
  await editor.locator('[name="linked-0-nameEn"]').fill("Note");
  await editor
    .getByRole("button", { name: "Add measurement", exact: true })
    .click();
  await editor.locator('[name="nameAr"]').fill("قياس جديد");
  await editor.locator('[name="nameEn"]').fill("New measurement");
  await editor.locator('[name="unit"]').selectOption("s");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].value.fields.at(-1)).toMatchObject({
    key: "",
    nameEn: "New measurement",
  });
  expect(
    writes[0].value.fields.find((field: any) => field.key === "method"),
  ).toMatchObject({
    options: [
      { value: "manual", nameEn: "Manual" },
      { value: "automatic", nameEn: "Automatic" },
      { nameEn: "Other" },
    ],
    linkedFields: [{ key: "", nameEn: "Note" }],
  });
});

test("delete-only authority can remove existing measurements and options without unlocking editing", async ({
  page,
}) => {
  const { writes } = await fixture(page, ["settings.delete"]);
  const editor = page.locator(".vitals-settings");
  await expect(
    editor.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Add measurement", exact: true }),
  ).toHaveCount(0);
  await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
  await editor
    .locator("aside .vitals-settings-option")
    .filter({ hasText: "Measurement method" })
    .click();
  await editor
    .getByRole("button", { name: "Delete option", exact: true })
    .nth(1)
    .click();
  await editor
    .locator("aside .vitals-settings-option")
    .filter({ hasText: "Weight" })
    .click();
  await editor.getByRole("button", { name: "Delete", exact: true }).click();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].value.fields.map((field: any) => field.key)).toEqual([
    "chiefComplaint",
    "height",
    "method",
  ]);
  expect(
    writes[0].value.fields.find((field: any) => field.key === "method").options,
  ).toEqual([initialFields[3].options![0]]);
});

test("edit-only authority changes retained definitions without exposing add or delete actions", async ({
  page,
}) => {
  const { writes } = await fixture(page, ["settings.manage"]);
  const editor = page.locator(".vitals-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    editor.getByRole("button", { name: "Add measurement", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Add linked field", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Delete", exact: true }),
  ).toHaveCount(0);
  await editor.locator('[name="nameEn"]').fill("Weight updated");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(
    writes[0].value.fields.find((field: any) => field.key === "weight"),
  ).toMatchObject({ nameEn: "Weight updated" });
});

for (const lang of ["ar", "en"]) {
  test(`${lang} protected system definitions are read-only and custom fields remain editable`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await fixture(
      page,
      ["settings.manage", "settings.create", "settings.delete"],
      lang,
      true,
    );
    const catalog = page.locator(".vitals-system-catalog");
    await expect(catalog).toBeVisible();
    await expect(catalog.locator("li")).toHaveCount(4);
    await expect(
      catalog.locator("input, select, textarea, [type=submit]"),
    ).toHaveCount(0);
    await expect(
      catalog.getByRole("button", {
        name: ar ? "عرض التفاصيل" : "View details",
        exact: true,
      }),
    ).toHaveCount(4);
    await expect(catalog).not.toContainText(
      ar ? "يُحسب تلقائيًا" : "Calculated automatically",
    );
    const editor = page.locator(".vitals-settings");
    await expect(editor.locator("aside li")).toHaveCount(1);
    await expect(editor.locator('[name="key"]')).toHaveValue("method");
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await editor.locator('[name="nameEn"]').fill("Custom capture method");
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    const saved = writes[0].value.fields;
    expect(saved.filter((field: any) => field.protected)).toHaveLength(4);
    expect(saved.find((field: any) => field.key === "bmi")).not.toHaveProperty(
      "derived",
    );
    expect(saved.find((field: any) => field.key === "method").nameEn).toBe(
      "Custom capture method",
    );
    await page.screenshot({
      path: resolve(
        "../.local/remove-growth-20261019/" + lang + "-protected-catalog.png",
      ),
      fullPage: true,
    });
  });
}
