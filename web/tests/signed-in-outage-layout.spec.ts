import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

// A signed-in team member who reloads while the clinic server is away stays in
// the team workspace layout; the public pages (clinic setup, home, sign-in) do
// not take over with the outage message.
async function fixture(page: Page) {
  const state = { unreachable: false, signedOut: false };
  await serveRegistrationBuild(page);
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    if (state.unreachable) return route.abort("connectionfailed");
    const path = new URL(route.request().url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameAr: "عيادة", nameEn: "Clinic" }, policies: [] };
    else if (path.endsWith("/auth/me")) {
      if (state.signedOut)
        return route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Signed out" } },
        });
      data = {
        actor: {
          id: "fixture",
          name: "Fixture",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["*"],
        },
        csrf: "fixture",
      };
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/clinic");
  await expect(page.locator(".app-shell")).toBeVisible();
  return state;
}

test("signed-in reload during an outage keeps the team layout", async ({
  page,
}) => {
  const state = await fixture(page);
  state.unreachable = true;
  await page.reload();
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(page.locator(".public-main")).toHaveCount(0);
  await expect(page.locator(".system-connection-banner")).toBeVisible();
});

test("an expired session found on reconnect returns to sign-in", async ({
  page,
}) => {
  const state = await fixture(page);
  state.unreachable = true;
  await page.reload();
  await expect(page.locator(".app-shell")).toBeVisible();
  state.unreachable = false;
  state.signedOut = true;
  // The 15-second reachability check reopens the start once the server is back.
  await expect(page.locator(".public-main")).toBeVisible({ timeout: 25000 });
  await expect(page.locator(".app-shell")).toHaveCount(0);
});

test("without a prior sign-in the outage still shows on the public page", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await page.route("**/api/v1/**", (route) => route.abort("connectionfailed"));
  await page.goto("/staff");
  await expect(page.locator(".public-main .state-unreachable")).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveCount(0);
});
