import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

test("install metadata refreshes stale branding and survives offline use", async ({
  page,
  context,
  baseURL,
}) => {
  // This fixture registers a worker only on loopback with synthetic API data.
  expect(new URL(baseURL!).hostname).toBe("127.0.0.1");
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: {
        data: new URL(route.request().url()).pathname.endsWith("/setup")
          ? { required: true, development: true }
          : [],
      },
    }),
  );
  await page.goto("/");

  // Vite development mode does not register the production worker automatically.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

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
  expect(fresh.icons).toEqual([
    {
      src: "/brand/praxisrx-symbol-light.png",
      sizes: "1254x1254",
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
  expect(iconSize).toEqual([1254, 1254]);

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
  await page.unroute("**/api/v1/**");
  await context.setOffline(true);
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
});
