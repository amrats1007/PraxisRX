import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  {
    lang = "en",
    legacy = false,
    levels = { team: 5, administrators: 5, roles: 5, patients: 5, clinic: 5 },
    fail = false,
    targetPermissions = ["patients.read", "growth.manage"],
    actorPermissions = ["*"],
    managedActor = true,
    denyRoles = false,
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
  );
  const writes: { path: string; body: any }[] = [];
  const reads: string[] = [];
  const apps = [
    { id: "patients", nameAr: "المرضى", nameEn: "Patients" },
    { id: "clinic", nameAr: "العيادة", nameEn: "Clinic" },
    { id: "team", nameAr: "فريق العيادة", nameEn: "Clinic team" },
    { id: "roles", nameAr: "إدارة الأدوار", nameEn: "Role management" },
  ];
  const target = {
    id: "target",
    name: "Nour",
    nameEn: "",
    username: "nour",
    phone: "01011111111",
    portal: "staff",
    workspaceRole: "assistant",
    active: true,
    permissions: targetPermissions,
    accessVersion: 3,
    applicationAccess: {
      managed: !legacy,
      version: 3,
      roleId: "reader",
      roleName: "Reader",
      overrides: {},
      levels: { patients: 1 },
    },
  };
  const roles = [
    {
      id: "reader",
      nameAr: "قارئ",
      nameEn: "Reader",
      description: "Read patients",
      version: 2,
      levels: { patients: 1 },
      assignedAccounts: [{ id: "target", name: "Nour", username: "nour" }],
    },
  ];
  const locks = new Map<string, { closed: boolean; version: number }>();
  const lockKey = (value: any) =>
    [
      value.applicationId,
      value.resourceType,
      value.resourceId,
      value.itemKey || "",
    ].join(":");
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    let data: any = [];
    if (req.method() === "GET") reads.push(path);
    if (req.method() === "GET" && path.endsWith("/access-roles") && denyRoles)
      return route.fulfill({
        status: 403,
        json: { error: { code: "forbidden", message: "Role catalog denied" } },
      });
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      writes.push({ path, body });
      if (fail)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Changed elsewhere; refresh before saving.",
            },
          },
        });
      if (path.endsWith("/data-access")) {
        const closed = body.closed;
        const lockVersion = (locks.get(lockKey(body))?.version || 0) + 1;
        locks.set(lockKey(body), { closed, version: lockVersion });
        data = {
          ...body,
          version: lockVersion,
          closed,
          canClose: !closed && levels.team >= 3,
          canOpen: closed && levels.team >= 4,
        };
      } else if (path.endsWith("/access")) {
        const previousAccess = target.applicationAccess;
        Object.assign(target, body);
        target.accessVersion++;
        if (body.applicationAccess)
          target.applicationAccess = {
            ...previousAccess,
            ...body.applicationAccess,
            managed: true,
            version: target.accessVersion,
            roleName:
              roles.find((role) => role.id === body.applicationAccess.roleId)
                ?.nameEn || "",
            levels: {
              ...(roles.find(
                (role) => role.id === body.applicationAccess.roleId,
              )?.levels || {}),
              ...body.applicationAccess.overrides,
            },
          };
        data = { updated: true };
      } else if (
        path.endsWith("/access-roles") ||
        path.endsWith("/access-roles/reader")
      ) {
        Object.assign(roles[0], body, { version: 3 });
        data = roles[0];
      } else data = { id: "new-account" };
    } else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "manager",
          name: "Manager",
          portal: "staff",
          workspaceRole: "admin",
          permissions: actorPermissions,
          applicationLevels: managedActor ? levels : undefined,
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Test clinic" }, policies: [] };
    else if (path.endsWith("/access-applications")) data = apps;
    else if (path.endsWith("/access-roles")) data = roles;
    else if (path.endsWith("/data-access")) {
      const state = locks.get(
        lockKey(Object.fromEntries(url.searchParams.entries())),
      ) || { closed: false, version: 0 };
      data = {
        applicationId: url.searchParams.get("applicationId"),
        resourceType: url.searchParams.get("resourceType"),
        resourceId: url.searchParams.get("resourceId"),
        ...state,
        canClose: !state.closed && levels.team >= 3,
        canOpen: state.closed && levels.team >= 4,
      };
    } else if (path.endsWith("/users/target/application-access"))
      data = target.applicationAccess;
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/users")) data = [target];
    else if (path.endsWith("/permissions"))
      data = ["patients.read", "users.manage"];
    else if (path.endsWith("/settings"))
      data = {
        clinic: { nameAr: "عيادة", nameEn: "Test clinic" },
        clinicalMasterData: {
          medications: [
            {
              id: "medicine",
              nameAr: "دواء",
              nameEn: "Medicine",
              enabled: true,
              doses: [],
            },
            {
              id: "neighbor",
              nameAr: "دواء آخر",
              nameEn: "Neighbor",
              enabled: true,
              doses: [],
            },
          ],
        },
        _versions: { clinicalMasterData: 1, clinic: 1 },
      };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/team?section=accounts");
  return { writes, target, roles, reads };
}
async function editAccount(page: Page, ar = false) {
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: ar ? "صلاحيات الحساب: Nour" : "Account access: Nour",
      exact: true,
    }),
  });
  await card
    .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
    .click();
  return card;
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} administrator account shows both names outside clinic identity and saves them with the access version`, async ({
    page,
  }) => {
    const { target, writes } = await fixture(page, { lang, legacy: true });
    Object.assign(target, {
      workspaceRole: "admin",
      nameEn: "Clinic Administrator",
    });
    await page.goto("/staff/admin/administrators?section=accounts");
    await expect(
      page.getByText("Clinic Administrator", { exact: true }),
    ).toBeVisible();
    const card = await editAccount(page, lang === "ar");
    const english = card.getByLabel(
      lang === "ar" ? "الاسم بالإنجليزية" : "Name in English",
      { exact: true },
    );
    await expect(english).toHaveValue("Clinic Administrator");
    await english.fill("Updated Administrator");
    await card
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      name: "Nour",
      nameEn: "Updated Administrator",
      accessVersion: 3,
      workspaceRole: "admin",
    });
    expect(writes[0].body).not.toHaveProperty("permissions");
    await page.reload();
    await expect(
      page.getByText("Updated Administrator", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`administrator-account-${lang}.png`),
      fullPage: true,
    });
  });
test("per-application cumulative levels inherit live role and retain explicit zero override", async ({
  page,
}, testInfo) => {
  const { writes } = await fixture(page);
  const card = await editAccount(page);
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("inherit");
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("0");
  await card
    .getByRole("combobox", { name: "Clinic", exact: true })
    .selectOption("5");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationAccess).toEqual({
    version: 3,
    roleId: "reader",
    overrides: { patients: 0, clinic: 5 },
  });
  expect(writes[0].body.accessVersion).toBe(3);
  await page.screenshot({
    path: testInfo.outputPath("account-matrix-en-desktop.png"),
    fullPage: true,
  });
});
test("legacy identity edits preserve special grants until explicit conversion", async ({
  page,
}) => {
  const { writes } = await fixture(page, { legacy: true });
  const card = await editAccount(page);
  await expect(
    card.getByText("Legacy custom permissions", { exact: true }),
  ).toBeVisible();
  await card
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Nour updated");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("permissions");
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
});
test("failed versioned save keeps draft and cancel restores saved matrix", async ({
  page,
}) => {
  const { target } = await fixture(page, { fail: true });
  const card = await editAccount(page);
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("3");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Changed elsewhere; refresh before saving."),
  ).toBeVisible();
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("3");
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("inherit");
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toBeDisabled();
  target.accessVersion = 4;
  target.applicationAccess.version = 4;
  target.applicationAccess.overrides = { patients: 2 };
  await card
    .getByRole("button", { name: "Reload saved values", exact: true })
    .click();
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("2");
});
test("record close blocks account edits and offers only reopen for closed data", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "Account access: Nour",
      exact: true,
    }),
  });
  await card.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Close", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Reopen", exact: true }).click();
  expect(writes[0].body).toMatchObject({
    applicationId: "team",
    resourceType: "user",
    resourceId: "target",
    version: 0,
    closed: true,
  });
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
});
for (const group of ["team", "administrators"])
  test(`new ${group} account sends workspace and application matrix without wildcard`, async ({
    page,
  }) => {
    const { writes } = await fixture(page);
    await page.goto(`/staff/admin/${group}?section=new`);
    const card = page.locator("form").filter({
      has: page.getByRole("textbox", { name: "Username", exact: true }),
    });
    await card
      .getByRole("textbox", { name: "Name", exact: true })
      .fill("New person");
    await card
      .getByRole("textbox", { name: "Username", exact: true })
      .fill("new.person");
    await card
      .getByRole("combobox", { name: "Access role", exact: true })
      .selectOption("reader");
    await card
      .getByRole("combobox", { name: "Clinic", exact: true })
      .selectOption("2");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      workspaceRole: group === "team" ? "assistant" : "admin",
      applicationAccess: { roleId: "reader", overrides: { clinic: 2 } },
    });
    expect(writes[0].body.permissions || []).not.toContain("*");
  });
test("role details show linked-account impact and save exact version and levels", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.goto("/staff/admin/roles");
  await page.getByRole("button", { name: "Reader", exact: true }).click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "Role: Reader", exact: true }),
  });
  await expect(card.getByText("Nour (nour)")).toBeVisible();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("3");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({ version: 2, levels: { patients: 3 } });
});
test("managed explicit denied sibling applications stay absent despite shared legacy grants", async ({
  page,
}) => {
  await fixture(page, {
    levels: { team: 1, administrators: 0, roles: 0, patients: 0, clinic: 0 },
  });
  await expect(
    page.getByRole("button", { name: "Nour", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Administrator accounts", exact: true }),
  ).toHaveCount(0);
  await page.goto("/staff/admin/administrators");
  await expect(
    page.getByRole("heading", {
      name: "System administrator accounts",
      exact: true,
    }),
  ).toHaveCount(0);
});
test("Arabic mobile account matrix remains contained and searchable", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, { lang: "ar" });
  await page.getByRole("searchbox", { name: "بحث الحسابات" }).fill("nour");
  const card = await editAccount(page, true);
  await expect(
    card.getByRole("combobox", { name: "المرضى", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: testInfo.outputPath("account-matrix-ar-mobile.png"),
    fullPage: true,
  });
});
test("shared projected settings grant cannot enable saved-item edits in a create-only application", async ({
  page,
}) => {
  await fixture(page, {
    levels: {
      team: 5,
      administrators: 5,
      roles: 5,
      patients: 5,
      clinic: 5,
      medications: 2,
    } as any,
  });
  await page.goto("/staff/admin/medications");
  const card = page.locator(".medication-settings");
  await expect(
    card.getByRole("button", { name: "Add medicine", exact: true }),
  ).toBeEnabled();
  await expect(
    card.getByRole("textbox", { name: "Arabic name", exact: true }),
  ).toBeDisabled();
});
test("closing a saved catalog item blocks its fields while its neighbor remains editable", async ({
  page,
}) => {
  const { writes } = await fixture(page, {
    levels: {
      team: 5,
      administrators: 5,
      roles: 5,
      patients: 5,
      clinic: 5,
      medications: 5,
    } as any,
  });
  await page.goto("/staff/admin/medications");
  const card = page.locator(".medication-settings");
  await card
    .getByRole("button", { name: "Close Medicine", exact: true })
    .click();
  await expect(
    card.getByRole("button", { name: "Reopen Medicine", exact: true }),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("textbox", { name: "Arabic name", exact: true }),
  ).toBeDisabled();
  await card.getByRole("button", { name: "Neighbor", exact: true }).click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Arabic name", exact: true }),
  ).toBeEnabled();
  await card
    .getByRole("textbox", { name: "English name", exact: true })
    .fill("Neighbor renamed");
  await card.getByRole("button", { name: "Medicine", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Arabic name", exact: true }),
  ).toBeDisabled();
  expect(writes[0].body).toMatchObject({
    applicationId: "medications",
    resourceType: "setting-item",
    resourceId: "clinicalMasterData",
    itemKey: "medications/medicine",
    closed: true,
  });
});
test("legacy wildcard identity edits never convert or resubmit historical grants", async ({
  page,
}) => {
  const { writes, target } = await fixture(page, {
    legacy: true,
    targetPermissions: ["*"],
    managedActor: false,
  });
  const card = await editAccount(page);
  await card
    .getByRole("combobox", { name: "Account workspace", exact: true })
    .selectOption("doctor");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
  expect(writes[0].body).not.toHaveProperty("permissions");
  expect(target.permissions).toEqual(["*"]);
});
test("explicit legacy conversion replaces historical grants only after save", async ({
  page,
}) => {
  const { writes } = await fixture(page, {
    legacy: true,
    targetPermissions: ["*"],
  });
  const card = await editAccount(page);
  await card
    .getByRole("button", { name: "Convert to application levels", exact: true })
    .click();
  await expect(
    card.getByText(
      "Saving replaces legacy permissions with these levels. Review applications before saving.",
    ),
  ).toBeVisible();
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("3");
  expect(writes.length).toBe(0);
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationAccess.overrides).toEqual({ patients: 3 });
  expect(writes[0].body).not.toHaveProperty("permissions");
});
test("finite legacy manager preserves retired grants without conversion", async ({
  page,
}) => {
  const { writes, target } = await fixture(page, {
    legacy: true,
    actorPermissions: [
      "users.read",
      "users.manage",
      "users.delete",
      "patients.read",
    ],
    managedActor: false,
  });
  const card = await editAccount(page);
  await card
    .getByRole("combobox", { name: "Account workspace", exact: true })
    .selectOption("doctor");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(target.permissions).toEqual(["patients.read", "growth.manage"]);
});
test("edit-level account manager can close saved data without reopening it", async ({
  page,
}) => {
  await fixture(page, {
    levels: { team: 3, administrators: 0, roles: 0, patients: 3, clinic: 0 },
  });
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "Account access: Nour",
      exact: true,
    }),
  });
  await card.getByRole("button", { name: "Close", exact: true }).click();
  await expect(card.locator(".data-lock-state")).toHaveAttribute(
    "data-closed",
    "true",
  );
  await expect(
    card.getByText("Closed for editing", { exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Reopen", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Deactivate account", exact: true }),
  ).toHaveCount(0);
});
test("failed close leaves the account readable and editable with the error visible", async ({
  page,
}) => {
  await fixture(page, { fail: true });
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "Account access: Nour",
      exact: true,
    }),
  });
  await card.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    page.getByText("Changed elsewhere; refresh before saving."),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
});
test("saved settings section closes independently and reopens before editing", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.goto("/staff/admin/clinic?section=identity");
  const boundary = page.locator(".saved-setting-boundary");
  await boundary.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    boundary.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await boundary.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(
    boundary.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
  expect(writes[0].body).toMatchObject({
    applicationId: "clinic",
    resourceType: "setting",
    resourceId: "clinic",
    closed: true,
  });
});
test("roles can be created with cumulative levels and deleted only while unassigned", async ({
  page,
}) => {
  const { roles, writes } = await fixture(page);
  await page.route("**/api/v1/staff/access-roles", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { data: roles } });
    const body = route.request().postDataJSON();
    writes.push({ path: "/staff/access-roles", body });
    const role = { ...body, id: "new-role", version: 1, assignedAccounts: [] };
    roles.push(role);
    await route.fulfill({ json: { data: role } });
  });
  await page.route("**/api/v1/staff/access-roles/new-role", async (route) => {
    writes.push({
      path: "/staff/access-roles/new-role",
      body: route.request().postDataJSON(),
    });
    roles.splice(
      roles.findIndex((role) => role.id === "new-role"),
      1,
    );
    await route.fulfill({ json: { data: { deleted: true } } });
  });
  await page.goto("/staff/admin/roles");
  await page.getByRole("button", { name: "Reader", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Delete role", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "New role", exact: true }).click();
  const create = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "New role", exact: true }),
  });
  await create
    .getByRole("textbox", { name: "Arabic name", exact: true })
    .fill("دور مخصص");
  await create
    .getByRole("textbox", { name: "English name", exact: true })
    .fill("Custom");
  await create
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("5");
  await create.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Role: Custom", exact: true }),
  ).toBeVisible();
  expect(writes[0].body).toMatchObject({ version: 0, levels: { patients: 5 } });
  await page.getByRole("button", { name: "Delete role", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Custom", exact: true }),
  ).toHaveCount(0);
  expect(writes[1].body).toEqual({ version: 1 });
});
test("delegation rejection identifies the application and keeps the new-account draft", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/v1/staff/users", (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({
          status: 403,
          json: {
            error: {
              code: "delegation_forbidden",
              message: "Cannot delegate this level",
              details: { applicationId: "patients", requestedLevel: 5 },
            },
          },
        }),
  );
  await page.goto("/staff/admin/team?section=new");
  const card = page.locator(".card").filter({
    has: page.getByRole("textbox", { name: "Username", exact: true }),
  });
  await card
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Draft person");
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill("draft.person");
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("5");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Cannot delegate this level — Patients", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue("Draft person");
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("5");
});
test("create-only clinic access cannot change saved scalar settings through a sibling grant", async ({
  page,
}) => {
  await fixture(page, {
    levels: { team: 5, administrators: 5, roles: 5, patients: 5, clinic: 2 },
  });
  await page.goto("/staff/admin/clinic?section=identity");
  await expect(page.locator('input[name="nameAr"]')).toBeDisabled();
  await expect(page.locator('input[name="nameEn"]')).toBeDisabled();
});
test("closing a catalog section keeps record selection readable while blocking edits", async ({
  page,
}) => {
  await fixture(page, {
    levels: {
      team: 5,
      administrators: 5,
      roles: 5,
      patients: 5,
      clinic: 5,
      medications: 5,
    } as any,
  });
  await page.goto("/staff/admin/medications");
  await page
    .getByRole("button", { name: "Close all medication settings", exact: true })
    .click();
  const card = page.locator(".medication-settings");
  await expect(
    card.getByRole("button", { name: "Neighbor", exact: true }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Neighbor", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "English name", exact: true }),
  ).toHaveValue("Neighbor");
  await expect(
    card.getByRole("textbox", { name: "English name", exact: true }),
  ).toBeDisabled();
});
test("dedicated backup-export read access downloads without local backup mutation access", async ({
  page,
}) => {
  await fixture(page, {
    levels: {
      team: 0,
      administrators: 0,
      roles: 0,
      patients: 0,
      clinic: 0,
      "backup-export": 1,
      "backups-local": 0,
    } as any,
    actorPermissions: ["backup.read"],
  });
  const requests: string[] = [];
  await page.route("**/api/v1/staff/backups/export", async (route) => {
    requests.push(route.request().method());
    await route.fulfill({
      contentType: "application/zip",
      body: Buffer.from("synthetic encrypted backup"),
    });
  });
  await page.goto("/staff/admin");
  await expect(
    page.locator('.administration-tool[data-application-id="backup-export"]'),
  ).toBeVisible();
  await expect(
    page.locator('.administration-tool[data-application-id="backups-local"]'),
  ).toHaveCount(0);
  await page
    .locator('.administration-tool[data-application-id="backup-export"]')
    .click();
  const button = page.getByRole("button", {
    name: "Download encrypted backups",
    exact: true,
  });
  await expect(button).toBeEnabled();
  const downloaded = page.waitForEvent("download");
  await button.click();
  await downloaded;
  expect(requests).toEqual(["POST"]);
});
test("account managers without role catalog access create and edit a direct application matrix", async ({
  page,
}) => {
  const { writes, target, reads } = await fixture(page, {
    levels: { team: 3, administrators: 0, roles: 0, patients: 5, clinic: 0 },
    denyRoles: true,
  });
  target.applicationAccess.roleId = "";
  target.applicationAccess.roleName = "";
  target.applicationAccess.overrides = { patients: 1 };
  await page.goto("/staff/admin/team?section=new");
  const create = page.locator(".card").filter({
    has: page.getByRole("textbox", { name: "Username", exact: true }),
  });
  await expect(
    create.getByRole("combobox", { name: "Access role", exact: true }),
  ).toHaveCount(0);
  await create
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Direct account");
  await create
    .getByRole("textbox", { name: "Username", exact: true })
    .fill("direct.account");
  await create
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("3");
  await create.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationAccess).toMatchObject({
    roleId: "",
    overrides: { patients: 3 },
  });
  await page.goto("/staff/admin/team?section=accounts");
  const edit = await editAccount(page);
  await edit
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("4");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body.applicationAccess).toMatchObject({
    roleId: "",
    overrides: { patients: 4 },
  });
  expect(reads.filter((path) => path.endsWith("/access-roles"))).toEqual([]);
});
test("an unreadable assigned role is retained during identity edits and targeted overrides", async ({
  page,
}) => {
  const { writes, reads } = await fixture(page, {
    levels: { team: 3, administrators: 0, roles: 0, patients: 5, clinic: 0 },
    denyRoles: true,
  });
  let card = await editAccount(page);
  await expect(
    card.getByRole("combobox", { name: "Access role", exact: true }),
  ).toHaveCount(0);
  await card
    .getByRole("textbox", { name: "Phone", exact: true })
    .fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.applicationAccess).toMatchObject({
    roleId: "reader",
    overrides: {},
  });
  card = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "Account access: Nour",
      exact: true,
    }),
  });
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("combobox", { name: "Patients", exact: true })
    .selectOption("0");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body.applicationAccess).toMatchObject({
    roleId: "reader",
    overrides: { patients: 0 },
  });
  expect(reads.filter((path) => path.endsWith("/access-roles"))).toEqual([]);
});
