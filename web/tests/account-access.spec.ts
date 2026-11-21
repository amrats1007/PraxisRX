import { test, expect, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { expectSelectionPromptCentered } from "./helpers/administration-layout";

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
    extraAccounts = [] as any[],
    closedMedicine = false,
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
    { id: "team", nameAr: "فريق العيادة", nameEn: "Clinic Team" },
    { id: "roles", nameAr: "إدارة الأدوار", nameEn: "Role Management" },
  ];
  const target = {
    id: "target",
    name: "Nour",
    nameEn: "",
    email: "",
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
      nameEn: "System Administrator",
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
  if (closedMedicine)
    locks.set(
      lockKey({
        applicationId: "medications",
        resourceType: "setting-item",
        resourceId: "clinicalMasterData",
        itemKey: "medications/medicine",
      }),
      { closed: true, version: 1 },
    );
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
      } else
        data = {
          id: "new-account",
          ...(body.temporary
            ? { temporaryPassword: "Temp-7Q4-synthetic" }
            : {}),
        };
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
    else if (path.endsWith("/users")) data = [target, ...extraAccounts];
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
  if (levels.team > 0)
    await page.locator(".account-access-sidebar").waitFor({
      state: "visible",
      timeout: 30_000,
    });
  return { writes, target, roles, reads };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} account sidebar paginates the filtered list in groups of ten`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1440 : 320, height: 900 });
    const extraAccounts = Array.from({ length: 24 }, (_, index) => {
      const number = index + 1;
      return {
        id: `worker-${number}`,
        name: `حساب ${number}`,
        nameEn: `Account ${number}`,
        username: `worker_${number}`,
        portal: "staff",
        workspaceRole: "assistant",
        active: number % 2 === 0,
      };
    });
    const { writes } = await fixture(page, { lang, extraAccounts });
    const sidebar = page.locator(".account-access-sidebar");
    const rows = sidebar.locator("tbody tr");
    const prompt = page
      .locator(".account-access-placeholder")
      .getByRole("status");
    const promptHeading = prompt.getByRole("heading", {
      name: ar ? "اختر حسابًا من القائمة" : "Select an Account",
      exact: true,
    });
    const promptDescription = prompt.getByText(
      ar
        ? "تظهر بيانات الحساب وصلاحياته هنا."
        : "Account details and access permissions appear here after you select an account from the list.",
      { exact: true },
    );
    const pager = sidebar.getByRole("navigation", {
      name: ar ? "ترقيم الصفحات" : "Pagination",
    });
    const previous = pager.getByRole("button", {
      name: ar ? "الصفحة السابقة" : "Previous Page",
    });
    const next = pager.getByRole("button", {
      name: ar ? "الصفحة التالية" : "Next Page",
    });
    const search = sidebar.getByRole("searchbox");
    const account = (number: number) =>
      sidebar.getByRole("button", {
        name: ar ? `حساب ${number}` : `Account ${number}`,
        exact: true,
      });

    await expect(rows).toHaveCount(10);
    await expect(sidebar).toHaveCSS("padding", "8px");
    await expect(search).toHaveCSS("height", "40px");
    await expect(prompt).toHaveCSS("text-align", "center");
    await expect(prompt).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const icon = prompt.locator('svg[aria-hidden="true"]');
    await expect(icon).toBeVisible();
    const appIcon = page.locator(
      ".administration-app-title .page-heading-icon svg",
    );
    expect(await icon.innerHTML()).toBe(await appIcon.innerHTML());
    await expect(promptHeading).toHaveCSS("font-weight", "700");
    await expect(promptDescription).toHaveCSS("font-weight", "400");
    const iconBounds = (await icon.boundingBox())!;
    const headingBounds = (await promptHeading.boundingBox())!;
    expect(iconBounds.y + iconBounds.height).toBeLessThan(headingBounds.y);
    await expectSelectionPromptCentered(prompt);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (ar) {
      const placeholder = page.locator(".account-access-placeholder");
      const panel = (await placeholder.boundingBox())!;
      const sidebarBounds = (await sidebar.boundingBox())!;
      expect(panel.height).toBeCloseTo(sidebarBounds.height);
    }
    await expect(previous).toBeDisabled();
    await expect(account(9)).toBeVisible();
    await expect(account(10)).toHaveCount(0);
    await page.locator(".account-access-layout").screenshot({
      path: testInfo.outputPath(`account-pagination-${lang}.png`),
    });
    await next.click();
    await expect(rows).toHaveCount(10);
    await expect(account(10)).toBeVisible();
    await expect(account(19)).toBeVisible();
    await expect(account(9)).toHaveCount(0);

    const detailsHeaderPosition = () =>
      page
        .locator(
          ".account-access-layout .admin-editor-content > .card > .card-title",
        )
        .evaluate((header) => {
          const title = header.querySelector("h2")!.getBoundingClientRect();
          const divider = header.getBoundingClientRect();
          return {
            titleX: title.left + window.scrollX,
            titleY: title.top + window.scrollY,
            dividerX: divider.left + window.scrollX,
            dividerY: divider.bottom + window.scrollY,
            dividerWidth: divider.width,
          };
        });
    const unselectedHeader = await detailsHeaderPosition();
    await account(10).click();
    await expect(page.locator(".account-access-details")).toBeVisible();
    expect(await detailsHeaderPosition()).toEqual(unselectedHeader);
    await expect(prompt).toHaveCount(0);
    await expect(account(10)).toHaveAttribute("aria-pressed", "true");
    await next.click();
    await expect(rows).toHaveCount(5);
    await expect(next).toBeDisabled();
    await expect(account(24)).toBeVisible();
    await previous.click();
    await expect(account(10)).toHaveAttribute("aria-pressed", "true");

    await search.fill("worker_");
    await expect(previous).toBeDisabled();
    await expect(rows).toHaveCount(10);
    await expect(account(1)).toBeVisible();
    await search.clear();
    await next.click();
    await expect(account(10)).toBeVisible();

    await sidebar.locator(".account-search select").selectOption("false");
    await expect(rows).toHaveCount(10);
    await expect(previous).toBeDisabled();
    await expect(account(1)).toBeVisible();
    await next.click();
    await expect(rows).toHaveCount(2);
    await search.fill("worker_1");
    await expect(account(1)).toBeVisible();
    await expect(rows).toHaveCount(6);
    await expect(pager).toHaveCount(0);
    await expect(search).toBeFocused();
    expect(writes).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} account sidebar pairs filters and shows localized identity and status`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { target, writes } = await fixture(page, { lang });
    Object.assign(target, { name: "نور أحمد", nameEn: "Nour Ahmed" });
    await page.reload();
    const sidebar = page.locator(".account-access-sidebar");
    await expect(sidebar).toBeVisible({ timeout: 30_000 });
    await expect(sidebar.getByRole("heading")).toHaveCount(0);
    const select = sidebar.getByRole("button", {
      name: ar ? "نور أحمد" : "Nour Ahmed",
      exact: true,
    });
    const row = sidebar.getByRole("row").filter({
      has: page.getByRole("button", {
        name: ar ? "نور أحمد" : "Nour Ahmed",
        exact: true,
      }),
    });
    await expect(select).toBeVisible();
    await expect(
      row.getByText(ar ? "Nour Ahmed" : "نور أحمد", { exact: true }),
    ).toHaveCount(0);
    await expect(row.getByText("nour", { exact: true })).toHaveCount(0);
    await expect(
      row.getByText(ar ? "نشط" : "Active", { exact: true }),
    ).toBeVisible();
    const search = sidebar.getByRole("searchbox", {
      name: ar ? "بحث الحسابات" : "Search Accounts",
      exact: true,
    });
    const status = sidebar.locator(".account-search select");
    const [searchBox, statusBox, sidebarBox] = await Promise.all([
      search.boundingBox(),
      status.boundingBox(),
      sidebar.boundingBox(),
    ]);
    expect(searchBox).not.toBeNull();
    expect(statusBox).not.toBeNull();
    expect(sidebarBox!.width).toBeGreaterThanOrEqual(340);
    expect(sidebarBox!.width).toBeLessThanOrEqual(400);
    expect(Math.abs(searchBox!.y - statusBox!.y)).toBeLessThanOrEqual(2);
    await select.click();
    const card = page.locator(".account-access-details");
    await expect(
      card.getByRole("heading", { name: /^(Account access|صلاحيات الحساب):/ }),
    ).toHaveCount(0);
    await expect(
      card.getByRole("heading", {
        name: ar ? "تفاصيل الحساب" : "Account Details",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", {
        name: ar ? "إعادة تحميل القيم المحفوظة" : "Reload saved values",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath(`account-sidebar-${lang}-desktop.png`),
      fullPage: true,
    });
    target.active = false;
    await page.reload();
    await expect(
      row.getByText(ar ? "موقوف" : "Inactive", { exact: true }),
    ).toBeVisible();
    await status.selectOption("true");
    await expect(row).toHaveCount(0);
    await status.selectOption("false");
    await expect(row).toBeVisible();
    Object.assign(target, ar ? { name: "" } : { nameEn: "" });
    await page.reload();
    await expect(
      sidebar.getByRole("button", {
        name: ar ? "Nour Ahmed" : "نور أحمد",
        exact: true,
      }),
    ).toBeVisible();
    expect(writes).toHaveLength(0);
  });
async function editAccount(page: Page, ar = false, name = "Nour") {
  await page.getByRole("button", { name, exact: true }).click();
  const card = page.locator(".account-access-details");
  await card
    .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
    .click();
  return card;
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

/** The shared-permission explanation lives in role management only. */
async function expectNoRoleExplanation(card: Locator, ar: boolean) {
  await expect(
    card.getByRole("link", {
      name: ar ? "إدارة الأدوار" : "Role Management",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    card.getByText(
      ar ? "الصلاحيات حسب مساحة العمل" : "Permissions by Workspace",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(
    card.getByText(
      ar
        ? "تُطبَّق صلاحيات هذا الدور المشتركة تلقائيًا على جميع حساباته، الحالية والجديدة."
        : "This role's shared permissions apply automatically to all its current and future accounts.",
      { exact: true },
    ),
  ).toHaveCount(0);
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} staff user data saves English name and optional email without changing grants`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { target, writes } = await fixture(page, { lang });
    Object.assign(target, {
      name: "نور أحمد",
      nameEn: "Nour Ahmed",
      email: "nour@example.test",
    });
    await page.reload();
    const card = await editAccount(page, ar, ar ? "نور أحمد" : "Nour Ahmed");
    const english = card.getByRole("textbox", {
      name: ar ? "الاسم بالانجليزية" : "Name in English",
      exact: true,
    });
    const email = card.getByRole("textbox", {
      name: ar ? "البريد الإلكتروني" : "Email",
      exact: true,
    });
    await expect(
      card.getByRole("heading", {
        name: ar ? "تفاصيل الحساب" : "Account Details",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      card.getByRole("textbox", {
        name: ar ? "الاسم بالعربية" : "Name in Arabic",
        exact: true,
      }),
    ).toHaveValue("نور أحمد");
    await expect(english).toHaveValue("Nour Ahmed");
    await expect(email).toHaveValue("nour@example.test");
    await expect(email).toHaveAttribute("type", "email");
    await expect(email).toHaveAttribute("maxlength", "254");
    await expect(email).not.toHaveAttribute("required");
    await english.fill("Nour Updated");
    await email.fill("nour.updated@example.test");
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      name: "نور أحمد",
      nameEn: "Nour Updated",
      email: "nour.updated@example.test",
      accessVersion: 3,
    });
    expect(writes[0].body).not.toHaveProperty("permissions");
    expect(writes[0].body).not.toHaveProperty("applicationAccess");
    expect(target.permissions).toEqual(["patients.read", "growth.manage"]);
    await page.reload();
    await page
      .getByRole("button", {
        name: ar ? "نور أحمد" : "Nour Updated",
        exact: true,
      })
      .click();
    await expect(english).toHaveValue("Nour Updated");
    await expect(email).toHaveValue("nour.updated@example.test");
    await expect(english).toBeDisabled();
    await expect(email).toBeDisabled();
    await card
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await email.fill("");
    await card
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1].body).toMatchObject({
      name: "نور أحمد",
      nameEn: "Nour Updated",
      email: "",
      accessVersion: 4,
    });
    await page.reload();
    await page
      .getByRole("button", {
        name: ar ? "نور أحمد" : "Nour Updated",
        exact: true,
      })
      .click();
    await expect(email).toHaveValue("");
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [320, 390])
    test(`${lang} ${width}px mobile account filters remain adjacent without page overflow`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 844 });
      await fixture(page, { lang });
      const sidebar = page.locator(".account-access-sidebar");
      await expect(sidebar).toBeVisible({ timeout: 30_000 });
      const [search, status] = await Promise.all([
        sidebar.getByRole("searchbox").boundingBox(),
        sidebar.locator(".account-search select").boundingBox(),
      ]);
      expect(search).not.toBeNull();
      expect(status).not.toBeNull();
      expect(Math.abs(search!.y - status!.y)).toBeLessThanOrEqual(2);
      await page.getByRole("button", { name: "Nour", exact: true }).click();
      await expect(
        page.locator(".account-access-details").getByRole("heading", {
          name: ar ? "تفاصيل الحساب" : "Account Details",
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      await page.screenshot({
        path: test
          .info()
          .outputPath(`account-sidebar-${lang}-${width}-mobile.png`),
        fullPage: true,
      });
    });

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
      name: ar ? "بحث الحسابات" : "Search Accounts",
      exact: true,
    });
    const row = page.getByRole("button", { name: "Nour", exact: true });
    const card = page.locator(".account-access-details");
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
          name: ar ? "إيقاف الحساب" : "Deactivate Account",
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
  test(`${lang} administrator account shows the localized name and saves both names with the access version`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const { target, writes } = await fixture(page, { lang });
    Object.assign(target, {
      workspaceRole: "admin",
      nameEn: "Clinic Administrator",
      email: "administrator@example.test",
    });
    Object.assign(target.applicationAccess, {
      roleId: "admin",
      roleName: "System Administrator",
      levels: { patients: 5, team: 5 },
    });
    await page.goto("/staff/admin/administrators?section=accounts");
    const ar = lang === "ar";
    const sidebar = page.locator(".account-access-sidebar");
    await expect(sidebar).toBeVisible({ timeout: 30_000 });
    await expect(sidebar.getByRole("heading")).toHaveCount(0);
    const select = sidebar.getByRole("button", {
      name: ar ? "Nour" : "Clinic Administrator",
      exact: true,
    });
    await expect(select).toBeVisible();
    await expect(select).toHaveText(ar ? "Nour" : "Clinic Administrator");
    await expect(sidebar.getByText("nour", { exact: true })).toHaveCount(0);
    await expect(sidebar.locator(".admin-account-row-name small")).toHaveCount(
      0,
    );
    await expect(
      sidebar
        .getByRole("row")
        .filter({
          has: page.getByRole("button", {
            name: ar ? "Nour" : "Clinic Administrator",
            exact: true,
          }),
        })
        .getByText(ar ? "نشط" : "Active", { exact: true }),
    ).toBeVisible();
    const sidebarBox = await sidebar.boundingBox();
    expect(sidebarBox!.width).toBeGreaterThanOrEqual(340);
    expect(sidebarBox!.width).toBeLessThanOrEqual(400);
    const assertPairedFilters = async () => {
      const [search, status] = await Promise.all([
        sidebar
          .getByRole("searchbox", {
            name: ar ? "بحث الحسابات" : "Search Accounts",
            exact: true,
          })
          .boundingBox(),
        sidebar.locator(".account-search select").boundingBox(),
      ]);
      expect(search).not.toBeNull();
      expect(status).not.toBeNull();
      expect(Math.abs(search!.y - status!.y)).toBeLessThanOrEqual(2);
    };
    await assertPairedFilters();
    await select.click();
    const card = page.locator(".account-access-details");
    await expect(
      card.getByRole("heading", {
        name: /^(Account access|صلاحيات الحساب):/,
      }),
    ).toHaveCount(0);
    await expect(
      card.getByRole("button", {
        name: ar ? "إعادة تحميل القيم المحفوظة" : "Reload saved values",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      card.getByRole("heading", {
        name: ar ? "تفاصيل الحساب" : "Account Details",
        exact: true,
      }),
    ).toBeVisible();
    const english = card.getByLabel(
      lang === "ar" ? "الاسم بالانجليزية" : "Name in English",
      { exact: true },
    );
    const email = card.getByRole("textbox", {
      name: ar ? "البريد الإلكتروني" : "Email",
      exact: true,
    });
    const role = card.getByRole("combobox", {
      name: ar ? "الدور" : "Role",
      exact: true,
    });
    await expect(english).toHaveValue("Clinic Administrator");
    await expect(english).toBeDisabled();
    await expect(email).toHaveValue("administrator@example.test");
    await expect(email).toHaveAttribute("type", "email");
    await expect(email).not.toHaveAttribute("required");
    await expect(email).toBeDisabled();
    await expect(card.locator('input[name="username"]')).toHaveValue("nour");
    await expect(role).toHaveValue("admin");
    await expect(role.locator("option")).toHaveText([
      ar ? "مدير النظام" : "System Administrator",
    ]);
    const preview = card.locator(".system-role-permissions");
    await expect(preview).toBeVisible();
    await expect(
      card.getByRole("link", {
        name: ar ? "إدارة الأدوار" : "Role Management",
        exact: true,
      }),
    ).toHaveCount(0);
    const expand = card.getByRole("button", {
      name: ar ? "توسيع الكل" : "Expand All",
      exact: true,
    });
    await expect(expand).toBeEnabled();
    await expand.click();
    await expect(preview.getByRole("combobox").first()).toBeVisible();
    for (const control of await preview
      .locator("select, input[type=checkbox]")
      .all())
      await expect(control).toBeDisabled();
    await card
      .getByRole("button", {
        name: ar ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    for (const control of await preview
      .locator("select, input[type=checkbox]")
      .all())
      await expect(control).toBeDisabled();
    await expect(role).toHaveValue("admin");
    await expect(role.locator("option")).toHaveText([
      ar ? "مدير النظام" : "System Administrator",
    ]);
    await english.fill("Updated Administrator");
    await email.fill("updated.administrator@example.test");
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
      email: "updated.administrator@example.test",
      accessVersion: 3,
      workspaceRole: "admin",
    });
    expect(writes[0].body).not.toHaveProperty("permissions");
    expect(writes[0].body).not.toHaveProperty("applicationAccess");
    await page.reload();
    const updatedSelect = sidebar.getByRole("button", {
      name: ar ? "Nour" : "Updated Administrator",
      exact: true,
    });
    await expect(updatedSelect).toBeVisible({ timeout: 30_000 });
    await expect(updatedSelect).toHaveText(
      ar ? "Nour" : "Updated Administrator",
    );
    await expect(sidebar.getByText("nour", { exact: true })).toHaveCount(0);
    await updatedSelect.click();
    await expect(english).toHaveValue("Updated Administrator");
    await expect(email).toHaveValue("updated.administrator@example.test");
    await expect(email).toBeDisabled();
    await expect(preview).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`administrator-account-${lang}-desktop.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await assertPairedFilters();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: test
        .info()
        .outputPath(`administrator-account-${lang}-390-mobile.png`),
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
  const patients = await inheritedPatients(card);
  await expect(patients).toHaveValue("1");
  await expect(patients).toBeDisabled();
  await card
    .getByRole("textbox", { name: "Name in Arabic", exact: true })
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
    .getByRole("textbox", { name: "Phone Number", exact: true })
    .fill("01022222222");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    card
      .getByRole("alert")
      .filter({ hasText: "Changed elsewhere; refresh before saving." }),
  ).toBeVisible();
  await expect(
    card.getByRole("textbox", { name: "Phone Number", exact: true }),
  ).toHaveValue("01022222222");
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Phone Number", exact: true }),
  ).toHaveValue("01011111111");
  await expect(
    card.getByRole("textbox", { name: "Phone Number", exact: true }),
  ).toBeDisabled();
  target.accessVersion = 4;
  target.applicationAccess.version = 4;
  target.phone = "01033333333";
  await page.reload();
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Phone Number", exact: true }),
  ).toHaveValue("01033333333");
});
test("record close blocks account edits and offers only reopen for closed data", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".account-access-details");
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
for (const lang of ["ar", "en"] as const)
  for (const group of ["team", "administrators"])
    test(`${lang} new ${group} account is created in two steps and then shows the result`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width: 1440, height: 1000 });
      const { writes } = await fixture(page, { lang });
      await page.goto("/staff/admin/team?section=new");
      const card = page.locator(".account-access-new");
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(".account-access-details")).toHaveCount(0);
      await expect(page.locator(".account-access-sidebar")).toHaveCount(0);
      await expect(page.getByRole("searchbox")).toHaveCount(0);
      const steps = card.getByRole("list", {
        name: ar ? "خطوات إنشاء الحساب" : "Account Creation Steps",
      });
      await expect(steps.getByRole("listitem")).toHaveText(
        ar
          ? ["1بيانات المستخدم", "2الدور والصلاحيات"]
          : ["1User Data", "2Role and Access"],
      );
      const current = steps.locator('[aria-current="step"]');
      await expect(current).toContainText(ar ? "بيانات المستخدم" : "User Data");

      // Step 1 holds the user data only, without a repeated heading.
      const userData = card.locator(".account-create-fields");
      await expect(
        card.getByRole("heading", {
          name: ar ? "بيانات المستخدم" : "User Data",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(userData).toBeVisible();
      expect(
        await userData
          .locator("input[name], select[name]")
          .evaluateAll((fields) =>
            fields.map((field) => field.getAttribute("name")),
          ),
      ).toEqual(["name", "nameEn", "email", "phone", "username", "password"]);
      await expect(card.locator(".account-role-access")).toHaveCount(0);
      const next = card.getByRole("button", {
        name: ar ? "التالي" : "Next",
        exact: true,
      });
      // The arrow points forward: left in Arabic, right in English.
      const arrow = await next.locator("svg").evaluate((icon) => {
        const box = icon.getBoundingClientRect();
        const matrix = new DOMMatrix(getComputedStyle(icon).transform);
        return { mirrored: matrix.a < 0, width: box.width };
      });
      expect(arrow.width).toBeGreaterThan(0);
      await expect(next.locator("svg")).toHaveClass(/lucide-arrow-right/);
      expect(arrow.mirrored).toBe(ar);
      // Required fields keep the user on step 1.
      await next.click();
      await expect(current).toContainText(ar ? "بيانات المستخدم" : "User Data");
      const nameField = card.getByRole("textbox", {
        name: ar ? "الاسم بالعربية" : "Name in Arabic",
        exact: true,
      });
      await nameField.fill("New person");
      await card
        .getByRole("textbox", {
          name: ar ? "الاسم بالانجليزية" : "Name in English",
          exact: true,
        })
        .fill("New Person English");
      const email = card.getByRole("textbox", {
        name: ar ? "البريد الإلكتروني" : "Email",
        exact: true,
      });
      await expect(email).toHaveAttribute("type", "email");
      await expect(email).not.toHaveAttribute("required");
      await email.fill("new.person@example.test");
      await card
        .getByRole("textbox", {
          name: ar ? "اسم المستخدم" : "Username",
          exact: true,
        })
        .fill("new.person");
      await card
        .getByRole("textbox", {
          name: ar ? "رقم الهاتف" : "Phone Number",
          exact: true,
        })
        .fill("01022222222");
      const password = userData.locator('input[name="password"]');
      await expect(password).toHaveAttribute("type", "password");
      await expect(password).not.toHaveAttribute("required");
      if (group === "administrators")
        await password.fill("Synthetic-admin-password-123!");
      await next.click();

      // Step 2 reviews the data and picks the role.
      await expect(current).toContainText(
        ar ? "الدور والصلاحيات" : "Role and Access",
      );
      await expect(card.locator('input[name="username"]')).toHaveCount(0);
      const review = card.locator(".account-create-review");
      await expect(review).toContainText("New person");
      await expect(review).toContainText("new.person@example.test");
      await expect(review).not.toContainText("Synthetic-admin-password-123!");
      await expect(
        card.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
      ).toHaveCount(0);
      await expect(
        card.locator(".account-create-review dl > div").first(),
      ).toHaveCSS("flex-direction", "column");
      await expect(card.locator('select[name="active"]')).toHaveCount(0);
      const role = card.getByRole("combobox", {
        name: ar ? "الدور" : "Role",
        exact: true,
      });
      await expect(role).toBeFocused();
      await expect(
        card.locator('label.field:has(select[name="workspaceRole"]) > span'),
      ).toHaveClass(/visually-hidden/);
      await expect(role.locator("option")).toHaveText(
        ar
          ? ["طبيب", "استقبال", "مدير النظام"]
          : ["Doctor", "Reception", "System Administrator"],
      );
      await expect(role).toHaveValue("assistant");
      if (group === "administrators") await role.selectOption("admin");
      const roleAccess = card.locator(".account-role-access");
      await expect(
        roleAccess.getByRole("heading", {
          name: ar ? "الدور ومستويات التطبيقات" : "Role and Application Levels",
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await roleAccess.evaluate(
          (element) => element.closest("form") === null,
        ),
      ).toBeTruthy();
      const preview = roleAccess.locator(".system-role-permissions");
      await expect(preview).toBeVisible();
      await expectNoRoleExplanation(card, ar);
      const expand = card.getByRole("button", {
        name: ar ? "توسيع الكل" : "Expand All",
        exact: true,
      });
      await expect(expand).toBeEnabled();
      const patients = await inheritedPatients(card, ar);
      await expect(patients).toBeVisible();
      await expect(patients).toHaveValue(group === "team" ? "1" : "5");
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

      // Going back keeps what was entered.
      await card
        .getByRole("button", { name: ar ? "السابق" : "Back", exact: true })
        .click();
      await expect(nameField).toHaveValue("New person");
      await expect(nameField).toBeFocused();
      await next.click();
      if (group === "administrators") await role.selectOption("admin");

      const create = card.getByRole("button", {
        name: ar ? "إنشاء الحساب" : "Create Account",
        exact: true,
      });
      await expect(create).toBeEnabled();
      const [previewBox, createBox] = await Promise.all([
        roleAccess.boundingBox(),
        create.boundingBox(),
      ]);
      expect(createBox!.y).toBeGreaterThanOrEqual(
        previewBox!.y + previewBox!.height,
      );
      if (test.info().project.name === "chromium")
        await page.screenshot({
          path: test
            .info()
            .outputPath(`new-${group}-account-${lang}-desktop.png`),
          fullPage: true,
        });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      if (test.info().project.name === "chromium")
        await page.screenshot({
          path: test
            .info()
            .outputPath(`new-${group}-account-${lang}-390-mobile.png`),
          fullPage: true,
        });
      await create.click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].body).toMatchObject({
        workspaceRole: group === "team" ? "assistant" : "admin",
        name: "New person",
        nameEn: "New Person English",
        username: "new.person",
        phone: "01022222222",
        email: "new.person@example.test",
        temporary: group === "team",
      });
      if (group === "administrators")
        expect(writes[0].body.password).toBe("Synthetic-admin-password-123!");
      else expect(writes[0].body).not.toHaveProperty("password");
      expect(writes[0].body).not.toHaveProperty("permissions");
      expect(writes[0].body).not.toHaveProperty("applicationAccess");

      // The filled form is replaced by the creation result.
      const done = page.locator(".account-create-done");
      await expect(
        done.getByRole("heading", {
          name: ar ? "تم إنشاء الحساب" : "Account Created",
          exact: true,
        }),
      ).toBeFocused();
      await expect(done).toContainText("new.person");
      await expect(page.locator('input[name="name"]')).toHaveCount(0);
      await expect(
        done.getByRole("button", {
          name: ar ? "نسخ كلمة المرور" : "Copy password",
        }),
      ).toHaveCount(0);
      if (group === "team")
        await expect(done).toContainText("Temp-7Q4-synthetic");
      else
        await expect(done.locator(".account-create-password")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      if (test.info().project.name === "chromium")
        await page.screenshot({
          path: test
            .info()
            .outputPath(`new-${group}-account-${lang}-created.png`),
          fullPage: true,
        });
      await done
        .getByRole("button", {
          name: ar ? "إنشاء حساب آخر" : "Create Another Account",
          exact: true,
        })
        .click();
      await expect(nameField).toHaveValue("");
      await expect(nameField).toBeFocused();
      await expect(current).toContainText(ar ? "بيانات المستخدم" : "User Data");
    });
test("account creation result links to the accounts list", async ({ page }) => {
  await fixture(page);
  await page.goto("/staff/admin/team?section=new");
  const card = page.locator(".account-access-new");
  await card.locator('input[name="name"]').fill("Listed person");
  await card.locator('input[name="username"]').fill("listed.person");
  await card.getByRole("button", { name: "Next", exact: true }).click();
  await card
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await page
    .locator(".account-create-done")
    .getByRole("button", { name: "View Accounts", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin\/team\?section=accounts$/);
  await expect(page.locator(".account-access-sidebar")).toBeVisible();
});
for (const lang of ["ar", "en"] as const)
  test(`${lang} new account step 1 rejects usernames and passwords the server would refuse`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await fixture(page, { lang });
    await page.goto("/staff/admin/team?section=new");
    const card = page.locator(".account-access-new");
    const username = card.locator('input[name="username"]');
    const password = card.locator('input[name="password"]');
    const next = card.getByRole("button", {
      name: ar ? "التالي" : "Next",
      exact: true,
    });
    const current = card.locator('[aria-current="step"]');
    await card.locator('input[name="name"]').fill("Arabic username");
    await username.fill("قلق");
    await next.click();
    await expect(current).toContainText(ar ? "بيانات المستخدم" : "User Data");
    await expect(username).toBeFocused();
    expect(
      await username.evaluate((el: HTMLInputElement) => el.validationMessage),
    ).toBe(
      ar
        ? "اسم المستخدم يُكتب بأحرف إنجليزية أو أرقام أو الرموز _ . @ + - فقط، من 3 إلى 100 حرف."
        : "Usernames use only English letters, digits or _ . @ + -, from 3 to 100 characters.",
    );
    await username.fill("dr.qalaq");
    await password.fill("short");
    await next.click();
    await expect(current).toContainText(ar ? "بيانات المستخدم" : "User Data");
    await expect(password).toBeFocused();
    await password.fill("");
    await next.click();
    await expect(current).toContainText(
      ar ? "الدور والصلاحيات" : "Role and Access",
    );
    expect(writes).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} new account needs a name in Arabic or in English`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const { writes } = await fixture(page, { lang });
    await page.goto("/staff/admin/team?section=new");
    const card = page.locator(".account-access-new");
    const name = card.locator('input[name="name"]');
    const nameEn = card.locator('input[name="nameEn"]');
    const next = card.getByRole("button", {
      name: ar ? "التالي" : "Next",
      exact: true,
    });
    await expect(name).toHaveAttribute("required", "");
    await expect(nameEn).toHaveAttribute("required", "");
    await card.locator('input[name="username"]').fill("english.only");
    await next.click();
    await expect(name).toBeFocused();
    expect(
      await name.evaluate((el: HTMLInputElement) => el.validationMessage),
    ).toBe(
      ar
        ? "أدخل الاسم بالعربية أو بالإنجليزية."
        : "Enter the name in Arabic or in English.",
    );
    await nameEn.fill("English Only");
    await expect(name).not.toHaveAttribute("required", "");
    await next.click();
    await card
      .getByRole("button", {
        name: ar ? "إنشاء الحساب" : "Create Account",
        exact: true,
      })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      name: "",
      nameEn: "English Only",
      username: "english.only",
    });
    await expect(page.locator(".account-create-done")).toContainText(
      "English Only",
    );
  });

test("a taken username returns to step 1 with the username marked", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  await page.route("**/api/v1/staff/users", (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({
          status: 409,
          json: {
            error: { code: "username_unavailable", message: "Unavailable" },
          },
        }),
  );
  await page.goto("/staff/admin/team?section=new");
  const card = page.locator(".account-access-new");
  await card.locator('input[name="name"]').fill("Taken person");
  await card.locator('input[name="username"]').fill("taken.person");
  await card.getByRole("button", { name: "Next", exact: true }).click();
  await card
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await expect(card.locator('[aria-current="step"]')).toContainText(
    "User Data",
  );
  await expect(
    card.getByRole("alert").filter({
      hasText: "This username is already taken. Choose another one.",
    }),
  ).toBeVisible();
  const username = card.locator('input[name="username"]');
  await expect(username).toBeFocused();
  await expect(username).toHaveValue("taken.person");
  await expect(card.locator('input[name="name"]')).toHaveValue("Taken person");
  await username.fill("free.person");
  await expect(card.getByRole("alert")).toHaveCount(0);
  expect(writes).toHaveLength(0);
});
test("merged team accounts keep denied administrator records and roles hidden", async ({
  page,
}) => {
  await fixture(page, {
    levels: { team: 1, administrators: 0, roles: 0, patients: 0, clinic: 0 },
    extraAccounts: [
      {
        id: "hidden-admin",
        name: "Hidden administrator",
        portal: "staff",
        workspaceRole: "admin",
        active: true,
      },
    ],
  });
  await expect(
    page.getByRole("button", { name: "Hidden administrator", exact: true }),
  ).toHaveCount(0);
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
  await expect(page).toHaveURL(/\/staff\/admin\/team$/);
  await expect(page.locator(".account-access-sidebar")).toHaveCount(0);
  await expect(page.locator(".account-access-details")).toHaveCount(0);
});

test("administrator-only access opens the merged team app and creates administrators", async ({
  page,
}) => {
  const { target, writes } = await fixture(page, {
    levels: { team: 0, administrators: 2, roles: 1, patients: 5, clinic: 0 },
    extraAccounts: [
      {
        id: "visible-admin",
        name: "Visible administrator",
        portal: "staff",
        workspaceRole: "admin",
        active: true,
      },
    ],
  });
  await expect(
    page.getByRole("button", { name: target.name, exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Visible administrator", exact: true }),
  ).toBeVisible();
  await page.goto("/staff/admin/team?section=new");
  const card = page.locator(".account-access-new");
  const role = card.getByRole("combobox", { name: "Role", exact: true });
  await card.locator('input[name="name"]').fill("New administrator");
  await card.locator('input[name="username"]').fill("new.admin");
  await card.getByRole("button", { name: "Next", exact: true }).click();
  await expect(role.locator("option")).toHaveText(["System Administrator"]);
  await card
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body.workspaceRole).toBe("admin");
});

test("merged team creation filters role choices by each account domain's creation access", async ({
  page,
}) => {
  await fixture(page, {
    levels: { team: 2, administrators: 1, roles: 5, patients: 5, clinic: 0 },
  });
  await page.goto("/staff/admin/team?section=new");
  const card = page.locator(".account-access-new");
  await card.locator('input[name="name"]').fill("Filtered person");
  await card.locator('input[name="username"]').fill("filtered.person");
  await card.getByRole("button", { name: "Next", exact: true }).click();
  const role = card.getByRole("combobox", { name: "Role", exact: true });
  await expect(role.locator("option")).toHaveText(["Doctor", "Reception"]);
});
test("Arabic mobile inherited account access remains contained and searchable", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, { lang: "ar" });
  await page.getByRole("searchbox", { name: "بحث الحسابات" }).fill("nour");
  const card = await editAccount(page, true);
  await expect(await inheritedPatients(card, true)).toBeVisible();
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
  await card.locator(".medication-select").first().click();
  await expect(
    card.getByRole("button", { name: "Add Medicine", exact: true }),
  ).toBeEnabled();
  await expect(
    card.getByRole("textbox", { name: "Arabic Name", exact: true }),
  ).toBeDisabled();
});
test("a saved closed catalog item stays read only while its neighbor remains editable", async ({
  page,
}) => {
  const { writes } = await fixture(page, {
    closedMedicine: true,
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
  await card.locator(".medication-select").first().click();
  await expect(
    card.getByRole("button", { name: "Reopen Medicine", exact: true }),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Edit Medicine", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("textbox", { name: "Arabic Name", exact: true }),
  ).toBeDisabled();
  await card.getByRole("button", { name: "Neighbor", exact: true }).click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Arabic Name", exact: true }),
  ).toBeEnabled();
  await card
    .getByRole("textbox", { name: "English Name", exact: true })
    .fill("Neighbor renamed");
  await card.getByRole("button", { name: "Medicine", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Arabic Name", exact: true }),
  ).toBeDisabled();
  expect(writes).toHaveLength(0);
  await card
    .getByRole("button", { name: "Reopen Medicine", exact: true })
    .click();
  await expect(
    card.getByRole("button", { name: "Edit Medicine", exact: true }),
  ).toBeEnabled();
  await expect(
    card.getByRole("textbox", { name: "Arabic Name", exact: true }),
  ).toBeDisabled();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    applicationId: "medications",
    resourceType: "setting-item",
    resourceId: "clinicalMasterData",
    itemKey: "medications/medicine",
    version: 1,
    closed: false,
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
  const card = page.locator(".account-access-details");
  await card.getByRole("button", { name: "Close", exact: true }).click();
  await expect(card.locator(".data-lock-state")).toHaveAttribute(
    "data-closed",
    "true",
  );
  await expect(
    card.getByText("Closed for Editing", { exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Reopen", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Deactivate Account", exact: true }),
  ).toHaveCount(0);
});
test("failed close leaves the account readable and editable with the error visible", async ({
  page,
}) => {
  await fixture(page, { fail: true });
  await page.getByRole("button", { name: "Nour", exact: true }).click();
  const card = page.locator(".account-access-details");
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
  const card = page.locator(".account-access-new");
  await card
    .getByRole("textbox", { name: "Name in Arabic", exact: true })
    .fill("Draft person");
  await card
    .getByRole("textbox", { name: "Username", exact: true })
    .fill("draft.person");
  await card.getByRole("button", { name: "Next", exact: true }).click();
  await card
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption("doctor");
  await card
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await expect(
    card
      .getByRole("alert")
      .filter({ hasText: "Cannot delegate this level — Patients" }),
  ).toBeVisible();
  await expect(page.locator(".account-create-done")).toHaveCount(0);
  await expect(
    card.getByRole("combobox", { name: "Role", exact: true }),
  ).toHaveValue("doctor");
  await card.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "Name in Arabic", exact: true }),
  ).toHaveValue("Draft person");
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
    .getByRole("button", { name: "Close all medicine settings", exact: true })
    .click();
  const card = page.locator(".medication-settings");
  await expect(
    card.getByRole("button", { name: "Neighbor", exact: true }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Neighbor", exact: true }).click();
  await expect(
    card.getByRole("textbox", { name: "English Name", exact: true }),
  ).toHaveValue("Neighbor");
  await expect(
    card.getByRole("textbox", { name: "English Name", exact: true }),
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
    name: "Download Encrypted Backups",
    exact: true,
  });
  await expect(button).toBeEnabled();
  const downloaded = page.waitForEvent("download");
  await button.click();
  await downloaded;
  expect(requests).toEqual(["POST"]);
});
