import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { extname } from "node:path";
import { receptionFixture } from "./helpers/reception-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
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

test("guardian navigation shows the destination loading state instead of locking the previous page", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page, { path: fixtureURL("/guardian/home") });
  const home = page.locator(".guardian-home");
  await expect(home).toBeVisible();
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
  const main = page.locator("main.family-workspace");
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
  } finally {
    release();
  }
  await expect(main.locator(".guardian-child-card")).toBeVisible();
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

for (const failures of [1, 2])
  test(`module load recovers after ${failures} temporary failures`, async ({
    page,
  }) => {
    const file = await moduleFile("operations");
    let attempts = 0;
    const server = createServer(async (request, response) => {
      const path = new URL(request.url!, "http://127.0.0.1").pathname;
      response.setHeader("Cache-Control", "no-store");
      if (path === "/" + file && ++attempts <= failures) {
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
    const opposite = target === "doctor" ? "assistant" : "doctor";
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: "admin",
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
  await expect(page.getByRole("alert")).toContainText(
    "The page could not load",
  );
  expect(retried).toEqual([]);
  expect(f.mutations).toHaveLength(0);
});
