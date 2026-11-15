import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { createServiceWorkerBuild } from "../scripts/service-worker-build.mjs";

test.use({ serviceWorkers: "allow" });

async function pwaFixture(includePrescriptionFonts = false) {
  // Real HTTP responses reach worker fetches in every engine. no-store removes
  // the browser's HTTP cache as a fallback for missing CacheStorage bundles.
  const index = readFileSync(resolve("index.html"), "utf8").replace(
    /<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/,
    '<script type="module" src="/assets/offline-shell.js"></script>' +
      '<link rel="stylesheet" href="/assets/offline-shell.css">',
  );
  const oldWorker = `
    const CACHE = "praxisrx-shell-v6";
    self.addEventListener("install", event => event.waitUntil(
      caches.open(CACHE).then(cache => cache.addAll([
        "/index.html", "/assets/offline-shell.js", "/assets/offline-shell.css"
      ]))
    ));
    self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
  `;
  const publicFiles: Record<string, string> = {
    "/manifest.webmanifest": "application/manifest+json",
    "/pwa-install.js": "text/javascript",
    "/startup.js": "text/javascript",
    "/brand/praxisrx-app-icon-192.png": "image/png",
    "/brand/praxisrx-app-icon-512.png": "image/png",
    "/brand/praxisrx-symbol-light.png": "image/png",
    "/brand/praxisrx-symbol-dark.png": "image/png",
    "/THIRD-PARTY-NOTICES.txt": "text/plain",
  };
  const requested: string[] = [];
  const catalogue = [
    "/assets/offline-shell.js",
    "/assets/offline-shell.css",
    "/assets/offline-report.js",
    ...(includePrescriptionFonts
      ? ["/assets/rx-amiri.ttf", "/assets/rx-noto.ttf"]
      : []),
  ];
  const files = new Map<string, Buffer>(
    Object.keys(publicFiles).map((path) => [
      path,
      readFileSync(resolve("public", path.slice(1))),
    ]),
  );
  files.set("/index.html", Buffer.from(index));
  files.set("/shell-assets.json", Buffer.from(JSON.stringify(catalogue)));
  files.set(
    "/assets/offline-report.js",
    Buffer.from("export const availableOffline = true;"),
  );
  files.set(
    "/assets/offline-shell.js",
    Buffer.from(
      'document.querySelector("#startup-screen")?.remove(); document.querySelector("#root").innerHTML = "<h1>Offline clinic shell</h1>";',
    ),
  );
  files.set(
    "/assets/offline-shell.css",
    Buffer.from("#root { color: rgb(8, 119, 120); }"),
  );
  if (includePrescriptionFonts) {
    files.set(
      "/assets/rx-amiri.ttf",
      readFileSync(resolve("../internal/documents/fonts/Amiri-Regular.ttf")),
    );
    files.set(
      "/assets/rx-noto.ttf",
      readFileSync(resolve("../internal/documents/fonts/NotoSans.ttf")),
    );
  }
  const generated = createServiceWorkerBuild(
    readFileSync(resolve("public/sw.js"), "utf8"),
    files,
  );
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://127.0.0.1").pathname;
    requested.push(path);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Connection", "close");
    let type = "text/html";
    let body: string | Buffer = index;
    if (path === "/control.html")
      body = "<!doctype html><title>Worker control</title>";
    else if (path === "/sw.js" || path === "/app/sw.js") {
      type = "text/javascript";
      body = generated.source;
    } else if (path === "/app/sw-v6.js") {
      type = "text/javascript";
      body = oldWorker;
    } else if (path === "/shell-assets.json") {
      type = "application/json";
      body = JSON.stringify([
        "/assets/offline-shell.js",
        "/assets/offline-shell.css",
        "/assets/offline-report.js",
        ...(includePrescriptionFonts
          ? ["/assets/rx-amiri.ttf", "/assets/rx-noto.ttf"]
          : []),
      ]);
    } else if (
      includePrescriptionFonts &&
      (path === "/assets/rx-amiri.ttf" || path === "/assets/rx-noto.ttf")
    ) {
      type = "font/ttf";
      body = readFileSync(
        resolve(
          "../internal/documents/fonts",
          path === "/assets/rx-amiri.ttf"
            ? "Amiri-Regular.ttf"
            : "NotoSans.ttf",
        ),
      );
    } else if (path === "/assets/offline-report.js") {
      type = "text/javascript";
      body = "export const availableOffline = true;";
    } else if (path === "/assets/offline-shell.js") {
      type = "text/javascript";
      body =
        'document.querySelector("#startup-screen")?.remove(); document.querySelector("#root").innerHTML = "<h1>Offline clinic shell</h1>";';
    } else if (path === "/assets/offline-shell.css") {
      type = "text/css";
      body = "#root { color: rgb(8, 119, 120); }";
    } else if (path.startsWith("/api/")) {
      type = "application/json";
      body = JSON.stringify({
        data: path.endsWith("/setup")
          ? { required: true, development: true }
          : [],
      });
    } else if (publicFiles[path]) {
      type = publicFiles[path];
      body = readFileSync(resolve("public", path.slice(1)));
    } else if (!["/", "/index.html", "/app/"].includes(path)) {
      response.statusCode = 404;
      body = "Not found";
    }
    response.setHeader("Content-Type", type);
    response.end(files.get(path) || body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  let stopped = false;
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requested,
    buildID: generated.build.id,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    },
  };
}

test("prescription fonts remain available and load without a connection", async ({
  page,
}) => {
  const fixture = await pwaFixture(true);
  try {
    await page.goto(fixture.origin + "/control.html");
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const worker = registration.installing || registration.waiting;
      if (worker && worker.state !== "activated")
        await new Promise<void>((resolve, reject) => {
          const check = () => {
            if (worker.state === "activated") resolve();
            else if (worker.state === "redundant")
              reject(
                new Error("Prescription font cache worker failed to install"),
              );
          };
          worker.addEventListener("statechange", check);
          check();
        });
      await navigator.serviceWorker.ready;
    });
    // First installation does not claim a document that may contain a draft.
    await page.reload();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );
    // Stop the server as in the existing offline shell tests. WebKit's offline
    // emulation bypasses service-worker fallback for font requests.
    await fixture.stop();
    const loaded = await page.evaluate(async () =>
      Promise.all([
        new FontFace("rx-amiri", 'url("/assets/rx-amiri.ttf")').load(),
        new FontFace("rx-noto", 'url("/assets/rx-noto.ttf")').load(),
      ]).then((fonts) => fonts.map((font) => font.status)),
    );
    expect(loaded).toEqual(["loaded", "loaded"]);
  } finally {
    await fixture.stop();
  }
});

test("install metadata refreshes stale branding and survives offline use", async ({
  page,
  baseURL,
}) => {
  // This fixture registers a worker only on loopback with synthetic API data.
  expect(new URL(baseURL!).hostname).toBe("127.0.0.1");
  const fixture = await pwaFixture();
  try {
    await page.goto(fixture.origin);

    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#142f48",
    );

    // Vite development mode does not register the production worker automatically.
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );

    const manifestURL = await page
      .locator('link[rel="manifest"]')
      .evaluate((link: HTMLLinkElement) => link.href);
    const fresh = await page.evaluate(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Installation manifest did not load");
      return response.json();
    }, manifestURL);
    expect(fresh.name).toBe("PraxisRX");
    expect(fresh.short_name).toBe("PraxisRX");
    expect(fresh.theme_color).toBe("#142f48");
    expect(fresh.background_color).toBe("#e6edf3");
    expect(fresh.icons).toEqual([
      {
        src: "/brand/praxisrx-app-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/praxisrx-app-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ]);
    const iconSize = await page.evaluate(async (src) => {
      const icon = new Image();
      icon.src = src;
      await icon.decode();
      return [icon.naturalWidth, icon.naturalHeight];
    }, fresh.icons[0].src);
    expect(iconSize).toEqual([192, 192]);

    const cacheName = await page.evaluate(async () => {
      const shellCaches = (await caches.keys()).filter((name) =>
        name.startsWith("praxisrx-shell-"),
      );
      if (shellCaches.length !== 1)
        throw new Error("Expected one active application shell cache");
      const cache = await caches.open(shellCaches[0]);
      await cache.put(
        "/manifest.webmanifest",
        new Response(
          JSON.stringify({
            name: "PraxisRX Pediatrics",
            short_name: "PraxisRX",
            icons: [{ src: "/icon.svg", type: "image/svg+xml", sizes: "any" }],
          }),
          { headers: { "Content-Type": "application/manifest+json" } },
        ),
      );
      return shellCaches[0];
    });
    const refreshed = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return response.json();
    }, manifestURL);
    expect(
      refreshed.name,
      "online metadata must replace stale install branding",
    ).toBe("PraxisRX");
    expect(refreshed.short_name).toBe("PraxisRX");
    expect(refreshed.icons).toEqual(fresh.icons);
    expect(refreshed.id).toBe("/");
    expect(refreshed.start_url).toBe("/");
    expect(refreshed.scope).toBe("/");

    // The cache write may finish after the network response has been returned.
    await expect
      .poll(() =>
        page.evaluate(async (name) => {
          const response = await (
            await caches.open(name)
          ).match("/manifest.webmanifest");
          return response ? response.json() : null;
        }, cacheName),
      )
      .toEqual(refreshed);

    const onlineSetup = await page.evaluate(async () => {
      const response = await fetch("/api/v1/setup");
      return (await response.json()).data.development;
    });
    expect(onlineSetup).toBe(true);
    // Stop the real server: WebKit's setOffline emulation can bypass worker
    // fallback. no-store means HTTP caching cannot hide a failed fetch here.
    await fixture.stop();
    const offline = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return response.json();
    }, manifestURL);
    expect(offline).toEqual(refreshed);
    const offlineApiSucceeded = await page.evaluate(() =>
      fetch("/api/v1/setup").then(
        (response) => response.ok,
        () => false,
      ),
    );
    expect(offlineApiSucceeded).toBe(false);
    const cachedApiPaths = await page.evaluate(async () => {
      const entries = (
        await Promise.all(
          (await caches.keys()).map(async (name) =>
            (await caches.open(name)).keys(),
          ),
        )
      ).flat();
      return entries
        .map((entry) => new URL(entry.url).pathname)
        .filter((path) => path.startsWith("/api/"));
    });
    expect(cachedApiPaths).toEqual([]);
  } finally {
    await fixture.stop();
  }
});

test("generation activation retains a working split shell without legacy bundles or HTTP cache", async ({
  page: control,
  context,
}) => {
  const fixture = await pwaFixture();
  try {
    // The control page is outside /app/, so it can observe activation without
    // keeping the old worker alive after its last application client closes.
    await control.goto(fixture.origin + "/control.html");
    await control.evaluate(async () => {
      await navigator.serviceWorker.register("/app/sw-v6.js", {
        scope: "/app/",
      });
    });
    await expect
      .poll(() =>
        control.evaluate(async () =>
          (
            await navigator.serviceWorker.getRegistration("/app/")
          )?.active?.scriptURL.endsWith("/app/sw-v6.js"),
        ),
      )
      .toBe(true);
    const oldClient = await context.newPage();
    await oldClient.goto(fixture.origin + "/app/");
    await oldClient.waitForFunction(() =>
      navigator.serviceWorker.controller?.scriptURL.endsWith("/app/sw-v6.js"),
    );
    await control.evaluate(async () => {
      await navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" });
    });
    await expect
      .poll(() =>
        control.evaluate(async () =>
          (
            await navigator.serviceWorker.getRegistration("/app/")
          )?.waiting?.scriptURL.endsWith("/app/sw.js"),
        ),
      )
      .toBe(true);
    await oldClient.close();
    await expect
      .poll(() =>
        control.evaluate(async () =>
          (
            await navigator.serviceWorker.getRegistration("/app/")
          )?.active?.scriptURL.endsWith("/app/sw.js"),
        ),
      )
      .toBe(true);
    const currentCache = `praxisrx-shell-%2Fapp%2F-${fixture.buildID}`;
    await expect
      .poll(() => control.evaluate(() => caches.keys()))
      .toContain(currentCache);
    // Legacy caches have no scope ownership marker. The test knows this one
    // has no remaining clients; remove it to prove the new cache is sufficient.
    await control.evaluate(() => caches.delete("praxisrx-shell-v6"));
    expect(
      fixture.requested.filter((path) => path.startsWith("/api/")),
    ).toEqual([]);

    await fixture.stop();
    const offline = await context.newPage();
    await offline.goto(fixture.origin + "/app/");
    await expect(
      offline.getByRole("heading", { name: "Offline clinic shell" }),
    ).toBeVisible();
    await expect(offline.locator("#root")).toHaveCSS(
      "color",
      "rgb(8, 119, 120)",
    );
    const cachedPaths = await offline.evaluate(async () =>
      (
        await (
          await caches.open(
            (await caches.keys()).find((name) =>
              name.startsWith("praxisrx-shell-%2Fapp%2F-"),
            )!,
          )
        ).keys()
      ).map((entry) => new URL(entry.url).pathname),
    );
    expect(cachedPaths).toContain("/assets/offline-shell.js");
    expect(cachedPaths).toContain("/assets/offline-shell.css");
    expect(cachedPaths).toContain("/assets/offline-report.js");
    expect(
      await offline.evaluate(
        async () =>
          (await import("/assets/offline-report.js")).availableOffline,
      ),
    ).toBe(true);
    expect(cachedPaths.filter((path) => path.startsWith("/api/"))).toEqual([]);
  } finally {
    await fixture.stop();
  }
});
