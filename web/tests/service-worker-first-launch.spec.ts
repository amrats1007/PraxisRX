import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { createHash } from "node:crypto";

test.use({ serviceWorkers: "allow" });

for (const failure of ["registration", "shell asset"] as const) {
  test(`first clinic setup recovers from a temporary ${failure} failure without reloading or losing entered fields`, async ({
    page,
  }) => {
    const build = resolve(process.env.PRAXISRX_E2E_BUILD_DIR || "dist");
    const bootstrap = (
      await readFile(resolve(build, "startup.js"), "utf8")
    ).replace(/\r\n?/g, "\n");
    const hash = createHash("sha256").update(bootstrap).digest("base64");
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
    const unavailable =
      failure === "registration" ? "/sw.js" : "/THIRD-PARTY-NOTICES.txt";
    let failures = 0;
    const server = createServer(async (request, response) => {
      const path = new URL(request.url!, "http://127.0.0.1").pathname;
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Connection", "close");
      if (path === unavailable && failures++ === 0) {
        response.writeHead(503).end("Synthetic first-launch unavailability");
        return;
      }
      if (path.startsWith("/api/")) {
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            data: path.endsWith("/setup")
              ? { required: true, development: false }
              : [],
          }),
        );
        return;
      }
      try {
        const name = path === "/" ? "index.html" : path.slice(1);
        const body = await readFile(resolve(build, name));
        response.setHeader(
          "Content-Type",
          types[extname(name)] || "text/plain",
        );
        response.setHeader(
          "Content-Security-Policy",
          `default-src 'self'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
        );
        response.end(body);
      } catch {
        response.writeHead(404).end("Not found");
      }
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address() as { port: number };
    let navigations = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigations++;
    });
    try {
      await page.addInitScript(() =>
        localStorage.setItem("praxisrx-language", "ar"),
      );
      await page.goto(`http://127.0.0.1:${address.port}/`);
      await expect(page.locator(".setup-page")).toBeVisible();
      const name = page.locator('input[name="nameEn"]');
      await name.fill("Synthetic unsaved clinic name");
      await expect
        .poll(
          () =>
            page.evaluate(
              async () =>
                (await navigator.serviceWorker.getRegistration())?.active
                  ?.state,
            ),
          { timeout: 15000 },
        )
        .toBe("activated");
      await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
      await expect(name).toHaveValue("Synthetic unsaved clinic name");
      expect(navigations).toBe(1);
      expect(failures).toBeGreaterThan(1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
}
