import { test, expect } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { receptionFixture } from "./helpers/reception-fixture";
import { examinationSettingsFixture } from "./helpers/examination-settings-fixture";
import {
  resolveClinicalTabs,
  initialClinicalTab,
} from "../src/clinical/clinical-tabs-model";

test.use({ serviceWorkers: "block" });

const skinTab = {
  id: "custom-skin1",
  custom: true,
  enabled: true,
  nameAr: "الجلدية",
  nameEn: "Skin",
  icon: "smile",
  fields: [
    {
      id: "rash",
      nameAr: "طفح جلدى",
      nameEn: "Rash",
      type: "radio",
      required: true,
      enabled: true,
      options: [
        { id: "yes", nameAr: "نعم", nameEn: "Yes" },
        { id: "no", nameAr: "لا", nameEn: "No" },
      ],
    },
    {
      id: "note",
      nameAr: "ملاحظة",
      nameEn: "Skin note",
      type: "textarea",
      required: false,
      enabled: true,
    },
  ],
};
const layout = {
  defaultTab: "custom-skin1",
  tabs: [
    skinTab,
    { id: "diagnosis", enabled: true, nameEn: "Final diagnosis" },
    { id: "growth", enabled: false },
  ],
};

test("tab layout keeps permissions and appends unlisted built-in tabs", () => {
  const tabs = resolveClinicalTabs(
    layout,
    ["visitIntake", "diagnosis", "growth", "prescription"],
    true,
  );
  expect(tabs.map((tab) => tab.id)).toEqual([
    "custom-skin1",
    "diagnosis",
    "visitIntake",
    "prescription",
  ]);
  expect(tabs[1].nameEn).toBe("Final diagnosis");
  expect(tabs[1].nameAr).toBe("التشخيص");
  expect(initialClinicalTab(layout, tabs)).toBe("custom-skin1");
  expect(
    resolveClinicalTabs(layout, ["diagnosis"], false).map((tab) => tab.id),
  ).toEqual(["diagnosis"]);
  expect(initialClinicalTab({ defaultTab: "growth", tabs: [] }, tabs)).toBe(
    "custom-skin1",
  );
});

test("doctor sees the administrator's tab order, names and custom tab", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: [
      "patients.read",
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "records.print",
    ],
    role: "doctor",
    path: "/staff/clinical",
  });
  const posts: any[] = [];
  await page.route("**/api/v1/staff/clinical-master-data**", (route) =>
    route.fulfill({
      json: { data: { value: { clinicalTabs: layout }, version: 3 } },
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
              fields: skinTab.fields,
              tabNameAr: skinTab.nameAr,
              tabNameEn: skinTab.nameEn,
            }),
            createdAt: "2025-07-01T09:10:00Z",
          },
        },
      });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.route("**/api/v1/staff/patients?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "synthetic-child",
            name: "Synthetic child",
            dob: "2024-01-01",
            gender: "male",
            patientNumber: "1",
          },
        ],
      },
    }),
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
  await page.route("**/api/v1/staff/patients/synthetic-child", (route) =>
    route.fulfill({
      json: {
        data: {
          id: "synthetic-child",
          name: "Synthetic child",
          dob: "2024-01-01",
          gender: "male",
          patientNumber: "1",
        },
      },
    }),
  );
  await page.reload();
  await page
    .locator('.clinical-room-list [data-visit-id="synthetic-visit"]')
    .click();
  const nav = page.locator(".clinical-workflow-tabs");
  await expect(nav.getByRole("button")).toHaveText([
    "Skin",
    "Final diagnosis",
    "Measurements and Vital Signs",
    "Medical History",
    "Medical Examination",
    "Vaccination",
    "Tests",
    "Prescription",
    "Treatment Plan",
    "Follow-Up",
  ]);
  await expect(
    nav.getByRole("button", { name: "Skin", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const panel = page.locator("#clinical-tab-panel");
  await panel.getByRole("radio", { name: "Yes", exact: true }).check();
  await panel.getByLabel("Skin note").fill("Mild eczema on cheeks");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    patientId: "synthetic-child",
    visitId: "synthetic-visit",
    kind: "custom_tab:custom-skin1",
    body: { answers: { rash: "yes", note: "Mild eczema on cheeks" } },
  });
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} tab list opens details from a filtered row`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1440 : 320, height: 950 });
    const { writes } = await examinationSettingsFixture(
      page,
      lang,
      "/staff/admin/clinical-tabs",
      { clinicalTabs: layout },
    );
    const card = page.locator(".clinical-tabs-settings");
    const nameInput = card.getByLabel(
      ar ? "اسم التابة بالإنجليزية" : "English Tab Name",
    );
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("heading", {
        name: ar ? "عناصر الكشف على المرضى" : "Patient Examination Items",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(card.locator(":scope > .card-title")).toHaveCount(0);
    await expect(nameInput).toHaveCount(0);
    const table = card.locator(".clinical-tabs-list").getByRole("table");
    const rows = table.locator("tbody tr");
    const search = card.getByRole("searchbox");
    const status = card.getByRole("combobox", {
      name: ar ? "الحالة" : "Status",
    });
    await expect(rows).toHaveCount(10);
    await search.fill(ar ? "Final diagnosis" : "التشخيص");
    await search.press("Enter");
    await expect(rows).toHaveCount(1);
    await rows.first().getByRole("cell").last().click();
    await expect(nameInput).toHaveValue("Final diagnosis");
    await expect(nameInput).toBeDisabled();
    await expect(rows.first().getByRole("button").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await search.clear();
    await status.selectOption("false");
    await expect(rows).toHaveCount(1);
    await rows
      .getByRole("button", { name: ar ? "النمو" : "Growth", exact: true })
      .press("Enter");
    await expect(
      card.getByRole("heading", { name: ar ? "النمو" : "Growth", exact: true }),
    ).toBeVisible();
    const scroll = card.locator(".clinical-tabs-list .admin-table");
    expect(
      await scroll.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    expect(writes).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} administrator hides, renames and adds examination tabs`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await examinationSettingsFixture(
      page,
      lang,
      "/staff/admin/clinical-tabs",
    );
    const card = page.locator(".clinical-tabs-settings");
    await expect(card).toBeVisible();
    // A layout that was never saved opens directly in edit mode.
    await expect(
      card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toHaveCount(0);
    const list = card.locator(".clinical-tabs-list");
    // Hide Growth.
    await list
      .getByRole("button", { name: ar ? "النمو" : "Growth", exact: true })
      .click();
    await card
      .getByRole("checkbox", {
        name: ar ? "ظاهرة فى شاشة الكشف" : "Shown on the Examination Screen",
      })
      .uncheck();
    // Rename Diagnosis and change its icon.
    await list
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    await card
      .getByLabel(ar ? "اسم التابة بالعربية" : "Arabic Tab Name")
      .fill("التشخيص النهائى");
    await card
      .getByRole("radio", { name: ar ? "المخ" : "Brain", exact: true })
      .click();
    // Add a custom tab, make it default and move it first.
    const status = card.getByRole("combobox", {
      name: ar ? "الحالة" : "Status",
    });
    await status.selectOption("false");
    await card
      .getByRole("button", { name: ar ? "إضافة تابة" : "Add Tab", exact: true })
      .click();
    await expect(status).toHaveValue("");
    await expect(list.locator("tbody tr")).toHaveCount(1);
    await card
      .getByLabel(ar ? "اسم التابة بالعربية" : "Arabic Tab Name")
      .fill("الجلدية");
    await card
      .getByLabel(ar ? "اسم التابة بالإنجليزية" : "English Tab Name")
      .fill("Skin");
    await card
      .getByLabel((ar ? "اسم البند بالعربية" : "Arabic Field Label") + " 1")
      .fill("ملاحظات الجلد");
    await card
      .getByLabel((ar ? "اسم البند بالإنجليزية" : "English Field Label") + " 1")
      .fill("Skin notes");
    await card
      .getByRole("checkbox", {
        name: ar
          ? "التابة الافتراضية عند فتح المريض"
          : "Default tab when a patient opens",
      })
      .check();
    const moveUp = list.getByRole("button", {
      name: ar ? "لأعلى: الجلدية" : "Move Up: Skin",
      exact: true,
    });
    await moveUp.click();
    // Moving a selected tab across the page boundary keeps its row in view.
    await expect(list.locator("tbody tr")).toHaveCount(10);
    for (let i = 0; i < 9; i++) await moveUp.click();
    await expect(card.locator(".clinical-tabs-preview > span")).toHaveCount(10);
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    const saved = f.writes[0].value;
    expect(saved.examinationFields).toEqual(
      f.settings.clinicalMasterData.examinationFields,
    );
    const tabs = saved.clinicalTabs.tabs;
    expect(tabs[0]).toMatchObject({
      custom: true,
      enabled: true,
      nameAr: "الجلدية",
      nameEn: "Skin",
      fields: [{ nameAr: "ملاحظات الجلد", nameEn: "Skin notes" }],
    });
    expect(tabs[0].id).toMatch(/^custom-[a-z0-9]{12}$/);
    expect(saved.clinicalTabs.defaultTab).toBe(tabs[0].id);
    expect(tabs.find((tab: any) => tab.id === "growth")).toEqual({
      id: "growth",
      enabled: false,
    });
    expect(tabs.find((tab: any) => tab.id === "diagnosis")).toEqual({
      id: "diagnosis",
      enabled: true,
      nameAr: "التشخيص النهائى",
      icon: "brain",
    });
    expect(tabs).toHaveLength(11);
  });

for (const width of [390, 1440])
  test(`examination tab settings fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await examinationSettingsFixture(page, "ar", "/staff/admin/clinical-tabs", {
      clinicalTabs: layout,
    });
    const card = page.locator(".clinical-tabs-settings");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: "الجلدية", exact: true }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`examination-tabs-${width}.png`),
      fullPage: true,
    });
  });
