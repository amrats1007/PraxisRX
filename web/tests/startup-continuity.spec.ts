import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  {
    role = "doctor",
    theme = "light",
    setup = false,
    authenticated = true,
    lang = "en",
    logo = "",
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    ({ theme, lang }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
    },
    { theme, lang },
  );
  await page.routeWebSocket("**/api/v1/**/events", () => {});
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/setup"))
      return route.fulfill({
        json: { data: { required: setup, development: true } },
      });
    if (path.endsWith("/public/clinic"))
      return route.fulfill({
        json: {
          data: {
            guardianPortalEnabled: true,
            clinic: {
              nameEn: "Synthetic clinic",
              nameAr: "عيادة الاختبار",
              logo,
            },
            schedule: {},
            policies: [],
            visitTypes: [],
          },
        },
      });
    if (path.endsWith("/auth/me"))
      return authenticated
        ? route.fulfill({
            json: {
              data: {
                actor: {
                  id: "startup-user",
                  name: "Synthetic user",
                  portal: role === "guardian" ? "guardian" : "staff",
                  workspaceRole: role,
                  permissions: [],
                  mustChangePassword: false,
                },
                csrf: "synthetic",
                policiesAcknowledged: true,
              },
            },
          })
        : route.fulfill({
            status: 401,
            json: { error: { code: "unauthorized", message: "Sign in" } },
          });
    return route.fulfill({ json: { data: [] } });
  });
  const directory = process.env.PRAXISRX_E2E_BUILD_DIR || "dist";
  const index = await readFile(resolve(directory, "index.html"));
  const bootstrap = (
    await readFile(resolve(directory, "startup.js"), "utf8")
  ).replace(/\r\n?/g, "\n");
  const hash = createHash("sha256").update(bootstrap).digest("base64");
  const policy = `default-src 'self'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({
          body: index,
          contentType: "text/html",
          headers: { "Content-Security-Policy": policy },
        })
      : route.fallback(),
  );
}

for (const lang of ["ar", "en"]) {
  test(`${lang} reload reveals a settled header after its fonts and clinic logo`, async ({
    page,
  }, info) => {
    await fixture(page, { lang, logo: "/header-clinic-logo.svg" });
    let releaseFonts!: () => void, releaseLogo!: () => void;
    const fonts = new Promise<void>((resolve) => {
      releaseFonts = resolve;
    });
    const logo = new Promise<void>((resolve) => {
      releaseLogo = resolve;
    });
    let requestedFonts = 0,
      requestedLogo = 0;
    await page.route("**/*.woff2", async (route) => {
      requestedFonts++;
      await fonts;
      await route.fallback();
    });
    await page.route("**/header-clinic-logo.svg", async (route) => {
      requestedLogo++;
      await logo;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><rect width="44" height="44" fill="teal"/></svg>',
      });
    });
    await page.addInitScript(() => {
      const w = window as any;
      w.headerFrames = [];
      const sample = () => {
        const header = document.querySelector(".system-header");
        if (header && !document.getElementById("startup-screen"))
          w.headerFrames.push(
            [
              ...header.querySelectorAll(
                ".clinic-header-name,.clinic-header-mark,.system-header-workspace,.connection,.preference-icon,.account-button,.notifications > button,.system-logout,svg",
              ),
            ].map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                text: el.textContent,
              };
            }),
          );
        w.headerSampling = requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    try {
      await page.goto("/staff/dashboard", { waitUntil: "domcontentloaded" });
      await expect.poll(() => requestedFonts).toBeGreaterThan(0);
      await expect.poll(() => requestedLogo).toBeGreaterThan(0);
      await expect(page.locator("#startup-screen")).toBeVisible();
      releaseFonts();
      // WebKit's fonts.ready can also wait for the deliberately held image.
      // Observe the font faces themselves so the two gates remain independent.
      await page.waitForFunction(() =>
        [...document.fonts].every((face) => face.status !== "loading"),
      );
      await expect(page.locator("#startup-screen")).toBeVisible();
      releaseLogo();
      await expect(page.locator("#startup-screen")).toHaveCount(0);
      const inspect = async (phase: string) => {
        await page.waitForTimeout(400);
        const frames = await page.evaluate(() => {
          const w = window as any;
          cancelAnimationFrame(w.headerSampling);
          return w.headerFrames;
        });
        await info.attach(`header-first-frames-${phase}`, {
          body: JSON.stringify(frames),
          contentType: "application/json",
        });
        expect(frames.length).toBeGreaterThan(2);
        const first = frames[0];
        for (const frame of frames) {
          expect(frame.length).toBe(first.length);
          frame.forEach((box: any, i: number) => {
            for (const key of ["x", "y", "width", "height"])
              expect(Math.abs(box[key] - first[i][key])).toBeLessThanOrEqual(1);
            expect(box.text).toBe(first[i].text);
          });
        }
      };
      await inspect("open");
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("#startup-screen")).toHaveCount(0);
      await inspect("reload");
    } finally {
      releaseFonts();
      releaseLogo();
    }
  });
}

test("unavailable header fonts and logo still reveal usable header controls", async ({
  page,
}) => {
  await fixture(page, { logo: "/missing-header-logo.svg" });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.route("**/missing-header-logo.svg", (route) => route.abort());
  await page.goto("/staff/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#startup-screen")).toHaveCount(0);
  await expect(page.locator(".clinic-header-mark svg")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "My profile", exact: true }),
  ).toBeVisible();
});

test("a stalled clinic logo cannot keep the application behind the startup screen", async ({
  page,
}) => {
  await fixture(page, { logo: "/stalled-header-logo.svg" });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/stalled-header-logo.svg", async (route) => {
    await held;
    await route.abort();
  });
  try {
    await page.goto("/staff/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#startup-screen")).toBeVisible();
    await expect(page.locator("#startup-screen")).toHaveCount(0, {
      timeout: 6500,
    });
    await expect(
      page.getByRole("button", { name: "My profile", exact: true }),
    ).toBeVisible();
  } finally {
    release();
  }
});

for (const failedAsset of ["styles", "code", "vendor"]) {
  test(`startup ${failedAsset} failure keeps a retry instead of a blank page`, async ({
    page,
  }) => {
    await fixture(page);
    const manifest = JSON.parse(
      await readFile(
        resolve(
          process.env.PRAXISRX_E2E_BUILD_DIR || "dist",
          ".vite/manifest.json",
        ),
        "utf8",
      ),
    );
    const entry = manifest["index.html"];
    const blocked =
      failedAsset === "styles"
        ? entry.css[0]
        : failedAsset === "vendor"
          ? manifest[entry.imports[0]].file
          : entry.file;
    await page.route("**/" + blocked, (route) => route.abort());
    await page.goto("/staff/dashboard");
    const splash = page.locator("#startup-screen");
    await expect(splash).toHaveAttribute("data-error", "true");
    await expect(splash.locator("p[lang=en]")).toContainText("could not load");
    const retry = page.getByRole("button", { name: "Reload", exact: true });
    await expect(retry).toBeVisible();
    await expect(page.locator(".system-header")).toHaveCount(0);
    await page.unroute("**/" + blocked);
    await retry.click();
    await expect(page.locator(".system-header")).toHaveAttribute(
      "data-header-surface",
      "work",
    );
    await expect(splash).toHaveCount(0);
    // Recovery must retain the same React context graph when deferred pages load.
    await page.getByRole("button", { name: "My profile", exact: true }).click();
    await expect(page.locator(".account-profile")).toBeVisible();
    await expect(page.locator(".account-profile-heading h1")).toHaveText(
      "My profile",
    );
  });
}

for (const theme of ["light", "dark"]) {
  for (const lang of ["ar", "en"]) {
    test(`${theme} ${lang} reload shows branded loading before app styles, code and session arrive`, async ({
      page,
      browserName,
    }) => {
      await fixture(page, { theme, lang });
      // No separate bootstrap request or optional installation script may hold
      // the first visible state or the application handoff hostage.
      await page.route("**/startup.js", (route) => route.abort());
      const manifest = JSON.parse(
        await readFile(
          resolve(
            process.env.PRAXISRX_E2E_BUILD_DIR || "dist",
            ".vite/manifest.json",
          ),
          "utf8",
        ),
      );
      const entry = manifest["index.html"];
      for (const reload of [false, true]) {
        let releaseInstall!: () => void;
        const optionalInstall = new Promise<void>((resolve) => {
          releaseInstall = resolve;
        });
        const pauseInstall = async (
          route: import("@playwright/test").Route,
        ) => {
          await optionalInstall;
          await route.fallback();
        };
        await page.route("**/pwa-install.js", pauseInstall);
        let releaseStyles!: () => void, releaseCode!: () => void;
        const styles = new Promise<void>((resolve) => {
          releaseStyles = resolve;
        });
        const code = new Promise<void>((resolve) => {
          releaseCode = resolve;
        });
        const pendingStyles = new Set(
          entry.css.map((path: string) => "/" + path),
        );
        const pauseAssets = async (route: import("@playwright/test").Route) => {
          const path = new URL(route.request().url()).pathname;
          if (pendingStyles.has(path)) await styles;
          if (path === "/" + entry.file) await code;
          await route.fallback();
        };
        await page.route("**/assets/**", pauseAssets);
        const setup = await hold(page, "/setup");
        try {
          if (reload) await page.reload({ waitUntil: "commit" });
          else await page.goto("/staff/dashboard", { waitUntil: "commit" });
          const splash = page.locator("#startup-screen");
          await expect(splash).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          await expect(page.locator("html")).toHaveCSS(
            "background-color",
            theme === "dark" ? "rgb(11, 23, 36)" : "rgb(230, 237, 243)",
          );
          await expect(splash).toContainText("PraxisRX");
          await expect(splash.locator(".startup-message")).toBeHidden();
          await expect(splash.locator("p")).toHaveText(["", ""]);
          const loader = splash.getByRole("status", {
            name: lang === "ar" ? "جار التحميل" : "Loading",
            exact: true,
          });
          await expect(loader).toBeVisible();
          await expect(loader.locator("span")).toHaveCount(3);
          await expect(page.locator("#root")).toBeEmpty();
          await expect(page.locator("#startup-retry")).toBeHidden();
          // Other engines' screenshot helpers can wait for the deliberately
          // held stylesheet through fonts.ready; all still assert visibility.
          if (browserName === "chromium")
            await page.screenshot({
              path: test
                .info()
                .outputPath(`before-css-${reload ? "reload" : "open"}.png`),
            });
          releaseStyles();
          await expect(splash).toBeVisible();
          releaseCode();
          await setup.started();
          await expect(splash).toBeVisible();
          await expect(page.locator("#startup-retry")).toBeHidden();
          await expect(
            page.locator(".public-header, .public-attribution"),
          ).toHaveCount(0);
          setup.release();
          await expect(page.locator(".system-header")).toHaveAttribute(
            "data-header-surface",
            "work",
          );
          await expect(splash).toHaveCount(0);
          await expect(page.locator("html")).toHaveCSS(
            "background-color",
            theme === "dark" ? "rgb(11, 23, 36)" : "rgb(230, 237, 243)",
          );
        } finally {
          releaseInstall();
          releaseStyles();
          releaseCode();
          setup.release();
          await page.unroute("**/assets/**", pauseAssets);
          await page.unroute("**/pwa-install.js", pauseInstall);
          await page.unroute("**/api/v1/setup");
          // Restore the fixture setup response after removing this iteration's hold.
          await page.route("**/api/v1/setup", (route) =>
            route.fulfill({
              json: { data: { required: false, development: true } },
            }),
          );
        }
      }
    });
  }
}

test("a startup failure offers retry and can restore the authenticated shell", async ({
  page,
}) => {
  await fixture(page);
  let failed = false;
  await page.route("**/api/v1/setup", async (route) => {
    if (failed) return route.fallback();
    failed = true;
    await route.fulfill({
      status: 503,
      json: {
        error: { code: "unavailable", message: "Synthetic startup failure" },
      },
    });
  });
  await page.goto("/staff/dashboard");
  await expect(page.getByText("Synthetic startup failure")).toBeVisible();
  await expect(page.locator("#startup-screen")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator(".system-header")).toHaveAttribute(
    "data-header-surface",
    "work",
  );
  await expect(page.locator(".clinic-header-name")).toHaveText(
    "Synthetic clinic",
  );
});

async function hold(page: Page, path: string) {
  let requested = false;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/v1${path}`, async (route) => {
    requested = true;
    await pending;
    await route.fallback();
  });
  return { started: () => expect.poll(() => requested).toBe(true), release };
}

for (const scenario of [
  { role: "doctor", path: "/staff/dashboard", surface: "work" },
  { role: "assistant", path: "/staff/reception", surface: "work" },
  { role: "admin", path: "/staff/admin", surface: "admin" },
  { role: "guardian", path: "/guardian/home", surface: "guardian" },
]) {
  test(`${scenario.role} reload never displays public chrome while restoring its session`, async ({
    page,
  }) => {
    await fixture(page, scenario);
    // Observe every DOM commit, including a public shell too brief for polling.
    await page.addInitScript(() => {
      (window as any).publicChromeSeen = false;
      new MutationObserver(() => {
        if (document.querySelector(".public-header, .public-attribution"))
          (window as any).publicChromeSeen = true;
      }).observe(document, { childList: true, subtree: true });
    });
    const setup = await hold(page, "/setup");
    const clinic = await hold(page, "/public/clinic");
    const portal = scenario.role === "guardian" ? "guardian" : "staff";
    const session = await hold(page, `/${portal}/auth/me`);
    await page.goto(scenario.path);
    for (const stage of [setup, clinic, session]) {
      await stage.started();
      const publicChromeSeen = await page.evaluate(
        () => (window as any).publicChromeSeen,
      );
      stage.release();
      expect(
        publicChromeSeen,
        "public chrome must never precede the authenticated shell",
      ).toBe(false);
    }
    await expect(page.locator(".system-header")).toHaveAttribute(
      "data-header-surface",
      scenario.surface,
    );
    await expect(page.locator(".clinic-header-name")).toHaveText(
      "Synthetic clinic",
    );
    await expect(page.locator(".workspace > footer.attribution")).toBeVisible();
    expect(await page.evaluate(() => (window as any).publicChromeSeen)).toBe(
      false,
    );
    await page.reload();
    await expect(page.locator(".system-header")).toHaveAttribute(
      "data-header-surface",
      scenario.surface,
    );
    expect(await page.evaluate(() => (window as any).publicChromeSeen)).toBe(
      false,
    );
  });
}

for (const theme of ["light", "dark"]) {
  test(`${theme} system logos render even when external brand image requests are blocked`, async ({
    page,
  }) => {
    await fixture(page, { theme });
    await page.route("**/brand/**", (route) => route.abort());
    await page.goto("/");
    const symbols = page.locator(".brand-symbol");
    await expect(symbols).toHaveCount(2);
    const decoded = () =>
      symbols.evaluateAll(
        (images) =>
          images.length === 2 &&
          images.every(
            (image) =>
              (image as HTMLImageElement).complete &&
              (image as HTMLImageElement).naturalWidth > 0,
          ),
      );
    await expect.poll(decoded).toBe(true);
    const before = await symbols.first().getAttribute("src");
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    await expect.poll(decoded).toBe(true);
    await expect(symbols.first()).not.toHaveAttribute("src", before!);
    await page.reload();
    await expect.poll(decoded).toBe(true);
  });
}

for (const scenario of [
  { name: "homepage", path: "/", setup: false, authenticated: false },
  { name: "setup", path: "/", setup: true, authenticated: false },
  { name: "staff login", path: "/staff", setup: false, authenticated: false },
  {
    name: "guardian login",
    path: "/guardian",
    setup: false,
    authenticated: false,
  },
]) {
  test(`${scenario.name} keeps the public shell after startup resolves`, async ({
    page,
  }) => {
    await fixture(page, scenario);
    await page.goto(scenario.path);
    await expect(page.locator(".public-header")).toBeVisible();
    await expect(page.locator(".public-attribution")).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveCount(0);
    if (scenario.path !== "/" || scenario.setup)
      await expect(page.locator('input[name="username"]')).toBeVisible();
    else await expect(page.locator(".landing")).toBeVisible();
  });
}
