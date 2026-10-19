import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import {
  vaccinationEntries,
  vaccinationPreview,
} from "../src/clinical-overview-model";

test.use({ serviceWorkers: "block" });

test("medical history reviews changed settings without losing incompatible entered answers", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    medicalHistoryFields: [
      {
        id: "birthHistory",
        nameAr: "تاريخ الولادة",
        nameEn: "Birth history",
        type: "textarea",
        enabled: true,
      },
      {
        id: "details",
        nameAr: "تفاصيل",
        nameEn: "Details",
        type: "text",
        enabled: true,
      },
      {
        id: "counter",
        nameAr: "عدد سابق",
        nameEn: "Previous count",
        type: "number",
        enabled: true,
      },
      {
        id: "emptyChoices",
        nameAr: "اختيارات",
        nameEn: "Old choices",
        type: "multiselect",
        enabled: true,
        options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
      },
    ],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  const form = page.locator(".medical-history-form");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await form
    .getByLabel("Birth history", { exact: true })
    .fill("Unsaved birth details");
  await form
    .getByLabel("Details", { exact: true })
    .fill("Unsaved previous detail");
  await form.getByLabel("Previous count", { exact: true }).fill("0");
  await form
    .getByRole("group", { name: "Old choices", exact: true })
    .getByRole("checkbox")
    .check();
  await form
    .getByRole("group", { name: "Old choices", exact: true })
    .getByRole("checkbox")
    .uncheck();
  await page.route("**/api/v1/staff/clinical-master-data", (route) =>
    route.fulfill({
      json: {
        data: {
          version: 1,
          value: {
            medicalHistoryFields: [
              {
                id: "details",
                nameAr: "تفاصيل",
                nameEn: "Details",
                type: "radio",
                enabled: true,
                required: true,
                options: [{ id: "a", nameAr: "أ", nameEn: "A" }],
              },
            ],
          },
        },
      },
    }),
  );
  let rejected = false;
  await page.route("**/api/v1/staff/clinical-profiles", async (route) => {
    if (route.request().method() === "POST" && !rejected) {
      rejected = true;
      await route.fulfill({
        status: 409,
        json: { error: { code: "conflict", message: "Settings changed" } },
      });
    } else await route.fallback();
  });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await form
    .getByRole("button", { name: "Review current fields", exact: true })
    .click();
  const retained = form.locator(".medical-history-archive");
  await expect(retained).toContainText("Unsaved birth details");
  await expect(retained).toContainText("Unsaved previous detail");
  await form.getByRole("radio", { name: "A", exact: true }).check();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
  const retainedPayload = f.writes.find(
    (w) => w.path === "/staff/clinical-profiles",
  )?.body.profile.retainedHistoryEntries;
  expect(retainedPayload).toContainEqual(
    expect.objectContaining({
      field: expect.objectContaining({ id: "counter" }),
      value: 0,
    }),
  );
  expect(
    retainedPayload.some((entry: any) => entry.field.id === "emptyChoices"),
  ).toBe(false);
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  await expect(form.locator(".medical-history-archive")).toContainText(
    "Unsaved birth details",
  );
  await expect(form.locator(".medical-history-archive")).toContainText(
    "Unsaved previous detail",
  );
});

test("medical history row removal blocks signing and room finish until saved", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    draftAssessment: "recorded",
    noSignedProfile: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  const card = page.locator(".medical-history-card");
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("button", { name: "Remove: Latex", exact: true })
    .click();
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Finish consultation: آدم أحمد", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Finish consultation", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Sign record", exact: true }),
  ).toBeEnabled();
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} configured medical history controls sections and typed answers through save and reload`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const options = [
      { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
      { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
    ];
    const fields = [
      {
        id: "allergy",
        type: "allergies",
        nameAr: "حساسية الطفل",
        nameEn: "Child allergies",
        enabled: true,
        required: true,
      },
      {
        id: "conditions",
        type: "chronic_conditions",
        nameAr: "الأمراض المزمنة",
        nameEn: "Chronic conditions",
        enabled: false,
      },
      {
        id: "birthHistory",
        type: "textarea",
        nameAr: "تاريخ الولادة",
        nameEn: "Birth history",
        enabled: true,
      },
      {
        id: "score",
        type: "number",
        nameAr: "عدد مرات سابقة",
        nameEn: "Previous count",
        enabled: true,
        required: true,
      },
      {
        id: "flag",
        type: "checkbox",
        nameAr: "تأكيد اختياري",
        nameEn: "Optional confirmation",
        enabled: true,
      },
      {
        id: "multiple",
        type: "multiselect",
        nameAr: "تفاصيل متعددة",
        nameEn: "Multiple details",
        enabled: true,
        options,
      },
      {
        id: "choice",
        type: "radio",
        nameAr: "التاريخ المسجل",
        nameEn: "Recorded history",
        enabled: true,
        required: true,
        options,
      },
      {
        id: "off",
        type: "text",
        nameAr: "بند معطل",
        nameEn: "Disabled field",
        enabled: false,
      },
    ];
    const f = await fixture(page, { lang, medicalHistoryFields: fields });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    const form = page.locator(".medical-history-form");
    await expect(
      form.getByRole("heading", {
        name: ar ? "حساسية الطفل" : "Child allergies",
      }),
    ).toBeVisible();
    await expect(
      form.getByRole("heading", {
        name: ar ? "الأمراض المزمنة" : "Chronic conditions",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      form.getByLabel(ar ? "بند معطل" : "Disabled field", { exact: true }),
    ).toHaveCount(0);
    await form
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await form.locator('[name="birthHistory"]').fill("Recorded birth details");
    await form
      .getByLabel(ar ? "عدد مرات سابقة" : "Previous count", { exact: true })
      .fill("0");
    const flag = form.getByRole("checkbox", {
      name: ar ? "تأكيد اختياري" : "Optional confirmation",
      exact: true,
    });
    await flag.check();
    await flag.uncheck();
    await form
      .getByRole("group", {
        name: ar ? "تفاصيل متعددة" : "Multiple details",
        exact: true,
      })
      .getByRole("checkbox", {
        name: ar ? "اختيار أ" : "Choice A",
        exact: true,
      })
      .check();
    await form
      .getByRole("group", {
        name: ar ? "التاريخ المسجل" : "Recorded history",
        exact: false,
      })
      .getByRole("radio", { name: ar ? "اختيار ب" : "Choice B", exact: true })
      .check();
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      form.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(
      f.writes.find((w) => w.path === "/staff/clinical-profiles")?.body.profile,
    ).toMatchObject({
      allergies: [{ name: "Penicillin", reaction: "Rash" }],
      historyAnswers: {
        birthHistory: "Recorded birth details",
        score: 0,
        flag: false,
        multiple: ["a"],
        choice: "b",
      },
    });
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    await expect(
      form.getByLabel(ar ? "عدد مرات سابقة" : "Previous count", {
        exact: true,
      }),
    ).toHaveValue("0");
    await expect(
      form.getByLabel(ar ? "عدد مرات سابقة" : "Previous count", {
        exact: true,
      }),
    ).toBeDisabled();
    await expect(form.locator('[name="birthHistory"]')).toHaveValue(
      "Recorded birth details",
    );
    await expect(
      page.locator(".medical-history-card").getByRole("button", {
        name: ar ? "توقيع السجل" : "Sign record",
        exact: true,
      }),
    ).toBeEnabled();
    expect(f.runtimeErrors).toEqual([]);
  });

test("medical history resumed draft hides signing for a writer without signature permission", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    draftAssessment: "recorded",
    noSignedProfile: true,
    permissions: ["patients.read", "clinical.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  await expect(page.locator(".medical-history-card")).toContainText(
    "Draft saved.",
  );
  await expect(
    page
      .locator(".medical-history-card")
      .getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
});

test("finish checks the card patient's draft even when another patient is selected", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await page
    .getByRole("button", { name: "Treatment plan", exact: true })
    .click();
  await page
    .locator(".clinical-treatment-plan textarea")
    .fill("Unsaved second patient's plan");
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", {
      name: "Finish consultation: " + f.patients[1].name,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("unsaved work");
  await expect(
    dialog.getByRole("button", { name: "Finish consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Finish consultation: " + f.patients[0].name,
      exact: true,
    })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Finish consultation", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes).toHaveLength(0);
});

test("finish requires reviewing a changed visit and keeps the occupant after a failed command", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const finish = page.getByRole("button", {
    name: "Finish consultation: " + f.patients[0].name,
    exact: true,
  });
  await finish.click();
  const dialog = page.getByRole("dialog");
  f.visits[0].version = 2;
  await f.arrival();
  await expect(dialog.getByRole("alert")).toContainText("This visit changed");
  await expect(
    dialog.getByRole("button", { name: "Finish consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.route("**/api/v1/staff/visits/v1/finalize", (route) =>
    route.fulfill({
      status: 409,
      json: {
        error: {
          code: "clinical_incomplete",
          message: "Complete the saved examination before signing",
        },
      },
    }),
  );
  await finish.click();
  await dialog
    .getByRole("button", { name: "Finish consultation", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Complete the saved examination",
  );
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v1"]'),
  ).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} treatment plan replaces old doctor tabs and finish consultation acts on the chosen room card`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(
      tabs.getByRole("button", {
        name: ar ? "السجلات الطبية" : "Medical records",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      tabs.getByRole("button", {
        name: ar ? "التوثيق السريري" : "Clinical documentation",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      tabs.getByRole("button", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    await tabs
      .getByRole("button", {
        name: ar ? "خطة العلاج" : "Treatment plan",
        exact: true,
      })
      .click();
    const plan = page.locator(".clinical-treatment-plan");
    await plan.getByRole("textbox").fill("Physician entered treatment plan");
    await plan
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      plan.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await expect(page.locator(".clinical-plan-summary")).toContainText(
      "Physician entered treatment plan",
    );
    expect(
      f.writes.find((w) => w.body.kind === "treatment_plan")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: { instructions: "Physician entered treatment plan" },
    });
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await tabs
      .getByRole("button", {
        name: ar ? "خطة العلاج" : "Treatment plan",
        exact: true,
      })
      .click();
    await expect(plan.getByRole("textbox")).toHaveValue(
      "Physician entered treatment plan",
    );
    await expect(plan.getByRole("textbox")).toBeDisabled();
    const finish = page.getByRole("button", {
      name:
        (ar ? "إنهاء الكشف: " : "Finish consultation: ") + f.patients[1].name,
      exact: true,
    });
    await finish.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(f.patients[1].name);
    await dialog
      .getByRole("button", {
        name: ar ? "إنهاء الكشف" : "Finish consultation",
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes.find((w) => w.path.endsWith("/finalize"))).toMatchObject({
      path: "/staff/visits/v2/finalize",
      body: { version: 1, exitRoom: true },
    });
    await expect(
      page.locator('.clinical-room-list [data-visit-id="v1"]'),
    ).toBeVisible();
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} configured examination renders typed fields and preserves typed visit answers`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const definitions = [
      ["text", "نص قصير", "Short text"],
      ["textarea", "نص طويل", "Long text"],
      ["number", "درجة الفحص", "Examination score"],
      ["select", "القائمة", "Selection"],
      ["radio", "تقييم الفحص", "Assessment"],
      ["multiselect", "اختيارات الفحص", "Examination choices"],
      ["checkbox", "تم فحص البند", "Item reviewed"],
      ["date", "تاريخ الفحص", "Examination date"],
      ["time", "وقت الفحص", "Examination time"],
      ["datetime-local", "تاريخ ووقت", "Date and time"],
      ["email", "البريد", "Email"],
      ["tel", "الهاتف", "Telephone"],
      ["url", "الرابط", "URL"],
    ].map(([type, nameAr, nameEn]) => ({
      id: type,
      type,
      nameAr,
      nameEn,
      enabled: true,
      required: type === "textarea",
      options: [
        { id: "a", nameAr: "اختيار أ", nameEn: "Choice A" },
        { id: "b", nameAr: "اختيار ب", nameEn: "Choice B" },
      ],
    }));
    const f = await fixture(page, {
      lang,
      examinationFields: [
        ...definitions,
        {
          id: "hidden",
          nameAr: "بند معطل",
          nameEn: "Disabled field",
          type: "text",
          enabled: false,
        },
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical examination",
        exact: true,
      })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    await expect(
      panel.getByRole("button", {
        name: ar ? "إضافة بند" : "Add item",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      panel.getByLabel(ar ? "بند معطل" : "Disabled field"),
    ).toHaveCount(0);
    const values: Record<string, string> = {
      text: "Manual short finding",
      textarea: "Manual detailed finding",
      number: "0",
      date: "2026-10-18",
      time: "09:30",
      "datetime-local": "2026-10-18T09:30",
      email: "test@example.test",
      tel: "01000000001",
      url: "https://example.test/examination",
    };
    for (const field of definitions)
      if (values[field.type] !== undefined)
        await panel
          .getByLabel(ar ? field.nameAr : field.nameEn, { exact: true })
          .fill(values[field.type]);
    await panel
      .getByLabel(ar ? "القائمة" : "Selection", { exact: true })
      .selectOption("a");
    await panel
      .getByRole("group", {
        name: ar ? "تقييم الفحص" : "Assessment",
        exact: true,
      })
      .getByRole("radio", { name: ar ? "اختيار ب" : "Choice B", exact: true })
      .check();
    expect(
      await panel
        .getByRole("group", {
          name: ar ? "تقييم الفحص" : "Assessment",
          exact: true,
        })
        .getByRole("radio")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width),
    ).toBeLessThanOrEqual(24);
    const multiple = panel.getByRole("group", {
      name: ar ? "اختيارات الفحص" : "Examination choices",
      exact: true,
    });
    await multiple
      .getByRole("checkbox", {
        name: ar ? "اختيار أ" : "Choice A",
        exact: true,
      })
      .check();
    await multiple
      .getByRole("checkbox", {
        name: ar ? "اختيار ب" : "Choice B",
        exact: true,
      })
      .check();
    await panel
      .getByRole("checkbox", {
        name: ar ? "تم فحص البند" : "Item reviewed",
        exact: true,
      })
      .check();
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long text", { exact: true }),
    ).toHaveValue("");
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long text", { exact: true }),
    ).toHaveValue(values.textarea);
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(
      f.writes.find((w) => w.body.kind === "medical_examination")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        answers: {
          ...values,
          number: 0,
          select: "a",
          radio: "b",
          multiselect: ["a", "b"],
          checkbox: true,
        },
      },
    });
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long text", { exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test
        .info()
        .outputPath(`configured-examination-${ar ? 390 : 1440}.png`),
    });
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await panel
      .getByLabel(ar ? "نص طويل" : "Long text", { exact: true })
      .fill("Corrected physician finding");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical examination",
        exact: true,
      })
      .click();
    await expect(
      panel.getByLabel(ar ? "نص طويل" : "Long text", { exact: true }),
    ).toHaveValue("Corrected physician finding");
    expect(f.runtimeErrors).toEqual([]);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} separate examination and diagnosis preserve visit drafts and saved catalog choices`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(tabs.locator("button").nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical history",
    );
    await expect(tabs.locator("button").nth(2)).toHaveText(
      ar ? "الفحص الطبى" : "Medical examination",
    );
    await expect(tabs.locator("button").nth(3)).toHaveText(
      ar ? "التشخيص" : "Diagnosis",
    );
    const panel = page.locator("#clinical-tab-panel");
    await tabs
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical examination",
        exact: true,
      })
      .click();
    await panel
      .getByLabel(ar ? "نتيجة الفحص" : "Examination finding", { exact: true })
      .fill("Doctor-entered examination");
    await tabs
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await panel
      .getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true })
      .selectOption("provisional");
    await panel
      .getByLabel(ar ? "التشخيص المسجل" : "Configured diagnosis", {
        exact: true,
      })
      .selectOption("d1");
    await panel
      .getByLabel(ar ? "الوصف التفصيلي" : "Detailed description", {
        exact: true,
      })
      .fill("Doctor-entered diagnostic details");
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(
      panel.getByLabel(ar ? "الوصف التفصيلي" : "Detailed description", {
        exact: true,
      }),
    ).toHaveValue("");
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      panel.getByLabel(ar ? "الوصف التفصيلي" : "Detailed description", {
        exact: true,
      }),
    ).toHaveValue("Doctor-entered diagnostic details");
    await page
      .getByRole("button", {
        name:
          (ar ? "إنهاء الكشف: " : "Finish consultation: ") + f.patients[0].name,
        exact: true,
      })
      .click();
    const finishDialog = page.getByRole("dialog");
    await expect(
      finishDialog.getByRole("button", {
        name: ar ? "إنهاء الكشف" : "Finish consultation",
        exact: true,
      }),
    ).toBeDisabled();
    await finishDialog
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    expect(f.writes.some((w) => w.path.endsWith("/finalize"))).toBe(false);
    await tabs
      .getByRole("button", {
        name: ar ? "الفحص الطبى" : "Medical examination",
        exact: true,
      })
      .click();
    await expect(
      panel.getByLabel(ar ? "نتيجة الفحص" : "Examination finding", {
        exact: true,
      }),
    ).toHaveValue("Doctor-entered examination");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نتيجة الفحص" : "Examination finding", {
        exact: true,
      }),
    ).toBeDisabled();
    expect(
      f.writes.find((w) => w.body.kind === "medical_examination")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        answers: { examination: "Doctor-entered examination" },
      },
    });
    await tabs
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
    ).toBeDisabled();
    await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
      "Doctor-entered diagnostic details",
    );
    expect(
      f.writes.find((w) => w.body.kind === "diagnosis")?.body,
    ).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      body: {
        diagnosisType: "provisional",
        diagnosisId: "d1",
        description: "Doctor-entered diagnostic details",
      },
    });
    await f.updateDiagnosisCatalog();
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "التشخيص المسجل" : "Configured diagnosis", {
        exact: true,
      }),
    ).toHaveValue("d1");
    await expect(
      panel.getByRole("option", { name: /Second diagnosis|تشخيص ثان/ }),
    ).toHaveCount(1);
    await panel
      .getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true })
      .selectOption("final");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    // Disabled inputs also occur while saving; Edit proves the saved form settled.
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
    ).toBeDisabled();
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await expect(
      panel.getByLabel(ar ? "نوع التشخيص" : "Diagnosis type", { exact: true }),
    ).toHaveValue("final");
    await expect(
      panel.getByRole("heading", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(f.runtimeErrors).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} finish lives on room cards and summary cards retain separate labelled icons`, async ({
    page,
  }) => {
    await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(
      page.locator(
        ".clinical-intake-summary-row .clinical-complaint-label svg",
      ),
    ).toHaveCount(2);
    await expect(page.locator(".clinical-intake-summary-card")).toHaveCount(2);
    const tabs = page.locator(".clinical-workflow-tabs button");
    await expect(tabs).toHaveText(
      lang === "ar"
        ? [
            "الشكوى والقياسات",
            "التاريخ المرضى",
            "الفحص الطبى",
            "التشخيص",
            "خطة العلاج",
            "النمو",
            "الروشتة",
            "الفحوصات المطلوبة",
            "تطعيم",
            "متابعة",
          ]
        : [
            "Complaint and measurements",
            "Medical history",
            "Medical examination",
            "Diagnosis",
            "Treatment plan",
            "Growth",
            "Prescription",
            "Requested tests",
            "Vaccination",
            "Follow-up",
          ],
    );
    for (let i = 0; i < (await tabs.count()); i++) {
      const label = (await tabs.nth(i).innerText()).trim();
      await tabs.nth(i).click();
      if (
        [
          "الفحص الطبى",
          "التشخيص",
          "خطة العلاج",
          "متابعة",
          "Medical examination",
          "Diagnosis",
          "Treatment plan",
          "Follow-up",
        ].includes(label)
      )
        await expect(
          page
            .locator("#clinical-tab-panel")
            .getByRole("heading", { name: label, exact: true }),
        ).toHaveCount(0);
      await expect(
        page.locator("#clinical-tab-panel").getByRole("heading", {
          name:
            lang === "ar"
              ? "توثيق تطعيم سابق أو توصية"
              : "Historical vaccination or recommendation",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        page
          .locator("#clinical-tab-panel")
          .getByRole("heading", { name: "مراجعة وإنهاء الزيارة", exact: true }),
      ).toHaveCount(0);
    }
    await expect(
      page.locator(".clinical-room-list .clinical-finish-action"),
    ).toHaveCount(3);
    await expect(page.locator("button button")).toHaveCount(0);
  });

test("encounter conflict retains physician findings", async ({ page }) => {
  await fixture(page, { savedEncounters: true, encounterConflict: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "الفحص الطبى", exact: true }).click();
  const panel = page.locator("#clinical-tab-panel");
  await panel.getByRole("button", { name: "تعديل", exact: true }).click();
  await panel
    .getByLabel("نتيجة الفحص", { exact: true })
    .fill("Unsaved findings after conflict");
  await panel.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "Synthetic encounter changed",
  );
  await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
    "Unsaved findings after conflict",
  );
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(panel.getByLabel("نتيجة الفحص", { exact: true })).toHaveValue(
    "Unsaved findings after conflict",
  );
});

test("read-only encounter tabs show recorded findings and diagnosis without mutation controls", async ({
  page,
}) => {
  const f = await fixture(page, {
    savedEncounters: true,
    permissions: ["patients.read", "clinical.read"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  for (const name of ["الفحص الطبى", "التشخيص"]) {
    await page.getByRole("button", { name, exact: true }).click();
    const panel = page.locator("#clinical-tab-panel");
    await expect(panel.locator("form")).toHaveCount(0);
    await expect(panel).toContainText(
      name === "التشخيص"
        ? "Saved diagnosis details"
        : "Saved examination finding",
    );
  }
  expect(f.writes).toEqual([]);
});

for (const width of [390, 768, 1440])
  test(`structured encounter tabs fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, { savedEncounters: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    for (const name of ["الفحص الطبى", "التشخيص"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(
        page
          .locator(".encounter-form")
          .getByRole("button", { name: "تعديل", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.locator(".clinical-tabbed-surface").screenshot({
        path: test
          .info()
          .outputPath(
            `${name === "التشخيص" ? "diagnosis" : "examination"}-${width}.png`,
          ),
      });
    }
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} medical history is one locked form after intake without a review tab`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, signedConditions: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs");
    await expect(tabs.locator("button").nth(0)).toHaveText(
      ar ? "الشكوى والقياسات" : "Complaint and measurements",
    );
    await expect(tabs.locator("button").nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical history",
    );
    await expect(tabs.locator("button").nth(4)).toHaveText(
      ar ? "خطة العلاج" : "Treatment plan",
    );
    await tabs
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    const panel = page.locator("#clinical-tab-panel");
    const form = panel.locator(".medical-history-form");
    await expect(form).toHaveCount(1);
    await expect(form.locator("textarea")).toHaveCount(4);
    await expect(form.locator('[name="allergyAssessment"]')).toHaveCount(0);
    await expect(form.locator('[name="conditionAssessment"]')).toHaveCount(0);
    await expect(form.locator('[name="birthHistory"]')).toBeDisabled();
    await expect(
      form.getByLabel(ar ? "الاسم" : "Name", { exact: true }).first(),
    ).toHaveValue("Penicillin");
    await expect(
      panel.getByRole("heading", {
        name: ar ? "مراجعة وإنهاء الزيارة" : "Review & finalize visit",
        exact: true,
      }),
    ).toHaveCount(0);
    await form
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    for (const key of [
      "birthHistory",
      "medicalHistory",
      "surgicalHistory",
      "familyHistory",
    ])
      await form.locator(`[name="${key}"]`).fill(`Reviewed ${key}`);
    await expect(form.locator('[name="reason"]')).toHaveCount(0);
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(form.locator('[name="birthHistory"]')).toBeDisabled();
    expect(
      f.writes.find((w) => w.path === "/staff/clinical-profiles")?.body,
    ).toMatchObject({
      sourceId: "profile",
      reason: ar ? "تحديث التاريخ المرضى" : "Update medical history",
      profile: {
        allergyAssessment: "recorded",
        allergies: [
          { name: "Penicillin", reaction: "Rash", severity: "unknown" },
        ],
        conditionAssessment: "recorded",
        chronicConditions: expect.arrayContaining([
          {
            name: "Asthma",
            status: "active",
            sinceDate: "2020-01-02",
            notes: "Regular follow-up",
          },
        ]),
        birthHistory: "Reviewed birthHistory",
        medicalHistory: "Reviewed medicalHistory",
        surgicalHistory: "Reviewed surgicalHistory",
        familyHistory: "Reviewed familyHistory",
      },
    });
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await tabs
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    await expect(form.locator('[name="birthHistory"]')).toBeEnabled();
    await expect(panel).not.toContainText(
      ar
        ? "لم تُسجل مراجعة موقعة للحساسية أو الأمراض المزمنة"
        : "No signed allergy or chronic-condition assessment is recorded",
    );
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} medical history row actions insert beside the chosen row and preserve other entries`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1487, height: 1100 });
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    const form = page.locator(".medical-history-form");
    const allergies = form.locator('[data-kind="allergy"]');
    const conditions = form.locator('[data-kind="condition"]');
    const rows = (section: ReturnType<Page["locator"]>) =>
      section.locator(".medical-history-entry-row");
    const addAllergy = ar ? "إضافة حساسية جديدة" : "Add new allergy";
    const addCondition = ar
      ? "إضافة مرض مزمن جديد"
      : "Add new chronic condition";
    const name = ar ? "الاسم" : "Name";
    const reaction = ar ? "التفاعل" : "Reaction";
    const fillAllergy = async (i: number, value: string) => {
      await rows(allergies)
        .nth(i)
        .getByLabel(name, { exact: true })
        .fill(value);
      await rows(allergies)
        .nth(i)
        .getByLabel(reaction, { exact: true })
        .fill(`Reaction ${value}`);
    };
    await expect(
      allergies.getByRole("button", { name: addAllergy, exact: true }),
    ).toBeVisible();
    await fillAllergy(0, "Allergen A");
    await rows(allergies)
      .nth(0)
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await fillAllergy(1, "Allergen B");
    await rows(allergies)
      .nth(0)
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await fillAllergy(1, "Allergen C");
    await expect(
      allergies.getByLabel(name, { exact: true }).nth(2),
    ).toHaveValue("Allergen B");
    await rows(allergies)
      .nth(1)
      .getByRole("button", {
        name: `${ar ? "حذف" : "Remove"}: Allergen C`,
        exact: true,
      })
      .click();
    await expect(rows(allergies)).toHaveCount(2);
    const fillCondition = async (i: number, value: string) => {
      await rows(conditions)
        .nth(i)
        .getByLabel(name, { exact: true })
        .fill(value);
      await rows(conditions)
        .nth(i)
        .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
        .fill(`Notes ${value}`);
    };
    await fillCondition(0, "Condition A");
    await rows(conditions)
      .nth(0)
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await fillCondition(1, "Condition B");
    await rows(conditions)
      .nth(0)
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await fillCondition(1, "Condition C");
    await rows(conditions)
      .nth(0)
      .getByRole("button", {
        name: `${ar ? "حذف" : "Remove"}: Condition A`,
        exact: true,
      })
      .click();
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(
      allergies.getByLabel(name, { exact: true }).nth(0),
    ).toHaveValue("Allergen A");
    await expect(
      allergies.getByLabel(name, { exact: true }).nth(1),
    ).toHaveValue("Allergen B");
    await expect(
      conditions.getByLabel(name, { exact: true }).nth(0),
    ).toHaveValue("Condition C");
    await expect(
      conditions.getByLabel(name, { exact: true }).nth(1),
    ).toHaveValue("Condition B");
    await expect(form.locator("button button")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test.info().outputPath(`history-row-actions-${lang}.png`),
    });
    await rows(allergies)
      .nth(1)
      .getByRole("button", { name: addAllergy, exact: true })
      .click();
    await rows(conditions)
      .nth(1)
      .getByRole("button", { name: addCondition, exact: true })
      .click();
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      allergies.getByLabel(name, { exact: true }).first(),
    ).toBeDisabled();
    expect(
      f.writes.find((w) => w.path === "/staff/clinical-profiles")?.body.profile,
    ).toMatchObject({
      allergyAssessment: "recorded",
      allergies: [
        { name: "Allergen A", reaction: "Reaction Allergen A", severity: "" },
        { name: "Allergen B", reaction: "Reaction Allergen B", severity: "" },
      ],
      conditionAssessment: "recorded",
      chronicConditions: [
        {
          name: "Condition C",
          status: "unknown",
          sinceDate: "",
          notes: "Notes Condition C",
        },
        {
          name: "Condition B",
          status: "unknown",
          sinceDate: "",
          notes: "Notes Condition B",
        },
      ],
    });
    await expect(
      allergies.getByRole("button", { name: addAllergy, exact: true }).first(),
    ).not.toBeVisible();
    expect(f.runtimeErrors).toEqual([]);
  });

test("medical history deleting the last saved rows leaves blank entry rows and saves unknown assessments", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", signedConditions: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  const form = page.locator(".medical-history-form");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  for (const kind of ["allergy", "condition"]) {
    const section = form.locator(`[data-kind="${kind}"]`);
    while (
      await section.getByLabel("Name", { exact: true }).first().inputValue()
    )
      await section
        .getByRole("button", { name: /^Remove:/ })
        .first()
        .click();
    await expect(section.locator(".medical-history-entry-row")).toHaveCount(1);
    await expect(section.getByLabel("Name", { exact: true })).toHaveValue("");
    await expect(
      section.getByRole("button", {
        name:
          kind === "allergy" ? "Add new allergy" : "Add new chronic condition",
        exact: true,
      }),
    ).toBeVisible();
  }
  await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(form.getByLabel("Name", { exact: true }).nth(0)).toHaveValue("");
  await expect(form.getByLabel("Name", { exact: true }).nth(1)).toHaveValue("");
  await form.getByRole("button", { name: "Edit", exact: true }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByLabel("Name", { exact: true }).first()).toBeDisabled();
  expect(
    f.writes.find((w) => w.path === "/staff/clinical-profiles")?.body.profile,
  ).toMatchObject({
    allergyAssessment: "unknown",
    allergies: [],
    conditionAssessment: "unknown",
    chronicConditions: [],
  });
});

test("medical history requires a condition name when only its nondefault status was entered", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  const form = page.locator(".medical-history-form");
  const condition = form.locator('[data-kind="condition"]');
  await condition.getByLabel("Status", { exact: true }).selectOption("active");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(condition.getByLabel("Name", { exact: true })).toBeFocused();
  expect(f.writes).toEqual([]);
});

test("medical history remains readable without edit permission", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "clinical.read"],
    signedConditions: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  const panel = page.locator("#clinical-tab-panel");
  await expect(panel).toContainText("Penicillin");
  await expect(panel).toContainText("Asthma");
  await expect(panel.locator("form")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "تعديل", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const width of [390, 768, 1487]) {
  test(`medical history stays readable inside ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, {
      signedConditions: true,
      longContent: true,
      designPreview: width === 1487,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: "التاريخ المرضى", exact: true })
      .click();
    const form = page.locator(".medical-history-form");
    await expect(
      form.getByLabel("تاريخ الولادة", { exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`medical-history-${width}.png`),
      fullPage: true,
    });
    await page.locator(".clinical-tabbed-surface").screenshot({
      path: test.info().outputPath(`medical-history-component-${width}.png`),
    });
  });
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} encounter summary stays below history and follows the selected visit at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1100 });
      const instructions =
        lang === "ar"
          ? "خطة علاج تجريبية للزيارة الحالية مع متابعة الأعراض.\n"
              .repeat(5)
              .trim()
          : "Synthetic treatment plan for the current visit, including symptom follow-up.\n"
              .repeat(5)
              .trim();
      await fixture(page, {
        lang,
        savedEncounters: true,
        summaryRecords: [
          {
            id: "current-plan",
            patientId: "p1",
            visitId: "v1",
            kind: "treatment_plan",
            status: "signed",
            body: JSON.stringify({ instructions }),
          },
          {
            id: "old-diagnosis",
            patientId: "p1",
            visitId: "old-visit",
            kind: "diagnosis",
            status: "signed",
            body: JSON.stringify({
              description: "Other visit diagnosis must not appear",
            }),
          },
          {
            id: "old-plan",
            patientId: "p2",
            visitId: "old-visit",
            kind: "treatment_plan",
            status: "signed",
            body: JSON.stringify({
              instructions: "Other visit plan must not appear",
            }),
          },
        ],
      });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      const row = page.locator(".clinical-encounter-summary-row");
      const diagnosis = row.locator(".clinical-diagnosis-summary");
      const plan = row.locator(".clinical-plan-summary");
      await expect(diagnosis).toContainText(
        lang === "ar" ? "تشخيص اختبار" : "Test diagnosis",
      );
      await expect(diagnosis).toContainText("Saved diagnosis details");
      await expect(plan).toContainText(instructions);
      await expect(row).not.toContainText("Other visit");
      const history = await page
        .locator(".clinical-history-summary-row")
        .first()
        .boundingBox();
      const encounter = await row.boundingBox();
      const intake = await page
        .locator(".clinical-intake-summary-row")
        .boundingBox();
      expect(encounter!.y).toBeGreaterThanOrEqual(history!.y + history!.height);
      expect(intake!.y).toBeGreaterThanOrEqual(
        encounter!.y + encounter!.height,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`encounter-summary-${lang}-${width}.png`),
        fullPage: true,
      });
      await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
      await expect(diagnosis).toContainText(
        lang === "ar"
          ? "لا يوجد تشخيص مسجل لهذه الزيارة"
          : "No diagnosis recorded for this visit",
      );
      await expect(plan).toContainText(
        lang === "ar"
          ? "لا توجد خطة علاج مسجلة لهذه الزيارة"
          : "No treatment plan recorded for this visit",
      );
      await expect(row).not.toContainText("Saved diagnosis details");
      await expect(row).not.toContainText(instructions);
      await expect(row).not.toContainText("Other visit");
    });

test("encounter summary shows failed reads and can retry without claiming empty records", async ({
  page,
}) => {
  await fixture(page, { savedEncounters: true });
  let fail = true;
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const kind = new URL(route.request().url()).searchParams.get("kind");
    if (fail && ["diagnosis", "treatment_plan"].includes(kind || ""))
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Synthetic encounter summary unavailable",
          },
        },
      });
    await route.fallback();
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const row = page.locator(".clinical-encounter-summary-row");
  await expect(row.getByRole("alert")).toHaveCount(2);
  await expect(row).not.toContainText("لا يوجد تشخيص مسجل");
  await expect(row).not.toContainText("لا توجد خطة علاج مسجلة");
  fail = false;
  for (const card of [".clinical-diagnosis-summary", ".clinical-plan-summary"])
    await row.locator(card).getByRole("button").click();
  await expect(row).toContainText("Saved diagnosis details");
  await expect(row.getByRole("alert")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} clinical tab rail reveals the active tab without scrolling the page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await fixture(page, { lang });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(page.locator(".clinical-intake-layout")).toBeVisible();
    const button = page
      .locator(".clinical-overview-tests")
      .getByRole("button", {
        name: lang === "ar" ? "كل الفحوصات" : "All tests",
        exact: true,
      });
    await button.evaluate((element) =>
      window.scrollTo(
        0,
        scrollY + element.getBoundingClientRect().bottom - innerHeight + 24,
      ),
    );
    const before = await page.evaluate(() => scrollY);
    await button.click();
    const selected = page.locator(
      '.clinical-workflow-tabs button[aria-pressed="true"]',
    );
    await expect(selected).toHaveText(
      lang === "ar" ? "الفحوصات المطلوبة" : "Requested tests",
    );
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const after = await page.evaluate(() => {
      const nav = document
        .querySelector(".clinical-workflow-tabs")!
        .getBoundingClientRect();
      const tab = document
        .querySelector('.clinical-workflow-tabs button[aria-pressed="true"]')!
        .getBoundingClientRect();
      return {
        y: scrollY,
        nav: { left: nav.left, right: nav.right },
        tab: { left: tab.left, right: tab.right },
      };
    });
    expect(Math.abs(after.y - before)).toBeLessThanOrEqual(1);
    expect(after.tab.left).toBeGreaterThanOrEqual(after.nav.left - 1);
    expect(after.tab.right).toBeLessThanOrEqual(after.nav.right + 1);
  });

test("clinical tab loading preserves page scroll when returning to complaint and measurements", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const tabs = page.locator(".clinical-workflow-tabs");
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(page.locator(".medical-history-form")).toBeVisible();
  await tabs.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
  }));
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/staff/reception/visits/v1/preparation",
    async (route) => {
      await gate;
      await route.fallback();
    },
  );
  await tabs
    .getByRole("button", { name: "الشكوى والقياسات", exact: true })
    .click();
  const during = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
    text: document.querySelector(".clinical-tab-content")!.textContent,
  }));
  release();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible();
  const after = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
    y: scrollY,
    panel: document
      .querySelector(".clinical-tab-content")!
      .getBoundingClientRect().height,
  }));
  await testInfo.attach("tab-scroll-measurements", {
    body: JSON.stringify({ before, during, after }, null, 2),
    contentType: "application/json",
  });
  expect(before.height).toBeGreaterThan(before.viewport);
  expect(after.height).toBeGreaterThan(after.viewport);
  expect(during.height).toBeGreaterThan(during.viewport);
  expect(Math.abs(during.y - before.y)).toBeLessThanOrEqual(1);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} all clinical tab clicks keep scroll stable through loading at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 1000 });
      await fixture(page, { lang });
      await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
      await expect(page.locator(".clinical-intake-layout")).toBeVisible();
      await page.route("**/api/v1/**", async (route) => {
        if (route.request().method() === "GET")
          await new Promise((resolve) => setTimeout(resolve, 120));
        await route.fallback();
      });
      const tabs = page.locator(".clinical-workflow-tabs button");
      const panel = page.locator(".clinical-tab-content");
      const count = await tabs.count();
      expect(count).toBe(10);
      for (const index of [
        ...Array.from({ length: count - 1 }, (_, i) => i + 1),
        0,
      ]) {
        const tab = tabs.nth(index);
        await tab.scrollIntoViewIfNeeded();
        const before = await page.evaluate(() => ({
          y: scrollY,
          overflow: document.documentElement.scrollHeight > innerHeight,
        }));
        await page.evaluate(() => {
          const state = ((window as any).__clinicalScroll = {
            active: true,
            samples: [] as { y: number; overflow: boolean; busy: boolean }[],
          });
          const sample = () => {
            if (!state.active) return;
            state.samples.push({
              y: scrollY,
              overflow: document.documentElement.scrollHeight > innerHeight,
              busy:
                document
                  .querySelector(".clinical-tab-content")
                  ?.getAttribute("aria-busy") === "true",
            });
            requestAnimationFrame(sample);
          };
          sample();
        });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        await expect(panel).toHaveAttribute("aria-busy", "false");
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        const after = await page.evaluate(() => {
          const state = (window as any).__clinicalScroll;
          state.active = false;
          return {
            y: scrollY,
            overflow: document.documentElement.scrollHeight > innerHeight,
            samples: state.samples as {
              y: number;
              overflow: boolean;
              busy: boolean;
            }[],
          };
        });
        const name = await tab.textContent();
        if (before.overflow && after.overflow)
          expect(
            after.samples.every((sample) => sample.overflow),
            `${name}: scrollbar during loading`,
          ).toBe(true);
        expect(
          after.samples
            .filter((sample) => sample.busy)
            .every((sample) => Math.abs(sample.y - before.y) <= 1),
          `${name}: scroll position during loading`,
        ).toBe(true);
        expect(
          await panel.evaluate(
            (element) => (element as HTMLElement).style.minHeight,
          ),
        ).toBe("");
        await tab.press("Enter");
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        expect(
          await page.evaluate(() => scrollY),
          `${name}: repeated activation`,
        ).toBe(after.y);
      }
    });

test("clinical tab loading releases cancelled and failed reads", async ({
  page,
}) => {
  await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = false;
  await page.route("**/api/v1/staff/clinical-profiles?**", async (route) => {
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Synthetic tab read failed" },
        },
      });
    await gate;
    await route.fallback();
  });
  const tabs = page.locator(".clinical-workflow-tabs");
  const panel = page.locator(".clinical-tab-content");
  try {
    await tabs
      .getByRole("button", { name: "التاريخ المرضى", exact: true })
      .click();
    await expect(panel).toHaveAttribute("aria-busy", "true");
    await tabs
      .getByRole("button", { name: "الشكوى والقياسات", exact: true })
      .click();
    await expect(page.locator(".clinical-intake-layout")).toBeVisible();
    await expect(panel).toHaveAttribute("aria-busy", "false");
  } finally {
    release();
  }
  fail = true;
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText(
    "Synthetic tab read failed",
  );
  await expect(panel).toHaveAttribute("aria-busy", "false");
  expect(
    await panel.evaluate((element) => (element as HTMLElement).style.minHeight),
  ).toBe("");
});

test("clinical tab loading waits for resources supplied by the workspace", async ({
  page,
}) => {
  await fixture(page);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/staff/patients/p1/growth", async (route) => {
    await gate;
    await route.fallback();
  });
  await page.reload();
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-intake-layout")).toBeVisible();
  const tabs = page.locator(".clinical-workflow-tabs");
  const panel = page.locator(".clinical-tab-content");
  await tabs
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  await expect(page.locator(".medical-history-form")).toBeVisible();
  const before = await panel.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  await tabs.getByRole("button", { name: "النمو", exact: true }).click();
  const during = await panel.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  release();
  await expect(panel.locator('.state[role="status"]')).toHaveCount(0);
  expect(during).toBeGreaterThanOrEqual(before - 1);
  await expect(panel).toHaveAttribute("aria-busy", "false");
});

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    conflict?: boolean;
    empty?: boolean;
    historyError?: boolean;
    longContent?: boolean;
    attachmentOnly?: boolean;
    failLatestDetail?: boolean;
    noSignedProfile?: boolean;
    draftAssessment?: "recorded" | "none";
    draftHistoryError?: boolean;
    fullIntake?: boolean;
    typedIntake?: boolean;
    changedIntakeTypes?: boolean;
    opaqueIntake?: boolean;
    defaultHeightPosture?: string;
    intakeConflict?: boolean;
    signedConditions?: boolean;
    draftConditionAssessment?: "recorded" | "none";
    designPreview?: boolean;
    savedEncounters?: boolean;
    summaryRecords?: any[];
    encounterConflict?: boolean;
    examinationFields?: any[];
    medicalHistoryFields?: any[];
  } = {},
) {
  const lang = options.lang || "ar";
  const permissions = options.permissions || [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "clinical.delete",
    "clinical.sign",
  ];
  const examinationFields = options.examinationFields || [
    {
      id: "examination",
      nameAr: "نتيجة الفحص",
      nameEn: "Examination finding",
      type: "textarea",
      required: true,
      enabled: true,
    },
  ];
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await serveRegistrationBuild(page);
  // Only dates need fixing here. Keep native timers across reloads so WebKit
  // does not run mocked polling timers while the prior document is unloading.
  await page.clock.setFixedTime(new Date("2026-10-17T07:30:00Z"));
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const patients = ["آدم أحمد", "ليلى عمر", "سليم يوسف"].map((name, i) => ({
    id: `p${i + 1}`,
    name,
    patientNumber: String(2046 + i),
    dob: "2021-05-17",
    gender: "male",
    version: 1,
  }));
  const visits = patients.map((p, i) => ({
    id: `v${i + 1}`,
    patientId: p.id,
    patientName: p.name,
    patientNumber: p.patientNumber,
    patientDob: p.dob,
    status: "in_room",
    priority: i === 0 ? "urgent" : "normal",
    arrivedAt: `2026-10-17T07:${15 + i * 5}:00Z`,
    chiefComplaint:
      i === 0 ? "سعال وحرارة منذ يومين" : "Synthetic second complaint",
    observations: {
      weight: { value: 18, unit: "kg" },
      temperature: { value: 38.2, unit: "°C" },
      height: { value: 108, unit: "cm" },
    },
    version: 1,
  }));
  if (options.longContent) {
    patients[0].name = visits[0].patientName =
      "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار";
    Object.assign(visits[0].observations, {
      pulse: { value: 90, unit: "bpm" },
      oxygen: { value: 98, unit: "%" },
    });
  }
  const intakeFields = [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief complaint",
    },
    { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
    {
      key: "temperature",
      nameAr: "درجة الحرارة",
      nameEn: "Temperature",
      unit: "°C",
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      ...(options.defaultHeightPosture
        ? { defaultPosture: options.defaultHeightPosture }
        : {}),
    },
    ...(options.fullIntake
      ? [
          { key: "pulse", nameAr: "النبض", nameEn: "Pulse", unit: "bpm" },
          {
            key: "oxygenSaturation",
            nameAr: "تشبع الأكسجين",
            nameEn: "Oxygen saturation",
            unit: "%",
          },
          {
            key: "customScore",
            nameAr: "درجة مخصصة",
            nameEn: "Custom score",
            unit: "points",
          },
        ]
      : []),
  ];
  if (options.fullIntake) {
    Object.assign(visits[0].observations, {
      pulse: { value: 90, unit: "bpm" },
      oxygenSaturation: { value: 98, unit: "%" },
      customScore: { value: 0, unit: "points" },
      retiredMetric: { value: 7, unit: "mm" },
    });
    for (const observation of Object.values(visits[0].observations))
      Object.assign(observation, { measuredAt: "2026-10-17T07:15:00Z" });
    Object.assign(visits[0].observations.height, { posture: "standing" });
  }
  if (options.typedIntake) {
    Object.assign(
      intakeFields.find((field) => field.key === "weight")!,
      {
        linkedFields: [
          {
            key: "method",
            type: "select",
            nameAr: "طريقة الوزن",
            nameEn: "Weighing method",
            required: true,
            options: [
              {
                value: "digital",
                nameAr: "ميزان رقمي",
                nameEn: "Digital scale",
              },
            ],
          },
          {
            key: "checked",
            type: "boolean",
            nameAr: "تم التحقق",
            nameEn: "Verified",
            defaultValue: false,
          },
          {
            key: "offset",
            type: "number",
            nameAr: "التصحيح",
            nameEn: "Offset",
          },
          {
            key: "fresh",
            type: "text",
            nameAr: "تفصيل جديد",
            nameEn: "New detail",
          },
        ],
      },
    );
    (intakeFields as any[]).push(
      {
        key: "notes",
        type: "textarea",
        nameAr: "ملاحظات القياس",
        nameEn: "Measurement notes",
        linkedFields: [
          {
            key: "date",
            type: "date",
            nameAr: "التاريخ",
            nameEn: "Reading date",
          },
        ],
      },
      { key: "fasting", type: "boolean", nameAr: "صائم", nameEn: "Fasting" },
      {
        key: "blank",
        type: "text",
        nameAr: "قياس جديد",
        nameEn: "New measurement",
      },
    );
    Object.assign(visits[0].observations.weight, {
      linkedValues: {
        method: "digital",
        checked: false,
        offset: 0,
        historical: "Retained detail",
      },
    });
    Object.assign(visits[0].observations, {
      notes: {
        value: "Saved text",
        unit: "",
        measuredAt: "2026-10-17T07:15:00Z",
        linkedValues: { date: "2026-10-16" },
      },
      fasting: { value: false, unit: "", measuredAt: "2026-10-17T07:15:00Z" },
    });
  }
  if (options.changedIntakeTypes) {
    Object.assign(
      intakeFields.find((field) => field.key === "notes")!,
      { type: "date" },
    );
    const weight = intakeFields.find((field) => field.key === "weight")! as any;
    Object.assign(
      weight.linkedFields.find((linked: any) => linked.key === "checked"),
      { type: "number" },
    );
    Object.assign(
      weight.linkedFields.find((linked: any) => linked.key === "method"),
      {
        options: [
          { value: "new", nameAr: "طريقة جديدة", nameEn: "New method" },
        ],
      },
    );
  }
  if (options.opaqueIntake) {
    (intakeFields as any[]).push({
      key: "measurement_opaque_1",
      nameAr: "حالة الطفل",
      nameEn: "Child state",
      type: "select",
      options: [{ value: "rest", nameAr: "مستريح", nameEn: "Rested" }],
      linkedFields: [
        {
          key: "linked_opaque_1",
          nameAr: "طريقة التقييم",
          nameEn: "Assessment method",
          type: "select",
          options: [
            {
              value: "obs",
              nameAr: "ملاحظة مباشرة",
              nameEn: "Direct observation",
            },
          ],
        },
      ],
    });
    (visits[0] as any).observations = {
      measurement_opaque_1: {
        value: "rest",
        unit: "",
        measuredAt: "2026-10-17T07:15:00Z",
        linkedValues: {
          linked_opaque_1: "obs",
          retired_link: "Retained historical value",
        },
      },
      ...visits[0].observations,
    };
  }
  const intakeHistory: Record<string, any[]> = {};
  let liveRoom: any = null;
  const orders = [
    {
      id: "order-result",
      patientId: "p1",
      visitId: "old-visit",
      name: "CBC",
      status: "resulted",
      result: JSON.stringify({
        text: "Synthetic secretary-entered CBC result",
      }),
      version: 2,
      createdAt: "2026-10-10T08:00:00Z",
    },
    {
      id: "order-missing",
      patientId: "p1",
      visitId: "old-visit",
      name: "CRP",
      status: "ordered",
      result: null,
      version: 4,
      createdAt: "2026-10-10T08:00:00Z",
    },
  ];
  if (options.attachmentOnly) orders[0].result = null;
  const attachments: any[] = options.attachmentOnly
    ? [
        {
          id: "document",
          patientId: "p1",
          testOrderId: "order-result",
          name: "CBC-report.pdf",
        },
      ]
    : [];
  const records = [
    {
      id: "dose",
      patientId: "p1",
      kind: "vaccination_history",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "MMR",
        administeredDate: "2026-08-12",
        source: "document",
      }),
      createdAt: "2026-08-12T09:00:00Z",
    },
    {
      id: "next-dose",
      patientId: "p1",
      kind: "vaccination_recommendation",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "Influenza",
        targetDate: "2026-10-24",
        instructions: "Synthetic physician recommendation",
      }),
      createdAt: "2026-10-10T09:00:00Z",
    },
    {
      id: "old-dose",
      patientId: "p1",
      kind: "vaccination_recommendation",
      status: "signed",
      body: JSON.stringify({
        vaccineName: "Hepatitis A",
        targetDate: "2026-10-10",
        instructions: "Synthetic previous recommendation",
      }),
      createdAt: "2026-10-01T09:00:00Z",
    },
  ];
  const writes: { path: string; body: any }[] = [],
    reads: string[] = [];
  if (options.savedEncounters)
    for (const kind of ["medical_examination", "diagnosis"])
      records.unshift({
        id: "seed-" + kind,
        patientId: "p1",
        visitId: "v1",
        kind,
        status: "draft",
        version: 2,
        createdAt: "2026-10-17T07:31:00Z",
        body: JSON.stringify(
          kind === "diagnosis"
            ? {
                diagnosisType: "provisional",
                diagnosisId: "d1",
                diagnosisNameAr: "تشخيص اختبار",
                diagnosisNameEn: "Test diagnosis",
                description: "Saved diagnosis details",
              }
            : {
                findings: [
                  { item: "Chest", finding: "Saved examination finding" },
                ],
              },
        ),
      } as any);
  records.unshift(...(options.summaryRecords || []));
  if (options.draftAssessment || options.draftConditionAssessment) {
    records.unshift({
      id: "saved-allergy-draft",
      patientId: "p1",
      kind: "longitudinal_history",
      status: "draft",
      body: JSON.stringify({
        profile: {
          allergyAssessment: options.draftAssessment || "unknown",
          allergies:
            options.draftAssessment === "recorded"
              ? [{ name: "Latex", reaction: "Itching", severity: "moderate" }]
              : [],
          conditionAssessment: options.draftConditionAssessment || "unknown",
          chronicConditions:
            options.draftConditionAssessment === "recorded"
              ? [
                  {
                    name: "Diabetes",
                    status: "suspected",
                    sinceDate: "2021-03-04",
                    notes: "Draft condition notes",
                  },
                ]
              : [],
        },
      }),
      createdAt: "2026-10-17T07:25:00Z",
    });
  }
  let socket: any;
  let signedProfile: any = null;
  let diagnosisCatalog = [
    {
      id: "d1",
      nameAr: "تشخيص اختبار",
      nameEn: "Test diagnosis",
      code: "TEST",
      enabled: true,
    },
  ];
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace("/api/v1", "");
    let data: any = [];
    if (request.method() !== "GET") {
      if (path === "/staff/attachments") {
        const order = orders.find((o) => o.id === "order-missing")!;
        order.status = "resulted";
        order.version += 1;
        const document = {
          id: "uploaded",
          patientId: "p1",
          testOrderId: order.id,
          name: "CRP-report.txt",
        };
        attachments.push(document);
        await route.fulfill({ json: { data: document } });
        return;
      }
      const body = request.postDataJSON();
      writes.push({ path, body });
      const intakeVisit = visits.find(
        (visit) => path === `/staff/visits/${visit.id}/observations`,
      );
      if (intakeVisit) {
        if (options.intakeConflict)
          return route.fulfill({
            status: 409,
            json: {
              error: { code: "conflict", message: "Synthetic visit changed" },
            },
          });
        (intakeHistory[intakeVisit.id] ||= []).push({
          chiefComplaint: intakeVisit.chiefComplaint,
          observations: intakeVisit.observations,
          reason: body.reason,
          actorId: "doctor",
          createdAt: "2026-10-17T07:30:00Z",
        });
        Object.assign(intakeVisit, {
          chiefComplaint: body.chiefComplaint,
          observations: body.observations,
          version: intakeVisit.version + 1,
        });
        return route.fulfill({ json: { data: intakeVisit } });
      }
      if (options.conflict && path.endsWith("/result"))
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Synthetic order changed" },
          },
        });
      const order = orders.find(
        (o) => path === `/staff/test-orders/${o.id}/result`,
      );
      const signing = records.find(
        (record) => path === `/staff/records/${record.id}/sign`,
      );
      const finishing = visits.find(
        (v) => path === `/staff/visits/${v.id}/finalize`,
      );
      if (finishing) {
        Object.assign(finishing, {
          status: "post_consultation",
          version: finishing.version + 1,
        });
        for (const r of records)
          if (r.visitId === finishing.id && r.status === "draft")
            r.status = "signed";
        data = finishing;
      } else if (signing) {
        signing.status = "signed";
        data = signedProfile = { ...signing, version: 2 };
      } else if (path === "/staff/clinical-profiles") {
        data = {
          id: "saved-allergy-draft",
          patientId: body.patientId,
          kind: "longitudinal_history",
          status: "draft",
          body: JSON.stringify({ profile: body.profile }),
          sourceId: body.sourceId,
          version: 1,
          createdAt: "2026-10-17T07:30:00Z",
        };
        records.unshift(data);
      } else if (
        path === "/staff/records" &&
        ["medical_examination", "diagnosis", "treatment_plan"].includes(
          body.kind,
        )
      ) {
        data = {
          ...body,
          id: "encounter-" + records.length,
          status: "draft",
          version: 1,
          createdAt: "2026-10-17T07:31:00Z",
          body: JSON.stringify({
            ...body.body,
            ...(body.kind === "medical_examination"
              ? { fields: examinationFields.filter((x) => x.enabled) }
              : {}),
            ...(body.kind === "diagnosis"
              ? {
                  diagnosisNameAr: "تشخيص اختبار",
                  diagnosisNameEn: "Test diagnosis",
                  diagnosisCode: "TEST",
                }
              : {}),
          }),
        };
        records.unshift(data);
      } else if (
        records.some((r) => path === "/staff/records/" + r.id) &&
        request.method() === "PUT"
      ) {
        if (options.encounterConflict)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Synthetic encounter changed",
              },
            },
          });
        const prior = records.find((r) => path === "/staff/records/" + r.id)!;
        prior.status = "superseded";
        data = {
          ...prior,
          id: prior.id + "-revision",
          sourceId: prior.id,
          status: "draft",
          version: 1,
          body: JSON.stringify({
            ...body.body,
            ...(prior.kind === "medical_examination" &&
            JSON.parse(prior.body).fields
              ? { fields: JSON.parse(prior.body).fields }
              : {}),
          }),
        };
        records.unshift(data);
      } else if (order) {
        Object.assign(order, {
          result: JSON.stringify(body.result),
          status: "resulted",
          version: order.version + 1,
        });
        data = order;
      } else data = { ...body, id: "saved", version: 1 };
    } else {
      reads.push(path + url.search);
      const patientId = url.searchParams.get("patientId");
      if (path === "/staff/application-access")
        data = openApplicationStates(permissions);
      else if (path === "/setup") data = { required: false };
      else if (path === "/public/clinic")
        data = {
          clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
          policies: [],
        };
      else if (path === "/staff/auth/me")
        data = {
          actor: {
            id: "doctor",
            name: "Synthetic doctor",
            portal: "staff",
            workspaceRole: "doctor",
            permissions,
            mustChangePassword: false,
          },
          csrf: "fixture",
        };
      else if (path === "/staff/clinical-master-data")
        data = {
          value: {
            diagnoses: diagnosisCatalog.filter((x) => x.enabled),
            examinationFields: examinationFields.filter((x) => x.enabled),
            medicalHistoryFields: options.medicalHistoryFields,
          },
        };
      else if (path === "/staff/reception/intake-settings")
        data = { fields: intakeFields, visitTypes: [] };
      else if (path === "/staff/patients") data = patients;
      else if (path.startsWith("/staff/patients/") && !path.endsWith("/growth"))
        data = patients.find((p) => path.endsWith("/" + p.id));
      else if (path === "/staff/visits")
        data = (options.empty ? [] : visits).filter(
          (v) =>
            (!patientId || v.patientId === patientId) &&
            (!url.searchParams.get("id") ||
              v.id === url.searchParams.get("id")),
        );
      else if (/^\/staff\/reception\/visits\/[^/]+\/preparation$/.test(path)) {
        const visit = visits.find((v) => path.includes(`/visits/${v.id}/`))!;
        data = {
          visit: { ...visit, visitId: visit.id },
          intake: {
            version: visit.version,
            chiefComplaint: visit.chiefComplaint,
            observations: visit.observations,
            observationHistory: intakeHistory[visit.id] || [],
            requirements: ["chiefComplaint", "weight"],
            fields: intakeFields,
          },
        };
      } else if (path === "/staff/dashboard")
        data = {
          queue: visits,
          room: liveRoom,
          tasks: [],
          counts: { waiting: 0, appointmentsToday: 3 },
        };
      else if (path === "/staff/test-orders")
        data = orders.filter((o) => o.patientId === patientId);
      else if (path.startsWith("/staff/test-orders/")) {
        data = orders.find((o) => path.endsWith("/" + o.id));
        if (
          options.failLatestDetail &&
          data?.id === "order-missing" &&
          data.version > 4
        ) {
          await route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Synthetic order detail unavailable",
              },
            },
          });
          return;
        }
      } else if (path === "/staff/attachments") data = attachments;
      else if (path === "/staff/clinical-profiles" && options.historyError) {
        await route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Synthetic history unavailable",
            },
          },
        });
        return;
      } else if (path === "/staff/clinical-profiles")
        data =
          signedProfile?.patientId === patientId
            ? signedProfile
            : patientId === "p1" && !options.noSignedProfile
              ? {
                  id: "profile",
                  status: "signed",
                  body: JSON.stringify({
                    profile: {
                      allergyAssessment: "recorded",
                      allergies: [
                        {
                          name: "Penicillin",
                          reaction: "Rash",
                          severity: "unknown",
                        },
                      ],
                      ...(options.signedConditions
                        ? {
                            conditionAssessment: "recorded",
                            chronicConditions: [
                              {
                                name: "Asthma",
                                status: "active",
                                sinceDate: "2020-01-02",
                                notes: "Regular follow-up",
                              },
                              {
                                name: "Eczema",
                                status: "active",
                                sinceDate: "2020-02-03",
                                notes: "Skin care",
                              },
                              {
                                name: "Third condition",
                                status: "suspected",
                                notes: "Full history remains accessible",
                              },
                            ],
                          }
                        : {}),
                      ...(options.designPreview
                        ? {
                            allergyAssessment: "recorded",
                            allergies: [
                              {
                                name: "بنسلين",
                                reaction: "طفح جلدي",
                                severity: "متوسطة",
                              },
                            ],
                            conditionAssessment: "recorded",
                            chronicConditions: [
                              {
                                name: "ربو",
                                status: "active",
                                sinceDate: "2024-03-12",
                                notes: "متابعة دورية",
                              },
                            ],
                            birthHistory: "ولادة طبيعية دون مضاعفات",
                            medicalHistory: "التهابات تنفسية متكررة",
                            surgicalHistory: "لا توجد عمليات سابقة",
                            familyHistory: "تاريخ عائلي للحساسية",
                          }
                        : {}),
                    },
                  }),
                }
              : patientId === "p2"
                ? {
                    id: "negative",
                    status: "signed",
                    body: JSON.stringify({
                      profile: {
                        allergyAssessment: "none",
                        allergies: [],
                        conditionAssessment: "none",
                        chronicConditions: [],
                      },
                    }),
                  }
                : null;
      else if (
        path === "/staff/records" &&
        url.searchParams.get("kind") === "longitudinal_history" &&
        options.draftHistoryError
      ) {
        await route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Cannot load saved allergy drafts",
            },
          },
        });
        return;
      } else if (path === "/staff/records")
        data = records.filter(
          (r) =>
            r.patientId === patientId &&
            (!url.searchParams.get("visitId") ||
              (r as any).visitId === url.searchParams.get("visitId")) &&
            (!url.searchParams.get("kind") ||
              url.searchParams.get("kind")!.split(",").includes(r.kind)) &&
            (!url.searchParams.get("status") ||
              r.status === url.searchParams.get("status")),
        );
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/clinical");
  return {
    writes,
    reads,
    patients,
    visits,
    orders,
    runtimeErrors,
    async updateDiagnosisCatalog() {
      diagnosisCatalog = [
        { ...diagnosisCatalog[0], enabled: false },
        {
          id: "d2",
          nameAr: "تشخيص ثان",
          nameEn: "Second diagnosis",
          code: "TEST2",
          enabled: true,
        },
      ];
      socket.send(
        JSON.stringify({
          action: "setting.update",
          resource: "clinicalMasterData",
        }),
      );
    },
    async arrival() {
      liveRoom = {
        patientId: "p2",
        patientName: patients[1].name,
        visitId: "v2",
        enteredAt: visits[1].arrivedAt,
      };
      socket.send(
        JSON.stringify({ action: "visit.room_entry", resource: "v2" }),
      );
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} compact clinical overview displays actual history and captures an older order result`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1985, height: 1000 });
    const f = await fixture(page, { lang });
    const rooms = page.locator(".clinical-room-list");
    await expect(rooms.locator("button[data-visit-id]")).toHaveCount(3);
    await rooms.locator('[data-visit-id="v1"]').click();
    await expect(rooms.locator('[data-visit-id="v1"]')).toHaveAttribute(
      "data-priority",
      "urgent",
    );
    const overview = page.locator(".clinical-patient-summary");
    await expect(overview).toContainText("Penicillin");
    await expect(overview).toContainText("Rash");
    await expect(overview).toContainText("38.2");
    await expect(overview).toContainText("108");
    await expect(overview).toContainText("MMR");
    await expect(overview).toContainText("Influenza");
    await expect(overview).toContainText("7");
    const box = await page.locator(".clinical-overview").boundingBox();
    expect(box?.height).toBeLessThanOrEqual(540);
    await page.locator(".clinical-overview").screenshot({
      path: test.info().outputPath(`clinical-overview-panel-${lang}.png`),
    });
    expect(
      f.reads.some(
        (path) => path.includes("/records?") && path.includes("kind="),
      ),
    ).toBe(true);
    await overview
      .getByRole("button", {
        name: lang === "ar" ? "عرض النتيجة CBC" : "View result CBC",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Synthetic secretary-entered CBC result",
    );
    await page.keyboard.press("Escape");
    await overview
      .getByRole("button", {
        name: lang === "ar" ? "إدخال النتيجة CRP" : "Enter result CRP",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByLabel(lang === "ar" ? "النتيجة المستلمة" : "Received result", {
        exact: true,
      })
      .fill("Physician-entered historical result");
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: lang === "ar" ? "حفظ النتيجة" : "Save result",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 4,
      result: { text: "Physician-entered historical result" },
    });
    expect(f.runtimeErrors).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${lang}.png`),
      fullPage: true,
    });
  });

test("patient switching retains clinical drafts and separates unknown from negative allergy history", async ({
  page,
}) => {
  await fixture(page);
  const rooms = page.locator(".clinical-room-list");
  await rooms.locator('[data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  const history = page.locator(
    '.clinical-treatment-plan [name="instructions"]',
  );
  await history.fill("First patient draft");
  await rooms.locator('[data-visit-id="v2"]').click();
  await expect(page.locator(".clinical-patient-summary")).not.toContainText(
    "Penicillin",
  );
  await expect(page.locator(".clinical-allergies")).toContainText(
    "لا توجد حساسية حسب التقييم المسجل",
  );
  await expect(history).toHaveValue("");
  await history.fill("Second patient draft");
  await rooms.locator('[data-visit-id="v3"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText("غير معلومة");
  await rooms.locator('[data-visit-id="v1"]').click();
  await expect(history).toHaveValue("First patient draft");
});

test("historical measurement type changes retain visible stored values during another field update", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    changedIntakeTypes: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await expect(panel.locator('[name="notes"]')).toHaveValue("Saved text");
  await expect(panel.locator('[name="notes"]')).toHaveAttribute("type", "text");
  await expect(panel.locator('[name="linked:weight:checked"]')).toHaveValue(
    "false",
  );
  await expect(panel.locator('[name="linked:weight:method"]')).toHaveValue(
    "digital",
  );
  const originalNotes = structuredClone(
    (f.visits[0].observations as any).notes,
  );
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.locator('[name="height"]').fill("110");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="height"]')).toHaveValue("110");
  const saved = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(saved.body.observations.notes).toEqual(originalNotes);
  expect(saved.body.observations.weight.linkedValues.checked).toBe(false);
  expect(saved.body.observations.weight.linkedValues.method).toBe("digital");
});

test("clinical measurement add-only grant controls each recorded field", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.create"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await expect(panel.locator('[name="linked:weight:checked"]')).toBeDisabled();
  await expect(panel.locator('[name="linked:weight:fresh"]')).toBeEnabled();
  await expect(panel.locator('[name="blank"]')).toBeEnabled();
  await panel.locator('[name="linked:weight:fresh"]').fill("Added detail");
  await panel.locator('[name="blank"]').fill("Added measurement");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  const added = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(added.body.observations.weight.linkedValues.fresh).toBe(
    "Added detail",
  );
  expect(added.body.observations.blank.value).toBe("Added measurement");
  expect(added.body.observations.weight.value).toBe(18);
});

test("clinical edit-only cannot create a measurement or blank linked field", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeEnabled();
  await expect(panel.locator('[name="linked:weight:checked"]')).toBeEnabled();
  await expect(panel.locator('[name="linked:weight:fresh"]')).toBeDisabled();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Delete · Weight", exact: true }),
  ).toHaveCount(0);
  await panel.locator('[name="weight"]').fill("");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("permission");
});

test("clinical delete-only can clear a saved linked field without primary delete controls", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    typedIntake: true,
    permissions: ["patients.read", "clinical.read", "clinical.delete"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await expect(panel.locator('[name="blank"]')).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Delete chief complaint", exact: true }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Delete · Weight", exact: true }),
  ).toHaveCount(0);
  await panel
    .getByRole("button", { name: "Delete · Verified", exact: true })
    .click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toHaveValue("18");
  const removed = f.writes.find(
    (entry) => entry.path === "/staff/visits/v1/observations",
  )!;
  expect(removed.body.observations.weight.value).toBe(18);
  expect(removed.body.observations.weight.linkedValues).not.toHaveProperty(
    "checked",
  );
  expect(removed.body.observations.fasting.value).toBe(false);
  expect(removed.body.chiefComplaint).toBe("سعال وحرارة منذ يومين");
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} overview and measurement dialog localize opaque measurement keys and select codes`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
      opaqueIntake: true,
      permissions: ["patients.read", "clinical.read"],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-measurements");
    const primary = ar ? "مستريح" : "Rested";
    const linked = ar ? "ملاحظة مباشرة" : "Direct observation";
    await expect(summary).toContainText(primary);
    await expect(summary).toContainText(linked);
    await expect(summary).not.toContainText("measurement_opaque_1");
    await expect(summary).not.toContainText("linked_opaque_1");
    await summary
      .getByRole("button", { name: ar ? /^كل القياسات/ : /^All measurements/ })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(primary);
    await expect(dialog).toContainText(linked);
    await expect(dialog).toContainText("Retained historical value");
    await expect(
      dialog.locator(".reception-pill").filter({ hasText: primary }),
    ).toHaveAttribute(
      "title",
      ar
        ? /حالة الطفل: مستريح.*طريقة التقييم: ملاحظة مباشرة/
        : /Child state: Rested.*Assessment method: Direct observation/,
    );
    expect(f.reads).toContain("/staff/reception/intake-settings");
    expect(f.reads.some((path) => path === "/staff/settings")).toBe(false);
  });

  test(`${lang} read-only linked measurements show labels and typed values`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
      permissions: ["patients.read", "clinical.read"],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "طريقة الوزن: ميزان رقمي" : "Weighing method: Digital scale",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "تم التحقق: لا" : "Verified: No",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      ar ? "التصحيح: 0" : "Offset: 0",
    );
    await expect(panel.locator('[data-measurement="weight"]')).toContainText(
      "historical: Retained detail",
    );
    await expect(panel.locator('[data-measurement="fasting"] dd')).toHaveText(
      ar ? "لا" : "No",
    );
    await expect(
      panel.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toHaveCount(0);
  });

  test(`${lang} typed measurements save linked fields and retain false, zero and historical values`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      typedIntake: true,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator('[name="notes"]')).toHaveValue("Saved text");
    await expect(panel.locator('[name="fasting"]')).toHaveValue("false");
    await expect(panel.locator('[name="linked:weight:offset"]')).toHaveValue(
      "0",
    );
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await panel.locator('[name="notes"]').fill("Updated typed text");
    await panel.locator('[name="linked:notes:date"]').fill("2026-10-17");
    await panel.locator('[name="linked:weight:checked"]').selectOption("true");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(panel.locator('[name="notes"]')).toBeDisabled();
    const write = f.writes.find(
      (entry) => entry.path === "/staff/visits/v1/observations",
    )!;
    expect(write.body.observations.notes).toMatchObject({
      value: "Updated typed text",
      linkedValues: { date: "2026-10-17" },
    });
    expect(write.body.observations.fasting.value).toBe(false);
    expect(write.body.observations.weight.linkedValues).toEqual({
      method: "digital",
      checked: true,
      offset: 0,
      historical: "Retained detail",
    });
    expect(write.body.observations.customScore.value).toBe(0);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(panel.locator('[name="notes"]')).toHaveValue(
      "Updated typed text",
    );
    await expect(panel.locator('[name="linked:weight:checked"]')).toHaveValue(
      "true",
    );
    await expect(panel.locator('[name="fasting"]')).toHaveValue("false");
    await panel.screenshot({
      path: test.info().outputPath(`typed-measurements-${lang}.png`),
    });
    const overflow = await panel.evaluate(
      (element) => element.scrollWidth > element.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    expect(f.runtimeErrors).toEqual([]);
  });

  test(`${lang} doctor complaint tab edits reception measurements without losing other vital signs`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1793 : 390, height: 1000 });
    const f = await fixture(page, {
      lang,
      fullIntake: true,
      defaultHeightPosture: "recumbent",
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const tabs = page.locator(".clinical-workflow-tabs button");
    await expect(tabs.nth(0)).toHaveText(
      ar ? "الشكوى والقياسات" : "Complaint and measurements",
    );
    await expect(tabs.nth(1)).toHaveText(
      ar ? "التاريخ المرضى" : "Medical history",
    );
    await tabs.nth(0).click();
    const panel = page.locator(".clinical-intake-card");
    await expect(panel.locator(".measurement-clear")).toHaveCount(0);
    await expect(
      panel.locator('input[type="datetime-local"], [name="reason"]'),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("heading", {
        name: ar ? "الشكوى والقياسات" : "Complaint and measurements",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(panel.locator("details")).toHaveCount(0);
    const weight = panel.locator('[name="weight"]');
    const heightGroup = panel.getByRole("group", {
      name: ar ? "الطول ووضع القياس" : "Height and measurement posture",
      exact: true,
    });
    const posture = heightGroup.locator('[name="posture"]');
    await expect(heightGroup.locator('[name="height"]')).toHaveValue("108");
    await expect(posture).toHaveValue("standing");
    await expect(weight).toHaveValue("18");
    await expect(weight).toBeDisabled();
    await expect(panel.locator('[name="pulse"]')).toHaveValue("90");
    await expect(panel.locator('[name="oxygenSaturation"]')).toHaveValue("98");
    await expect(panel.locator('[name="customScore"]')).toHaveValue("0");
    await expect(panel.locator('[name="retiredMetric"]')).toHaveValue("7");
    const originalPulse = structuredClone(
      (f.visits[0].observations as any).pulse,
    );
    await panel
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await weight.fill("20");
    await expect(panel.locator(".measurement-clear")).toHaveCount(0);
    await posture.selectOption("recumbent");
    await panel.locator('[name="chiefComplaint"]').fill("Reviewed complaint");
    await panel
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(weight).toBeDisabled();
    await expect(weight).toHaveValue("20");
    const write = f.writes.find(
      (w) => w.path === "/staff/visits/v1/observations",
    )!;
    expect(write.body).toMatchObject({
      version: 1,
      chiefComplaint: "Reviewed complaint",
      reason: ar
        ? "تحديث الشكوى والقياسات بواسطة الطبيب"
        : "Physician updated complaint and measurements",
    });
    expect(write.body.observations.weight.measuredAt).toBe(
      "2026-10-17T07:30:00.000Z",
    );
    expect(write.body.observations.pulse).toEqual(originalPulse);
    expect(write.body.observations.customScore.value).toBe(0);
    expect(write.body.observations.height).toMatchObject({
      value: 108,
      unit: "cm",
      posture: "recumbent",
    });
    expect(write.body.observations).not.toHaveProperty("posture");
    expect(write.body.observations.retiredMetric).toMatchObject({
      value: 7,
      unit: "mm",
    });
    await expect(page.locator(".clinical-complaint")).toContainText(
      "Reviewed complaint",
    );
    await expect(page.locator(".clinical-measurements")).toContainText("20");
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(weight).toHaveValue("20");
    await expect(posture).toHaveValue("recumbent");
    await panel.screenshot({
      path: test.info().outputPath(`height-posture-${lang}.png`),
    });
    await expect(panel.locator("details")).toHaveCount(0);
    expect(f.runtimeErrors).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} doctor intake keeps retry hidden while the save is pending`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, fullIntake: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const panel = page.locator(".clinical-intake-card");
    await panel
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await panel.locator('[name="weight"]').fill("22");
    let finish: (() => Promise<void>) | undefined;
    await page.route("**/api/v1/staff/visits/v1/observations", (route) => {
      finish = () => route.fallback();
    });
    try {
      await panel
        .getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect.poll(() => !!finish).toBe(true);
      await expect(
        panel.getByRole("button", {
          name:
            lang === "ar" ? "إعادة المحاولة بنفس الطلب" : "Retry same request",
          exact: true,
        }),
      ).toHaveCount(0);
    } finally {
      await finish?.();
    }
    await expect
      .poll(
        () => f.writes.filter((w) => w.path.endsWith("/observations")).length,
      )
      .toBe(1);
    await expect(panel.locator('[name="weight"]')).toHaveValue("22");
    await expect(
      panel.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toBeVisible();
  });
}

test("doctor saves intake changes before clinical finalization", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", fullIntake: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.locator('[name="weight"]').fill("22");
  const finish = page.getByRole("button", {
    name: "Finish consultation: " + f.patients[0].name,
    exact: true,
  });
  await finish.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "This visit has unsaved work. Save it before finishing the consultation.",
  );
  await expect(
    dialog.getByRole("button", { name: "Finish consultation", exact: true }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.writes.some((w) => w.path.endsWith("/finalize"))).toBe(false);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.locator('[name="weight"]')).toBeDisabled();
  await finish.click();
  await dialog
    .getByRole("button", { name: "Finish consultation", exact: true })
    .click();
  await expect
    .poll(() => f.writes.filter((w) => w.path.endsWith("/finalize")).length)
    .toBe(1);
  expect(f.writes.find((w) => w.path.endsWith("/finalize"))?.body.version).toBe(
    2,
  );
});

test("read-only doctor sees all intake without an edit action", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    permissions: ["patients.read", "clinical.read"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  await expect(panel).toContainText("سعال وحرارة منذ يومين");
  await expect(panel).toContainText("Pulse");
  await expect(panel).toContainText("90");
  await expect(panel).toContainText("Oxygen saturation");
  await expect(panel).toContainText("98");
  await expect(panel).toContainText("retiredMetric");
  await expect(
    panel.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("doctor intake drafts stay with their visit and conflicts preserve entered measurements", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    fullIntake: true,
    intakeConflict: true,
  });
  const room = page.locator(".clinical-room-list");
  await room.locator('[data-visit-id="v1"]').click();
  const panel = page.locator(".clinical-intake-card");
  const weight = panel.locator('[name="weight"]');
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await weight.fill("21");
  await room.locator('[data-visit-id="v2"]').click();
  await expect(weight).toHaveValue("18");
  await expect(weight).toBeDisabled();
  await room.locator('[data-visit-id="v1"]').click();
  await expect(weight).toHaveValue("21");
  await expect(weight).toBeDisabled();
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "Synthetic visit changed",
  );
  await expect(weight).toHaveValue("21");
  await expect(panel.locator('[name="reason"]')).toHaveCount(0);
  expect(f.writes.filter((w) => /\/observations$/.test(w.path))).toHaveLength(
    1,
  );
  expect(f.writes.find((w) => /\/observations$/.test(w.path))?.path).toBe(
    "/staff/visits/v1/observations",
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved allergy draft appears immediately in the patient summary without signing`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, noSignedProfile: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    const form = page.locator("#clinical-tab-panel form").first();
    await expect(form.locator('[name="allergyAssessment"]')).toHaveCount(0);
    await expect(
      form.getByRole("button", {
        name: lang === "ar" ? "إضافة" : "Add",
        exact: true,
      }),
    ).toHaveCount(0);
    const entry = form.locator('[data-kind="allergy"]');
    await entry
      .getByLabel(lang === "ar" ? "الاسم" : "Name", { exact: true })
      .fill("Latex");
    await entry
      .getByLabel(lang === "ar" ? "التفاعل" : "Reaction", { exact: true })
      .fill("Itching");
    await entry
      .getByLabel(lang === "ar" ? "الشدة" : "Severity", { exact: true })
      .fill("moderate");
    const banner = page.locator(".clinical-allergies");
    await expect(banner).not.toContainText("Latex");
    await form
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((w) => w.path === "/staff/clinical-profiles").length,
      )
      .toBe(1);
    await expect(banner).toContainText("Latex", { timeout: 7000 });
    await expect(banner).toContainText("Itching");
    await expect(banner).not.toContainText(
      lang === "ar" ? "مسودة غير موقعة" : "Unsigned draft",
    );
    await expect(banner).toHaveAttribute("data-recorded", "true");
    expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(banner).toContainText("Latex");
    await expect(banner).not.toContainText(
      lang === "ar" ? "مسودة غير موقعة" : "Unsigned draft",
    );
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(banner).not.toContainText("Latex");
    await expect(banner).toContainText(
      lang === "ar" ? "لا توجد حساسية" : "No allergies",
    );
  });
}

for (const draftAssessment of ["recorded", "none"] as const) {
  test(`a ${draftAssessment} draft keeps the signed allergy and its own assessment visible`, async ({
    page,
  }) => {
    await fixture(page, { lang: "en", draftAssessment });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const banner = page.locator(".clinical-allergies");
    await expect(banner).toContainText("Penicillin");
    await expect(banner).not.toContainText("Unsigned draft");
    await expect(banner).toHaveAttribute("data-recorded", "true");
    if (draftAssessment === "recorded") {
      await expect(banner).toContainText("Latex");
      await banner
        .locator(".clinical-allergy-assessment")
        .filter({ hasText: "Latex" })
        .getByRole("button", { name: "Details", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toContainText("Latex");
      await expect(page.getByRole("dialog")).toContainText("moderate");
      await expect(page.getByRole("dialog")).not.toContainText("Penicillin");
    } else
      await expect(banner).toContainText(
        "No allergies in the recorded assessment",
      );
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved chronic conditions appear in the upper summary and stay with their patient`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, noSignedProfile: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", {
        name: ar ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    const form = page.locator("#clinical-tab-panel form").first();
    await expect(form.locator('[name="conditionAssessment"]')).toHaveCount(0);
    const entry = form.locator('[data-kind="condition"]');
    await entry
      .getByLabel(ar ? "الاسم" : "Name", { exact: true })
      .fill("Asthma");
    await form
      .getByRole("combobox", { name: ar ? "الحالة" : "Status", exact: true })
      .selectOption("active");
    await form
      .getByLabel(ar ? "تاريخ البداية" : "Onset date", { exact: true })
      .fill("2020-01-02");
    await form
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Regular follow-up");
    const summary = page.locator(".clinical-chronic-conditions");
    await expect(summary).not.toContainText("Asthma");
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(summary).toContainText("Asthma");
    await expect(summary).toContainText(ar ? "نشط" : "Active");
    await expect(summary).toContainText("2020");
    await expect(summary).toContainText("Regular follow-up");
    await expect(summary).not.toContainText(
      ar ? "مسودة غير موقعة" : "Unsigned draft",
    );
    expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
    await page.reload();
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await expect(summary).toContainText("Asthma");
    await page.locator('.clinical-room-list [data-visit-id="v2"]').click();
    await expect(summary).not.toContainText("Asthma");
    await expect(summary).toContainText(
      ar ? "لا توجد أمراض مزمنة" : "No chronic conditions",
    );
    await page.locator('.clinical-room-list [data-visit-id="v3"]').click();
    await expect(summary).toContainText(ar ? "غير معلومة" : "unknown");
  });
}

for (const draftConditionAssessment of ["recorded", "none"] as const) {
  test(`a ${draftConditionAssessment} chronic draft retains signed conditions and opens the matching details`, async ({
    page,
  }) => {
    await fixture(page, {
      lang: "en",
      signedConditions: true,
      draftConditionAssessment,
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-chronic-conditions");
    await expect(summary).toContainText("Asthma");
    await expect(summary).not.toContainText("Unsigned draft");
    await summary
      .locator(".clinical-condition-assessment")
      .filter({ hasText: "Asthma" })
      .getByRole("button", { name: "Details", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Third condition");
    await expect(page.getByRole("dialog")).toContainText(
      "Full history remains accessible",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    if (draftConditionAssessment === "recorded") {
      await expect(summary).toContainText("Diabetes");
      await summary
        .locator(".clinical-condition-assessment")
        .filter({ hasText: "Diabetes" })
        .getByRole("button", { name: "Details", exact: true })
        .click();
      await expect(page.getByRole("dialog")).toContainText("Diabetes");
      await expect(page.getByRole("dialog")).not.toContainText("Asthma");
    } else
      await expect(summary).toContainText(
        "No chronic conditions in the recorded assessment",
      );
  });
}

for (const failedRead of ["signed", "draft"] as const) {
  test(`a failed ${failedRead} chronic-condition read does not claim a negative assessment`, async ({
    page,
  }) => {
    await fixture(page, {
      lang: "en",
      signedConditions: true,
      historyError: failedRead === "signed",
      draftHistoryError: failedRead === "draft",
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    const summary = page.locator(".clinical-chronic-conditions");
    await expect(summary.getByRole("alert")).toBeVisible();
    await expect(summary).not.toContainText("No chronic conditions");
    if (failedRead === "draft") await expect(summary).toContainText("Asthma");
  });
}

test("signing an allergy draft preserves its summary without status badges", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    draftAssessment: "recorded",
    noSignedProfile: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const banner = page.locator(".clinical-allergies");
  await expect(banner).toContainText("Latex");
  await expect(banner).not.toContainText("Unsigned draft");
  await page
    .getByRole("button", { name: "Finish consultation: آدم أحمد", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Finish consultation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Medical history", exact: true })
    .click();
  await expect(banner).toContainText("Latex");
  await expect(banner).not.toContainText("Previous signed record");
  await expect(banner).not.toContainText("Unsigned draft");
});

test("failed saved allergy draft reads keep the signed alert visible", async ({
  page,
}) => {
  await fixture(page, { lang: "en", draftHistoryError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  const banner = page.locator(".clinical-allergies");
  await expect(banner).toContainText("Penicillin");
  await expect(banner).toContainText("Cannot load saved allergy drafts");
  await expect(banner).not.toContainText("No allergies");
});

test("historical result conflict preserves entered text and does not switch to the current visit", async ({
  page,
}) => {
  const f = await fixture(page, { conflict: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "إدخال النتيجة CRP", exact: true })
    .click();
  const result = page
    .getByRole("dialog")
    .getByLabel("النتيجة المستلمة", { exact: true });
  await result.fill("Preserved after conflict");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "حفظ النتيجة", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Synthetic order changed",
  );
  await expect(result).toHaveValue("Preserved after conflict");
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body.version).toBe(4);
});

test("read-only doctor can view results without capture or review controls", async ({
  page,
}) => {
  await fixture(page, { permissions: ["patients.read", "clinical.read"] });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
    .click();
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
});

test("read-only doctor can open an attachment-only result", async ({
  page,
}) => {
  await fixture(page, {
    permissions: ["patients.read", "clinical.read"],
    attachmentOnly: true,
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "عرض النتيجة CBC", exact: true })
    .click();
  await page.getByRole("dialog").locator("summary").click();
  await expect(page.getByRole("dialog")).toContainText("CBC-report.pdf");
  await expect(page.getByRole("dialog").locator("form")).toHaveCount(0);
});

for (const failLatestDetail of [false, true])
  test(`document upload reconciles the original order without losing entered result text${failLatestDetail ? " when detail refresh fails" : ""}`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      failLatestDetail,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "attachments.upload",
      ],
    });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    await page
      .getByRole("button", { name: "إدخال النتيجة CRP", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("النتيجة المستلمة", { exact: true })
      .fill("Typed before uploading report");
    await dialog.locator("summary").click();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "CRP-report.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic CRP report"),
    });
    await dialog.locator("details form button[type=submit]").click();
    await expect(
      dialog.getByRole("button", { name: "حفظ النتيجة", exact: true }),
    ).toBeDisabled();
    if (failLatestDetail)
      await expect(
        dialog.getByRole("button", {
          name: "إعادة تحميل بيانات الفحص",
          exact: true,
        }),
      ).toBeVisible();
    await dialog
      .getByRole("button", { name: "تحميل أحدث بيانات الفحص", exact: true })
      .click();
    await expect(
      dialog.getByLabel("النتيجة المستلمة", { exact: true }),
    ).toHaveValue("Typed before uploading report");
    await dialog
      .getByLabel("سبب تصحيح النتيجة", { exact: true })
      .fill("Add text to uploaded report");
    await dialog
      .getByRole("button", { name: "حفظ النتيجة", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/test-orders/order-missing/result")
        ?.body,
    ).toEqual({
      version: 5,
      result: { text: "Typed before uploading report" },
      reason: "Add text to uploaded report",
    });
  });

for (const width of [390, 768, 1440])
  test(`clinical overview keeps long content inside ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page, { longContent: true });
    await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
    if (width < 850) {
      expect(
        await page
          .locator(".clinical-room-item")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThanOrEqual(225);
      expect(
        await page
          .locator(".clinical-room-name > strong")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThanOrEqual(80);
    }
    await expect(page.locator(".clinical-patient-summary")).toContainText(
      "Influenza",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`clinical-overview-${width}.png`),
      fullPage: true,
    });
  });

test("new room arrival does not steal the selected patient or clinical draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page.getByRole("button", { name: "خطة العلاج", exact: true }).click();
  const history = page.locator(
    '.clinical-treatment-plan [name="instructions"]',
  );
  await history.fill("Preserve selected patient during live updates");
  const dashboard = page.waitForResponse((r) =>
    r.url().includes("/staff/dashboard"),
  );
  await f.arrival();
  await dashboard;
  await expect(
    page.locator('.clinical-room-list [data-visit-id="v1"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator(
      '.clinical-room-list [data-visit-id="v1"] .clinical-room-name > strong',
    ),
  ).toHaveText("آدم أحمد");
  await expect(history).toHaveValue(
    "Preserve selected patient during live updates",
  );
});

test("empty room and history errors remain explicit and usable", async ({
  page,
}) => {
  await fixture(page, { empty: true });
  await expect(page.locator(".clinical-overview-placeholder")).toBeVisible();
  await expect(page.locator(".clinical-room-option")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("failed allergy history never becomes a negative assessment", async ({
  page,
}) => {
  await fixture(page, { historyError: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText(
    "Synthetic history unavailable",
  );
  await expect(page.locator(".clinical-allergies")).not.toContainText(
    "لا توجد حساسية",
  );
});

test("write-only doctor does not request protected longitudinal history", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "clinical.write"],
  });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await expect(page.locator(".clinical-allergies")).toContainText("غير متاح");
  await expect(page.locator(".clinical-diagnosis-summary")).toContainText(
    "غير متاحة",
  );
  await expect(page.locator(".clinical-plan-summary")).toContainText(
    "غير متاحة",
  );
  expect(
    f.reads.filter((path) =>
      /clinical-profiles|\/records\?|\/growth/.test(path),
    ),
  ).toEqual([]);
  await expect(
    page.getByRole("button", { name: "إدخال النتيجة CRP", exact: true }),
  ).toBeVisible();
});

test("dark overview retains native theme and exposes all recorded measurements", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-theme", "dark"),
  );
  await fixture(page, { longContent: true });
  await page.locator('.clinical-room-list [data-visit-id="v1"]').click();
  await page
    .getByRole("button", { name: "كل القياسات (5)", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("98 %");
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: test.info().outputPath("clinical-overview-dark.png"),
    fullPage: true,
  });
});

test("vaccination preview respects signed revisions, completed orders, unknown dates and calendar-day boundaries", () => {
  const recommendation = {
    id: "plan",
    kind: "vaccination_recommendation",
    status: "signed",
    body: { vaccineName: "MMR", targetDate: "2026-10-18" },
  };
  const records = [
    recommendation,
    {
      id: "old",
      kind: "vaccination_history",
      status: "signed",
      body: { vaccineName: "Old dose", administeredDate: "2026-01-02" },
    },
    {
      id: "corrected",
      sourceId: "old",
      kind: "vaccination_history",
      status: "signed",
      body: { vaccineName: "Corrected dose", administeredDate: "2026-01-03" },
    },
    {
      id: "draft",
      kind: "vaccination_recommendation",
      status: "draft",
      body: { vaccineName: "Unsigned", targetDate: "2026-10-17" },
    },
    {
      id: "undated",
      kind: "vaccination_history",
      status: "signed",
      signedAt: "2026-10-17T08:00:00Z",
      body: { vaccineName: "Unknown date" },
    },
  ];
  const entries = vaccinationEntries(records, "2026-10-17");
  expect(entries.map((e) => e.record.id)).not.toContain("old");
  expect(entries.map((e) => e.record.id)).not.toContain("draft");
  expect(entries.find((e) => e.record.id === "undated")?.date).toBe("");
  expect(entries.find((e) => e.record.id === "plan")?.days).toBe(1);
  expect(
    vaccinationEntries(records, "2026-10-18").find(
      (e) => e.record.id === "plan",
    )?.days,
  ).toBe(0);
  const completed = [
    ...records,
    {
      id: "given",
      kind: "vaccination",
      status: "signed",
      productName: "MMR",
      body: {
        doctorOrderId: "plan",
        productId: "product",
        administeredAt: "2026-10-17T08:00:00Z",
      },
    },
  ];
  expect(
    vaccinationEntries(completed, "2026-10-17").map((e) => e.record.id),
  ).not.toContain("plan");
  expect(
    vaccinationPreview(completed, "2026-10-17").map((e) => e.record.id),
  ).toContain("given");
  expect(
    vaccinationPreview(completed, "2026-10-17").find(
      (e) => e.record.id === "given",
    )?.name,
  ).toBe("MMR");
});
