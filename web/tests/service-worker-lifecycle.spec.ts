import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createServiceWorkerBuild,
  PUBLIC_SHELL,
} from "../scripts/service-worker-build.mjs";

test.use({ serviceWorkers: "allow" });

test("waiting update preserves both drafts and a frozen window until every old client closes", async ({
  browserName,
  context,
  page: control,
}) => {
  test.skip(
    browserName !== "chromium",
    "The frozen-window observation uses Chromium CDP; other engines run the shared offline cases.",
  );
  const source = readFileSync(resolve("public/sw.js"), "utf8");
  const builds = Object.fromEntries(
    ["one", "two"].map((version) => {
      const files = new Map(
        PUBLIC_SHELL.map((path) => [path, Buffer.from(path)]),
      );
      files.set(
        "/index.html",
        Buffer.from(
          '<!doctype html><input id="draft"><script src="/assets/app.js"></script>',
        ),
      );
      files.set(
        "/manifest.webmanifest",
        Buffer.from('{"name":"PraxisRX","id":"/"}'),
      );
      files.set("/shell-assets.json", Buffer.from('["/assets/app.js"]'));
      files.set(
        "/assets/app.js",
        Buffer.from(
          `document.body.dataset.generation=${JSON.stringify(version)}`,
        ),
      );
      return [version, { files, ...createServiceWorkerBuild(source, files) }];
    }),
  );
  let version = "one";
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Connection", "close");
    if (path === "/app/sw.js") {
      response.setHeader("Content-Type", "text/javascript");
      response.end(builds[version].source);
      return;
    }
    const file = builds[version].files.get(
      path === "/app/" ? "/index.html" : path,
    );
    response.setHeader(
      "Content-Type",
      path.endsWith(".js") ? "text/javascript" : "text/html",
    );
    response.end(file ?? "<!doctype html><title>Worker control</title>");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await control.goto(origin + "/control.html");
    await control.evaluate(async () => {
      await navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" });
    });
    await expect
      .poll(() =>
        control.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration("/app/"))?.active
              ?.state,
        ),
      )
      .toBe("activated");
    const first = await context.newPage();
    const second = await context.newPage();
    await first.goto(origin + "/app/");
    await second.goto(origin + "/app/");
    await first.locator("#draft").fill("Synthetic unsaved draft one");
    await second.locator("#draft").fill("Synthetic unsaved draft two");
    const frozen = await context.newCDPSession(second);
    await frozen.send("Page.setWebLifecycleState", { state: "frozen" });
    version = "two";
    await control.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration("/app/"))!.update();
    });
    await expect
      .poll(() =>
        control.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration("/app/"))?.waiting
              ?.state,
        ),
      )
      .toBe("installed");
    await expect(first.locator("#draft")).toHaveValue(
      "Synthetic unsaved draft one",
    );
    await expect(first.locator("body")).toHaveAttribute(
      "data-generation",
      "one",
    );
    await first.close();
    expect(
      await control.evaluate(
        async () =>
          (await navigator.serviceWorker.getRegistration("/app/"))?.waiting
            ?.state,
      ),
    ).toBe("installed");
    await frozen.send("Page.setWebLifecycleState", { state: "active" });
    await expect(second.locator("#draft")).toHaveValue(
      "Synthetic unsaved draft two",
    );
    await expect(second.locator("body")).toHaveAttribute(
      "data-generation",
      "one",
    );
    await second.close();
    const nextCache = `praxisrx-shell-%2Fapp%2F-${builds.two.build.id}`;
    await expect
      .poll(() => control.evaluate(() => caches.keys()))
      .toEqual([nextCache]);
    const next = await context.newPage();
    await next.goto(origin + "/app/");
    await expect(next.locator("body")).toHaveAttribute(
      "data-generation",
      "two",
    );
    const paths = await next.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (name) =>
            (await (await caches.open(name)).keys()).map(
              (key) => new URL(key.url).pathname,
            ),
          ),
        )
      ).flat(),
    );
    expect(paths.some((path) => path.startsWith("/api/"))).toBe(false);
  } finally {
    await new Promise<void>((done, reject) =>
      server.close((error) => (error ? reject(error) : done())),
    );
  }
});
