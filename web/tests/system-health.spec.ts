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
  resources: {
    heapAllocatedBytes: 33554432,
    heapReservedBytes: 67108864,
    goroutines: 12,
    gcPauseTotalSeconds: 0.0025,
    process: {
      cpuTotalSeconds: 12.125,
      workingSetBytes: 104857600,
      privateCommitBytes: 83886080,
    },
    databasePool: {
      open: 4,
      maxOpen: 8,
      inUse: 1,
      idle: 3,
      waitCount: 7,
      waitTotalSeconds: 0.375,
    },
  },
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
    guardianPortalEnabled: false,
    sessionMinutes: 60,
    guardianSessionMinutes: 20,
  },
  lanListener: "0.0.0.0:8443",
  internetAccess: {
    enabled: false,
    mode: "single",
    listener: "off",
    tokenConfigured: false,
  } as any,
});

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    theme?: "light" | "dark";
    health?: any;
    levels?: Record<string, number>;
    permissions?: string[];
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
    },
    { lang: options.lang || "en", theme: options.theme || "light" },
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
  test(`${lang} keeps storage protection separated from the preceding cards`, async ({
    page,
  }) => {
    await fixture(page, { lang });
    const health = page.locator(".system-health");
    await expect(health.locator(".health-protection")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1920, 1440, 760, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const spacing = await health.evaluate((element) => {
        const cards = element.querySelectorAll(".health-sections > .card");
        const bottom = Math.max(
          ...Array.from(cards, (card) => card.getBoundingClientRect().bottom),
        );
        return {
          actual:
            element.querySelector(".health-protection")!.getBoundingClientRect()
              .top - bottom,
          expected: parseFloat(getComputedStyle(element).rowGap),
        };
      });
      expect
        .soft(
          Math.abs(spacing.actual - spacing.expected),
          `${width}px: storage protection gap ${spacing.actual}px, expected ${spacing.expected}px`,
        )
        .toBeLessThanOrEqual(1);
      if (width === 1920) {
        await health.locator(".health-protection").scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `../.local/system-health/${lang}-storage-protection-spacing.png`,
        });
      }
    }
  });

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
    await expect(
      health.getByRole("heading", {
        name: ar ? "الموارد والانتظار" : "Resources and Waits",
        exact: true,
      }),
    ).toBeVisible();
    await expect(health.getByText("12.125", { exact: true })).toBeVisible();
    await expect(health.getByText("0.375", { exact: true })).toBeVisible();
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
        name: ar ? "إعدادات الأمان" : "Security Settings",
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

test("shows capacity, backup and certificate alerts", async ({ page }) => {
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
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Immediate Attention Required" }),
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

test("enabled internet access warns until the tunnel is connected", async ({
  page,
}) => {
  const value = healthy();
  value.internetAccess = {
    enabled: true,
    mode: "single",
    listener: "listening",
    tokenConfigured: true,
    tunnel: { state: "reconnecting", connections: 0 },
  };
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks need attention" }),
  ).toBeVisible();
  await expect(
    health.getByText(
      "Internet access is on but not connected. Open Internet Access to see why.",
    ),
  ).toBeVisible();
});

test("connected internet access does not raise an alert", async ({ page }) => {
  const value = healthy();
  value.internetAccess = {
    enabled: true,
    mode: "split",
    listener: "listening",
    tokenConfigured: true,
    tunnel: { state: "connected", connections: 4 },
  };
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Available checks are healthy" }),
  ).toBeVisible();
  await expect(health.getByText("Connected", { exact: true })).toBeVisible();
});

test("damaged internet access settings are explained, not reported as a lost connection", async ({
  page,
}) => {
  const value = healthy();
  value.internetAccess = {
    enabled: false,
    mode: "single",
    listener: "off",
    tokenConfigured: true,
    invalidConfiguration: true,
    tunnel: { state: "off", connections: 0 },
  };
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByText(
      "The saved internet access settings are damaged, so access is off. Open Internet Access and save them again.",
    ),
  ).toBeVisible();
  await expect(
    health.getByText("Internet access is on but not connected", {
      exact: false,
    }),
  ).toHaveCount(0);
  await expect(
    health.getByText("Settings Damaged", { exact: true }),
  ).toBeVisible();
});

test("ignored legacy tunnel settings are reported", async ({ page }) => {
  const value: any = healthy();
  value.legacyTunnelConfiguration = "remoteStaffListen,staffOrigin";
  await fixture(page, { health: value });
  await expect(
    page
      .locator(".system-health")
      .getByText(
        "Old tunnel settings in the runtime file were ignored. Use Internet Access instead.",
      ),
  ).toBeVisible();
});

test("a missing internet access report cannot produce a globally healthy summary", async ({
  page,
}) => {
  const value: any = healthy();
  delete value.internetAccess;
  await fixture(page, { health: value });
  const health = page.locator(".system-health");
  await expect(
    health.getByRole("heading", { name: "Some checks are unavailable" }),
  ).toBeVisible();
  await expect(
    health.getByRole("heading", { name: "Available checks are healthy" }),
  ).toHaveCount(0);
});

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
    health.getByText("Development Certificate", { exact: true }),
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

test("automatic refresh is opt-in, skips hidden pages and verifies the origin independently of the browser hint", async ({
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
    .getByRole("checkbox", { name: "Refresh Automatically Every 60 Seconds" })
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
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    window.dispatchEvent(new Event("offline"));
  });
  const beforeOffline = f.reads();
  await page.clock.fastForward(120_001);
  await expect.poll(f.reads).toBeGreaterThan(beforeOffline);
  // Routed LAN responses are still reachable while navigator.onLine is false.
  await expect(
    health.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
  await page.route("**/api/v1/staff/health", (route) =>
    route.abort("internetdisconnected"),
  );
  await health.getByRole("button", { name: "Refresh", exact: true }).click();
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
    .getByRole("checkbox", { name: "Refresh Automatically Every 60 Seconds" })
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
    health.getByRole("button", { name: "Security Settings", exact: true }),
  ).toHaveCount(0);
  await expect(
    health.getByRole("button", { name: "Backup Settings", exact: true }),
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
  await fixture(page, { theme: "dark" });
  await expect(page.locator(".system-health [role=meter]")).toHaveCount(2);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(11, 23, 36)",
  );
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

const oldCertificateRevision = "a".repeat(64);
const newCertificateRevision = "b".repeat(64);
const renewableHealth = () => ({
  ...healthy(),
  certificate: {
    ...healthy().certificate,
    renewalRequired: true,
    renewalAllowed: true,
    revision: oldCertificateRevision,
  },
});
const renewedCertificate = {
  valid: true,
  notAfter: "2028-10-25T12:00:00Z",
  daysRemaining: 731,
  renewalRequired: false,
  revision: newCertificateRevision,
};

for (const lang of ["en", "ar"] as const) {
  test(`${lang} certificate renewal confirmation cancels and restores focus without a write`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang, health: renewableHealth() });
    const trigger = page.getByRole("button", {
      name: ar ? "تجديد الشهادة" : "Renew Certificate",
      exact: true,
    });
    await trigger.click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "تجديد شهادة الاتصال الآمن" : "Renew TLS Certificate",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      ar
        ? "ستظل ثقة أجهزة العيادة الحالية محفوظة"
        : "Existing clinic device trust is preserved",
    );
    await expect(dialog).toContainText(
      ar
        ? "لا تحتاج الأجهزة إلى إعادة الإعداد"
        : "Devices do not need to be set up again",
    );
    await page.screenshot({
      path: `../.local/certificate-renewal/${lang}-1440-light.png`,
    });
    await dialog
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(f.writes).toEqual([]);
  });

  test(`${lang} certificate renewal toasts the completed date and independently reports refresh failure`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, health: renewableHealth() });
    let writes = 0;
    await page.route(
      "**/api/v1/staff/health/certificate/renew",
      async (route) => {
        writes++;
        const request = route.request();
        expect(request.method()).toBe("POST");
        expect(request.postDataJSON()).toEqual({
          expectedRevision: oldCertificateRevision,
        });
        expect(request.headers()["x-csrf-token"]).toBe("synthetic-health");
        expect(request.headers()["idempotency-key"]).toBeTruthy();
        expect(request.headers()["accept-language"]).toBe(lang);
        f.fail();
        await route.fulfill({ json: { data: renewedCertificate } });
      },
    );
    await page
      .getByRole("button", {
        name: ar ? "تجديد الشهادة" : "Renew Certificate",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: ar ? "تأكيد التجديد" : "Confirm Renewal",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText(
      ar ? "تم تجديد الشهادة" : "Certificate renewed",
    );
    await expect(page.locator(".toast")).toContainText("2028");
    await expect(page.locator(".certificate-renewal-result")).toHaveCount(0);
    await expect(page.locator(".system-health")).toContainText(
      ar ? "فشل التحديث" : "Refresh failed",
    );
    await expect(page.locator(".toast")).not.toContainText(
      ar ? "فشل التجديد" : "Renewal failed",
    );
    expect(writes).toBe(1);
    expect(f.reads()).toBeGreaterThan(1);
  });
}

test("certificate renewal is unavailable without backend capability and disabled without a revision or connection", async ({
  page,
}) => {
  await page.clock.install();
  const value: any = renewableHealth();
  value.certificate.renewalAllowed = false;
  const f = await fixture(page, {
    health: value,
    levels: { "system-health": 1, security: 3 },
  });
  const trigger = page.getByRole("button", {
    name: "Renew Certificate",
    exact: true,
  });
  await expect(page.locator(".system-health")).toBeVisible();
  await expect(trigger).toHaveCount(0);
  f.update({
    ...value,
    certificate: { ...value.certificate, renewalAllowed: true, revision: "" },
  });
  await page
    .locator(".system-health")
    .getByRole("button", { name: "Refresh", exact: true })
    .click();
  await expect(trigger).toBeDisabled();
  f.update(renewableHealth());
  await page
    .locator(".system-health")
    .getByRole("button", { name: "Refresh", exact: true })
    .click();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  await page.context().setOffline(true);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm Renewal", exact: true }),
  ).toBeEnabled();
  // Lose verified origin access; the browser hint alone must not disable LAN work.
  await page.route("**/api/v1/setup", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.clock.fastForward(15_001);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm Renewal", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeDisabled();
  expect(f.writes).toEqual([]);
});

test("pending certificate renewal blocks repeated submissions and dismissal", async ({
  page,
}) => {
  await fixture(page, { health: renewableHealth() });
  let writes = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/staff/health/certificate/renew",
    async (route) => {
      writes++;
      await held;
      await route.fulfill({ json: { data: renewedCertificate } });
    },
  );
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
  await expect.poll(() => writes).toBe(1);
  await expect(
    dialog.getByRole("button", { name: "Renewing Certificate", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeVisible();
  expect(writes).toBe(1);
  release();
  await expect(dialog).toHaveCount(0);
});

test("failed certificate renewal retains the dialog and reuses its command key on retry", async ({
  page,
}) => {
  await fixture(page, { health: renewableHealth() });
  const keys: string[] = [];
  await page.route(
    "**/api/v1/staff/health/certificate/renew",
    async (route) => {
      keys.push(route.request().headers()["idempotency-key"]);
      await route.fulfill(
        keys.length === 1
          ? {
              status: 503,
              json: {
                error: {
                  code: "certificate_renewal_failed",
                  message: "Untranslated private fixture detail",
                },
              },
            }
          : { json: { data: renewedCertificate } },
      );
    },
  );
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Could not renew the certificate",
  );
  await expect(dialog).not.toContainText("private fixture detail");
  await dialog.getByRole("button", { name: "Try Again", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test("a changed certificate requires a fresh confirmation after refreshing status", async ({
  page,
}) => {
  const f = await fixture(page, { health: renewableHealth() });
  let writes = 0;
  await page.route(
    "**/api/v1/staff/health/certificate/renew",
    async (route) => {
      writes++;
      await route.fulfill({
        status: 409,
        json: {
          error: { code: "certificate_changed", message: "Synthetic stale" },
        },
      });
    },
  );
  const trigger = page.getByRole("button", {
    name: "Renew Certificate",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "certificate has changed",
  );
  f.update({
    ...renewableHealth(),
    certificate: {
      ...renewableHealth().certificate,
      revision: newCertificateRevision,
    },
  });
  await dialog
    .getByRole("button", { name: "Refresh Status", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Try Again", exact: true }),
  ).toBeDisabled();
  expect(writes).toBe(1);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await trigger.click();
  await expect(
    dialog.getByRole("button", { name: "Confirm Renewal", exact: true }),
  ).toBeEnabled();
  expect(writes).toBe(1);
});

test("successful renewal refreshes the certificate card with the completed status", async ({
  page,
}) => {
  const f = await fixture(page, { health: renewableHealth() });
  await page.route(
    "**/api/v1/staff/health/certificate/renew",
    async (route) => {
      f.update({
        ...renewableHealth(),
        certificate: { ...renewedCertificate, renewalAllowed: true },
      });
      await route.fulfill({ json: { data: renewedCertificate } });
    },
  );
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "TLS Certificate", exact: true }),
  });
  await expect(
    card.locator(".health-details > div").filter({ hasText: "Days Remaining" }),
  ).toContainText("731");
  await expect(
    card
      .locator(".health-details > div")
      .filter({ hasText: "Renewal Required" }),
  ).toContainText("No");
  await expect(
    card.locator(".health-details > div").filter({ hasText: "Expires at" }),
  ).toContainText("2028");
  await expect(card.locator(".certificate-renewal-result")).toHaveCount(0);
  await expect.poll(f.reads).toBeGreaterThan(1);
});

test("a newer certificate from the post-renewal health read replaces the completed result", async ({
  page,
}) => {
  const f = await fixture(page, { health: renewableHealth() });
  const laterCertificate = {
    ...renewedCertificate,
    revision: "c".repeat(64),
    daysRemaining: 800,
    notAfter: "2029-01-02T12:00:00Z",
    renewalAllowed: true,
  };
  await page.route(
    "**/api/v1/staff/health/certificate/renew",
    async (route) => {
      f.update({ ...renewableHealth(), certificate: laterCertificate });
      await route.fulfill({ json: { data: renewedCertificate } });
    },
  );
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .click();
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "TLS Certificate", exact: true }),
  });
  await expect(
    card.locator(".health-details > div").filter({ hasText: "Days Remaining" }),
  ).toContainText("800");
  await expect(
    card.locator(".health-details > div").filter({ hasText: "Expires at" }),
  ).toContainText("2029");
  await expect(page.locator(".toast")).toContainText("2028");
  await expect(card.locator(".certificate-renewal-result")).toHaveCount(0);
});

test("a superseded health read is aborted and cannot replace a completed renewal before the new read settles", async ({
  page,
}) => {
  await fixture(page, { health: renewableHealth() });
  await expect(
    page.getByRole("button", { name: "Renew Certificate", exact: true }),
  ).toBeEnabled();
  let reads = 0;
  let abortedReads = 0;
  page.on("requestfailed", (request) => {
    if (request.url().endsWith("/staff/health")) abortedReads++;
  });
  let releaseOld = () => {};
  let releaseNew = () => {};
  const oldRead = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  const newRead = new Promise<void>((resolve) => {
    releaseNew = resolve;
  });
  await page.route("**/api/v1/staff/health", async (route) => {
    const old = ++reads === 1;
    await (old ? oldRead : newRead);
    await route.fulfill({
      json: {
        data: old
          ? renewableHealth()
          : {
              ...renewableHealth(),
              certificate: {
                ...renewedCertificate,
                renewalAllowed: true,
                daysRemaining: 800,
                revision: "c".repeat(64),
              },
            },
      },
    });
  });
  await page.route("**/api/v1/staff/health/certificate/renew", (route) =>
    route.fulfill({ json: { data: renewedCertificate } }),
  );
  // A platform may already have a background refresh in flight. Start one if
  // needed without waiting on the label of the deliberately held request.
  await page.locator(".health-refresh").evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
  await expect.poll(() => reads).toBe(1);
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Renewal", exact: true })
    .click();
  await expect.poll(() => reads).toBe(2);
  const card = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "TLS Certificate", exact: true }),
  });
  const days = card
    .locator(".health-details > div")
    .filter({ hasText: "Days Remaining" });
  await expect(days).toContainText("731");
  await expect.poll(() => abortedReads).toBe(1);
  releaseOld();
  await expect(days).toContainText("731");
  releaseNew();
  await expect(days).toContainText("800");
});

test("Arabic renewal failure stays localized and offers a retry", async ({
  page,
}) => {
  await fixture(page, { lang: "ar", health: renewableHealth() });
  await page.route("**/api/v1/staff/health/certificate/renew", (route) =>
    route.fulfill({
      status: 500,
      json: {
        error: {
          code: "certificate_renewal_failed",
          message: "Private untranslated detail",
        },
      },
    }),
  );
  await page
    .getByRole("button", { name: "تجديد الشهادة", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "تأكيد التجديد", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("تعذر تجديد الشهادة");
  await expect(dialog).not.toContainText("Private untranslated detail");
  await expect(
    dialog.getByRole("button", { name: "إعادة المحاولة", exact: true }),
  ).toBeEnabled();
});

test("revoked health access removes an open renewal confirmation without a write", async ({
  page,
}) => {
  const f = await fixture(page, {
    health: renewableHealth(),
    levels: { "system-health": 3, clinic: 1 },
  });
  await page
    .getByRole("button", { name: "Renew Certificate", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  f.revoke();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".system-health")).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

for (const lang of ["en", "ar"] as const) {
  test(`${lang} mobile dark renewal confirmation is contained`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page, { lang, health: renewableHealth(), theme: "dark" });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تجديد الشهادة" : "Renew Certificate",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveCSS(
      "background-color",
      "rgb(11, 23, 36)",
    );
    await expect(dialog).toHaveCSS("background-color", "rgb(23, 43, 61)");
    await expect(dialog).toHaveCSS("color", "rgb(240, 245, 250)");
    expect(
      await page.evaluate(() => localStorage.getItem("praxisrx-theme")),
    ).toBe("dark");
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../.local/certificate-renewal/${lang}-390-dark.png`,
    });
  });
}
