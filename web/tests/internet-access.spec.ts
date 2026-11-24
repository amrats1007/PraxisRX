import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

// Same synthetic token shape as the Go tests: base64 JSON {a, t, s}.
const token = Buffer.from(
  JSON.stringify({
    a: "0123456789abcdef0123456789abcdef",
    t: "6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60",
    s: Buffer.from("s".repeat(32)).toString("base64"),
  }),
).toString("base64");

function view(overrides: any = {}) {
  return {
    version: 0,
    value: {
      mode: "single",
      staffEnabled: false,
      guardianEnabled: false,
      localPort: 9081,
    },
    status: {
      available: true,
      listener: "off",
      token: { configured: false },
      tunnel: {
        state: "off",
        connections: 0,
        restarts: 0,
        since: "2026-11-23T00:00:00Z",
      },
    },
    listener: "lan",
    canChange: true,
    ...overrides,
  };
}

type OpenOptions = {
  /** Replaces the page view for the nth read (1-based) of the settings. */
  viewForRead?: (read: number) => any;
  failRead?: boolean;
  failTest?: boolean;
};

const unavailable = (route: any) =>
  route.fulfill({
    status: 503,
    json: { error: { code: "unavailable", message: "Synthetic unavailable" } },
  });

async function open(
  page: Page,
  initial = view(),
  lang: "en" | "ar" = "en",
  options: OpenOptions = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  const saves: any[] = [];
  let current: any = initial;
  let reads = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    let data: any = [];
    if (path === "/setup") data = { required: false, development: false };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "admin",
          name: "Admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["*"],
          mustChangePassword: false,
        },
        csrf: "csrf",
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة", nameEn: "Clinic" },
        visitTypes: [],
        policies: [],
      };
    else if (path === "/staff/application-access")
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (
      path === "/staff/settings/internet-access" &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON();
      saves.push(body);
      current = view({
        version: current.version + 1,
        value: body.value,
        status: {
          ...current.status,
          listener: "listening",
          token: {
            configured: true,
            tunnelId: "6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60",
          },
        },
      });
      data = current;
    } else if (path === "/staff/settings/internet-access") {
      reads++;
      if (options.failRead) return unavailable(route);
      if (options.viewForRead) current = options.viewForRead(reads);
      data = current;
    } else if (path === "/staff/settings/internet-access/test") {
      if (options.failTest) return unavailable(route);
      data = {
        results: [
          {
            host: "clinic.example.com",
            portals: ["staff", "guardian"],
            result: "ok",
            status: 200,
          },
        ],
        status: current.status,
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/internet-access");
  if (!options.failRead) {
    await expect(page.locator(".internet-access")).toBeVisible({
      timeout: 15_000,
    });
  }
  return { saves, reads: () => reads };
}

const enabledSingle = {
  mode: "single",
  address: "clinic.example.com",
  staffEnabled: true,
  guardianEnabled: true,
  localPort: 9081,
};

test("single address setup shows links and Cloudflare values, then saves with password", async ({
  page,
}) => {
  const { saves } = await open(page);
  await page.getByLabel("One Address").check();
  await page.getByLabel("Public Address").fill("https://Clinic.Example.com/");
  await page.getByLabel("Staff Portal").check();
  await page.getByLabel("Guardian Portal").check();
  await expect(
    page.getByText("https://clinic.example.com/staff"),
  ).toBeVisible();
  await expect(
    page.getByText("https://clinic.example.com/guardian"),
  ).toBeVisible();
  await expect(page.getByText("http://127.0.0.1:9081").first()).toBeVisible();
  await page
    .getByLabel("Tunnel Token")
    .fill(`cloudflared.exe service install ${token}`);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByLabel("Current Password").fill("Secret123!");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    version: 0,
    currentPassword: "Secret123!",
    token,
    value: enabledSingle,
  });
});

test("two subdomains require distinct valid addresses", async ({ page }) => {
  await open(page);
  await page.getByLabel("Two Subdomains").check();
  await page.getByLabel("Staff Portal").check();
  await page.getByLabel("Guardian Portal").check();
  await page.getByLabel("Staff Address").fill("same.example.com");
  await page.getByLabel("Guardian Address").fill("same.example.com");
  await expect(
    page.getByText("The two addresses must be different."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
});

test("changing an address in use warns about sign-outs and reinstalling the app", async ({
  page,
}) => {
  await open(page, view({ version: 2, value: enabledSingle }));
  await page.getByLabel("Two Subdomains").check();
  await page.getByLabel("Staff Address").fill("staff.example.com");
  await page.getByLabel("Guardian Address").fill("parents.example.com");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText(/signed in will need to sign in again/),
  ).toBeVisible();
  await expect(
    page.getByText(/installed app must be reinstalled/),
  ).toBeVisible();
});

test("outside the clinic only switching off is offered", async ({ page }) => {
  const { saves } = await open(
    page,
    view({
      version: 3,
      listener: "internet",
      canChange: false,
      blockedCode: "internet_access_local_only",
      value: enabledSingle,
    }),
  );
  await expect(
    page.getByText(/only from inside the clinic network/),
  ).toBeVisible();
  await expect(page.getByLabel("Public Address")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await page.getByRole("button", { name: "Turn Off Internet Access" }).click();
  await page.getByLabel("Current Password").fill("Secret123!");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    version: 3,
    value: { ...enabledSingle, staffEnabled: false, guardianEnabled: false },
  });
  expect(saves[0].token).toBeUndefined();
});

test("connection test reports each address", async ({ page }) => {
  await open(page, view({ version: 1, value: enabledSingle }));
  await page.getByRole("button", { name: "Test Connection" }).click();
  await expect(
    page.getByText("clinic.example.com reaches this clinic."),
  ).toBeVisible();
});

test("connection testing follows saved enabled portals", async ({ page }) => {
  await open(page);
  const testConnection = page.getByRole("button", { name: "Test Connection" });
  await page.getByLabel("Public Address").fill("clinic.example.com");
  await page.getByLabel("Staff Portal").check();
  await expect(
    page.getByText("https://clinic.example.com/staff"),
  ).toBeVisible();
  await expect(testConnection).toBeDisabled();

  await page.getByRole("button", { name: "Save" }).click();
  await page.getByLabel("Current Password").fill("Secret123!");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(testConnection).toBeEnabled();
  await testConnection.click();
  const result = page.getByText("clinic.example.com reaches this clinic.");
  await expect(result).toBeVisible();

  await page.getByRole("switch", { name: "Staff Portal" }).uncheck();
  await expect(testConnection).toBeEnabled();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByLabel("Current Password").fill("Secret123!");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(testConnection).toBeDisabled();
  await expect(result).toHaveCount(0);
});

test("the displayed staff portal URL can be copied", async ({ page }) => {
  await open(page, view({ value: enabledSingle }));
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) =>
          sessionStorage.setItem("copied-url", text),
      },
    });
  });
  const copy = page.getByRole("button", { name: "Copy staff portal link" });
  await expect(copy).toBeVisible();
  await copy.click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("copied-url"))).toBe(
    "https://clinic.example.com/staff",
  );
});

test("an address can be typed one character at a time", async ({ page }) => {
  await open(page);
  await page.getByLabel("Staff Portal").check();
  await page
    .getByLabel("Public Address")
    .pressSequentially("clinic.example.com");
  await expect(page.getByLabel("Public Address")).toHaveValue(
    "clinic.example.com",
  );
  await expect(
    page.getByText("https://clinic.example.com/staff"),
  ).toBeVisible();
});

test("Arabic page renders right to left", async ({ page }) => {
  await open(page, view(), "ar");
  await expect(page.getByLabel("عنوان واحد")).toBeVisible();
  await expect(page.getByLabel("نطاقان فرعيان")).toBeVisible();
  await expect(page.locator(".internet-access")).toHaveAttribute("dir", "rtl");
});

test("Arabic settings stack at 320px and keep long URLs inside the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const address = `${"a".repeat(63)}.${"b".repeat(63)}.example.com`;
  await open(page, view({ value: { ...enabledSingle, address } }), "ar");
  const settings = page.getByRole("heading", { name: "العناوين والبوابات" });
  const cloudflare = page.getByRole("heading", { name: "إعداد Cloudflare" });
  const link = page.getByText(`https://${address}/staff`, { exact: true });
  await expect(link).toBeVisible();
  await expect(page.getByLabel("العنوان العام")).toHaveAttribute("dir", "ltr");
  const settingsBox = (await settings.boundingBox())!;
  const cloudflareBox = (await cloudflare.boundingBox())!;
  expect(cloudflareBox.y).toBeGreaterThan(settingsBox.y + settingsBox.height);
  expect(
    await page
      .locator(".internet-access")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await expect(
    page.getByRole("button", { name: "حفظ", exact: true }),
  ).toBeVisible();
});

const connecting = (state: string, connections = 0) =>
  view({
    version: 1,
    value: enabledSingle,
    status: {
      available: true,
      listener: "listening",
      token: {
        configured: true,
        tunnelId: "6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60",
      },
      tunnel: {
        state,
        connections,
        restarts: 0,
        since: "2026-11-23T00:00:00Z",
      },
    },
  });

test("a failed load shows the error with Retry instead of an empty page", async ({
  page,
}) => {
  await open(page, view(), "en", { failRead: true });
  const alert = page.locator(".state.error");
  await expect(alert).toContainText("Synthetic unavailable");
  await expect(alert.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("status refreshes by itself until the tunnel connects, then stops", async ({
  page,
}) => {
  const { reads } = await open(page, connecting("starting"), "en", {
    viewForRead: (read) =>
      read < 2 ? connecting("starting") : connecting("connected", 2),
  });
  await expect(page.getByText("Connecting…")).toBeVisible();
  await expect(page.getByText("Connected (2 connections)")).toBeVisible({
    timeout: 12_000,
  });
  const settled = reads();
  await page.waitForTimeout(6_000);
  expect(reads()).toBe(settled);
});

test("Cloudflare Access fields are checked before saving", async ({ page }) => {
  await open(page, view({ version: 1, value: enabledSingle }));
  const save = page.getByRole("button", { name: "Save" });
  await expect(save).toBeEnabled();
  await page.getByText("Advanced Settings").click();
  await page
    .getByLabel("Cloudflare Access Issuer (Optional)")
    .fill("https://team.cloudflareaccess.com");
  await expect(
    page.getByText(
      "Enter both the Cloudflare Access issuer and the application audience, or leave both empty.",
    ),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await page
    .getByLabel("Access Application Audience (AUD)")
    .fill("a1b2c3d4e5f6");
  await page
    .getByLabel("Cloudflare Access Issuer (Optional)")
    .fill("https://evil.example.com");
  await expect(
    page.getByText(
      "The Access issuer must look like https://team.cloudflareaccess.com.",
    ),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await page
    .getByLabel("Cloudflare Access Issuer (Optional)")
    .fill("https://team.cloudflareaccess.com");
  await expect(page.locator(".internet-access-error")).toHaveCount(0);
  await expect(save).toBeEnabled();
});

test("an Access problem opens Advanced Settings so the message is visible", async ({
  page,
}) => {
  await open(
    page,
    view({
      version: 1,
      value: {
        ...enabledSingle,
        access: { issuer: "https://team.cloudflareaccess.com", audience: "" },
      },
    }),
  );
  await expect(
    page.getByText(
      "Enter both the Cloudflare Access issuer and the application audience, or leave both empty.",
    ),
  ).toBeVisible();
});

test("a failed connection test says so instead of 'Could not save'", async ({
  page,
}) => {
  await open(page, view({ version: 1, value: enabledSingle }), "en", {
    failTest: true,
  });
  await page.getByRole("button", { name: "Test Connection" }).click();
  await expect(
    page.getByText("Could not test the connection. Try again shortly."),
  ).toBeVisible();
  await expect(page.getByText("Could not save.")).toHaveCount(0);
});

test("damaged saved settings are explained on the page", async ({ page }) => {
  const damaged = view();
  damaged.status = { ...damaged.status, invalidConfiguration: true } as any;
  await open(page, damaged);
  await expect(
    page.getByText(
      "The saved settings are damaged, so access is off. Review them and save again.",
    ),
  ).toBeVisible();
});
