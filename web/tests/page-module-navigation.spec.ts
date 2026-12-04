import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { extname } from "node:path";
import { receptionFixture } from "./helpers/reception-fixture";
import {
  child,
  guardianWorkspaceFixture,
} from "./helpers/guardian-workspace-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

function fixtureURL(path: string) {
  // WebKit may retain intercepted module responses across pages. Give each
  // cold-load scenario its own origin instead of sharing a cached app shell.
  const key = createHash("sha256")
    .update(test.info().testId)
    .digest("hex")
    .slice(0, 16);
  return `https://module-${key}.praxisrx.invalid${path}`;
}

const cases = [
  {
    role: "doctor",
    module: "clinical",
    label: "Clinical Workspace",
    target: ".clinical-workspace",
  },
  {
    role: "doctor",
    module: "operations",
    label: "Patients",
    target: ".patient-directory",
  },
  {
    role: "doctor",
    module: "patient-file",
    label: "Patient Files",
    target: ".patient-file",
  },
  {
    role: "assistant",
    module: "operations",
    label: "Patients",
    target: ".patient-directory",
  },
  {
    role: "assistant",
    module: "reception-booking-requests",
    label: "Follow-Up Booking Requests",
    target: ".reception-booking-requests",
  },
] as const;

async function moduleFile(name: string) {
  const manifest = JSON.parse(
    await readFile(
      resolve(
        process.env.PRAXISRX_E2E_BUILD_DIR || "dist",
        ".vite/manifest.json",
      ),
      "utf8",
    ),
  );
  const entry = Object.values(manifest).find(
    (item: any) => item.name === name && item.isDynamicEntry,
  ) as { file: string } | undefined;
  if (!entry) throw new Error("Missing dynamic entry: " + name);
  return entry.file;
}

test("guardian patients load data while the destination module is still downloading", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/home") });
  const home = page.locator(".guardian-home");
  await expect(home).toBeVisible();
  await expect(home.locator(".guardian-child-card")).toBeVisible();
  const file = await moduleFile("guardian-children");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/" + file, async (route) => {
    await held;
    await route.fallback();
  });
  const requested = page.waitForRequest("**/" + file);
  let releasePatients!: () => void;
  const heldPatients = new Promise<void>((resolve) => {
    releasePatients = resolve;
  });
  let patientsRequested = false;
  await page.route(
    "**/api/v1/guardian/children?limit=25",
    async (route) => {
      patientsRequested = true;
      await heldPatients;
      await route.fallback();
    },
  );
  const main = page.locator("main.family-workspace");
  const card = main.locator(".guardian-children .guardian-child-card");
  try {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Patients" })
      .click();
    await requested;
    await expect(main).toHaveAttribute("aria-label", "Patients");
    await expect(home).toBeHidden();
    await expect(main).not.toHaveAttribute("inert", "");
    await expect(
      page.getByRole("status", { name: "Loading data..." }),
    ).toBeVisible();
    await expect.poll(() => patientsRequested).toBe(true);
    release();
    await expect(main.locator('.state[aria-busy="true"]')).toBeAttached();
    await expect(main.locator(".guardian-children > .card")).toHaveCount(0);
  } finally {
    release();
    releasePatients();
  }
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("justify-self", "auto");
});

test("returning to guardian home shows linked patient cards during refresh", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/home") });
  const linkedCard = page.locator(
    ".guardian-children-panel .guardian-child-card",
  );
  const menu = page.locator(".sidebar nav");
  await expect(linkedCard).toBeVisible();
  await menu.getByRole("button", { name: "Patients", exact: true }).click();
  await expect(
    page.locator(".guardian-children .guardian-child-card"),
  ).toBeVisible();

  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/guardian/children?limit=25", async (route) => {
    await held;
    await route.fulfill({
      json: {
        data: { patients: [{ ...child, name: "Updated Linked Patient" }] },
      },
    });
  });
  try {
    const requested = page.waitForRequest("**/api/v1/guardian/children?limit=25");
    await menu.getByRole("button", { name: "Home", exact: true }).click();
    await requested;
    await expect(linkedCard.getByText(child.name, { exact: true })).toBeVisible();
  } finally {
    release();
  }
  await expect(linkedCard.getByText("Updated Linked Patient")).toBeVisible();
});

test("guardian home counts keep their layout and values during a return refresh", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await guardianWorkspaceFixture(page, {
    path: fixtureURL("/guardian/home"),
    lang: "ar",
  });
  const summary = page.locator(".guardian-glance");
  const counts = summary.locator(".guardian-glance-value");
  const layout = () =>
    summary.locator("li").evaluateAll((rows) =>
      rows.map((row) => {
        const icon = row
          .querySelector(".guardian-glance-icon")!
          .getBoundingClientRect();
        const number = row
          .querySelector(".guardian-glance-value bdi")!
          .getBoundingClientRect();
        const label = row
          .querySelector(".guardian-glance-label")!
          .getBoundingClientRect();
        return {
          iconX: icon.x,
          iconY: icon.y,
          numberRight: number.right,
          gap: number.left - label.right,
        };
      }),
    );
  await expect(counts).toHaveText(["1", "1", "1"]);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const originalLayout = await layout();
  for (const { gap } of originalLayout) expect(gap).toBeCloseTo(12, 0);
  // WebKit can round the measured gap differently when the count changes width.
  const expectedLayout = originalLayout.map(({ gap, ...position }) => ({
    ...position,
    gap: expect.closeTo(gap, 1),
  }));
  const menu = page.locator(".sidebar nav");
  await menu.getByRole("button", { name: "المرضى", exact: true }).click();
  await expect(
    page.locator(".guardian-children .guardian-child-card"),
  ).toBeVisible();

  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const appointments = "**/api/v1/guardian/appointments?**";
  const requests =
    "**/api/v1/guardian/booking-requests?status=pending&limit=25";
  await page.route(appointments, async (route) => {
    await held;
    await route.fulfill({ json: { data: [] } });
  });
  await page.route(requests, async (route) => {
    await held;
    await route.fulfill({
      json: {
        data: Array.from({ length: 25 }, (_, index) => ({ id: String(index) })),
      },
      headers: { "X-Has-More": "true" },
    });
  });
  try {
    const refreshing = Promise.all([
      page.waitForRequest(appointments),
      page.waitForRequest(requests),
    ]);
    await menu.getByRole("button", { name: "الرئيسية", exact: true }).click();
    await refreshing;
    await expect(counts).toHaveText(["1", "1", "1"]);
    expect(await layout()).toEqual(expectedLayout);
  } finally {
    release();
  }
  await expect(counts).toHaveText(["1", "0", "25+"]);
  expect(await layout()).toEqual(expectedLayout);
});

test("guardian records open the patient selection screen without loading the clinical module", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/home") });
  await expect(
    page.locator(".guardian-home .guardian-child-card"),
  ).toBeVisible();
  const file = await moduleFile("clinical");
  const requested: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.endsWith("/" + file) ||
      url.pathname === "/api/v1/guardian/children"
    )
      requested.push(url.pathname);
  });

  await page.locator(".sidebar nav").getByRole("button", {
    name: "Medical Records",
    exact: true,
  }).click();
  await expect(
    page.getByRole("heading", { name: "No Patient Selected" }),
  ).toBeVisible();
  expect(requested).toEqual([]);
});

test("guardian records request the selected patient's history while the clinical module downloads", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/children") });
  const openRecords = page.getByRole("button", {
    name: `Medical Records for ${child.name}`,
    exact: true,
  });
  await expect(openRecords).toBeVisible();
  const file = await moduleFile("clinical");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/" + file, async (route) => {
    await held;
    await route.fallback();
  });
  const moduleRequested = page.waitForRequest("**/" + file);
  const visits = `/guardian/visits?patientId=${child.id}&limit=25`;
  let visitsRequested = false;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1" + visits)) visitsRequested = true;
  });
  try {
    await openRecords.click();
    await moduleRequested;
    await expect.poll(() => visitsRequested).toBe(true);
  } finally {
    release();
  }
  await expect(
    page.getByRole("button", { name: "Prescription", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".guardian-patient-summary")).toContainText(
    child.name,
  );
});

test("guardian visits reads the first patient's visits before the page module and link refresh finish", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/home") });
  await expect(
    page.locator(".guardian-home .guardian-child-card"),
  ).toBeVisible();
  const file = await moduleFile("guardian-visits");
  let releaseModule!: () => void;
  let releaseLinks!: () => void;
  const heldModule = new Promise<void>((resolve) => {
    releaseModule = resolve;
  });
  const heldLinks = new Promise<void>((resolve) => {
    releaseLinks = resolve;
  });
  await page.route("**/" + file, async (route) => {
    await heldModule;
    await route.fallback();
  });
  const linksURL = "**/api/v1/guardian/children?limit=25";
  await page.route(linksURL, async (route) => {
    await heldLinks;
    await route.fallback();
  });
  const visitsURL = `**/api/v1/guardian/visits?limit=10&patientId=${child.id}`;
  let visitsReads = 0;
  await page.route(visitsURL, (route) => {
    visitsReads++;
    return route.fulfill({
      json: {
        data: [
          {
            id: "fast-visit",
            patientId: child.id,
            patientName: child.name,
            visitDate: "2026-10-09",
            status: "completed",
          },
        ],
      },
    });
  });
  try {
    const moduleRequested = page.waitForRequest("**/" + file);
    await page
      .locator(".sidebar nav")
      .getByRole("button", { name: "Visits", exact: true })
      .click();
    await moduleRequested;
    await expect.poll(() => visitsReads).toBe(1);
    releaseModule();
    await expect(page.locator(".guardian-visits")).toBeAttached();
    await expect(page.locator(".guardian-visit-card")).toHaveCount(0);
  } finally {
    releaseModule();
    releaseLinks();
  }
  await expect(page.locator(".guardian-visit-card")).toHaveCount(1);
  expect(visitsReads).toBe(1);
});

for (const scenario of cases) {
  test(`${scenario.role} retains the current workspace while first opening ${scenario.module}`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: scenario.role,
      path: fixtureURL("/staff/dashboard"),
    });
    const home = page.locator(
      scenario.role === "doctor" ? ".doctor-home" : ".reception-home",
    );
    await expect(home).toBeVisible();
    // Isolate code loading from the home's independent initial API reads.
    await expect(home.locator(".reception-home-waiting tbody tr")).toHaveCount(
      1,
    );
    await expect(page.locator(".global-data-loading:visible")).toHaveCount(0);
    const file = await moduleFile(scenario.module);
    let release!: () => void;
    let requested = false;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/" + file, async (route) => {
      requested = true;
      await held;
      await route.fallback();
    });
    try {
      await page
        .locator(".home-app-cards")
        .getByRole("button", { name: scenario.label, exact: true })
        .click();
      await expect.poll(() => requested).toBe(true);
      await expect(home).toBeVisible();
      await expect(page.locator("main.workspace-main")).toHaveAttribute(
        "inert",
        "",
      );
      await expect(
        page
          .locator('[role="status"]:visible')
          .filter({ hasText: "Loading data..." }),
      ).toHaveCount(1);
    } finally {
      release();
    }
    await expect(page.locator(scenario.target)).toBeVisible();
    await expect(page.locator("main.workspace-main")).not.toHaveAttribute(
      "inert",
      "",
    );
    expect(f.mutations).toHaveLength(0);
  });
}

for (const scenario of cases) {
  test(`${scenario.role} cold load and refresh settles in ${scenario.module}`, async ({
    page,
    context,
    browserName,
  }) => {
    await serveRegistrationBuild(page);
    const file = await moduleFile(scenario.module);
    let requested = false;
    let release!: () => void;
    let held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/" + file, async (route) => {
      requested = true;
      await held;
      await route.fallback();
    });
    const paths: Record<string, string> = {
      clinical: "clinical",
      operations: "patients",
      "patient-file": "patient-file",
      "reception-booking-requests": "booking-requests",
    };
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: scenario.role,
      path: fixtureURL("/staff/" + paths[scenario.module]),
    });
    try {
      await expect.poll(() => requested).toBe(true);
      await expect(
        page
          .locator('[role="status"]:visible')
          .filter({ hasText: "Loading data..." }),
      ).toHaveCount(1);
    } finally {
      release();
    }
    await expect(page.locator(scenario.target)).toBeVisible();
    requested = false;
    held = new Promise<void>((resolve) => {
      release = resolve;
    });
    if (browserName === "chromium") {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.clearBrowserCache");
      await cdp.detach();
    }
    try {
      await page.reload();
      // Chromium's cache was explicitly cleared; other engines may reuse an
      // already loaded module on ordinary refresh, which needs no wait UI.
      if (browserName === "chromium") {
        await expect.poll(() => requested).toBe(true);
        await expect(
          page
            .locator('[role="status"]:visible')
            .filter({ hasText: "Loading data..." }),
        ).toHaveCount(1);
      }
    } finally {
      release();
    }
    await expect(page.locator(scenario.target)).toBeVisible();
    await expect(
      page
        .locator('[role="status"]:visible')
        .filter({ hasText: "Loading data..." }),
    ).toHaveCount(0);
    expect(f.mutations).toHaveLength(0);
  });
}

for (const { name, moduleFailures, failStyles } of [
  { name: "1 temporary module failure", moduleFailures: 1, failStyles: false },
  { name: "2 temporary module failures", moduleFailures: 2, failStyles: false },
  { name: "a cached page stylesheet failure", moduleFailures: 0, failStyles: true },
])
  test(`page load recovers after ${name}`, async ({
    page,
  }) => {
    const file = await moduleFile("operations");
    let attempts = 0;
    const failedStyles = new Set<string>();
    const retriedStyles = new Set<string>();
    const server = createServer(async (request, response) => {
      const url = new URL(request.url!, "http://127.0.0.1");
      const path = url.pathname;
      response.setHeader("Cache-Control", "no-store");
      if (failStyles && path.startsWith("/assets/praxisrx-page-style-") && path.endsWith(".css")) {
        if (!url.searchParams.has("page-retry")) {
          failedStyles.add(path);
          response.writeHead(503, { "Content-Type": "text/css", "Cache-Control": "public, max-age=60" });
          response.end("temporarily unavailable");
          return;
        }
        retriedStyles.add(path);
      }
      if (path === "/" + file && ++attempts <= moduleFailures) {
        response.writeHead(503, { "Content-Type": "text/javascript" });
        response.end("temporarily unavailable");
        return;
      }
      const relative = /\.[a-z0-9]+$/i.test(path)
        ? path.slice(1)
        : "index.html";
      try {
        const body = await readFile(
          resolve(process.env.PRAXISRX_E2E_BUILD_DIR || "dist", relative),
        );
        const types: Record<string, string> = {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".json": "application/json",
          ".webmanifest": "application/manifest+json",
          ".png": "image/png",
          ".svg": "image/svg+xml",
          ".woff2": "font/woff2",
        };
        response.writeHead(200, {
          "Content-Type":
            types[extname(relative)] || "application/octet-stream",
        });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing HTTP fixture address");
    try {
      // Real HTTP isolates recovery semantics from WebKit's intercepted-module cache.
      const f = await receptionFixture(page, {
        permissions: ["*"],
        role: "doctor",
        path: `http://127.0.0.1:${address.port}/staff/patients`,
      });
      await expect(page.locator(".patient-directory")).toBeVisible();
      if (failStyles) {
        expect(failedStyles.size).toBeGreaterThan(0);
        expect(retriedStyles).toEqual(failedStyles);
      }
      await expect(
        page
          .locator('[role="status"]:visible')
          .filter({ hasText: "Loading data..." }),
      ).toHaveCount(0);
      expect(f.mutations).toHaveLength(0);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

test("leaving a pending first module load clears feedback and ignores its late completion", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    permissions: ["*"],
    role: "doctor",
    path: fixtureURL("/staff/dashboard"),
  });
  await expect(page.locator(".doctor-home")).toBeVisible();
  let release!: () => void;
  let requested = false;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/" + (await moduleFile("operations")), async (route) => {
    requested = true;
    await held;
    await route.fallback();
  });
  try {
    await page
      .locator(".home-app-cards")
      .getByRole("button", { name: "Patients", exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await page
      .locator("header.system-header")
      .getByRole("button", { name: "Doctor Workspace", exact: true })
      .click();
    await expect(page.locator(".doctor-home")).toBeVisible();
    await expect(page.locator("main.workspace-main")).not.toHaveAttribute(
      "inert",
      "",
    );
    await expect(
      page
        .locator('[role="status"]:visible')
        .filter({ hasText: "Loading data..." }),
    ).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator(".doctor-home")).toBeVisible();
  await expect(page.locator(".patient-directory")).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

for (const target of ["doctor", "assistant"] as const) {
  test(`first application after switching to ${target} keeps its workspace visible`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const opposite = target === "doctor" ? "reception" : "doctor";
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: "admin",
      workflowMode: "separate",
      path: fixtureURL("/staff/dashboard?workspace=" + opposite),
    });
    await page
      .locator("header.system-header")
      .getByRole("button", { name: "Switch Workspace", exact: true })
      .click();
    await page
      .getByRole("button", {
        name:
          target === "doctor"
            ? "Open doctor workspace"
            : "Open reception workspace",
        exact: true,
      })
      .click();
    const home = page.locator(
      target === "doctor" ? ".doctor-home" : ".reception-home",
    );
    await expect(home).toBeVisible();
    let release!: () => void;
    let requested = false;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const file = await moduleFile(
      target === "doctor" ? "operations" : "reception-booking-requests",
    );
    await page.route("**/" + file, async (route) => {
      requested = true;
      await held;
      await route.fallback();
    });
    try {
      await page
        .locator(".home-app-cards")
        .getByRole("button", {
          name: target === "doctor" ? "Patients" : "Follow-Up Booking Requests",
          exact: true,
        })
        .click();
      await expect.poll(() => requested).toBe(true);
      await expect(home).toBeVisible();
      await expect(page.locator("main.workspace-main")).toHaveAttribute(
        "inert",
        "",
      );
    } finally {
      release();
    }
    await expect(
      page.locator(
        target === "doctor"
          ? ".patient-directory"
          : ".reception-booking-requests",
      ),
    ).toBeVisible();
    expect(f.mutations).toHaveLength(0);
  });
}

test("a changed deployment cannot replace a failed page with a different build", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const manifest = JSON.parse(
    await readFile(
      resolve(
        process.env.PRAXISRX_E2E_BUILD_DIR || "dist",
        ".vite/manifest.json",
      ),
      "utf8",
    ),
  );
  manifest["index.html"].file = "assets/index-another-build.js";
  await page.route("**/.vite/manifest.json", (route) =>
    route.fulfill({ json: manifest }),
  );
  let attempts = 0;
  const retried: string[] = [];
  await page.route(
    "**/" + (await moduleFile("operations")) + "*",
    async (route) => {
      if (new URL(route.request().url()).searchParams.has("page-retry"))
        retried.push(route.request().url());
      if (++attempts === 1)
        await route.fulfill({
          status: 503,
          contentType: "text/javascript",
          body: "temporary failure",
        });
      else await route.fallback();
    },
  );
  const f = await receptionFixture(page, {
    permissions: ["*"],
    role: "doctor",
    path: fixtureURL("/staff/patients"),
  });
  await expect(page.getByRole("alert")).toContainText("Page Could Not Load");
  expect(retried).toEqual([]);
  expect(f.mutations).toHaveLength(0);
});
