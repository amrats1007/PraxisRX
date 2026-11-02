import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  {
    lang = "en",
    levels = { team: 5, administrators: 5, roles: 5, patients: 5, clinic: 5 },
    fail = false,
    targetPermissions = ["patients.read", "growth.manage"],
    actorPermissions = ["*"],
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
      managed: true,
      version: 3,
      roleId: "assistant",
      roleName: "Reception",
      overrides: {},
      levels: { patients: 1 },
    },
  };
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
      nameEn: "System administrator",
      levels: { patients: 5, team: 5 },
    },
    { id: "guardian", nameAr: "ولي الأمر", nameEn: "Guardian", levels: {} },
  ].map((role) => ({
    ...role,
    description: "",
    configured: true,
    version: 2,
    applications: apps,
    assignedAccounts:
      role.id === "assistant"
        ? [{ id: "target", name: "Nour", username: "nour" }]
        : [],
  }));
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
    if (
      req.method() === "GET" &&
      /\/(access-roles|system-roles)$/.test(path) &&
      denyRoles
    )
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
        Object.assign(target, body);
        target.accessVersion++;
        target.applicationAccess.version = target.accessVersion;
        data = { updated: true };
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
          applicationLevels: levels,
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Test clinic" }, policies: [] };
    else if (path.endsWith("/access-applications")) data = apps;
    else if (path.endsWith("/access-roles")) data = roles;
    else if (path.endsWith("/system-roles")) data = roles;
    else if (path.endsWith("/system-role-options"))
      data =
        levels.team >= 2
          ? roles
              .filter((role) => role.id === "doctor" || role.id === "assistant")
              .map((role) => ({
                id: role.id,
                nameAr: role.nameAr,
                nameEn: role.nameEn,
                baseRole: role.id,
              }))
          : [];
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
  test(`${lang} account search keeps both role languages and workspace names actionable`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { target, writes } = await fixture(page, { lang });
    Object.assign(target, {
      roleNameAr: "مسؤول المتابعة",
      roleNameEn: "Followup coordinator",
    });
    await page.reload();
    const search = page.getByRole("searchbox", {
      name: ar ? "بحث الحسابات" : "Search accounts",
      exact: true,
    });
    const row = page.getByRole("button", { name: "Nour", exact: true });
    const card = page.locator(".card").filter({
      has: page.getByRole("heading", {
        name: ar ? "صلاحيات الحساب: Nour" : "Account access: Nour",
        exact: true,
      }),
    });
    for (const query of [
      "مسؤول المتابعة",
      "FOLLOWUP COORDINATOR",
      "استقبال",
      "RECEPTION",
    ]) {
      await search.fill(query);
      await expect(row).toBeVisible();
      await row.click();
      await expect(
        card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
      ).toBeEnabled();
      await expect(
        card.getByRole("button", {
          name: ar ? "إيقاف الحساب" : "Deactivate account",
          exact: true,
        }),
      ).toBeEnabled();
    }
    await page.locator(".account-search select").selectOption("false");
    await expect(row).toHaveCount(0);
    await page.locator(".account-search select").selectOption("true");
    await expect(row).toBeVisible();
    await search.fill("unmatched role");
    await expect(row).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} administrator account shows both names outside clinic identity and saves them with the access version`, async ({
    page,
  }) => {
    const { target, writes } = await fixture(page, { lang });
    Object.assign(target, {
      workspaceRole: "admin",
      nameEn: "Clinic Administrator",
    });
    Object.assign(target.applicationAccess, {
      roleId: "admin",
      roleName: "System administrator",
      levels: { patients: 5, team: 5 },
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
test("account identity edits leave raw stored grants untouched while displaying automatic shared access", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  const card = await editAccount(page);
  await expect(
    card.getByText("Legacy custom permissions", { exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByText(
      "This role's shared permissions apply automatically to all its current and future accounts.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toHaveValue("1");
  await expect(
    card.getByRole("combobox", { name: "Patients", exact: true }),
  ).toBeDisabled();
  await card
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Nour updated");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("permissions");
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
});
test("failed versioned identity save keeps draft and cancel restores saved values", async ({
  page,
}) => {
  const { target } = await fixture(page, { fail: true });
  const card = await editAccount(page);
  await card
    .getByRole("textbox", { name: "Phone", exact: true })
    .fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Changed elsewhere; refresh before saving."),
  ).toBeVisible();
  await expect(
    card.getByRole("textbox", { name: "Phone", exact: true }),
  ).toHaveValue("01022222222");
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Phone", exact: true }),
  ).toHaveValue("01011111111");
  await expect(
    card.getByRole("textbox", { name: "Phone", exact: true }),
  ).toBeDisabled();
  target.accessVersion = 4;
  target.applicationAccess.version = 4;
  target.phone = "01033333333";
  await card
    .getByRole("button", { name: "Reload saved values", exact: true })
    .click();
  await expect(
    card.getByRole("textbox", { name: "Phone", exact: true }),
  ).toHaveValue("01033333333");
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
  test(`new ${group} account sends its system role without permission overrides`, async ({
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
    await expect(card.locator('select[name="accessRole"]')).toHaveCount(0);
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      workspaceRole: group === "team" ? "assistant" : "admin",
    });
    expect(writes[0].body).not.toHaveProperty("permissions");
    expect(writes[0].body).not.toHaveProperty("applicationAccess");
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
test("Arabic mobile inherited account access remains contained and searchable", async ({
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
test("account identity edits never resubmit a raw stored wildcard grant", async ({
  page,
}) => {
  const { writes, target } = await fixture(page, {
    targetPermissions: ["*"],
  });
  const card = await editAccount(page);
  await card
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption("doctor");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty("applicationAccess");
  expect(writes[0].body).not.toHaveProperty("permissions");
  expect(target.permissions).toEqual(["*"]);
});
test("account manager preserves raw retired grants while using shared effective access", async ({
  page,
}) => {
  const { writes, target } = await fixture(page, {
    levels: { team: 5, administrators: 0, roles: 0, patients: 3, clinic: 0 },
    actorPermissions: [
      "users.read",
      "users.manage",
      "users.delete",
      "patients.read",
    ],
  });
  const card = await editAccount(page);
  await card
    .getByRole("combobox", { name: "Role", exact: true })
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
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption("doctor");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Cannot delegate this level — Patients", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue("Draft person");
  await expect(
    card.getByRole("combobox", { name: "Role", exact: true }),
  ).toHaveValue("doctor");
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
