import { expect, test, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  {
    lang = "en",
    canReadRoles = true,
    catalogsFail = false,
    conflict = false,
    configuredScopes = false,
    canManage,
  }: {
    lang?: "ar" | "en";
    canReadRoles?: boolean;
    catalogsFail?: boolean;
    conflict?: boolean;
    configuredScopes?: boolean;
    canManage?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const writes: { path: string; body: any }[] = [];
  const reads: string[] = [];
  const applications = [
    { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
    { id: "team", nameAr: "فريق العيادة", nameEn: "Clinic Team" },
  ];
  const roles = [
    { id: "doctor", nameAr: "طبيب", nameEn: "Doctor", levels: { patients: 3 } },
    {
      id: "assistant",
      nameAr: "استقبال",
      nameEn: "Reception",
      levels: { patients: 1 },
    },
    {
      id: "admin",
      nameAr: "مدير النظام",
      nameEn: "System Administrator",
      levels: { patients: 5, team: 5 },
    },
    { id: "guardian", nameAr: "ولي الأمر", nameEn: "Guardian", levels: {} },
  ].map((role) => ({
    ...role,
    description: "",
    configured: true,
    version: 2,
    applications,
    assignedAccounts: [],
  }));
  const target = {
    id: "target",
    name: "Nour",
    nameEn: "",
    username: "nour",
    phone: "01011111111",
    portal: "staff",
    workspaceRole: "assistant",
    active: true,
    permissions: ["patients.read"],
    accessVersion: 3,
    ...(canManage === undefined ? {} : { canManage }),
    applicationAccess: {
      managed: true,
      version: 3,
      roleId: "assistant",
      roleName: "Reception",
      overrides: {},
      levels: { patients: 1 },
    },
  };
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let data: any = [];
    if (request.method() === "GET") {
      reads.push(path);
      if (path.endsWith("/system-role-options")) {
        if (catalogsFail)
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Role choices unavailable",
              },
            },
          });
        data = roles
          .filter((role) => role.id !== "guardian")
          .map((role) => ({
            id: role.id,
            nameAr: role.nameAr,
            nameEn: role.nameEn,
            baseRole: (role as any).baseRole || role.id,
          }));
      } else if (
        path.endsWith("/system-roles") ||
        path.endsWith("/access-roles")
      ) {
        if (!canReadRoles || catalogsFail)
          return route.fulfill({
            status: 403,
            json: {
              error: { code: "forbidden", message: "Roles unavailable" },
            },
          });
        data = roles;
      } else if (path.endsWith("/access-applications")) {
        if (catalogsFail)
          return route.fulfill({
            status: 503,
            json: {
              error: { code: "unavailable", message: "Catalog unavailable" },
            },
          });
        data = applications;
      } else if (path.endsWith("/setup"))
        data = { required: false, development: true };
      else if (path.endsWith("/auth/me"))
        data = {
          actor: {
            id: "manager",
            name: "Manager",
            portal: "staff",
            workspaceRole: "admin",
            permissions: ["*"],
            applicationLevels: {
              team: 5,
              administrators: 5,
              roles: canReadRoles ? 5 : 0,
              patients: 5,
            },
            ...(configuredScopes
              ? {
                  applicationScopesConfigured: true,
                  applicationScopes: { "doctor/patients": { patients: 5 } },
                  applicationBaseLevels: {
                    team: 5,
                    administrators: 5,
                    roles: 5,
                    patients: 5,
                  },
                }
              : {}),
          },
          csrf: "fixture",
        };
      else if (path.endsWith("/public/clinic"))
        data = { clinic: { nameEn: "Test clinic" }, policies: [] };
      else if (path.endsWith("/users")) data = [target];
      else if (path.endsWith("/data-access"))
        data = {
          applicationId: url.searchParams.get("applicationId"),
          resourceType: "user",
          resourceId: "target",
          version: 0,
          closed: false,
          canClose: true,
          canOpen: false,
        };
      else if (path.endsWith("/application-access"))
        data = openApplicationStates(["*"]);
    } else {
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (path.endsWith("/access")) {
        if (conflict)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Changed elsewhere; refresh before saving.",
              },
            },
          });
        Object.assign(target, body, {
          accessVersion: target.accessVersion + 1,
        });
        target.applicationAccess.version = target.accessVersion;
        data = { updated: true };
      } else if (path.endsWith("/temporary-password"))
        data = {
          temporaryPassword: "synthetic-only",
          expiresAt: "2026-11-01T10:00:00Z",
        };
      else data = { id: "new-account" };
    }
    await route.fulfill({ json: { data } });
  });
  return { writes, reads, target, roles };
}

function createCard(page: Page) {
  return page.locator(".account-access-new");
}

async function toRoleStep(
  page: Page,
  name = "New staff member",
  username = "new.staff",
  ar = false,
) {
  const card = createCard(page);
  await card.locator('input[name="name"]').fill(name);
  await card.locator('input[name="username"]').fill(username);
  await card
    .getByRole("button", { name: ar ? "التالي" : "Next", exact: true })
    .click();
  await expect(card.locator('select[name="workspaceRole"]')).toBeVisible();
  return card;
}

async function selectedCard(page: Page, _lang: "ar" | "en" = "en") {
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  return page.locator(".account-access-details");
}

async function inheritedPatients(card: Locator, ar = false) {
  const expand = card.getByRole("button", {
    name: ar ? "توسيع الكل" : "Expand All",
    exact: true,
  });
  if (await expand.isEnabled()) await expand.click();
  return card
    .getByRole("region", {
      name: ar ? "مساحة الطبيب" : "Doctor Workspace",
      exact: true,
    })
    .getByRole("combobox", {
      name: ar ? "الكشف على المرضى" : "Clinical Workspace",
      exact: true,
    });
}

for (const lang of ["ar", "en"] as const)
  for (const configured of [false, true])
    test(`${lang} saved account grouped preview preserves ${configured ? "configured zero" : "seeded legacy"} levels before editing`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const { roles, writes } = await fixture(page, { lang });
      Object.assign(
        roles[1],
        configured
          ? {
              applicationScopesConfigured: true,
              applicationScopes: {
                "doctor/clinical": { patients: 0 },
                "doctor/patients": { patients: 2 },
                "reception/patients": { patients: 4 },
              },
            }
          : { applicationScopesConfigured: false },
      );
      await page.goto("/staff/admin/team?section=accounts");
      const card = await selectedCard(page, lang);
      const preview = card.locator(".system-role-permissions");
      await expect(preview).toBeVisible();
      await expect(card.locator('input[name="name"]')).toBeDisabled();
      const patients = await inheritedPatients(card, ar);
      await expect(patients).toHaveValue(configured ? "" : "1");
      await expect(patients).toBeDisabled();
      if (configured) {
        const clinical = card
          .getByRole("region", {
            name: ar ? "مساحة الطبيب" : "Doctor Workspace",
            exact: true,
          })
          .getByRole("checkbox", {
            name: ar ? "الكشف على المرضى" : "Clinical Workspace",
            exact: true,
          });
        await expect(clinical).not.toBeChecked();
        await expect(clinical).toBeDisabled();
        await expect(patients.locator("option:checked")).toHaveText(
          ar ? "اختر الصلاحية" : "Choose Permission",
        );
        await expect(
          card
            .getByRole("region", {
              name: ar ? "مساحة الطبيب" : "Doctor Workspace",
              exact: true,
            })
            .getByRole("combobox", {
              name: ar ? "المرضى" : "Patients",
              exact: true,
            }),
        ).toHaveValue("2");
        await expect(
          card
            .getByRole("region", {
              name: ar ? "مساحة الاستقبال" : "Reception Workspace",
              exact: true,
            })
            .getByRole("combobox", {
              name: ar ? "المرضى" : "Patients",
              exact: true,
            }),
        ).toHaveValue("4");
      }
      for (const control of await preview
        .locator("select, input[type=checkbox]")
        .all())
        await expect(control).toBeDisabled();
      await card
        .getByRole("button", {
          name: ar ? "طي الكل" : "Collapse All",
          exact: true,
        })
        .click();
      await expect(patients).not.toBeVisible();
      await inheritedPatients(card, ar);
      await expect(patients).toBeVisible();
      await page.screenshot({
        path: test
          .info()
          .outputPath(
            `account-grouped-preview-${lang}-${configured ? "configured" : "seeded"}.png`,
          ),
        fullPage: true,
      });
      await card
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await expect(patients).toBeDisabled();
      expect(writes).toHaveLength(0);
    });

for (const lang of ["ar", "en"] as const) {
  for (const canManage of [true, false]) {
    test(`${lang} server account management decision ${canManage} survives administration projection`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width: ar ? 390 : 1440, height: 950 });
      const { writes } = await fixture(page, {
        lang,
        configuredScopes: true,
        canManage,
      });
      await page.goto("/staff/admin/team?section=accounts");
      const card = await selectedCard(page, lang);
      const edit = card.getByRole("button", {
        name: ar ? "تعديل" : "Edit",
        exact: true,
      });
      const deactivate = card.getByRole("button", {
        name: ar ? "إيقاف الحساب" : "Deactivate Account",
        exact: true,
      });
      const credential = card.getByText(
        ar ? "إعادة إصدار كلمة مرور مؤقتة" : "Reissue Temporary Password",
        { exact: true },
      );
      if (canManage) {
        await expect(edit).toBeEnabled();
        await expect(deactivate).toBeEnabled();
        await credential.click();
        await expect(
          card.getByRole("button", {
            name: ar ? "إصدار كلمة المرور" : "Issue Password",
            exact: true,
          }),
        ).toBeEnabled();
        await edit.click();
        await card.locator('input[data-phone-name="phone"]').fill("01022222222");
        await card
          .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
          .first()
          .click();
        await expect.poll(() => writes.length).toBe(1);
        expect(writes[0].body).toMatchObject({
          phone: "+20 1022222222",
          accessVersion: 3,
        });
      } else {
        await expect(edit).toBeDisabled();
        await expect(deactivate).toHaveCount(0);
        await expect(credential).toHaveCount(0);
        expect(writes).toHaveLength(0);
      }
    });
  }
}

test("account role preview shows independently saved workspace and application levels", async ({
  page,
}) => {
  const { roles } = await fixture(page);
  Object.assign(roles[0], {
    applicationScopesConfigured: true,
    applicationScopes: {
      "doctor/clinical": { patients: 1 },
      "doctor/patients": { patients: 2 },
      "reception/patients": { patients: 4 },
    },
  });
  await page.goto("/staff/admin/team?section=new");
  const card = await toRoleStep(page);
  await card
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption("doctor");
  await expect(card.locator(".system-role-permissions")).toBeVisible();
  await card.getByRole("button", { name: "Expand All", exact: true }).click();
  const doctor = card.getByRole("region", {
    name: "Doctor Workspace",
    exact: true,
  });
  const reception = card.getByRole("region", {
    name: "Reception Workspace",
    exact: true,
  });
  await expect(
    doctor.getByRole("combobox", { name: "Clinical Workspace", exact: true }),
  ).toHaveValue("1");
  await expect(
    doctor.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("2");
  await expect(
    reception.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("4");
  for (const input of await card
    .locator(".system-role-permissions select")
    .all())
    await expect(input).toBeDisabled();
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} clinic account inherits the selected fixed role without per-account permissions`, async ({
    page,
  }) => {
    const { writes } = await fixture(page, { lang });
    await page.goto("/staff/admin/team?section=new");
    const card = await toRoleStep(
      page,
      "New doctor",
      "new.doctor",
      lang === "ar",
    );
    const role = card.getByRole("combobox", {
      name: lang === "ar" ? "الدور" : "Role",
      exact: true,
    });
    await expect(role.locator("option")).toHaveText(
      lang === "ar"
        ? ["طبيب", "استقبال", "مدير النظام"]
        : ["Doctor", "Reception", "System Administrator"],
    );
    await expect(
      card.getByText(
        lang === "ar"
          ? "تُطبَّق صلاحيات هذا الدور المشتركة تلقائيًا على جميع حساباته، الحالية والجديدة."
          : "This role's shared permissions apply automatically to all its current and future accounts.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await role.selectOption("doctor");
    const patients = await inheritedPatients(card, lang === "ar");
    await expect(patients).toHaveValue("3");
    await expect(patients).toBeDisabled();
    await expect(card.locator('select[name="accessRole"]')).toHaveCount(0);
    await expect(
      card.getByRole("link", {
        name: lang === "ar" ? "إدارة الأدوار" : "Role Management",
        exact: true,
      }),
    ).toHaveCount(0);
    const captionText =
      lang === "ar" ? "الصلاحيات حسب مساحة العمل" : "Permissions by Workspace";
    // The shared-permission explanation now lives in role management.
    await expect(card.getByText(captionText, { exact: true })).toHaveCount(0);
    await card
      .getByRole("button", {
        name: lang === "ar" ? "إنشاء الحساب" : "Create Account",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      portal: "staff",
      workspaceRole: "doctor",
      name: "New doctor",
      username: "new.doctor",
    });
    expect(writes[0].body).not.toHaveProperty("applicationAccess");
    expect(writes[0].body).not.toHaveProperty("permissions");
  });

test("legacy administrator creation opens unified role choices", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/staff/admin/administrators?section=new");
  await expect(page).toHaveURL(/\/staff\/admin\/team\?section=new$/);
  const role = (await toRoleStep(page)).getByRole("combobox", {
    name: "Role",
    exact: true,
  });
  await expect(role.locator("option")).toHaveText([
    "Doctor",
    "Reception",
    "System Administrator",
  ]);
  await expect(role).toHaveValue("assistant");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} custom staff roles are selectable for new and existing accounts`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { roles, writes } = await fixture(page, {
      lang,
      canReadRoles: false,
    });
    roles.push({
      ...roles[0],
      id: "custom-role",
      nameAr: "المساعد الطبي",
      nameEn: "Clinical assistant",
      levels: { patients: 2 },
      baseRole: "doctor",
    } as any);
    await page.goto("/staff/admin/team?section=new");
    let card = await toRoleStep(
      page,
      "Custom staff member",
      "custom.staff",
      ar,
    );
    const name = ar ? "الدور" : "Role";
    await card
      .getByRole("combobox", { name, exact: true })
      .selectOption("custom-role");
    await expect(card.getByRole("combobox", { name, exact: true })).toHaveValue(
      "custom-role",
    );
    await expect(
      card.getByRole("combobox", {
        name: ar ? "المرضى" : "Patients",
        exact: true,
      }),
    ).toHaveCount(0);
    await card
      .getByRole("button", {
        name: ar ? "إنشاء الحساب" : "Create Account",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      workspaceRole: "doctor",
      systemRoleId: "custom-role",
    });
    await page.goto("/staff/admin/team?section=accounts");
    card = await selectedCard(page, lang);
    await card
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await card
      .getByRole("combobox", { name, exact: true })
      .selectOption("custom-role");
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].body).toMatchObject({
      workspaceRole: "doctor",
      systemRoleId: "custom-role",
      accessVersion: 3,
    });
  });

test("account identity changes retain access version and never submit permission overrides", async ({
  page,
}) => {
  const { writes, target, roles } = await fixture(page);
  await page.goto("/staff/admin/team?section=accounts");
  let card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(await inheritedPatients(card)).toBeDisabled();
  await expect(card.locator('select[name="accessRole"]')).toHaveCount(0);
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    accessVersion: 3,
    phone: "+20 1022222222",
    workspaceRole: "assistant",
  });
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
  expect(writes[0].body).not.toHaveProperty("permissions");
  roles[1].levels.patients = 3;
  target.applicationAccess.levels.patients = 3;
  target.accessVersion = 5;
  card = page.locator(".account-access-details");
  await page.reload();
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  await expect(await inheritedPatients(card)).toHaveValue("3");
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[data-phone-name="phone"]').fill("01033333333");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body).toMatchObject({
    accessVersion: 5,
    phone: "+20 1033333333",
    workspaceRole: "assistant",
  });
  expect(writes[1].body).not.toHaveProperty("applicationAccess");
  expect(writes[1].body).not.toHaveProperty("permissions");
});

test("a custom account retains its role identity while assignment catalogs are unavailable", async ({
  page,
}) => {
  const { target, writes } = await fixture(page, {
    canReadRoles: false,
    catalogsFail: true,
  });
  Object.assign(target, {
    systemRoleId: "custom-role",
    roleNameAr: "المساعد الطبي",
    roleNameEn: "Clinical assistant",
    workspaceRole: "doctor",
  });
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    card.getByRole("combobox", { name: "Role", exact: true }),
  ).toHaveValue("custom-role");
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    workspaceRole: "doctor",
    systemRoleId: "custom-role",
    phone: "+20 1022222222",
  });
});

test("account managers without role access can create and edit identities while catalogs fail", async ({
  page,
}) => {
  const { writes, reads } = await fixture(page, {
    canReadRoles: false,
    catalogsFail: true,
  });
  await page.goto("/staff/admin/team?section=new");
  const create = await toRoleStep(page, "Reception person", "reception.person");
  await create
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body).not.toHaveProperty("applicationAccess");
  expect(
    reads.filter((path) => /\/(system-roles|access-roles)$/.test(path)),
  ).toEqual([]);
});

test("existing accounts automatically inherit shared permissions even while raw legacy grants remain stored", async ({
  page,
}) => {
  const { writes, target } = await fixture(page);
  target.permissions = ["patients.read", "growth.manage"];
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await expect(
    card.getByText("Legacy custom permissions", { exact: true }),
  ).toHaveCount(0);
  const patients = await inheritedPatients(card);
  await expect(patients).toHaveValue("1");
  await expect(patients).toBeDisabled();
  await expect(
    card.getByRole("button", {
      name: "Convert to application levels",
      exact: true,
    }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
  expect(writes[0].body).not.toHaveProperty("permissions");
  expect(target.permissions).toEqual(["patients.read", "growth.manage"]);
});

test("automatically assigned administrator membership stays selected during identity edits", async ({
  page,
}) => {
  const { target, writes } = await fixture(page);
  target.workspaceRole = "admin";
  target.permissions = ["users.manage", "settings.manage"];
  Object.assign(target.applicationAccess, {
    roleId: "admin",
    roleName: "System Administrator",
    levels: { patients: 5, team: 5 },
  });
  await page.goto("/staff/admin/administrators?section=accounts");
  const card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  const role = card.getByRole("combobox", { name: "Role", exact: true });
  await expect(role).toHaveValue("admin");
  await expect(role.locator("option")).toHaveText(["System Administrator"]);
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    workspaceRole: "admin",
    accessVersion: 3,
  });
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
});

test("account effective permissions remain read only when the shared role catalog is unavailable", async ({
  page,
}) => {
  const { reads, target } = await fixture(page, { canReadRoles: false });
  target.permissions = ["*"];
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  const patients = card.getByRole("combobox", {
    name: "Patients",
    exact: true,
  });
  await expect(patients).toHaveValue("1");
  await expect(patients).toBeDisabled();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(patients).toBeDisabled();
  await expect(
    card.getByRole("link", { name: "Role Management", exact: true }),
  ).toHaveCount(0);
  expect(
    reads.filter((path) => /\/(system-roles|access-roles)$/.test(path)),
  ).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} unavailable role catalog never presents the current account permissions as a different role`, async ({
    page,
  }) => {
    await fixture(page, { lang, canReadRoles: false });
    await page.goto("/staff/admin/team?section=accounts");
    const card = await selectedCard(page, lang);
    await card
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    const role = card.getByRole("combobox", {
      name: lang === "ar" ? "الدور" : "Role",
      exact: true,
    });
    const patients = card.getByRole("combobox", {
      name: lang === "ar" ? "المرضى" : "Patients",
      exact: true,
    });
    await expect(patients).toHaveValue("1");
    await role.selectOption("doctor");
    await expect(patients).toHaveCount(0);
    await expect(
      card.getByText(
        lang === "ar"
          ? "لا يمكن معاينة صلاحيات الدور المختار هنا. تُطبَّق صلاحيات الدور المشتركة تلقائيًا."
          : "Permissions for the selected role cannot be previewed here. Its shared permissions apply automatically.",
        { exact: true },
      ),
    ).toBeVisible();
    await role.selectOption("assistant");
    await expect(patients).toHaveValue("1");
    await expect(patients).toBeDisabled();
  });

test("inactive accounts are activated by their own button, not a status field", async ({
  page,
}) => {
  const { target, writes } = await fixture(page);
  target.active = false;
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(card.locator('select[name="active"]')).toHaveCount(0);
  // Activation is hidden while the identity form is being edited.
  await expect(
    card.getByRole("button", { name: "Activate Account", exact: true }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await card
    .getByRole("button", { name: "Activate Account", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ accessVersion: 3, active: true });
});

test("identity conflict retains the account draft", async ({ page }) => {
  await fixture(page, { conflict: true });
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[data-phone-name="phone"]').fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    card
      .getByRole("alert")
      .filter({ hasText: "Changed elsewhere; refresh before saving." }),
  ).toBeVisible();
  await expect(card.locator('input[data-phone-name="phone"]')).toHaveValue("01022222222");
});

test("deactivation and temporary password reissue keep their existing account actions", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.goto("/staff/admin/team?section=accounts");
  const card = await selectedCard(page);
  await card.getByText("Reissue Temporary Password", { exact: true }).click();
  await card.locator('input[name="reason"]').fill("Lost credential");
  await card
    .locator("details")
    .getByRole("button", { name: "Issue Password", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    path: "/api/v1/staff/users/target/temporary-password",
    body: { reason: "Lost credential" },
  });
  await card
    .getByRole("button", { name: "Deactivate Account", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body).toEqual({ accessVersion: 3, active: false });
});
