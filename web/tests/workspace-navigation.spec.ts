import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function workspace(
  page: Page,
  role: string,
  permissions: string[],
  path = "/staff",
) {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const requests: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    let data: unknown = [];
    if (url.pathname.endsWith("/setup"))
      data = { required: false, development: true };
    if (url.pathname.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Test clinic" }, policies: [] };
    if (url.pathname.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff-1",
          name: "Test staff",
          portal: "staff",
          workspaceRole: role || undefined,
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    if (url.pathname.endsWith("/dashboard"))
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
        room: null,
      };
    if (url.pathname.endsWith("/settings")) data = {};
    await route.fulfill({ json: { data } });
  });
  await page.goto(path);
  await expect(page.locator("main")).toBeVisible();
  return requests;
}

test("doctor keeps administration separate and returns to the clinical workspace", async ({
  page,
}) => {
  await workspace(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "settings.manage",
    "users.manage",
  ]);
  const nav = page.locator(".doctor-app-cards");
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-app-cards")).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Settings", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await page.screenshot({
    path: `../.local/portal-workspaces/administration-${test.info().project.name}.png`,
    fullPage: true,
  });
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".administration-header")).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Clinical Workspace", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Return to My Workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-app-cards")).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "Settings", exact: true }),
  ).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".administration-home")).toBeVisible();
});

test("unauthorized administrative deep link canonicalizes without administrative data requests", async ({
  page,
}) => {
  const requests = await workspace(
    page,
    "assistant",
    ["patients.read", "appointments.manage"],
    "/staff/admin/settings",
  );
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(
    page.getByRole("button", {
      name: "Open Administration Workspace",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(
    requests.some((path) => /\/(settings|users|reports)$/.test(path)),
  ).toBe(false);
});

test("administrator signs in to the doctor workspace and can switch to administration", async ({
  page,
}) => {
  await workspace(page, "admin", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "users.manage",
    "settings.manage",
    "reports.read",
  ]);
  await expect(page).toHaveURL(/\/staff\/dashboard\?workspace=doctor$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-home")).toBeVisible();
  await page
    .locator("header.system-header")
    .getByRole("button", { name: "Switch Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-home")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/staff\/admin$/);
});

test("administrative role without grants shows no protected resources", async ({
  page,
}) => {
  const requests = await workspace(page, "admin", []);
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-home")).toContainText(
    "no available administrative tasks",
  );
  expect(
    requests.some((path) =>
      /\/(dashboard|patients|settings|users|reports|stock)$/.test(path),
    ),
  ).toBe(false);
});

test("retired inventory grants expose no inventory tools or resources", async ({
  page,
}) => {
  const requests = await workspace(
    page,
    "admin",
    ["stock.manage"],
    "/staff/admin/products",
  );
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-tool")).toHaveCount(0);
  await expect(
    page.getByText(
      "This account has no available administrative tasks. Contact the clinic administrator.",
    ),
  ).toBeVisible();
  expect(requests.some((path) => /\/stock(?:\/|$)/.test(path))).toBe(false);
});

test("live room entry does not move an administrative workspace into clinical", async ({
  page,
}) => {
  let socket: import("@playwright/test").WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  const requests = await workspace(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "settings.manage",
  ]);
  await expect.poll(() => !!socket).toBe(true);
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  const before = requests.filter((path) =>
    path.endsWith("/notifications"),
  ).length;
  socket!.send(
    JSON.stringify({ action: "visit.room_entry", resource: "visit-fixture" }),
  );
  await expect
    .poll(
      () => requests.filter((path) => path.endsWith("/notifications")).length,
    )
    .toBeGreaterThan(before);
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-home")).toBeVisible();
});

test("legacy doctor with administration access keeps clinical workspace and administrative switch", async ({
  page,
}) => {
  await workspace(page, "", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "users.manage",
  ]);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-app-cards")).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Open Administration Workspace",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page
      .locator(".doctor-app-cards")
      .getByRole("button", { name: "Clinical Workspace", exact: true }),
  ).toBeVisible();
});

test("old settings link opens isolated administration and supports refresh", async ({
  page,
}) => {
  await workspace(
    page,
    "doctor",
    ["patients.read", "clinical.read", "clinical.write", "users.manage"],
    "/staff/settings",
  );
  await expect(page).toHaveURL(/\/staff\/admin\/team$/);
  await expect(
    page.getByRole("button", { name: "Return to My Workspace", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/staff\/admin\/team$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".administration-app-header")).toBeVisible();
});
