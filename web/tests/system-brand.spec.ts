import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "allow", screenshot: "only-on-failure" });

test("system symbol survives the first offline theme switch without caching API responses", async ({
  page,
  context,
  request,
  browserName,
}) => {
  // Windows WebKit setOffline also prevents valid local blob PNGs from decoding.
  test.skip(
    browserName === "webkit" && process.platform === "win32",
    "Windows WebKit offline emulation blocks cached PNGs and local blob images.",
  );
  const setup = await request.get("/api/v1/setup");
  expect(setup.ok()).toBeTruthy();
  if (!(await setup.json()).data?.development)
    throw new Error(
      "Browser fixtures are permitted only in explicit isolated development mode.",
    );

  await page.addInitScript(() => {
    localStorage.setItem("praxisrx-language", "en");
    localStorage.setItem("praxisrx-theme", "light");
  });
  await page.goto("/");
  const symbol = page.locator(".public-header .brand-symbol");
  await expect(symbol).toBeVisible();
  await expect(symbol).toHaveAttribute(
    "src",
    "/brand/praxisrx-symbol-light.png",
  );
  await expect
    .poll(() =>
      symbol.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);

  // Activation completes precaching; controller proves this page uses the worker.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const onlineSetup = await page.evaluate(async () => {
    const response = await fetch("/api/v1/setup");
    return {
      ok: response.ok,
      development: (await response.json()).data?.development,
    };
  });
  expect(onlineSetup).toEqual({ ok: true, development: true });

  await context.setOffline(true);
  const offlineApiSucceeded = await page.evaluate(() =>
    fetch("/api/v1/setup").then(
      (response) => response.ok,
      () => false,
    ),
  );
  expect(offlineApiSucceeded, "API responses must not be served offline").toBe(
    false,
  );
  const cachedApiPaths = await page.evaluate(async () => {
    const requests = (
      await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await caches.open(name)).keys(),
        ),
      )
    ).flat();
    return requests
      .map((entry) => new URL(entry.url).pathname)
      .filter((path) => path.startsWith("/api/"));
  });
  expect(
    cachedApiPaths,
    "the shell cache must exclude every API response",
  ).toEqual([]);

  // The dark image has never been displayed in this fresh browser context.
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(symbol).toHaveAttribute(
    "src",
    "/brand/praxisrx-symbol-dark.png",
  );
  await expect
    .poll(
      () => symbol.evaluate((image: HTMLImageElement) => image.naturalWidth),
      {
        message:
          "the dark system symbol must load on the first offline theme switch",
        timeout: 10000,
      },
    )
    .toBeGreaterThan(0);
});
