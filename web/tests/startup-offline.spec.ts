import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { PUBLIC_SHELL } from "../scripts/service-worker-build.mjs";

test.use({ serviceWorkers: "allow" });

test("the production startup handoff survives an offline reload with its strict script policy", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const build = resolve(process.env.PRAXISRX_E2E_BUILD_DIR || "dist");
  const catalogue: string[] = JSON.parse(
    await readFile(resolve(build, "shell-assets.json"), "utf8"),
  );
  const expectedPaths = [
    ...PUBLIC_SHELL,
    "/shell-assets.json",
    ...catalogue,
  ].sort();
  const bootstrap = (
    await readFile(resolve(build, "startup.js"), "utf8")
  ).replace(/\r\n?/g, "\n");
  const hash = createHash("sha256").update(bootstrap).digest("base64");
  const policy = `default-src 'self'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
  const types: Record<string, string> = {
    ".html": "text/html",
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".png": "image/png",
  };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, "http://127.0.0.1").pathname;
    response.setHeader(
      "Cache-Control",
      path.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-store",
    );
    response.setHeader("Connection", "close");
    try {
      if (path.startsWith("/api/")) {
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            data: path.endsWith("/setup")
              ? { required: true, development: true }
              : [],
          }),
        );
        return;
      }
      const name =
        path === "/" || path === "/staff" ? "index.html" : path.slice(1);
      const filename = resolve(build, name);
      let body = await readFile(filename);
      response.setHeader("Vary", "Accept-Encoding");
      if (request.headers["accept-encoding"]?.includes("gzip")) {
        const gzip = await readFile(filename + ".gz").catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
        if (gzip) {
          body = gzip;
          response.setHeader("Content-Encoding", "gzip");
        }
      }
      response.setHeader("Content-Type", types[extname(name)] || "text/plain");
      if (name === "index.html")
        response.setHeader("Content-Security-Policy", policy);
      response.end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  };
  try {
    await page.addInitScript(() => {
      localStorage.setItem("praxisrx-theme", "dark");
      localStorage.setItem("praxisrx-language", "en");
    });
    await page.goto(`http://127.0.0.1:${address.port}/staff`);
    await expect(page.locator(".public-header")).toBeVisible();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(
            async () =>
              (await navigator.serviceWorker.getRegistration())?.active?.state,
          ),
        { timeout: 30000 },
      )
      .toBe("activated");
    expect(
      await page.evaluate(() => navigator.serviceWorker.controller),
    ).toBeNull();
    const cachedPaths = await page.evaluate(async () => {
      const names = (await caches.keys()).filter((name) =>
        name.startsWith("praxisrx-shell-%2F-"),
      );
      return (
        await Promise.all(
          names.map(async (name) =>
            (await (await caches.open(name)).keys()).map(
              (request) => new URL(request.url).pathname,
            ),
          ),
        )
      )
        .flat()
        .sort();
    });
    expect(cachedPaths).toEqual(expectedPaths);

    // Activation leaves the first page alone. A new navigation is controlled.
    const controlled = await context.newPage();
    const online = await controlled.goto(page.url());
    expect(online?.fromServiceWorker()).toBe(true);
    expect(
      await controlled.evaluate(
        () => navigator.serviceWorker.controller?.state,
      ),
    ).toBe("activated");
    await stop();
    const offline = await controlled.reload();
    expect(offline?.fromServiceWorker()).toBe(true);
    await expect(controlled.locator(".public-header")).toBeVisible();
    await expect(controlled.locator("#startup-screen")).toHaveCount(0);
    await expect(controlled.getByRole("alert")).toBeVisible();
    await expect(controlled.locator("html")).toHaveCSS(
      "background-color",
      "rgb(11, 23, 36)",
    );
    expect(
      await controlled.evaluate(() =>
        fetch("/api/v1/health", { cache: "no-store" }).then(
          (response) => response.ok,
          () => false,
        ),
      ),
    ).toBe(false);
    await controlled.screenshot({
      path: test.info().outputPath("offline-reload.png"),
    });
  } finally {
    await stop();
  }
});
