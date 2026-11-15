import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { createHash } from "node:crypto";

test.use({ serviceWorkers: "allow" });

test("the production startup handoff survives an offline reload with its strict script policy", async ({
  page,
}) => {
  test.setTimeout(90000);
  const build = resolve(process.env.PRAXISRX_E2E_BUILD_DIR || "dist");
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
    response.setHeader("Cache-Control", "no-store");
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
      const body = await readFile(resolve(build, name));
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
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  try {
    await page.addInitScript(() => {
      localStorage.setItem("praxisrx-theme", "dark");
      localStorage.setItem("praxisrx-language", "en");
    });
    await page.goto(`http://127.0.0.1:${address.port}/staff`);
    await expect(page.locator(".public-header")).toBeVisible();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
      undefined,
      { timeout: 30000 },
    );
    await stop();
    await page.reload();
    await expect(page.locator(".public-header")).toBeVisible();
    await expect(page.locator("#startup-screen")).toHaveCount(0);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator("html")).toHaveCSS(
      "background-color",
      "rgb(11, 23, 36)",
    );
    await page.screenshot({
      path: test.info().outputPath("offline-reload.png"),
    });
  } finally {
    await stop();
  }
});
