import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import type { ApplicationDefinition } from "../src/application-levels";
import applicationDefinitions from "../../internal/core/application_manifest.json" with { type: "json" };

test.use({ serviceWorkers: "block" });

const guardianApplications: ApplicationDefinition[] = [
  {
    id: "guardian-children",
    nameAr: "الأطفال وبياناتهم",
    nameEn: "Children and demographics",
    readOnly: true,
  },
  {
    id: "guardian-appointments",
    nameAr: "الحجوزات والمواعيد",
    nameEn: "Bookings and appointments",
    readOnly: true,
  },
  {
    id: "guardian-records",
    nameAr: "السجل الطبي والنتائج",
    nameEn: "Medical records and results",
    readOnly: true,
  },
  {
    id: "guardian-documents",
    nameAr: "المستندات والتصدير",
    nameEn: "Documents and Export",
    readOnly: true,
  },
  {
    id: "guardian-payments",
    nameAr: "المدفوعات والاسترداد",
    nameEn: "Payments and refunds",
    readOnly: true,
  },
];

for (const lang of ["ar", "en"] as const) {
  test(`${lang} role management omits retired applications even from an outdated catalog response`, async ({
    page,
  }) => {
    const retired = [
      {
        id: "payment-channels",
        nameAr: "قنوات الدفع",
        nameEn: "Payment channels",
      },
      {
        id: "refund-policy",
        nameAr: "قواعد اعتماد الاسترداد",
        nameEn: "Refund approval rules",
      },
      { id: "products", nameAr: "المنتجات", nameEn: "Products" },
      {
        id: "report-stock",
        nameAr: "تقارير المخزون",
        nameEn: "Inventory reports",
      },
    ];
    await roleFixture(page, lang, false, {
      applications: [
        ...applicationDefinitions.map((app) => ({
          id: app.id,
          nameAr: app.nameAr,
          nameEn: app.nameEn,
          readOnly: app.readOnly || false,
        })),
        ...retired,
      ],
    });
    const details = page.locator(".system-role-details");
    await expect(
      details.getByRole("combobox", {
        name: lang === "ar" ? "بيانات العيادة" : "Clinic Details",
        exact: true,
        includeHidden: true,
      }),
    ).toHaveCount(1);
    for (const app of retired) {
      await expect(
        details.getByRole("combobox", {
          name: lang === "ar" ? app.nameAr : app.nameEn,
          exact: true,
          includeHidden: true,
        }),
      ).toHaveCount(0);
    }
  });
}

async function roleFixture(
  page: Page,
  lang: "ar" | "en",
  fail = false,
  options: {
    applications?: ApplicationDefinition[];
    actorLevels?: Record<string, number>;
    actorScopes?: Record<string, Record<string, number>>;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
  );
  const apps = options.applications || [
    { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
  ];
  const roles = [
    { id: "doctor", nameAr: "طبيب", nameEn: "Doctor", levels: { patients: 3 } },
    {
      id: "assistant",
      nameAr: "استقبال",
      nameEn: "Reception",
      levels: { patients: 2 },
    },
    {
      id: "admin",
      nameAr: "مدير النظام",
      nameEn: "System Administrator",
      levels: { patients: 5 },
    },
    {
      id: "guardian",
      nameAr: "ولي الأمر",
      nameEn: "Guardian",
      levels: {
        "guardian-children": 1,
        "guardian-appointments": 1,
        "guardian-records": 1,
        "guardian-documents": 1,
        "guardian-payments": 1,
      },
    },
  ].map((role) => ({
    ...role,
    description: "",
    configured: true,
    version: 2,
    applications: role.id === "guardian" ? guardianApplications : apps,
    assignedAccounts: [
      {
        id: `${role.id}-account`,
        name: `${role.nameAr} حساب`,
        nameEn: `${role.nameEn} account`,
        email: `${role.id}@example.test`,
        phone: "01000000000",
        username: `${role.id}.test`,
      },
    ],
  }));
  const writes: { path: string; body: any }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: any = [];
    if (request.method() !== "GET") {
      writes.push({ path, body: request.postDataJSON() });
      if (fail)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Role changed elsewhere. Reload saved values.",
            },
          },
        });
      if (request.method() === "POST" && path.endsWith("/system-roles")) {
        const role = {
          ...roles[0],
          ...request.postDataJSON(),
          id: "custom-role",
          version: 1,
          assignedAccounts: [],
        };
        roles.push(role);
        return route.fulfill({ json: { data: role } });
      }
      const role = roles.find((role) => path.endsWith(`/${role.id}`));
      if (request.method() === "DELETE" && role) {
        roles.splice(roles.indexOf(role), 1);
        return route.fulfill({ json: { data: { deleted: true } } });
      }
      if (role)
        Object.assign(role, request.postDataJSON(), {
          version: role.version + 1,
          configured: true,
        });
      data = role || {};
    } else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "owner",
          name: "Owner",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["*"],
          applicationLevels: {
            roles: 5,
            team: 5,
            administrators: 5,
            guardians: 5,
            patients: 5,
            ...Object.fromEntries(
              apps.map((app) => [app.id, app.readOnly ? 1 : 5]),
            ),
            ...options.actorLevels,
          },
          ...(options.actorScopes
            ? {
                applicationScopes: options.actorScopes,
                applicationScopesConfigured: true,
              }
            : {}),
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameAr: "عيادة", nameEn: "Clinic" }, policies: [] };
    else if (path.endsWith("/system-roles")) data = roles;
    else if (path.endsWith("/access-roles"))
      data = [
        {
          id: "custom",
          nameAr: "دور مخصص قديم",
          nameEn: "Old custom role",
          levels: {},
          assignedAccounts: [],
        },
      ];
    else if (path.endsWith("/access-applications")) data = apps;
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: true, canOpen: false };
    await route.fulfill({ json: { data } });
  });
  const catalogLoaded = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/staff/system-roles") &&
      response.request().method() === "GET",
  );
  await page.goto("/staff/admin/roles");
  await catalogLoaded;
  await expect(page.locator(".system-role-navigation button")).toHaveCount(4);
  await expect(
    page.getByRole("heading", {
      name: lang === "ar" ? "اختر دورًا من القائمة" : "Select a Role",
    }),
  ).toBeVisible();
  await expect(
    page.locator('.system-role-navigation button[aria-pressed="true"]'),
  ).toHaveCount(0);
  await page
    .locator(".system-role-navigation")
    .getByRole("button", {
      name: lang === "ar" ? "مدير النظام" : "System Administrator",
      exact: true,
    })
    .click();
  await expect(
    page.locator(".system-role-details").getByRole("heading", {
      name:
        lang === "ar"
          ? "صلاحيات الدور: مدير النظام"
          : "Role Permissions: System Administrator",
      exact: true,
    }),
  ).toBeVisible();
  await selectDoctorRole(page, lang);
  return { writes, roles };
}

async function selectDoctorRole(page: Page, lang: "ar" | "en") {
  await page
    .locator(".system-role-navigation")
    .getByRole("button", {
      name: lang === "ar" ? "طبيب" : "Doctor",
      exact: true,
    })
    .click();
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} application and workspace permission changes stay independent after save and reload`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang);
    await expandPermissionApplications(page);
    const details = page.locator(".system-role-details");
    const doctor = details.getByRole("region", {
      name: ar ? "مساحة الطبيب" : "Doctor Workspace",
      exact: true,
    });
    const reception = details.getByRole("region", {
      name: ar ? "مساحة الاستقبال" : "Reception Workspace",
      exact: true,
    });
    const doctorClinical = doctor.getByRole("combobox", {
      name: ar ? "الكشف على المرضى" : "Clinical Workspace",
      exact: true,
    });
    const doctorRegistry = doctor.getByRole("combobox", {
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    const doctorFile = doctor.getByRole("combobox", {
      name: ar ? "ملفات المرضى" : "Patient Files",
      exact: true,
    });
    const receptionFile = reception.getByRole("combobox", {
      name: ar ? "ملفات المرضى" : "Patient Files",
      exact: true,
    });
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await doctorClinical.selectOption("1");
    await expect(doctorRegistry).toHaveValue("3");
    await doctorFile.selectOption("2");
    await receptionFile.selectOption("5");
    await expect(doctorFile).toHaveValue("2");
    await page.screenshot({
      path: test.info().outputPath(`independent-scope-permissions-${lang}.png`),
      fullPage: true,
    });
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body.levels).toEqual({ patients: 3 });
    expect(writes[0].body.applicationScopes).toMatchObject({
      "doctor/clinical": { patients: 1, clinical: 1, documents: 1 },
      "doctor/patients": { patients: 3, guardians: 3, visits: 3 },
      "doctor/patient-file": { patients: 2, refunds: 2 },
      "reception/patient-file": { patients: 5, payments: 5 },
      "reception/patients": { patients: 3 },
    });
    await page.reload();
    await selectDoctorRole(page, lang);
    await expandPermissionApplications(page);
    await expect(doctorClinical).toHaveValue("1");
    await expect(doctorRegistry).toHaveValue("3");
    await expect(doctorFile).toHaveValue("2");
    await expect(receptionFile).toHaveValue("5");
  });
}

test("delegation choices use the editor's same workspace and application ceiling", async ({
  page,
}) => {
  await roleFixture(page, "en", false, {
    actorScopes: {
      "doctor/clinical": { patients: 2 },
      "doctor/patients": { patients: 5 },
      "reception/patients": { patients: 1 },
    },
  });
  await page
    .locator(".system-role-details")
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expandPermissionApplications(page);
  const doctor = page.getByRole("region", {
    name: "Doctor Workspace",
    exact: true,
  });
  const reception = page.getByRole("region", {
    name: "Reception Workspace",
    exact: true,
  });
  const clinical = doctor.getByRole("combobox", {
    name: "Clinical Workspace",
    exact: true,
  });
  const registry = doctor.getByRole("combobox", {
    name: "Patients",
    exact: true,
  });
  const receptionRegistry = reception.getByRole("combobox", {
    name: "Patients",
    exact: true,
  });
  await expect(clinical.locator('option[value="3"]')).toHaveJSProperty(
    "disabled",
    true,
  );
  await expect(registry.locator('option[value="5"]')).toHaveJSProperty(
    "disabled",
    false,
  );
  await expect(receptionRegistry.locator('option[value="2"]')).toHaveJSProperty(
    "disabled",
    true,
  );
});

async function expandPermissionWorkspaces(page: Page) {
  await expect(page.locator(".system-role-permissions")).toBeVisible();
  for (const summary of await page
    .locator(".system-role-workspace-disclosure > summary")
    .all()) {
    if ((await summary.getAttribute("aria-expanded")) === "false")
      await summary.click();
  }
}

async function expandPermissionApplications(page: Page) {
  const expandAll = page.getByRole("button", {
    name: /^(توسيع الكل|Expand All)$/,
  });
  if (await expandAll.isEnabled()) await expandAll.click();
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} permission overview expands and collapses without changing role grants`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang);
    const details = page.locator(".system-role-details");
    await expect(details).toBeVisible();
    const workspaces = details.locator(".system-role-workspace-disclosure");
    const applications = details.locator(".system-role-permission-row");
    const originalValues = await details
      .locator("select")
      .evaluateAll((selects) =>
        selects.map((select) => (select as HTMLSelectElement).value),
      );
    await expect(workspaces.first()).toBeVisible();
    await expect(
      details.locator(".system-role-workspace-disclosure[open]"),
    ).toHaveCount(0);
    await details
      .getByRole("button", {
        name: ar ? "توسيع الكل" : "Expand All",
        exact: true,
      })
      .click();
    await expect(
      details.locator(".system-role-workspace-disclosure:not([open])"),
    ).toHaveCount(0);
    await expect(applications.first()).toBeVisible();
    await details
      .getByRole("button", {
        name: ar ? "طي الكل" : "Collapse All",
        exact: true,
      })
      .click();
    await expect(
      details.locator(".system-role-workspace-disclosure[open]"),
    ).toHaveCount(0);
    expect(
      await details
        .locator("select")
        .evaluateAll((selects) =>
          selects.map((select) => (select as HTMLSelectElement).value),
        ),
    ).toEqual(originalValues);
    await page
      .locator(".system-role-navigation")
      .getByRole("button", {
        name: ar ? "ولي الأمر" : "Guardian",
        exact: true,
      })
      .click();
    await expect(
      details.getByText(
        ar
          ? "صلاحيات ثابتة للاطلاع على بيانات الأطفال المرتبطين بالحساب."
          : "Fixed read-only access to children linked to the account.",
        { exact: true },
      ),
    ).toBeVisible();
    await details
      .getByRole("button", {
        name: ar ? "توسيع الكل" : "Expand All",
        exact: true,
      })
      .click();
    await expect(details.getByRole("combobox").first()).toHaveValue("1");
    await expect(details.getByRole("combobox").first()).toBeDisabled();
    await page.locator(".system-roles").screenshot({
      path: test.info().outputPath(`role-management-${lang}.png`),
    });
    expect(writes).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} application selection disables only its own scope and survives save and reload`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang, false, {
      applications: [
        { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
        { id: "clinic", nameAr: "بيانات العيادة", nameEn: "Clinic Details" },
      ],
    });
    await expandPermissionWorkspaces(page);
    const details = page.locator(".system-role-details");
    const doctor = details.getByRole("region", {
      name: ar ? "مساحة الطبيب" : "Doctor Workspace",
      exact: true,
    });
    const registryName = { name: ar ? "المرضى" : "Patients", exact: true };
    const registry = doctor.getByRole("combobox", registryName);
    const enabled = doctor.getByRole("checkbox", registryName);
    await expect(enabled).toBeChecked();
    await expect(enabled).toBeDisabled();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await registry.selectOption("5");
    await enabled.uncheck();
    await expect(registry).toBeDisabled();
    await enabled.focus();
    await enabled.press("Space");
    await expect(enabled).toBeChecked();
    await expect(registry).toHaveValue("5");
    await enabled.uncheck();
    const administration = details.getByRole("region", {
      name: ar ? "مساحة الإدارة" : "Administration Workspace",
      exact: true,
    });
    const clinic = administration.getByRole("checkbox", {
      name: ar ? "بيانات العيادة" : "Clinic Details",
      exact: true,
    });
    await clinic.check();
    await administration.getByRole("combobox").selectOption("3");
    await clinic.uncheck();
    await clinic.check();
    await expect(administration.getByRole("combobox")).toHaveValue("3");
    await clinic.uncheck();
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body.levels).toMatchObject({ patients: 3, clinic: 0 });
    expect(writes[0].body.applicationScopes).toMatchObject({
      "doctor/patients": { patients: 0, guardians: 0, visits: 0 },
      "doctor/clinical": { patients: 3 },
      "doctor/patient-file": { patients: 3 },
      "reception/patients": { patients: 3 },
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await selectDoctorRole(page, lang);
    await expandPermissionWorkspaces(page);
    await expect(enabled).not.toBeChecked();
    await expect(clinic).not.toBeChecked();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await enabled.check();
    await expect(registry).toHaveValue("1");
    await details
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expandPermissionWorkspaces(page);
    await expect(enabled).not.toBeChecked();
    await expect.poll(() => writes.length).toBe(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: test.info().outputPath(`application-selection-${lang}-mobile.png`),
      fullPage: true,
    });
  });
}

test("new roles can select applications without exceeding the editor's scope ceiling", async ({
  page,
}) => {
  const { writes } = await roleFixture(page, "en", false, {
    actorScopes: { "doctor/patients": { patients: 2 } },
  });
  await page.getByRole("button", { name: "New Role", exact: true }).click();
  const details = page.locator(".system-role-details");
  await details
    .getByRole("textbox", { name: "Arabic Role Name", exact: true })
    .fill("دور تجريبي");
  await details
    .getByRole("textbox", { name: "English Role Name", exact: true })
    .fill("Test role");
  await expandPermissionWorkspaces(page);
  const doctor = details.getByRole("region", {
    name: "Doctor Workspace",
    exact: true,
  });
  const registry = doctor.getByRole("combobox", {
    name: "Patients",
    exact: true,
  });
  const registryEnabled = doctor.getByRole("checkbox", {
    name: "Patients",
    exact: true,
  });
  await registryEnabled.check();
  await registry.selectOption("2");
  await registryEnabled.uncheck();
  await registryEnabled.check();
  await expect(registry).toHaveValue("2");
  await expect(
    doctor.getByRole("checkbox", { name: "Clinical Workspace", exact: true }),
  ).toBeDisabled();
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationScopes).toMatchObject({
    "doctor/patients": { patients: 2, guardians: 2, visits: 2 },
    "doctor/clinical": { patients: 0 },
  });
  await expect(
    details.getByRole("heading", {
      name: "Role Permissions: Test role",
      exact: true,
    }),
  ).toBeVisible();
  await expandPermissionWorkspaces(page);
  await expect(registryEnabled).toBeChecked();
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await registryEnabled.uncheck();
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({
    path: "/api/v1/staff/system-roles/custom-role",
    body: {
      applicationScopes: {
        "doctor/patients": { patients: 0, guardians: 0, visits: 0 },
      },
    },
  });
});

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  test(`${lang} system role management has exactly four fixed roles and saves independent permissions`, async ({
    page,
  }) => {
    const { writes } = await roleFixture(page, lang);
    const navigation = page.locator(".system-role-navigation");
    await expect(navigation.getByRole("button")).toHaveCount(4);
    for (const name of ar
      ? ["طبيب", "استقبال", "مدير النظام", "ولي الأمر"]
      : ["Doctor", "Reception", "System Administrator", "Guardian"])
      await expect(
        navigation.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(
      page.getByText(ar ? "دور مخصص قديم" : "Old custom role", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: ar ? "دور جديد" : "New Role",
        exact: true,
      }),
    ).toBeVisible();
    const details = page.locator(".system-role-details");
    await expect(details.getByRole("searchbox")).toHaveCount(0);
    // Role management explains that every account inherits these permissions.
    const sharedNote = details.locator(".system-role-shared-note");
    await expect(sharedNote).toBeVisible();
    await expect(sharedNote).toContainText(
      ar
        ? "تُطبَّق صلاحيات هذا الدور المشتركة تلقائيًا على جميع حساباته، الحالية والجديدة."
        : "This role's shared permissions apply automatically to all its current and future accounts.",
    );
    // The role name is already in the card title, not repeated in the note.
    await expect(sharedNote.locator("strong")).toHaveCount(0);
    // The caption sits in the toolbar, opposite the expand/collapse actions.
    const toolbar = details.locator(".system-role-permissions-toolbar");
    await expect(toolbar).toContainText(
      ar ? "الصلاحيات حسب مساحة العمل" : "Permissions by Workspace",
    );
    await expect(
      toolbar.getByRole("button", { name: ar ? "توسيع الكل" : "Expand All" }),
    ).toBeVisible();
    await expect(
      details.getByRole("heading", {
        name: ar ? "صلاحيات التطبيقات" : "Application permissions",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      details.getByText(
        ar
          ? "صلاحيات كل تطبيق مستقلة داخل كل مساحة عمل."
          : "Each application has independent permissions in each workspace.",
        { exact: true },
      ),
    ).toHaveCount(0);
    const primaryWorkspace = details.locator(".system-role-workspace").first();
    const workspaceToggle = primaryWorkspace.locator(
      ".system-role-workspace-disclosure > summary",
    );
    // Workspace applications are single rows, like administration features.
    const primaryApplication = primaryWorkspace.getByRole("combobox", {
      includeHidden: true,
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    await expect(primaryApplication).not.toBeVisible();
    await expect(workspaceToggle).toHaveAttribute("aria-expanded", "false");
    await workspaceToggle.click();
    await expect(primaryApplication).toBeVisible();
    await expect(
      details
        .locator(".system-role-workspace")
        .nth(1)
        .locator(".system-role-permission-row")
        .first(),
    ).not.toBeVisible();
    await expect(details.getByRole("switch")).toHaveCount(0);
    await expect(
      details.getByText(
        ar
          ? "تُطبَّق صلاحيات هذا الدور تلقائيًا على جميع حساباته، الحالية والجديدة."
          : "This role's permissions apply automatically to every current and future account with this role.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await expect(
      details.getByRole("button", {
        name: ar ? "إعادة تحميل القيم المحفوظة" : "Reload saved values",
        exact: true,
      }),
    ).toHaveCount(0);
    const accountsButton = details.getByRole("button", {
      name: ar ? "الحسابات المرتبطة" : "Linked Accounts",
      exact: true,
    });
    await expect(
      details.getByText("Doctor account", { exact: true }),
    ).toHaveCount(0);
    await accountsButton.click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: طبيب" : "Linked Accounts: Doctor",
      exact: true,
    });
    await expect(
      accountsDialog.getByRole("columnheader", {
        name: ar ? "الاسم بالعربية" : "Name in Arabic",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("columnheader", {
        name: ar ? "الاسم بالانجليزية" : "Name in English",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("columnheader", {
        name: ar ? "البريد الإلكتروني" : "Email",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("columnheader", {
        name: ar ? "رقم الهاتف" : "Phone Number",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", { name: "طبيب حساب", exact: true }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", { name: "Doctor account", exact: true }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", {
        name: "doctor@example.test",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", { name: "01000000000", exact: true }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", { name: "doctor.test", exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath(`role-accounts-${lang}-desktop.png`),
      fullPage: true,
    });
    await accountsDialog
      .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
      .click();
    await expect(accountsDialog).toHaveCount(0);
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await primaryApplication.selectOption("1");
    await workspaceToggle.click();
    await expect(primaryApplication).not.toBeVisible();
    await expect(primaryApplication).toHaveValue("1");
    await workspaceToggle.focus();
    await page.keyboard.press("Enter");
    await expect(primaryApplication).toBeVisible();
    await expect(primaryApplication).toHaveValue("1");
    await accountsButton.click();
    await expect(accountsDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(accountsDialog).toHaveCount(0);
    await expect(accountsButton).toBeFocused();
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: ar ? "المرضى" : "Patients",
          exact: true,
        })
        .first(),
    ).toHaveValue("1");
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({
      path: "/api/v1/staff/system-roles/doctor",
      body: expect.objectContaining({
        version: 2,
        levels: { patients: 3 },
        applicationScopes: expect.objectContaining({
          "doctor/patients": { patients: 1, guardians: 1, visits: 1 },
        }),
      }),
    });
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: ar ? "المرضى" : "Patients",
          exact: true,
        })
        .first(),
    ).toHaveValue("1");
    await expect(
      details.getByRole("button", {
        name: ar ? "حذف" : "Delete",
        exact: true,
      }),
    ).toBeDisabled();
  });

  test(`${lang} mobile role changes and guardian permissions stay contained`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { writes, roles } = await roleFixture(page, lang);
    const navigation = page.locator(".system-role-navigation");
    await navigation
      .getByRole("button", { name: ar ? "استقبال" : "Reception", exact: true })
      .click();
    await expect(
      page.getByText(
        ar
          ? "تُطبَّق صلاحيات هذا الدور تلقائيًا على جميع حساباته، الحالية والجديدة."
          : "This role's permissions apply automatically to every current and future account with this role.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await expect(page.locator(".system-role-migration")).toHaveCount(0);
    const details = page.locator(".system-role-details");
    await expandPermissionApplications(page);
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await details
      .getByRole("combobox", {
        includeHidden: true,
        name: ar ? "المرضى" : "Patients",
        exact: true,
      })
      .first()
      .selectOption("1");
    await details
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: ar ? "المرضى" : "Patients",
          exact: true,
        })
        .first(),
    ).toHaveValue("2");
    await navigation
      .getByRole("button", { name: ar ? "ولي الأمر" : "Guardian", exact: true })
      .click();
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: ar ? "الأطفال وبياناتهم" : "Children and demographics",
          exact: true,
        })
        .first(),
    ).toHaveValue("1");
    await expect(details.getByRole("switch")).toHaveCount(0);
    await details
      .getByRole("button", {
        name: ar ? "الحسابات المرتبطة" : "Linked Accounts",
        exact: true,
      })
      .click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: ولي الأمر" : "Linked Accounts: Guardian",
      exact: true,
    });
    await expect(
      accountsDialog.getByRole("cell", {
        name: "Guardian Account",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      accountsDialog.getByRole("cell", { name: "Doctor account", exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath(`role-accounts-${lang}-mobile.png`),
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    Object.assign(
      roles.find((role) => role.id === "doctor")!,
      { assignedAccounts: [] },
    );
    await page.reload();
    await selectDoctorRole(page, lang);
    await details
      .getByRole("button", {
        name: ar ? "الحسابات المرتبطة" : "Linked Accounts",
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByText(
          ar
            ? "لا توجد حسابات مرتبطة يمكنك عرضها."
            : "No linked accounts are available to view.",
          { exact: true },
        ),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    expect(writes).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: test.info().outputPath(`system-roles-${lang}-mobile.png`),
      fullPage: true,
    });
  });
}

test("a conflicting role save retains the permission draft and reports the failure", async ({
  page,
}) => {
  await roleFixture(page, "en", true);
  await expandPermissionApplications(page);
  const details = page.locator(".system-role-details");
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await details
    .getByRole("combobox", {
      includeHidden: true,
      name: "Patients",
      exact: true,
    })
    .first()
    .selectOption("1");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    details
      .getByRole("combobox", {
        includeHidden: true,
        name: "Patients",
        exact: true,
      })
      .first(),
  ).toHaveValue("1");
  await expect(
    page
      .getByText("Role changed elsewhere. Reload saved values.", {
        exact: true,
      })
      .first(),
  ).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian permissions can be edited and saved while role identity stays protected`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang);
    await page
      .locator(".system-role-navigation")
      .getByRole("button", {
        name: ar ? "ولي الأمر" : "Guardian",
        exact: true,
      })
      .click();
    const details = page.locator(".system-role-details");
    await expandPermissionWorkspaces(page);
    for (const action of ar ? ["إغلاق", "حذف"] : ["Close", "Delete"])
      await expect(
        details.getByRole("button", { name: action, exact: true }),
      ).toHaveCount(0);
    await expect(
      details.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    await expect(
      details.getByRole("combobox", { includeHidden: true }),
    ).toHaveCount(5);
    await expect(details.getByRole("checkbox")).toHaveCount(5);
    for (const selection of await details.getByRole("checkbox").all()) {
      await expect(selection).toBeChecked();
      await expect(selection).toBeDisabled();
    }
    for (const name of ar
      ? [
          "الأطفال وبياناتهم",
          "الحجوزات والمواعيد",
          "السجل الطبي والنتائج",
          "المستندات والتصدير",
          "المدفوعات والاسترداد",
        ]
      : [
          "Children and demographics",
          "Bookings and appointments",
          "Medical records and results",
          "Documents and Export",
          "Payments and refunds",
        ]) {
      const feature = details.getByRole("combobox", {
        name,
        exact: true,
        includeHidden: true,
      });
      await expect(feature).toHaveValue("1");
      await expect(feature).toBeDisabled();
    }
    await expect(
      details.getByRole("combobox", {
        name: ar ? "المحادثات" : "Conversations",
        exact: true,
        includeHidden: true,
      }),
    ).toHaveCount(0);
    await details
      .getByRole("button", {
        name: ar ? "الحسابات المرتبطة" : "Linked Accounts",
        exact: true,
      })
      .click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: ولي الأمر" : "Linked Accounts: Guardian",
      exact: true,
    });
    await expect(
      accountsDialog.getByRole("cell", {
        name: "Guardian Account",
        exact: true,
      }),
    ).toBeVisible();
    await accountsDialog
      .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
      .click();
    await expect(accountsDialog).toHaveCount(0);
    const recordsName = ar
      ? "السجل الطبي والنتائج"
      : "Medical records and results";
    const records = details.getByRole("checkbox", {
      name: recordsName,
      exact: true,
    });
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await records.uncheck();
    await details
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expandPermissionWorkspaces(page);
    await expect(records).toBeChecked();
    expect(writes).toEqual([]);
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await records.uncheck();
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({
      path: "/api/v1/staff/system-roles/guardian",
      body: {
        version: 2,
        levels: {
          "guardian-children": 1,
          "guardian-appointments": 1,
          "guardian-records": 0,
          "guardian-documents": 1,
          "guardian-payments": 1,
        },
      },
    });
    await page.reload();
    await page
      .locator(".system-role-navigation")
      .getByRole("button", {
        name: ar ? "ولي الأمر" : "Guardian",
        exact: true,
      })
      .click();
    const features = details.getByRole("combobox", { includeHidden: true });
    await expect(features).toHaveCount(5);
    for (const feature of await features.all()) {
      await expect(feature).toHaveValue(
        (await feature.getAttribute("aria-label")) === recordsName ? "" : "1",
      );
      await expect(feature).toBeDisabled();
    }
    await expandPermissionWorkspaces(page);
    await expect(records).not.toBeChecked();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await records.check();
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].body.version).toBe(3);
    expect(writes[1].body.levels["guardian-records"]).toBe(1);
  });
}

test("guardian role editing requires guardian account management authority", async ({
  page,
}) => {
  await roleFixture(page, "en", false, { actorLevels: { guardians: 1 } });
  await page
    .locator(".system-role-navigation")
    .getByRole("button", { name: "Guardian", exact: true })
    .click();
  await expect(
    page
      .locator(".system-role-details")
      .getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
});

for (const role of [
  {
    id: "doctor",
    name: "Doctor",
    permission: "Patients",
    application: "patients",
  },
  {
    id: "assistant",
    name: "Reception",
    permission: "Patients",
    application: "patients",
  },
])
  test(`${role.name} permission changes save to the selected role and survive page reload`, async ({
    page,
  }) => {
    const { writes, roles } = await roleFixture(page, "en");
    Object.assign(
      roles.find((value) => value.id === role.id)!,
      {
        levels: { [role.application]: 0 },
      },
    );
    await page.reload();
    const navigation = page.locator(".system-role-navigation");
    await navigation
      .getByRole("button", { name: role.name, exact: true })
      .click();
    const details = page.locator(".system-role-details");
    await expect(
      details.getByRole("heading", {
        name: `Role Permissions: ${role.name}`,
        exact: true,
      }),
    ).toBeVisible();
    await expandPermissionApplications(page);
    await details.getByRole("button", { name: "Edit", exact: true }).click();
    await details
      .getByRole("checkbox", { name: role.permission, exact: true })
      .first()
      .check();
    await details
      .getByRole("combobox", {
        includeHidden: true,
        name: role.permission,
        exact: true,
      })
      .first()
      .selectOption("1");
    await details.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({
      path: `/api/v1/staff/system-roles/${role.id}`,
      body: expect.objectContaining({
        version: 2,
        levels: { [role.application]: 0 },
        applicationScopes: expect.objectContaining({
          "doctor/patients": expect.objectContaining({
            [role.application]: 1,
            visits: 1,
          }),
        }),
      }),
    });
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: role.permission,
          exact: true,
        })
        .first(),
    ).toHaveValue("1");
    await expect(details.getByRole("switch")).toHaveCount(0);
    await expect(
      details.getByRole("button", { name: "Edit", exact: true }),
    ).toBeEnabled();
    await page.reload();
    await navigation
      .getByRole("button", { name: role.name, exact: true })
      .click();
    await expect(
      details
        .getByRole("combobox", {
          includeHidden: true,
          name: role.permission,
          exact: true,
        })
        .first(),
    ).toHaveValue("1");
    await expect(details.getByRole("switch")).toHaveCount(0);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administrator permissions show maximum access without edit or closure controls`, async ({
    page,
  }) => {
    const { roles, writes } = await roleFixture(page, lang);
    const administrator = roles.find((role) => role.id === "admin")!;
    Object.assign(administrator, {
      applications: applicationDefinitions,
      levels: Object.fromEntries(
        applicationDefinitions.map((app) => [app.id, app.readOnly ? 1 : 5]),
      ),
    });
    await page.reload();
    const administratorButton = page
      .locator(".system-role-navigation")
      .getByRole("button", {
        name: lang === "ar" ? "مدير النظام" : "System Administrator",
        exact: true,
      });
    await expect(administratorButton).toHaveAttribute("aria-pressed", "true", {
      timeout: 15000,
    });
    await page.screenshot({
      path: test.info().outputPath(`default-administrator-${lang}.png`),
      fullPage: true,
    });
    const details = page.locator(".system-role-details");
    await expandPermissionApplications(page);
    await expect(
      details.getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      details.getByRole("button", {
        name: lang === "ar" ? "إغلاق" : "Close",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      details.getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      }),
    ).toHaveCount(0);
    const fields = details.getByRole("combobox", { includeHidden: true });
    expect(await fields.count()).toBeGreaterThan(20);
    for (const selection of await details.getByRole("checkbox").all()) {
      await expect(selection).toBeChecked();
      await expect(selection).toBeDisabled();
    }
    for (const app of applicationDefinitions) {
      const entries = details.getByRole("combobox", {
        name: lang === "ar" ? app.nameAr : app.nameEn,
        exact: true,
        includeHidden: true,
      });
      for (const entry of await entries.all()) {
        await expect(entry).toBeDisabled();
        await expect(entry).toHaveValue(app.readOnly ? "1" : "5");
      }
    }
    expect(writes).toEqual([]);
    roles.splice(roles.indexOf(administrator), 1);
    await page.reload();
    await expect(
      page.getByRole("heading", {
        name:
          lang === "ar"
            ? "اختر دورًا لعرض صلاحياته"
            : "Select a Role to View Its Permissions",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await page.screenshot({
      path: test.info().outputPath(`select-role-empty-${lang}.png`),
      fullPage: true,
    });
    await selectDoctorRole(page, lang);
    await expect(page.locator(".system-role-empty")).toHaveCount(0);
    await expect(page.locator(".system-role-details")).toBeVisible();
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} workspace permission rows preserve hidden grants and restrict unsupported levels`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes, roles } = await roleFixture(page, lang, false, {
      applications: [
        { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
        { id: "appointments", nameAr: "المواعيد", nameEn: "Appointments" },
        {
          id: "clinical",
          nameAr: "السجلات السريرية",
          nameEn: "Clinical records",
        },
        { id: "clinic", nameAr: "بيانات العيادة", nameEn: "Clinic Details" },
        {
          id: "report-clinical",
          nameAr: "التقارير السريرية",
          nameEn: "Clinical Reports",
          readOnly: true,
        },
      ],
      actorLevels: { patients: 3 },
    });
    Object.assign(
      roles.find((role) => role.id === "doctor")!,
      {
        levels: {
          patients: 3,
          appointments: 3,
          clinical: 5,
          clinic: 0,
          "report-clinical": 1,
        },
      },
    );
    await page.reload();
    await selectDoctorRole(page, lang);
    const details = page.locator(".system-role-details");
    await page.screenshot({
      path: test.info().outputPath(`workspaces-${lang}-collapsed.png`),
      fullPage: true,
    });
    await expandPermissionWorkspaces(page);
    const doctor = details.getByRole("region", {
      name: ar ? "مساحة الطبيب" : "Doctor Workspace",
      exact: true,
    });
    const reception = details.getByRole("region", {
      name: ar ? "مساحة الاستقبال" : "Reception Workspace",
      exact: true,
    });
    const deskTitle = ar ? "مكتب حجز وتسجيل" : "Booking and Registration Desk";
    // Every workspace application is one row with one level, as in
    // administration; no resource rows are listed under it.
    for (const [workspace, application] of [
      [doctor, ar ? "الكشف على المرضى" : "Clinical Workspace"],
      [reception, deskTitle],
      [reception, ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests"],
      [reception, ar ? "دمج المرضى" : "Merge Patient Files"],
      [reception, ar ? "المرضى" : "Patients"],
    ] as const) {
      await expect(
        workspace.getByRole("checkbox", { name: application, exact: true }),
      ).toBeVisible();
      await expect(
        workspace.getByRole("combobox", { name: application, exact: true }),
      ).toBeVisible();
    }
    for (const resource of ar
      ? ["المواعيد", "السجلات السريرية"]
      : ["Appointments", "Clinical records"])
      await expect(
        details.getByRole("combobox", {
          includeHidden: true,
          name: resource,
          exact: true,
        }),
      ).toHaveCount(0);
    await expect(
      details
        .getByRole("region", {
          name: ar ? "مساحة الإدارة" : "Administration Workspace",
          exact: true,
        })
        .getByRole("combobox", {
          name: ar ? "بيانات العيادة" : "Clinic Details",
          exact: true,
        }),
    ).toBeVisible();
    await page.screenshot({
      path: test
        .info()
        .outputPath(`workspace-applications-${lang}-collapsed.png`),
      fullPage: true,
    });
    const patients = doctor.getByRole("combobox", {
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    await expect(patients.locator("option")).toHaveText(
      ar
        ? ["الاطلاع فقط", "إدخال", "تعديل", "حذف"]
        : ["Read Only", "Create", "Edit", "Delete"],
    );
    await expect(patients.locator('option[value="4"]')).toHaveCount(0);
    await expect(patients.locator('option[value="5"]')).toBeDisabled();
    const report = details
      .getByRole("combobox", {
        includeHidden: true,
        name: ar ? "التقارير السريرية" : "Clinical Reports",
        exact: true,
      })
      .first();
    await expect(report.locator("option")).toHaveCount(4);
    await expect(report.locator('option[value="2"]')).toBeDisabled();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page.screenshot({
      path: test.info().outputPath(`workspace-permissions-${lang}-desktop.png`),
      fullPage: true,
    });
    const desk = reception.getByRole("combobox", {
      name: deskTitle,
      exact: true,
    });
    // Older per-resource grants take the application's highest level.
    await expect(desk).toHaveValue("5");
    await desk.selectOption("2");
    const patientFields = details.getByRole("combobox", {
      includeHidden: true,
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    await expect(patientFields).toHaveCount(2);
    await expect(patientFields.nth(0)).toHaveValue("3");
    await expect(patientFields.nth(1)).toHaveValue("3");
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body.levels).toEqual({
      patients: 3,
      appointments: 3,
      clinical: 5,
      clinic: 0,
      "report-clinical": 1,
    });
    expect(
      writes[0].body.applicationScopes["reception/reception"],
    ).toMatchObject({ patients: 2, appointments: 2, clinical: 2, refunds: 2 });
    expect(
      writes[0].body.applicationScopes["doctor/patient-file"],
    ).toMatchObject({ patients: 5, clinical: 5, refunds: 5 });
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expandPermissionWorkspaces(page);
    await expect(desk).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: test.info().outputPath(`workspace-permissions-${lang}-mobile.png`),
      fullPage: true,
    });
  });
}

test("an unset application stays disabled until it is selected", async ({
  page,
}) => {
  const { roles, writes } = await roleFixture(page, "en");
  Object.assign(
    roles.find((role) => role.id === "doctor")!,
    { levels: { patients: 0 } },
  );
  await page.reload();
  await selectDoctorRole(page, "en");
  await expandPermissionApplications(page);
  const details = page.locator(".system-role-details");
  const permission = details
    .getByRole("combobox", {
      includeHidden: true,
      name: "Patients",
      exact: true,
    })
    .first();
  await expect(details.getByRole("switch")).toHaveCount(0);
  await expect(permission).toHaveValue("");
  await expect(permission).toBeDisabled();
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(permission).toBeDisabled();
  await details
    .getByRole("checkbox", { name: "Patients", exact: true })
    .first()
    .check();
  await expect(permission).toBeEnabled();
  expect(writes).toEqual([]);
  await permission.selectOption("5");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.levels).toEqual({ patients: 0 });
  expect(writes[0].body.applicationScopes["doctor/patients"]).toEqual({
    patients: 5,
    guardians: 5,
    visits: 5,
  });
  await page.reload();
  await selectDoctorRole(page, "en");
  await expect(details.getByRole("switch")).toHaveCount(0);
  await expect(permission).toHaveValue("5");
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} role navigation keeps badges contained and the new role button full width`, async ({
    page,
  }) => {
    const { roles } = await roleFixture(page, lang);
    roles.push({
      ...roles[0],
      id: "custom-role",
      nameAr: "مساعد طبيب",
      nameEn: "Clinical assistant",
      assignedAccounts: [],
    });
    await page.reload();
    const table = page.locator(".system-role-navigation .admin-table");
    const badges = table.locator(".admin-status");
    const add = page.getByRole("button", {
      name: lang === "ar" ? "دور جديد" : "New Role",
      exact: true,
    });
    await expect(badges).toHaveCount(5);
    await expect(add).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const buttonBounds = (await add.boundingBox())!;
      const tableBounds = (await table.boundingBox())!;
      expect(buttonBounds.width).toBeCloseTo(tableBounds.width, 0);
      expect(buttonBounds.x).toBeCloseTo(tableBounds.x, 0);
      expect(
        await table.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      const overflowing = await badges.evaluateAll((badges) =>
        badges
          .filter((badge) => {
            const bounds = badge.getBoundingClientRect();
            const style = getComputedStyle(badge);
            const left =
              bounds.left +
              parseFloat(style.borderLeftWidth) +
              parseFloat(style.paddingLeft);
            const right =
              bounds.right -
              parseFloat(style.borderRightWidth) -
              parseFloat(style.paddingRight);
            const text = document.createRange();
            text.selectNodeContents(badge);
            return Array.from(text.getClientRects()).some(
              (rect) => rect.left < left - 1 || rect.right > right + 1,
            );
          })
          .map((badge) => badge.textContent),
      );
      expect(overflowing, `Badges with overflowing text at ${width}px`).toEqual(
        [],
      );
    }
  });

  test(`${lang} staff roles can be renamed created and deleted while administrator and guardian stay protected`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang);
    const nav = page.locator(".system-role-navigation");
    const details = page.locator(".system-role-details");
    const nameAr = ar ? "اسم الدور بالعربية" : "Arabic Role Name";
    const nameEn = ar ? "اسم الدور بالإنجليزية" : "English Role Name";
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await details
      .getByRole("textbox", { name: nameAr, exact: true })
      .fill("طبيب الأطفال");
    await details
      .getByRole("textbox", { name: nameEn, exact: true })
      .fill("Pediatrician");
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      nav.getByRole("button", {
        name: ar ? "طبيب الأطفال" : "Pediatrician",
        exact: true,
      }),
    ).toBeVisible();
    expect(writes[0].body).toMatchObject({
      nameAr: "طبيب الأطفال",
      nameEn: "Pediatrician",
    });
    for (const name of ar
      ? ["مدير النظام", "ولي الأمر"]
      : ["System Administrator", "Guardian"]) {
      await nav.getByRole("button", { name, exact: true }).click();
      for (const label of [nameAr, nameEn]) {
        const field = details.getByRole("textbox", {
          name: label,
          exact: true,
        });
        await expect(field).toBeVisible();
        await expect(field).toHaveAttribute("readonly", "");
      }
      await expect(
        details.getByRole("button", {
          name: ar ? "حذف" : "Delete",
          exact: true,
        }),
      ).toHaveCount(0);
    }
    await page
      .getByRole("button", { name: ar ? "دور جديد" : "New Role", exact: true })
      .click();
    await details
      .getByRole("textbox", { name: nameAr, exact: true })
      .fill("مساعد طبيب");
    await details
      .getByRole("textbox", { name: nameEn, exact: true })
      .fill("Clinical assistant");
    await details
      .getByRole("combobox", {
        name: ar ? "مساحة العمل" : "Workspace",
        exact: true,
      })
      .selectOption("doctor");
    await details
      .getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    const custom = nav.getByRole("button", {
      name: ar ? "مساعد طبيب" : "Clinical assistant",
      exact: true,
    });
    await expect(custom).toHaveAttribute("aria-pressed", "true");
    expect(writes[1]).toMatchObject({
      path: "/api/v1/staff/system-roles",
      body: { nameAr: "مساعد طبيب", baseRole: "doctor" },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: test.info().outputPath(`editable-role-${lang}-mobile.png`),
      fullPage: true,
    });
    await details
      .getByRole("button", {
        name: ar ? "حذف" : "Delete",
        exact: true,
      })
      .click();
    await expect(custom).toHaveCount(0);
    expect(writes[2]).toMatchObject({
      path: "/api/v1/staff/system-roles/custom-role",
      body: { version: 1 },
    });
  });
}
