import { devices, expect, test } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { child } from "./helpers/guardian-workspace-fixture";

test.use({ ...devices["Pixel 7"], serviceWorkers: "block", trace: "off" });
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Uses Chromium network and CPU emulation",
);

const contentTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "application/javascript",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
const publicClinic = {
  guardianPortalEnabled: true,
  clinic: {
    nameAr: "عيادة اختبار الأداء",
    nameEn: "Synthetic performance clinic",
  },
  schedule: {},
  policies: [],
};
const guardianSession = {
  actor: {
    id: "synthetic-guardian",
    portal: "guardian",
    name: "Synthetic Guardian",
    permissions: [],
  },
  csrf: "synthetic-csrf",
  policiesAcknowledged: true,
};
let origin: string;
let stop: () => Promise<void>;

test.beforeAll(async () => {
  const directory = resolve(process.env.PRAXISRX_E2E_BUILD_DIR || "dist");
  const assets = (await readdir(join(directory, "assets"))).map(
    (name) => "assets/" + name,
  );
  const files = new Map<string, { raw: Buffer; gzip?: Buffer }>();
  await Promise.all(
    ["index.html", "pwa-install.js", "manifest.webmanifest", ...assets].map(
      async (path) => {
        const raw = await readFile(join(directory, path));
        const extension = extname(path);
        const compressed =
          path.startsWith("assets/") && [".js", ".css"].includes(extension)
            ? gzipSync(raw)
            : undefined;
        files.set("/" + path, {
          raw,
          gzip:
            compressed && compressed.length < raw.length
              ? compressed
              : undefined,
        });
      },
    ),
  );
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://127.0.0.1").pathname;
    if (path.startsWith("/api/v1/")) {
      const signedIn = request.headers.cookie
        ?.split("; ")
        .includes("performance-session=1");
      const auth = path === "/api/v1/guardian/auth/me";
      const data = auth
        ? guardianSession
        : path === "/api/v1/setup"
          ? { required: false, development: true }
          : path === "/api/v1/public/clinic"
            ? publicClinic
            : path === "/api/v1/guardian/children"
              ? { patients: [child], requests: [] }
              : [];
      response
        .writeHead(auth && !signedIn ? 401 : 200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end(
          JSON.stringify(
            auth && !signedIn
              ? { error: { code: "unauthorized", message: "Sign in" } }
              : { data },
          ),
        );
      return;
    }
    const name = path === "/guardian" ? "/index.html" : path;
    const entry = files.get(name);
    if (!entry) {
      response.writeHead(404).end();
      return;
    }
    const zipped =
      entry.gzip && request.headers["accept-encoding"]?.includes("gzip");
    response
      .writeHead(200, {
        "Content-Type":
          contentTypes[extname(name)] || "application/octet-stream",
        "Cache-Control": name.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
        ...(entry.gzip ? { Vary: "Accept-Encoding" } : {}),
        ...(zipped ? { "Content-Encoding": "gzip" } : {}),
      })
      .end(zipped ? entry.gzip : entry.raw);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing guardian fixture port");
  origin = `http://127.0.0.1:${address.port}`;
  stop = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
});

test.afterAll(async () => {
  await stop?.();
});

for (const scenario of [
  { label: "sign-in form", signedIn: false, limitMs: 6000 },
  { label: "home with a linked child", signedIn: true, limitMs: 6500 },
]) {
  test(`Arabic guardian mobile startup reaches the ${scenario.label}`, async ({
    page,
    context,
  }, info) => {
    if (scenario.signedIn) {
      await context.addCookies([
        { name: "performance-session", value: "1", url: origin },
      ]);
    }
    await page.addInitScript(() => {
      localStorage.setItem("praxisrx-language", "ar");
      localStorage.setItem("praxisrx-theme", "light");
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 200000,
      uploadThroughput: 93750,
      connectionType: "cellular4g",
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const started = performance.now();
    await page.goto(origin + "/guardian", { waitUntil: "domcontentloaded" });
    const ready = scenario.signedIn
      ? page
          .locator(".guardian-home")
          .getByText(child.name, { exact: true })
          .first()
      : page.locator('input[name="username"]');
    await expect(ready).toBeVisible({ timeout: 15000 });
    await expect(page.locator("#startup-screen")).toHaveCount(0);
    const readyMs = Math.round(performance.now() - started);
    const publicTransferBytes = await page.evaluate(() =>
      (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        .filter(
          (request) => !new URL(request.name).pathname.startsWith("/api/"),
        )
        .reduce((sum, request) => sum + request.transferSize, 0),
    );
    const result = {
      scenario: scenario.label,
      readyMs,
      publicTransferBytes,
      limitMs: scenario.limitMs,
    };
    console.log(JSON.stringify(result));
    await info.attach("guardian-mobile-performance", {
      body: JSON.stringify(result, null, 2),
      contentType: "application/json",
    });
    expect(readyMs).toBeLessThan(scenario.limitMs);
  });
}
