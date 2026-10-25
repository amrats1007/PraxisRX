import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block", timezoneId: "America/New_York" });

const GiB = 1024 ** 3;
const healthy = () => ({
  version: "1.0.0",
  development: false,
  checkedAt: "2026-10-25T12:00:00Z",
  startedAt: "2026-10-25T10:00:00Z",
  uptimeSeconds: 7200,
  sessionsConnected: 3,
  database: {
    status: "ok",
    runtime: "sqlite",
    mode: "wal",
    pageCount: 400,
    pageSize: 4096,
    freePages: 20,
    logicalSizeBytes: 1638400,
    freeBytes: 81920,
    sizeBytes: 1638400,
    walBytes: 0,
    sharedMemoryBytes: 32768,
    fileStatsAvailable: true,
  },
  storage: {
    verified: true,
    development: false,
    bitlockerProtected: true,
    requireBitLocker: true,
    physicalDevicesDistinct: true,
    dataFileSystem: "NTFS",
    backupFileSystem: "NTFS",
    dataFileSystemACLs: true,
    backupFileSystemACLs: true,
    privateStateSeparate: true,
    warnings: [],
    volumes: [
      {
        kind: "data",
        path: "C:\\Clinic\\data",
        volume: "C:\\",
        totalBytes: 100 * GiB,
        availableBytes: 40 * GiB,
        freeBytes: 40 * GiB,
        usedBytes: 60 * GiB,
        status: "ok",
      },
      {
        kind: "backup",
        path: "D:\\Clinic\\backup",
        volume: "D:\\",
        totalBytes: 200 * GiB,
        availableBytes: 150 * GiB,
        freeBytes: 150 * GiB,
        usedBytes: 50 * GiB,
        status: "ok",
      },
    ],
  },
  backup: {
    ready: true,
    lastSuccess: "2026-10-25T11:00:00Z",
    stale: false,
    error: "",
    repositoryConfigured: true,
    cloudEnabled: false,
    lastCloudSuccess: "",
    cloudError: "",
  },
  certificate: {
    valid: true,
    notAfter: "2027-01-25T12:00:00Z",
    daysRemaining: 92,
    renewalRequired: false,
  },
  security: {
    remoteStaffEnabled: false,
    remoteGuardianEnabled: false,
    guardianPortalEnabled: false,
    sessionMinutes: 60,
    guardianSessionMinutes: 20,
  },
  lanListener: "0.0.0.0:8443",
  remoteStaffListenerConfigured: false,
  remoteGuardianListenerConfigured: false,
  tunnel: { state: "stopped", connectionVerified: false },
});

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    health?: any;
    levels?: Record<string, number>;
    permissions?: string[];
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  let levels = options.levels;
  let health: any = options.health ?? healthy(),
    fail = false,
    reads = 0;
  const writes: string[] = [];
  const permissions = options.permissions || ["*"];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() !== "GET") writes.push(path);
    let data: any = [];
    if (path === "/setup") data = { required: false, development: false };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "health-fixture",
          name: "Synthetic admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          applicationLevels: levels,
          mustChangePassword: false,
        },
        csrf: "synthetic-health",
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        visitTypes: [],
        policies: [],
      };
    else if (path === "/staff/application-access")
      data = openApplicationStates(permissions);
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path === "/staff/health") {
      reads++;
      if (fail)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Synthetic unavailable" },
          },
        });
      data = health;
    } else if (path === "/staff/settings") data = { _versions: {} };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/system-health");
  return {
    reads: () => reads,
    writes,
    update: (value: any) => {
      health = value;
    },
    fail: () => {
      fail = true;
    },
    revoke: () => {
      levels = { clinic: 1 };
      socket?.send(
        JSON.stringify({
          action: "session.changed",
          resource: "health-fixture",
        }),
      );
    },
  };
}

for (const lang of ["en", "ar"] as const) {
  test(`${lang} renders readable healthy metrics and contextual information`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang });
    const health = page.locator(".system-health"),
      ar = lang === "ar";
    await expect(
      health.getByRole("heading", {
        name: ar ? "الفحوص المتاحة سليمة" : "Available checks are healthy",
      }),
    ).toBeVisible();
    await expect(
      health.getByRole("heading", {
        name: ar ? "قاعدة البيانات" : "Database",
        exact: true,
      }),
    ).toBeVisible();
    await expect(health.getByText("40 GiB", { exact: true })).toBeVisible();
    await expect(health.getByRole("meter")).toHaveCount(2);
    await expect(
      health.getByText(ar ? "النسخ السحابي معطل" : "Cloud backup is disabled", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      health.getByText(
        ar
          ? "استجابة قاعدة البيانات لا تعني فحص سلامة محتواها."
          : "Database responsiveness does not confirm data integrity.",
      ),
    ).toBeVisible();
    await expect(
      health.getByRole("button", {
        name: ar ? "إعدادات الأمان" : "Security settings",
        exact: true,
      }),
    ).toBeVisible();
    await expect(health).not.toContainText("logicalSizeBytes");
    if (ar) {
      const byteOrder = await health
        .locator(".health-details dd")
        .filter({ hasText: "1.6 MiB" })
        .first()
        .evaluate((element) => {
          const node = element.querySelector("bdi")!.firstChild!;
          const digits = document.createRange(),
            unit = document.createRange();
          digits.setStart(node, 0);
          digits.setEnd(node, 3);
          unit.setStart(node, 4);
          unit.setEnd(node, 7);
          return {
            digits: digits.getBoundingClientRect().left,
            unit: unit.getBoundingClientRect().left,
          };
        });
      expect(byteOrder.digits).toBeLessThan(byteOrder.unit);
    }
    if (!ar)
      await expect(
        health.locator('time[datetime="2026-10-25T12:00:00Z"]'),
      ).toContainText("15:00");
    expect(f.writes).toEqual([]);
    await page.screenshot({
      path: `../.local/system-health/${lang}-1440-light.png`,
      fullPage: true,
    });
  });
}

test("shows capacity, backup and certificate alerts without treating a running tunnel as connectivity", async ({
  page,
}) => {
  const value = healthy();
  value.storage.volumes[0] = {
    ...value.storage.volumes[0],
    status: "critical",
    availableBytes: GiB / 2,
    freeBytes: GiB / 2,
    usedBytes: 99.5 * GiB,
  };
  value.backup.stale = true;
  value.certificate.renewalRequired = true;
  value.tunnel.state = "running";
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Immediate attention required" }),
  ).toBeVisible();
  await expect(
    health.getByText("Data storage is critically low on available space."),
  ).toBeVisible();
  await expect(
    health.getByText("The last successful backup is out of date."),
  ).toBeVisible();
  await expect(
    health.getByText("The TLS certificate needs renewal."),
  ).toBeVisible();
  await expect(
    health.getByText("Service running; external connectivity is unverified."),
  ).toBeVisible();
});

test("legacy, missing and invalid metrics remain unknown", async ({ page }) => {
  await fixture(page, {
    health: {
      version: "1.0.0",
      database: { status: "ok" },
      storage: {},
      certificate: {},
    },
  });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks are unavailable" }),
  ).toBeVisible();
  await expect(health.getByRole("meter")).toHaveCount(0);
  await expect(
    health.getByText("Disk capacity is unavailable for this location."),
  ).toHaveCount(2);
  await expect(health).not.toContainText("0 B");
  await expect(health).not.toContainText("NaN");
  await expect(health).not.toContainText("undefined");
});

test("enabled remote access warns when the configured tunnel is stopped", async ({
  page,
}) => {
  const value = healthy();
  value.security.remoteStaffEnabled = true;
  value.remoteStaffListenerConfigured = true;
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks need attention" }),
  ).toBeVisible();
  await expect(
    health.getByText(
      "Remote access is enabled but the tunnel service is not running; review the local service.",
    ),
  ).toBeVisible();
});

test("enabled remote access with a missing tunnel state remains unknown", async ({
  page,
}) => {
  const value: any = healthy();
  value.security.remoteStaffEnabled = true;
  value.remoteStaffListenerConfigured = true;
  value.tunnel = {};
  await fixture(page, { health: value });
  await expect(
    page
      .locator(".system-health")
      .getByRole("heading", { name: "Some checks are unavailable" }),
  ).toBeVisible();
});

for (const [label, security] of [
  ["absent security", undefined],
  ["null security", null],
  ["missing staff flag", { remoteGuardianEnabled: false }],
  ["missing guardian flag", { remoteStaffEnabled: false }],
  ["enabled staff with unknown guardian flag", { remoteStaffEnabled: true }],
] as const) {
  test(`${label} cannot produce a globally healthy summary`, async ({
    page,
  }) => {
    const value: any = healthy();
    value.security = security;
    value.tunnel.state = "running";
    value.remoteStaffListenerConfigured = true;
    await fixture(page, { health: value });
    const health = page.locator(".system-health");
    await expect(
      health.getByRole("heading", { name: "Some checks are unavailable" }),
    ).toBeVisible();
    await expect(
      health.getByRole("heading", { name: "Available checks are healthy" }),
    ).toHaveCount(0);
  });
}

test("invalid cloud configuration warns even when cloud is disabled", async ({
  page,
}) => {
  const value = healthy();
  value.backup.cloudError = "invalid_configuration";
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks need attention" }),
  ).toBeVisible();
  await expect(
    health.getByText(
      "Cloud backup configuration is invalid; review cloud backup settings.",
    ),
  ).toBeVisible();
  await expect(
    health.getByText("Cloud backup is disabled", { exact: true }),
  ).toHaveCount(0);
});

test("unreadable cloud status is unknown and distinct from invalid settings", async ({
  page,
}) => {
  const value: any = healthy();
  value.backup.cloudEnabled = null;
  value.backup.cloudError = "cloud_status_unavailable";
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks need attention" }),
  ).toBeVisible();
  await expect(
    health.getByText(
      "Cloud backup status could not be read for this check; enablement is unknown.",
    ),
  ).toBeVisible();
  await expect(
    health.getByText("Cloud backup is disabled", { exact: true }),
  ).toHaveCount(0);
  await expect(
    health.getByText(
      "Cloud backup configuration is invalid; review cloud backup settings.",
    ),
  ).toHaveCount(0);
});

test("an invalid cloud configuration with unknown enablement still warns", async ({
  page,
}) => {
  const value: any = healthy();
  value.backup.cloudEnabled = null;
  value.backup.cloudError = "invalid_configuration";
  await fixture(page, { health: value });
  await expect(
    page
      .locator(".system-health")
      .getByText(
        "Cloud backup configuration is invalid; review cloud backup settings.",
      ),
  ).toBeVisible();
});

test("development checks cannot claim production storage or TLS protection", async ({
  page,
}) => {
  const value = healthy();
  value.development = true;
  value.storage.development = true;
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByText(
      "Development mode: production storage and TLS protection are not verified.",
    ),
  ).toBeVisible();
  await expect(
    health.getByText("Production protection verified", { exact: true }),
  ).toHaveCount(0);
  await expect(
    health.getByText("Development certificate", { exact: true }),
  ).toBeVisible();
});

test("unavailable database file statistics keep responsiveness separate from missing sizes", async ({
  page,
}) => {
  const value: any = healthy();
  value.database.fileStatsAvailable = false;
  delete value.database.sizeBytes;
  delete value.database.walBytes;
  delete value.database.sharedMemoryBytes;
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(health.getByText("Responding", { exact: true })).toBeVisible();
  await expect(
    health.getByText("Database file sizes are unavailable for this check."),
  ).toBeVisible();
  await expect(
    health.getByRole("heading", { name: "Some checks are unavailable" }),
  ).toBeVisible();
  await expect(health).not.toContainText("0 B");
});

test("a failed database check leaves the other diagnostics visible", async ({
  page,
}) => {
  const value: any = healthy();
  value.database = { status: "unavailable" };
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByText(
      "The database did not respond to the health check; review the service.",
    ),
  ).toBeVisible();
  await expect(health.getByRole("meter")).toHaveCount(2);
  await expect(
    health.getByRole("heading", { name: "Backups", exact: true }),
  ).toBeVisible();
});

test("invalid capacity cannot produce a healthy meter", async ({ page }) => {
  const value: any = healthy();
  value.storage.volumes[0].availableBytes = -1;
  value.storage.volumes[1].totalBytes = 0;
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(health.getByRole("meter")).toHaveCount(0);
  await expect(
    health.getByText("Disk capacity is unavailable for this location."),
  ).toHaveCount(2);
  await expect(
    health.getByRole("heading", { name: "Some checks are unavailable" }),
  ).toBeVisible();
});

test("automatic refresh is opt-in and skips hidden or offline pages", async ({
  page,
}) => {
  await page.clock.install();
  const f = await fixture(page),
    health = page.locator(".system-health");
  await expect(health.getByRole("meter")).toHaveCount(2);
  const initial = f.reads();
  await page.clock.fastForward(60_001);
  expect(f.reads()).toBe(initial);
  await health
    .getByRole("checkbox", { name: "Refresh automatically every 60 seconds" })
    .check();
  await page.evaluate(() =>
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    }),
  );
  await page.clock.fastForward(60_001);
  expect(f.reads()).toBe(initial);
  await page.evaluate(() =>
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    }),
  );
  await page.clock.fastForward(60_001);
  await expect.poll(f.reads).toBe(initial + 1);
  await page.context().setOffline(true);
  const beforeOffline = f.reads();
  await page.clock.fastForward(120_001);
  expect(f.reads()).toBe(beforeOffline);
  await expect(
    health.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeDisabled();
});

test("automatic and manual refresh cannot overlap an in-flight read", async ({
  page,
}) => {
  await page.clock.install();
  await fixture(page);
  const health = page.locator(".system-health");
  await expect(health.getByRole("meter")).toHaveCount(2);
  let reads = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/staff/health", async (route) => {
    reads++;
    await held;
    await route.fulfill({ json: { data: healthy() } });
  });
  await health
    .getByRole("checkbox", { name: "Refresh automatically every 60 seconds" })
    .check();
  await page.clock.fastForward(60_001);
  await expect.poll(() => reads).toBe(1);
  await expect(
    health.getByRole("button", { name: "Refreshing", exact: true }),
  ).toBeDisabled();
  await page.clock.fastForward(180_001);
  expect(reads).toBe(1);
  release();
  await expect(
    health.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
});

test("manual refresh updates metrics and failed refresh preserves the clearly stale snapshot", async ({
  page,
}) => {
  const f = await fixture(page);
  const health = page.locator(".system-health"),
    refresh = health.getByRole("button", { name: "Refresh", exact: true });
  await expect(health.getByText("40 GiB", { exact: true })).toBeVisible();
  const next = healthy();
  next.storage.volumes[0].availableBytes = 30 * GiB;
  next.storage.volumes[0].freeBytes = 30 * GiB;
  next.storage.volumes[0].usedBytes = 70 * GiB;
  next.checkedAt = "2026-10-25T12:01:00Z";
  f.update(next);
  await refresh.click();
  await expect(health.getByText("30 GiB", { exact: true })).toBeVisible();
  f.fail();
  await refresh.click();
  await expect(health.getByRole("alert")).toContainText(
    "Refresh failed. Showing the last successful snapshot; values may be out of date.",
  );
  await expect(health.getByText("30 GiB", { exact: true })).toBeVisible();
  await expect(
    health.getByRole("heading", { name: "Snapshot is out of date" }),
  ).toBeVisible();
  expect(f.reads()).toBeGreaterThanOrEqual(3);
  expect(f.writes).toEqual([]);
});

test("application levels restrict shortcuts even with broad underlying permissions", async ({
  page,
}) => {
  await fixture(page, { levels: { "system-health": 1 } });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Database", exact: true }),
  ).toBeVisible();
  await expect(
    health.getByRole("button", { name: "Security settings", exact: true }),
  ).toHaveCount(0);
  await expect(
    health.getByRole("button", { name: "Backup settings", exact: true }),
  ).toHaveCount(0);
});

test("an unauthorized deep link never reads system health", async ({
  page,
}) => {
  const f = await fixture(page, { levels: { clinic: 1 } });
  await expect(page.locator(".administration-home")).toBeVisible();
  await expect(page.locator(".system-health")).toHaveCount(0);
  expect(f.reads()).toBe(0);
});

test("an access revision removes the retained health snapshot", async ({
  page,
}) => {
  const f = await fixture(page, { levels: { "system-health": 1, clinic: 1 } });
  await expect(
    page.locator(".system-health").getByText("40 GiB", { exact: true }),
  ).toBeVisible();
  f.fail();
  f.revoke();
  await expect(page.locator(".system-health")).toHaveCount(0);
  await expect(page.getByText("C:\\Clinic\\data", { exact: true })).toHaveCount(
    0,
  );
});

for (const lang of ["en", "ar"] as const) {
  test(`${lang} mobile has no horizontal overflow and preserves readable details`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const value = healthy();
    value.storage.volumes[0].path =
      "C:\\Clinic\\" + "long-configured-storage-location-".repeat(5);
    await fixture(page, { lang, health: value });
    await expect(page.locator(".system-health [role=meter]")).toHaveCount(2);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../.local/system-health/${lang}-390.png`,
      fullPage: true,
    });
  });
}

test("desktop dark theme remains contained", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fixture(page);
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  await expect(page.locator(".system-health [role=meter]")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../.local/system-health/en-1440-dark.png",
    fullPage: true,
  });
});
