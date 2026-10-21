import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test.use({ serviceWorkers: "block" });

const catalog = [
  "patients.read",
  "patients.register",
  "guardians.manage",
  "appointments.manage",
  "visits.manage",
  "visits.intake",
  "clinical.read",
  "clinical.write",
  "visits.finish",
  "clinical.sign", // Legacy server catalogs must not expose this retired grant.
  "clinical.restrict",
  "results.capture",
  "vaccinations.administer",
  "records.read",
  "records.print",
  "stock.manage",
  "payments.record",
  "payments.verify",
  "refunds.request",
  "refunds.approve",
  "refunds.execute",
  "chat.use",
  "reports.read",
  "settings.manage",
  "users.manage",
  "attachments.upload",
  "printing.manage",
  "backup.manage",
];

async function accounts(
  page: Page,
  language = "en",
  permissions = ["*"],
  targetPermissions = ["*"],
) {
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    language,
  );
  const writes: Record<string, unknown>[] = [];
  const target = {
    id: "legacy-target",
    name: "Legacy clinician",
    username: "legacy.clinician",
    portal: "staff",
    permissions: targetPermissions,
    active: true,
    mustChangePassword: false,
    workspaceRole: "",
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Test clinic" }, policies: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "manager",
          name: "Account manager",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/permissions")) data = catalog;
    else if (path.endsWith("/users/legacy-target/access")) {
      const body = request.postDataJSON();
      writes.push(body);
      Object.assign(target, body);
      data = { updated: true };
    } else if (path.endsWith("/users")) data = [target];
    else if (path.endsWith("/settings")) data = {};
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/team?section=accounts");
  await expect(
    page.locator(".card").getByRole("heading", {
      name: language === "en" ? "Clinic team" : "فريق العيادة",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Legacy clinician", exact: true })
    .click();
  const edit = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name:
        language === "en"
          ? "Account access: Legacy clinician"
          : "صلاحيات الحساب: Legacy clinician",
      exact: true,
    }),
  });
  await expect(edit).toBeVisible();
  await expect(edit.locator('input[value="patients.read"]')).toBeVisible();
  for (const control of await edit
    .locator("form")
    .first()
    .locator("input,select,textarea")
    .all())
    await expect(control).toBeDisabled();
  await edit
    .getByRole("button", {
      name: language === "en" ? "Edit" : "تعديل",
      exact: true,
    })
    .click();
  return { edit, writes };
}

test("finite account managers can preserve retired grants while editing and deactivating legacy accounts", async ({
  page,
}) => {
  const { edit, writes } = await accounts(
    page,
    "en",
    ["users.read", "users.manage", "users.delete", "patients.read"],
    ["patients.read", "growth.manage"],
  );
  await edit
    .getByRole("combobox", { name: "Account workspace", exact: true })
    .selectOption("assistant");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    permissions: ["patients.read", "growth.manage"],
    workspaceRole: "assistant",
    active: true,
  });
  await edit
    .getByRole("button", { name: "Deactivate account", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({
    permissions: ["patients.read", "growth.manage"],
    active: false,
  });
});

test("role-only and status edits preserve existing wildcard authority", async ({
  page,
}) => {
  const { edit, writes } = await accounts(page);
  await edit
    .getByRole("combobox", { name: "Account workspace", exact: true })
    .selectOption("assistant");
  await edit
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("false");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({
    permissions: ["*"],
    active: false,
    workspaceRole: "assistant",
  });
});

test("stale signing grants never appear in the catalog or return in an account edit payload", async ({
  page,
}) => {
  const { edit, writes } = await accounts(
    page,
    "en",
    ["users.read", "users.manage", "patients.read"],
    ["patients.read", "clinical.sign"],
  );
  await expect(page.locator('input[value="clinical.sign"]')).toHaveCount(0);
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].permissions).toEqual(["patients.read"]);
});

test("explicit doctor preset replaces wildcard with finite vaccination-capable grants", async ({
  page,
}) => {
  const { edit, writes } = await accounts(page);
  await edit
    .getByRole("combobox", { name: "Account workspace", exact: true })
    .selectOption("doctor");
  await edit
    .getByRole("button", {
      name: "Apply suggested permissions for this account",
      exact: true,
    })
    .click();
  await expect(
    edit.getByText(
      "Saving will replace legacy wildcard access with the selected permissions.",
      { exact: true },
    ),
  ).toBeVisible();
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  const permissions = writes[0].permissions as string[];
  expect(permissions).not.toContain("*");
  expect(permissions).toEqual(
    expect.arrayContaining([
      "clinical.write",
      "vaccinations.administer",
      "visits.finish",
    ]),
  );
  expect(permissions).not.toContain("clinical.sign");
  expect(permissions).not.toContain("users.manage");
  expect(permissions).not.toContain("settings.manage");
  expect(permissions).not.toContain("stock.manage");
});

test("editing one wildcard grant explicitly selects finite access", async ({
  page,
}) => {
  const { edit, writes } = await accounts(page);
  const settings = edit.locator('input[value="settings.manage"]');
  await expect(settings).toBeChecked();
  await settings.uncheck();
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  const permissions = writes[0].permissions as string[];
  expect(permissions).not.toContain("*");
  expect(permissions).not.toContain("settings.manage");
  expect(permissions).toHaveLength(catalog.length - 1);
});

test("clinical assistant grants require explicit preset selection", async ({
  page,
}) => {
  await accounts(page);
  await page
    .getByRole("navigation", { name: "Clinic team sections" })
    .getByRole("button", { name: "New account", exact: true })
    .click();
  const create = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "New account", exact: true }),
  });
  await expect(
    create.getByRole("checkbox", {
      name: "Record vaccination administration",
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(create.locator('input[value="stock.manage"]')).not.toBeChecked();
  await create
    .getByRole("button", { name: "Clinical assistant", exact: true })
    .click();
  await expect(
    create.getByRole("combobox", { name: "Account workspace", exact: true }),
  ).toHaveValue("assistant");
  await expect(
    create.getByRole("checkbox", {
      name: "Record vaccination administration",
      exact: true,
    }),
  ).toBeChecked();
  await expect(create.locator('input[value="stock.manage"]')).not.toBeChecked();
  await expect(
    create.locator('input[value="clinical.write"]'),
  ).not.toBeChecked();
});
