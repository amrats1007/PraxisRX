import { test, expect } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { examinationSettingsFixture } from "./helpers/examination-settings-fixture";
import {
  activeExaminationFields,
  examinationConditionProblem,
  visibleExaminationFields,
} from "../src/clinical/examination-values";

test.use({ serviceWorkers: "block" });

const cough = {
  id: "cough",
  nameAr: "كحة",
  nameEn: "Cough",
  type: "radio",
  required: true,
  enabled: true,
  options: [
    { id: "yes", nameAr: "نعم", nameEn: "Yes" },
    { id: "no", nameAr: "لا", nameEn: "No" },
  ],
};
const kind = {
  id: "kind",
  nameAr: "نوع الكحة",
  nameEn: "Cough type",
  type: "multiselect",
  enabled: true,
  options: [
    { id: "dry", nameAr: "جافة", nameEn: "Dry" },
    { id: "wet", nameAr: "ببلغم", nameEn: "Wet" },
  ],
  showWhen: { fieldId: "cough", values: ["yes"] },
};
const sputum = {
  id: "sputum",
  nameAr: "لون البلغم",
  nameEn: "Sputum colour",
  type: "text",
  required: true,
  enabled: true,
  showWhen: { fieldId: "kind", values: ["wet"] },
};

test("linked fields open in a chain and follow inactive controllers", () => {
  const fields = [cough, kind, sputum];
  const ids = (answers: Record<string, any>) =>
    visibleExaminationFields(fields, answers).map((field) => field.id);
  expect(ids({})).toEqual(["cough"]);
  expect(ids({ cough: "no", kind: ["wet"] })).toEqual(["cough"]);
  expect(ids({ cough: "yes", kind: ["dry"] })).toEqual(["cough", "kind"]);
  expect(ids({ cough: "yes", kind: ["wet"] })).toEqual([
    "cough",
    "kind",
    "sputum",
  ]);
  expect(
    activeExaminationFields([{ ...cough, enabled: false }, kind, sputum]),
  ).toEqual([]);
  expect(examinationConditionProblem(fields, sputum, false)).toBe("");
  expect(
    examinationConditionProblem([sputum, cough, kind], sputum, false),
  ).toContain("must come before");
  expect(
    examinationConditionProblem(
      [cough, { ...kind, showWhen: { fieldId: "cough", values: [] } }],
      { ...kind, showWhen: { fieldId: "cough", values: [] } },
      false,
    ),
  ).toContain("Choose the answer");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} administrator links a field to another field's answer`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await examinationSettingsFixture(
      page,
      lang,
      "/staff/admin/examination",
      { examinationFields: [cough] },
    );
    const card = page.locator(".examination-settings"),
      editor = card.locator(".examination-definition");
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
      .fill("مدة الكحة");
    await editor
      .getByLabel(ar ? "اسم البند بالإنجليزية" : "English Field Label")
      .fill("Cough duration");
    await editor
      .getByLabel(ar ? "نوع الإدخال" : "Input Type")
      .selectOption("number");
    const link = editor.getByLabel(
      ar ? "يظهر هذا البند: مدة الكحة" : "Show This Field: Cough duration",
    );
    await link.selectOption("cough");
    // The link needs an answer before it can be saved.
    await expect(
      editor.locator(".examination-condition-problem"),
    ).toBeVisible();
    await editor
      .locator(".examination-condition-values")
      .getByRole("checkbox", { name: ar ? "نعم" : "Yes", exact: true })
      .check();
    await expect(
      editor.locator(".examination-condition-summary"),
    ).toContainText(
      ar ? "يظهر عند اختيار «نعم» فى «كحة»" : "Shown when “Cough” is “Yes”",
    );
    await expect(card.locator(".admin-table tbody tr").nth(1)).toContainText(
      ar ? "مرتبط" : "Linked",
    );
    await page.screenshot({
      path: test.info().outputPath(`condition-editor-${lang}.png`),
      fullPage: true,
    });

    // Moving the linked field above its trigger is explained, not saved.
    await card
      .locator(".admin-table tbody tr")
      .nth(1)
      .getByRole("button", { name: /لأعلى|Move Up/ })
      .click();
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(card.getByRole("alert")).toContainText(
      ar ? "يجب أن يأتي البند «كحة»" : "“Cough” must come before",
    );
    expect(f.writes).toHaveLength(0);
    await card
      .locator(".admin-table tbody tr")
      .nth(0)
      .getByRole("button", { name: /لأسفل|Move Down/ })
      .click();
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].value.examinationFields[1]).toMatchObject({
      nameEn: "Cough duration",
      type: "number",
      showWhen: { fieldId: "cough", values: ["yes"] },
    });
  });

test("custom tab shows a linked field only after the answer that opens it", async ({
  page,
}) => {
  const tab = {
    id: "custom-chest1",
    custom: true,
    enabled: true,
    nameAr: "الصدر",
    nameEn: "Chest",
    icon: "wind",
    fields: [cough, kind, sputum],
  };
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.write",
      "clinical.create",
    ],
    role: "doctor",
    path: "/staff/clinical",
  });
  const posts: any[] = [];
  await page.route("**/api/v1/staff/clinical-master-data**", (route) =>
    route.fulfill({
      json: {
        data: {
          value: { clinicalTabs: { defaultTab: tab.id, tabs: [tab] } },
          version: 3,
        },
      },
    }),
  );
  await page.route("**/api/v1/staff/records**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      posts.push(body);
      return route.fulfill({
        json: {
          data: {
            id: "r1",
            version: 1,
            status: "saved",
            patientId: body.patientId,
            visitId: body.visitId,
            kind: body.kind,
            body: JSON.stringify({
              ...body.body,
              fields: tab.fields,
              tabNameAr: tab.nameAr,
              tabNameEn: tab.nameEn,
            }),
            createdAt: "2025-07-01T09:10:00Z",
          },
        },
      });
    }
    return route.fulfill({ json: { data: [] } });
  });
  const patient = {
    id: "synthetic-child",
    name: "Synthetic child",
    dob: "2024-01-01",
    gender: "male",
    patientNumber: "1",
  };
  await page.route("**/api/v1/staff/patients?**", (route) =>
    route.fulfill({ json: { data: [patient] } }),
  );
  await page.route("**/api/v1/staff/patients/synthetic-child", (route) =>
    route.fulfill({ json: { data: patient } }),
  );
  await page.route("**/api/v1/staff/visits?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "synthetic-visit",
            patientId: "synthetic-child",
            patientName: "Synthetic child",
            patientNumber: "1",
            patientDob: "2024-01-01",
            status: "in_room",
            priority: "normal",
            arrivedAt: "2025-07-01T09:00:00Z",
            observations: {},
            version: 1,
          },
        ],
      },
    }),
  );
  await page.reload();
  await page
    .locator('.clinical-room-list [data-visit-id="synthetic-visit"]')
    .click();
  const panel = page.locator("#clinical-tab-panel");
  const typeGroup = panel.getByRole("group", { name: "Cough type" });
  const colour = panel.getByLabel("Sputum colour");
  await expect(panel.getByRole("radio", { name: "Yes" })).toBeVisible();
  await expect(typeGroup).toHaveCount(0);
  await panel.getByRole("radio", { name: "Yes", exact: true }).check();
  await expect(typeGroup).toBeVisible();
  await expect(colour).toHaveCount(0);
  await typeGroup.getByRole("checkbox", { name: "Wet" }).check();
  await expect(colour).toBeVisible();
  await colour.fill("Green");
  await page.screenshot({
    path: test.info().outputPath("condition-doctor-open.png"),
    fullPage: true,
  });
  // Closing the chain hides both linked fields and drops their answers.
  await panel.getByRole("radio", { name: "No", exact: true }).check();
  await expect(typeGroup).toHaveCount(0);
  await expect(colour).toHaveCount(0);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].body).toEqual({ answers: { cough: "no" } });
});
