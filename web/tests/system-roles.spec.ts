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
    nameEn: "Documents and export",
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
        name: lang === "ar" ? "بيانات العيادة" : "Clinic details",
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
      nameEn: "System administrator",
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
    page.locator('.system-role-navigation button[aria-pressed="true"]'),
  ).toHaveAccessibleName(
    lang === "ar" ? "مدير النظام" : "System administrator",
  );
  await expect(
    page.locator(".system-role-details").getByRole("heading", {
      name:
        lang === "ar"
          ? "صلاحيات الدور: مدير النظام"
          : "Role permissions: System administrator",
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
      name: ar ? "مساحة الطبيب" : "Doctor workspace",
      exact: true,
    });
    const reception = details.getByRole("region", {
      name: ar ? "مساحة الاستقبال" : "Reception workspace",
      exact: true,
    });
    const patientName = ar ? "المرضى" : "Patients";
    const doctorClinical = doctor
      .getByRole("combobox", { name: patientName, exact: true })
      .first();
    const doctorRegistry = doctor
      .getByRole("region", {
        name: ar ? "المرضى" : "Patients",
        exact: true,
      })
      .getByRole("combobox");
    const doctorFile = doctor
      .getByRole("region", {
        name: ar ? "ملفات المرضى" : "Patient files",
        exact: true,
      })
      .getByRole("combobox");
    const receptionFile = reception
      .getByRole("region", {
        name: ar ? "ملفات المرضى" : "Patient files",
        exact: true,
      })
      .getByRole("combobox");
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await doctorClinical.selectOption("1");
    await expect(doctorRegistry).toHaveValue("3");
    await doctorFile.selectOption("2");
    await receptionFile.selectOption("4");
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
      "doctor/clinical": { patients: 1 },
      "doctor/patients": { patients: 3 },
      "doctor/patient-file": { patients: 2 },
      "reception/patient-file": { patients: 4 },
      "reception/patients": { patients: 3 },
    });
    await page.reload();
    await selectDoctorRole(page, lang);
    await expandPermissionApplications(page);
    await expect(doctorClinical).toHaveValue("1");
    await expect(doctorRegistry).toHaveValue("3");
    await expect(doctorFile).toHaveValue("2");
    await expect(receptionFile).toHaveValue("4");
  });
}

test("delegation choices use the editor's same workspace and application ceiling", async ({
  page,
}) => {
  await roleFixture(page, "en", false, {
    actorScopes: {
      "doctor/clinical": { patients: 2 },
      "doctor/patients": { patients: 4 },
      "reception/patients": { patients: 1 },
    },
  });
  await expandPermissionApplications(page);
  await page
    .locator(".system-role-details")
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const doctor = page.getByRole("region", {
    name: "Doctor workspace",
    exact: true,
  });
  const reception = page.getByRole("region", {
    name: "Reception workspace",
    exact: true,
  });
  const clinical = doctor
    .getByRole("region", { name: "Clinical workspace", exact: true })
    .getByRole("combobox");
  const registry = doctor
    .getByRole("region", { name: "Patients", exact: true })
    .getByRole("combobox");
  const receptionRegistry = reception
    .getByRole("region", { name: "Patients", exact: true })
    .getByRole("combobox");
  await expect(clinical.locator('option[value="3"]')).toHaveJSProperty(
    "disabled",
    true,
  );
  await expect(registry.locator('option[value="4"]')).toHaveJSProperty(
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
    name: /^(توسيع الكل|Expand all)$/,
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
    const applications = details.locator(".system-role-application-disclosure");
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
        name: ar ? "توسيع الكل" : "Expand all",
        exact: true,
      })
      .click();
    await expect(
      details.locator(".system-role-workspace-disclosure:not([open])"),
    ).toHaveCount(0);
    await expect(
      details.locator(".system-role-application-disclosure:not([open])"),
    ).toHaveCount(0);
    await expect(applications.first()).toBeVisible();
    await details
      .getByRole("button", {
        name: ar ? "طي الكل" : "Collapse all",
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
        name: ar ? "توسيع الكل" : "Expand all",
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
        { id: "clinic", nameAr: "بيانات العيادة", nameEn: "Clinic details" },
      ],
    });
    await expandPermissionWorkspaces(page);
    const details = page.locator(".system-role-details");
    const doctor = details.getByRole("region", {
      name: ar ? "مساحة الطبيب" : "Doctor workspace",
      exact: true,
    });
    const registry = doctor.getByRole("region", {
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    await registry.locator("summary").click();
    const enabled = registry.getByRole("checkbox");
    await expect(enabled).toBeChecked();
    await expect(enabled).toBeDisabled();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await registry.getByRole("combobox").selectOption("4");
    await enabled.uncheck();
    await expect(registry.getByRole("combobox")).toBeDisabled();
    await expect(registry.locator("summary")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await enabled.focus();
    await enabled.press("Space");
    await expect(enabled).toBeChecked();
    await expect(registry.getByRole("combobox")).toHaveValue("4");
    await enabled.uncheck();
    const administration = details.getByRole("region", {
      name: ar ? "مساحة الإدارة" : "Administration workspace",
      exact: true,
    });
    const clinic = administration.getByRole("checkbox", {
      name: ar ? "بيانات العيادة" : "Clinic details",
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
    await registry.locator("summary").click();
    await expect(enabled).not.toBeChecked();
    await expect(clinic).not.toBeChecked();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await enabled.check();
    await expect(registry.getByRole("combobox")).toHaveValue("1");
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
  await page.getByRole("button", { name: "New role", exact: true }).click();
  const details = page.locator(".system-role-details");
  await details
    .getByRole("textbox", { name: "Arabic role name", exact: true })
    .fill("دور تجريبي");
  await details
    .getByRole("textbox", { name: "English role name", exact: true })
    .fill("Test role");
  await expandPermissionWorkspaces(page);
  const doctor = details.getByRole("region", {
    name: "Doctor workspace",
    exact: true,
  });
  const registry = doctor.getByRole("region", {
    name: "Patients",
    exact: true,
  });
  await registry.locator("summary").click();
  await registry.getByRole("checkbox").check();
  await registry.getByRole("combobox").selectOption("2");
  await registry.getByRole("checkbox").uncheck();
  await registry.getByRole("checkbox").check();
  await expect(registry.getByRole("combobox")).toHaveValue("2");
  await expect(
    doctor
      .getByRole("region", { name: "Clinical workspace", exact: true })
      .getByRole("checkbox"),
  ).toBeDisabled();
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationScopes).toMatchObject({
    "doctor/patients": { patients: 2, guardians: 0, visits: 0 },
    "doctor/clinical": { patients: 0 },
  });
  await expect(
    details.getByRole("heading", {
      name: "Role permissions: Test role",
      exact: true,
    }),
  ).toBeVisible();
  await expandPermissionWorkspaces(page);
  await expect(registry.getByRole("checkbox")).toBeChecked();
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await registry.getByRole("checkbox").uncheck();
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
      : ["Doctor", "Reception", "System administrator", "Guardian"])
      await expect(
        navigation.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    await expect(
      page.getByText(ar ? "دور مخصص قديم" : "Old custom role", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: ar ? "دور جديد" : "New role",
        exact: true,
      }),
    ).toBeVisible();
    const details = page.locator(".system-role-details");
    await expect(details.getByRole("searchbox")).toHaveCount(0);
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
    await expect(
      primaryWorkspace.locator(".system-role-application").first(),
    ).not.toBeVisible();
    await expect(workspaceToggle).toHaveAttribute("aria-expanded", "false");
    await workspaceToggle.click();
    await expect(
      primaryWorkspace.locator(".system-role-application").first(),
    ).toBeVisible();
    await expect(
      details
        .locator(".system-role-workspace")
        .nth(1)
        .locator(".system-role-application")
        .first(),
    ).not.toBeVisible();
    const primaryApplication = details
      .locator(".system-role-application")
      .first();
    await expect(
      primaryApplication.locator("select").first(),
    ).not.toBeVisible();
    const applicationToggle = primaryApplication.locator("summary");
    await expect(applicationToggle).toHaveAttribute("aria-expanded", "false");
    await applicationToggle.click();
    await expect(primaryApplication.locator("select").first()).toBeVisible();
    await expect(
      details
        .locator(".system-role-application")
        .nth(1)
        .locator("select")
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
      name: ar ? "الحسابات المرتبطة" : "Linked accounts",
      exact: true,
    });
    await expect(
      details.getByText("Doctor account", { exact: true }),
    ).toHaveCount(0);
    await accountsButton.click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: طبيب" : "Linked accounts: Doctor",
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
        name: ar ? "رقم الهاتف" : "Phone number",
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
    await details
      .getByRole("combobox", {
        includeHidden: true,
        name: ar ? "المرضى" : "Patients",
        exact: true,
      })
      .first()
      .selectOption("1");
    await applicationToggle.click();
    await expect(
      primaryApplication.locator("select").first(),
    ).not.toBeVisible();
    await expect(primaryApplication.locator("select").first()).toHaveValue("1");
    await applicationToggle.focus();
    await page.keyboard.press("Enter");
    await expect(primaryApplication.locator("select").first()).toBeVisible();
    await expect(primaryApplication.locator("select").first()).toHaveValue("1");
    await workspaceToggle.click();
    await expect(primaryApplication).not.toBeVisible();
    await expect(primaryApplication.locator("select").first()).toHaveValue("1");
    await workspaceToggle.focus();
    await page.keyboard.press("Enter");
    await expect(primaryApplication.locator("select").first()).toBeVisible();
    await expect(applicationToggle).toHaveAttribute("aria-expanded", "true");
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
          "doctor/clinical": expect.objectContaining({ patients: 1 }),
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
        name: ar ? "الحسابات المرتبطة" : "Linked accounts",
        exact: true,
      })
      .click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: ولي الأمر" : "Linked accounts: Guardian",
      exact: true,
    });
    await expect(
      accountsDialog.getByRole("cell", {
        name: "Guardian account",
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
        name: ar ? "الحسابات المرتبطة" : "Linked accounts",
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
          "Documents and export",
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
        name: ar ? "الحسابات المرتبطة" : "Linked accounts",
        exact: true,
      })
      .click();
    const accountsDialog = page.getByRole("dialog", {
      name: ar ? "الحسابات المرتبطة: ولي الأمر" : "Linked accounts: Guardian",
      exact: true,
    });
    await expect(
      accountsDialog.getByRole("cell", {
        name: "Guardian account",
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
        name: `Role permissions: ${role.name}`,
        exact: true,
      }),
    ).toBeVisible();
    await expandPermissionApplications(page);
    await details.getByRole("button", { name: "Edit", exact: true }).click();
    await details
      .locator(".system-role-application")
      .first()
      .getByRole("checkbox")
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
          "doctor/clinical": expect.objectContaining({
            [role.application]: 1,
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
        name: lang === "ar" ? "مدير النظام" : "System administrator",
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
            : "Select a role to view its permissions",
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
        { id: "clinic", nameAr: "بيانات العيادة", nameEn: "Clinic details" },
        {
          id: "report-clinical",
          nameAr: "التقارير السريرية",
          nameEn: "Clinical reports",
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
          clinical: 4,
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
    await expect(
      details
        .getByRole("region", {
          name: ar ? "مساحة الطبيب" : "Doctor workspace",
          exact: true,
        })
        .getByRole("region", {
          name: ar ? "الكشف على المرضى" : "Clinical workspace",
          exact: true,
        }),
    ).toBeVisible();
    await expect(
      details
        .getByRole("region", {
          name: ar ? "مساحة الاستقبال" : "Reception workspace",
          exact: true,
        })
        .getByRole("region", {
          name: ar ? "مكتب حجز وتسجيل" : "Booking and registration desk",
          exact: true,
        }),
    ).toBeVisible();
    for (const title of ar
      ? ["طلبات حجز المتابعة", "دمج المرضى"]
      : ["Follow-up booking requests", "Merge patient files"])
      await expect(
        details
          .getByRole("region", {
            name: ar ? "مساحة الاستقبال" : "Reception workspace",
            exact: true,
          })
          .getByRole("region", { name: title, exact: true }),
      ).toBeVisible();
    await page.screenshot({
      path: test
        .info()
        .outputPath(`workspace-applications-${lang}-collapsed.png`),
      fullPage: true,
    });
    await expandPermissionApplications(page);
    for (const [workspace, application] of ar
      ? [
          ["مساحة الطبيب", "السجلات السريرية"],
          ["مساحة الاستقبال", "المرضى"],
          ["مساحة الإدارة", "بيانات العيادة"],
        ]
      : [
          ["Doctor workspace", "Clinical records"],
          ["Reception workspace", "Patients"],
          ["Administration workspace", "Clinic details"],
        ]) {
      await expect(
        details
          .getByRole("region", { name: workspace, exact: true })
          .getByRole("combobox", {
            includeHidden: true,
            name: application,
            exact: true,
          })
          .first(),
      ).toBeVisible();
    }
    const patients = details
      .getByRole("combobox", {
        includeHidden: true,
        name: ar ? "المرضى" : "Patients",
        exact: true,
      })
      .first();
    await expect(patients.locator("option")).toHaveText(
      ar
        ? ["الاطلاع فقط", "إدخال", "تعديل", "فتح", "حذف"]
        : ["Read only", "Create", "Edit", "Reopen", "Delete"],
    );
    await expect(patients.locator('option[value="4"]')).toBeDisabled();
    await expect(patients.locator('option[value="5"]')).toBeDisabled();
    const report = details
      .getByRole("combobox", {
        includeHidden: true,
        name: ar ? "التقارير السريرية" : "Clinical reports",
        exact: true,
      })
      .first();
    await expect(report.locator("option")).toHaveCount(5);
    await expect(report.locator('option[value="2"]')).toBeDisabled();
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page.screenshot({
      path: test.info().outputPath(`workspace-permissions-${lang}-desktop.png`),
      fullPage: true,
    });
    const deskTitle = ar ? "مكتب حجز وتسجيل" : "Booking and registration desk";
    await expect(
      details.getByRole("region", { name: deskTitle, exact: true }),
    ).toBeVisible();
    await expect(
      details.getByRole("region", {
        name: ar ? "مساحة الطبيب" : "Doctor workspace",
        exact: true,
      }),
    ).toBeVisible();
    await details
      .getByRole("region", {
        name: ar ? "مساحة الاستقبال" : "Reception workspace",
        exact: true,
      })
      .getByRole("region", { name: deskTitle, exact: true })
      .getByRole("combobox", {
        name: ar ? "المرضى" : "Patients",
        exact: true,
      })
      .selectOption("2");
    await expandPermissionWorkspaces(page);
    const patientFields = details.getByRole("combobox", {
      includeHidden: true,
      name: ar ? "المرضى" : "Patients",
      exact: true,
    });
    await expect(patientFields).toHaveCount(9);
    const values = await patientFields.evaluateAll((fields) =>
      fields.map((field) => (field as HTMLSelectElement).value),
    );
    expect(values.filter((value) => value === "2")).toHaveLength(1);
    expect(values.filter((value) => value === "3")).toHaveLength(8);
    await expect(
      details
        .getByRole("region", {
          name: ar ? "مساحة الطبيب" : "Doctor workspace",
          exact: true,
        })
        .getByRole("region", {
          name: ar ? "ملفات المرضى" : "Patient files",
          exact: true,
        }),
    ).toBeVisible();
    await details
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body.levels).toEqual({
      patients: 3,
      appointments: 3,
      clinical: 4,
      clinic: 0,
      "report-clinical": 1,
    });
    expect(
      writes[0].body.applicationScopes["reception/reception"],
    ).toMatchObject({ patients: 2, appointments: 3 });
    expect(
      writes[0].body.applicationScopes["doctor/patient-file"],
    ).toMatchObject({ patients: 3, clinical: 4 });
    await details
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    await details
      .getByRole("region", {
        name: ar ? "مساحة الاستقبال" : "Reception workspace",
        exact: true,
      })
      .locator(".system-role-workspace-disclosure > summary")
      .click();
    await details
      .getByRole("region", { name: deskTitle, exact: true })
      .locator("summary")
      .click();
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
    .locator(".system-role-application")
    .first()
    .getByRole("checkbox")
    .check();
  await expect(permission).toBeEnabled();
  expect(writes).toEqual([]);
  await permission.selectOption("5");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.levels).toEqual({ patients: 0 });
  expect(writes[0].body.applicationScopes["doctor/clinical"].patients).toBe(5);
  await page.reload();
  await selectDoctorRole(page, "en");
  await expect(details.getByRole("switch")).toHaveCount(0);
  await expect(permission).toHaveValue("5");
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} staff roles can be renamed created and deleted while administrator and guardian stay protected`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await roleFixture(page, lang);
    const nav = page.locator(".system-role-navigation");
    const details = page.locator(".system-role-details");
    const nameAr = ar ? "اسم الدور بالعربية" : "Arabic role name";
    const nameEn = ar ? "اسم الدور بالإنجليزية" : "English role name";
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
      : ["System administrator", "Guardian"]) {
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
      .getByRole("button", { name: ar ? "دور جديد" : "New role", exact: true })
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
