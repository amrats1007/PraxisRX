import { test, expect, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

// Exercise the production shell with isolated API fixtures on every surface.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

type Surface =
  | "public"
  | "setup"
  | "staff-login"
  | "guardian-login"
  | "staff"
  | "guardian"
  | "admin";
type Lang = "ar" | "en";

const paths: Record<Surface, string> = {
  public: "/",
  setup: "/",
  "staff-login": "/staff",
  "guardian-login": "/guardian",
  staff: "/staff/dashboard",
  guardian: "/guardian/home",
  admin: "/staff/admin",
};
const authenticated = new Set<Surface>(["staff", "guardian", "admin"]);
const permissions = [
  "patients.read",
  "clinical.read",
  "clinical.write",
  "settings.manage",
  "users.manage",
];
const accountName = "Synthetic account with a deliberately long display name";
const clinic = {
  nameAr: "عيادة أطفال اصطناعية ذات اسم طويل لاختبار الترويسة",
  nameEn: "Synthetic children's clinic with a long display name",
  physicianNameAr: "طبيب الاختبار",
  physicianNameEn: "Synthetic physician",
  specialtyAr: "طب الأطفال",
  specialtyEn: "Pediatrics",
  address: "عنوان اصطناعي",
  addressEn: "Synthetic address",
  phone: "+201000000001",
  phones: [{ number: "+201000000001", kind: "mobile", label: "Reception" }],
  email: "clinic@example.test",
  services: [],
};

const labels = {
  en: {
    language: "Language",
    theme: "Appearance",
    account: "My Profile",
    logout: "Sign Out",
    menu: "Menu",
    closeMenu: "Close Menu",
    administration: "Open Administration Workspace",
    return: "Return to My Workspace",
  },
  ar: {
    language: "اللغة",
    theme: "المظهر",
    account: "الملف الشخصي",
    logout: "تسجيل الخروج",
    menu: "القائمة",
    closeMenu: "إغلاق القائمة",
    administration: "فتح مساحة الإدارة",
    return: "العودة إلى مساحة عملي",
  },
};

function header(page: Page) {
  return page.locator("header.system-header");
}

async function fixture(
  page: Page,
  options: {
    lang?: Lang;
    theme?: "light" | "dark";
    permissions?: string[];
    staffRole?: "doctor" | "assistant";
    names?: { ar: string; en: string };
  } = {},
) {
  const state = { surface: "public" as Surface, signedIn: true };
  const requests: { path: string; method: string }[] = [];
  await page.addInitScript(
    ({ lang, theme }) => {
      if (!localStorage.getItem("praxisrx-language"))
        localStorage.setItem("praxisrx-language", lang);
      if (!localStorage.getItem("praxisrx-theme"))
        localStorage.setItem("praxisrx-theme", theme);
    },
    { lang: options.lang || "en", theme: options.theme || "light" },
  );
  await page.routeWebSocket("**/api/v1/*/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    requests.push({ path, method: request.method() });
    let data: unknown = [];
    if (path === "/setup")
      data = { required: state.surface === "setup", development: true };
    else if (path === "/public/clinic")
      data = {
        clinic,
        policies: [],
        visitTypes: [],
        schedule: {},
        guardianPortalEnabled: true,
      };
    else if (path.endsWith("/auth/me")) {
      if (!authenticated.has(state.surface) || !state.signedIn) {
        await route.fulfill({
          status: 401,
          json: {
            error: {
              code: "unauthorized",
              message: "Synthetic sign-in required",
            },
          },
        });
        return;
      }
      data = {
        actor: {
          id: "synthetic-" + state.surface,
          portal: state.surface === "guardian" ? "guardian" : "staff",
          name: options.names?.ar ?? accountName,
          ...(options.names ? { nameEn: options.names.en } : {}),
          workspaceRole:
            state.surface === "admin" ? "admin" : options.staffRole || "doctor",
          permissions:
            state.surface === "guardian"
              ? []
              : options.permissions || permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
        policiesAcknowledged: true,
      };
    } else if (path.endsWith("/auth/logout")) {
      state.signedIn = false;
      data = {};
    } else if (path === "/staff/dashboard")
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
        room: null,
      };
    else if (path === "/staff/reception/day")
      data = {
        day: "2026-10-18",
        serverNow: "2026-10-18T09:00:00Z",
        nextDayAt: "2026-10-18T21:00:00Z",
        rows: [],
        counts: {
          expected: 0,
          waiting: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        room: null,
      };
    else if (path === "/guardian/children")
      data = {
        patients: [],
        requests: [],
        patientsHasMore: false,
        requestsHasMore: false,
      };
    else if (path === "/guardian/policies") data = { policies: [] };
    else if (path === "/guardian/profile" || path === "/staff/auth/profile")
      data = {
        id: "synthetic-" + state.surface,
        username: "synthetic.account",
        name: accountName,
        phone: "01000000001",
        address: "Synthetic address",
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(options.permissions || permissions);
    else if (path === "/staff/settings")
      data = {
        clinic,
        schedule: { visitTypes: [] },
        _versions: { clinic: 1, schedule: 1 },
      };
    await route.fulfill({ json: { data } });
  });
  const show = async (surface: Surface, path = paths[surface]) => {
    state.surface = surface;
    state.signedIn = true;
    await page.goto(path);
    await expect(page.locator("#startup-screen")).toHaveCount(0);
    await expect(header(page)).toBeVisible();
    await expect(page.locator("main")).toBeVisible();
    if (authenticated.has(surface))
      await expect(page.locator(".app-shell")).toBeVisible();
    else if (surface !== "public")
      await expect(page.locator('input[name="username"]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
  };
  return { show, requests };
}

async function expectHeaderFits(
  page: Page,
  width: number,
  lang: Lang,
  // Width taken by a full-height sidebar beside the bar (guardian desktop).
  inset = 0,
) {
  const bar = header(page);
  await expect(bar).toHaveCount(1);
  if ((await bar.getAttribute("data-header-surface")) === "public") {
    await expect(bar.locator(".brand-name")).toHaveText("PraxisRX");
    await expect(bar.locator(".brand-name")).toHaveAttribute("dir", "ltr");
  } else {
    await expect(bar.locator(".clinic-header-name")).toHaveText(
      clinic[lang === "ar" ? "nameAr" : "nameEn"],
    );
    await expect(bar.locator(".clinic-header-brand")).toHaveAttribute(
      "dir",
      lang === "ar" ? "rtl" : "ltr",
    );
    await expect(bar.locator(".system-brand")).toHaveCount(0);
  }
  await expect(page.locator("html")).toHaveAttribute(
    "dir",
    lang === "ar" ? "rtl" : "ltr",
  );
  for (const name of [labels[lang].language, labels[lang].theme]) {
    const control = bar.getByRole("button", { name, exact: true });
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    // Fractional responsive gutters can introduce tiny DOMRect rounding errors.
    expect(box.width, name).toBeGreaterThanOrEqual(44 - 0.001);
    expect(box.height, name).toBeGreaterThanOrEqual(44 - 0.001);
  }
  const barBox = (await bar.boundingBox())!;
  const barStart = lang === "ar" ? 0 : inset;
  expect(barBox.x).toBeGreaterThanOrEqual(barStart - 1);
  expect(barBox.x).toBeLessThanOrEqual(barStart + 1);
  expect(barBox.width).toBeGreaterThanOrEqual(width - inset - 1);
  expect(barBox.width).toBeLessThanOrEqual(width - inset + 1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  const controls = await bar
    .locator("button:visible, a:visible")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return {
          name:
            element.getAttribute("aria-label") ||
            element.textContent?.trim() ||
            element.tagName,
          x: box.x,
          y: box.y,
          right: box.right,
          bottom: box.bottom,
        };
      }),
    );
  for (const control of controls) {
    expect(control.x, control.name).toBeGreaterThanOrEqual(-1);
    expect(control.right, control.name).toBeLessThanOrEqual(width + 1);
    expect(control.y, control.name).toBeGreaterThanOrEqual(barBox.y - 1);
    expect(control.bottom, control.name).toBeLessThanOrEqual(
      barBox.y + barBox.height + 1,
    );
  }
  for (let first = 0; first < controls.length; first++) {
    for (let second = first + 1; second < controls.length; second++) {
      const a = controls[first];
      const b = controls[second];
      const horizontal = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      expect(
        horizontal > 1 && vertical > 1,
        `${a.name} overlaps ${b.name}`,
      ).toBe(false);
    }
  }
}

for (const { lang, theme, width, message } of [
  {
    lang: "ar",
    theme: "light",
    width: 1920,
    message: "تعذر الوصول إلى خادم العيادة — الحفظ غير متاح",
  },
  {
    lang: "en",
    theme: "dark",
    width: 320,
    message: "Clinic server unreachable — saving unavailable",
  },
] as const) {
  test(`${lang} connection failure aligns with the workspace below the header`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { show } = await fixture(page, { lang, theme });
    let serverAvailable = true;
    await page.route("**/api/v1/**", (route) =>
      serverAvailable
        ? route.fallback()
        : route.fulfill({ status: 503, body: "Service unavailable" }),
    );
    await page.clock.install();
    await show("admin");
    await expect(page.getByRole("searchbox")).toBeVisible();
    await expect(page.locator(".global-data-loading")).toHaveCount(0);

    const alert = page.locator(".system-header + .system-connection-banner");
    await expect(alert).toHaveCount(0);
    serverAvailable = false;
    await page.clock.fastForward(15_000);
    await expect(alert).toHaveRole("alert");
    await expect(alert).toHaveText(message);
    const bounds = await alert.evaluate((element) => {
      const header = element.previousElementSibling!;
      const content = document.querySelector(".workspace-main")!;
      const bannerBox = element.getBoundingClientRect();
      const contentBox = content.getBoundingClientRect();
      const contentStyle = getComputedStyle(content);
      return {
        belowHeader: bannerBox.top - header.getBoundingClientRect().bottom,
        left:
          bannerBox.left - contentBox.left - parseFloat(contentStyle.paddingLeft),
        right:
          contentBox.right -
          bannerBox.right -
          parseFloat(contentStyle.paddingRight),
        fits: element.scrollWidth <= element.clientWidth,
      };
    });
    expect(bounds.belowHeader).toBeGreaterThan(0);
    expect(Math.abs(bounds.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.right)).toBeLessThanOrEqual(1);
    expect(bounds.fits).toBe(true);
    await expect(alert.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(page.locator(".workspace-main .offline-banner")).toHaveCount(0);

    serverAvailable = true;
    await page.clock.fastForward(15_000);
    await expect(alert).toHaveCount(0);
  });
}

test("connection and installation stay with header actions before appearance", async ({
  page,
}) => {
  const { show } = await fixture(page, { lang: "ar" });
  await page.setViewportSize({ width: 1860, height: 900 });
  await show("staff");
  const actions = header(page).locator(".system-header-actions");
  await expect(actions.locator(".connection")).toBeVisible();
  const theme = actions.getByRole("button", {
    name: labels.ar.theme,
    exact: true,
  });
  const install = actions.getByRole("button", {
    name: "تثبيت التطبيق",
    exact: true,
  });
  await expect(install).toBeVisible();
  const connectionBox = await actions.locator(".connection").boundingBox();
  const installBox = await install.boundingBox();
  const themeBox = await theme.boundingBox();
  expect(connectionBox!.x).toBeGreaterThan(themeBox!.x);
  expect(installBox!.x).toBeGreaterThan(themeBox!.x);
  expect(Math.abs(installBox!.y - themeBox!.y)).toBeLessThan(2);
});

for (const surface of ["staff", "admin", "guardian"] as const)
  test(`${surface} workspace name returns from profile to its home`, async ({
    page,
  }) => {
    const { show } = await fixture(page);
    await show(surface);
    await header(page)
      .getByRole("button", { name: labels.en.account, exact: true })
      .click();
    await expect(page.locator(".account-profile")).toBeVisible();
    await header(page).locator(".system-header-workspace-home").click();
    await expect(page.locator(".account-profile")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(paths[surface] + "$"));
  });

test("an existing guardian workspace closes when the server disables the portal", async ({
  page,
}) => {
  const { show } = await fixture(page);
  await show("guardian");
  await expect(page.locator(".app-shell")).toBeVisible();
  await page.route(/\/api\/v1\/guardian\/children(?:\?|$)/, (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "guardian_portal_disabled",
          message: "Guardian portal is currently unavailable",
        },
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Guardian portal is currently unavailable",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveCount(0);
  await expect(
    page.locator('input[name="username"],input[name="password"]'),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const role of ["doctor", "assistant", "admin"] as const)
    test(`${lang} ${role} footer limits policy removal to team workspaces`, async ({
      page,
    }) => {
      const { show } = await fixture(page, {
        lang,
        staffRole: role === "assistant" ? "assistant" : "doctor",
      });
      await show(role === "admin" ? "admin" : "staff");
      const footer = page.locator("footer.attribution");
      await expect(footer.locator(".footer-policy-links")).toHaveCount(0);
      const copyright = footer.locator(".footer-copyright");
      await expect(copyright.getByRole("link")).toHaveAttribute(
        "href",
        "https://misktech.vercel.app/",
      );
      if (lang === "ar")
        await expect(copyright).toHaveText(
          "تم تطوير نظام PraxisRX بواسطة مسك التقنية، وهي المالكة لحقوقه. جميع حقوق النظام محفوظة.",
        );
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await footer.scrollIntoViewIfNeeded();
        if (width === 1440) {
          const brand = (await footer.locator(".footer-system").boundingBox())!;
          const rights = (await copyright.boundingBox())!;
          expect(
            lang === "ar"
              ? rights.x + rights.width <= brand.x
              : brand.x + brand.width <= rights.x,
          ).toBe(true);
          expect(
            Math.min(brand.y + brand.height, rights.y + rights.height) -
              Math.max(brand.y, rights.y),
          ).toBeGreaterThan(0);
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        if (role === "doctor")
          await footer.screenshot({
            path: test.info().outputPath(`team-footer-${lang}-${width}.png`),
          });
      }
      for (const surface of ["staff-login", "guardian", "public"] as const) {
        await show(surface);
        await expect(footer.locator(".footer-policy-links button")).toHaveCount(
          3,
        );
      }
    });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} footer centers policies on the last row`, async ({ page }) => {
    const { show } = await fixture(page, { lang });
    await show("public");
    const footer = page.locator("footer.attribution");
    const overview = footer.locator(".footer-overview");
    const policies = footer.locator(".footer-policy-links");
    const copyright = footer.locator(".footer-copyright");
    await expect(policies.getByRole("button")).toHaveCount(3);

    for (const width of [1131, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(copyright).toHaveCSS(
        "text-align",
        width === 390 ? "start" : "end",
      );
      const content = (await overview.boundingBox())!;
      const system = (await footer.locator(".footer-system").boundingBox())!;
      const row = (await policies.boundingBox())!;
      const rights = (await copyright.boundingBox())!;

      if (width === 390) {
        // Phones stack the rows as the team footer does.
        expect(rights.y).toBeGreaterThanOrEqual(system.y + system.height - 1);
        expect(rights.width).toBeCloseTo(content.width, 0);
        const edge = (await footer.boundingBox())!;
        expect(row.y + row.height).toBeCloseTo(edge.y + edge.height, 0);
      } else {
        expect(
          lang === "ar"
            ? rights.x + rights.width <= system.x
            : system.x + system.width <= rights.x,
        ).toBe(true);
        expect(
          Math.min(system.y + system.height, rights.y + rights.height),
        ).toBeGreaterThan(Math.max(system.y, rights.y));
      }
      expect(row.y).toBeGreaterThanOrEqual(
        Math.max(system.y + system.height, rights.y + rights.height),
      );
      expect(row.x).toBeCloseTo(content.x, 0);
      expect(row.width).toBeCloseTo(content.width, 0);
      await expect(policies).toHaveCSS("justify-content", "center");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  });

  for (const width of [390, 768, 1440]) {
    test(`${lang} shared header spans ${width}px across public, setup, login and authenticated portals`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 900 });
      const { show } = await fixture(page, { lang });
      for (const surface of Object.keys(paths) as Surface[]) {
        await test.step(surface, async () => {
          await show(surface);
          const fullHeightSidebar = surface === "guardian" && width > 850;
          await expectHeaderFits(
            page,
            width,
            lang,
            fullHeightSidebar
              ? (await page.locator(".sidebar").boundingBox())!.width
              : 0,
          );
          const bar = header(page);
          await expect(bar).toHaveAttribute(
            "data-header-surface",
            surface === "staff"
              ? "work"
              : authenticated.has(surface)
                ? surface
                : "public",
          );
          const hasSidebar = surface === "guardian";
          await expect(page.locator(".sidebar")).toHaveCount(
            hasSidebar ? 1 : 0,
          );
          await expect(page.locator(".sidebar .brand-name")).toHaveCount(0);
          if (hasSidebar && width > 850) {
            const sidebarBox = (await page.locator(".sidebar").boundingBox())!;
            const workspaceBox = (await page
              .locator(".workspace")
              .boundingBox())!;
            const barBox = (await bar.boundingBox())!;
            // The guardian menu runs the full window height beside the bar.
            expect(sidebarBox.y).toBeLessThanOrEqual(1);
            expect(sidebarBox.height).toBeGreaterThanOrEqual(900 - 1);
            for (const box of [workspaceBox, barBox])
              expect(
                Math.min(sidebarBox.x + sidebarBox.width, box.x + box.width) -
                  Math.max(sidebarBox.x, box.x),
              ).toBeLessThanOrEqual(1);
          }
          const menu = bar.getByRole("button", {
            name: labels[lang].menu,
            exact: true,
            includeHidden: true,
          });
          await expect(menu).toHaveCount(hasSidebar ? 1 : 0);
          if (hasSidebar && width <= 768) await expect(menu).toBeVisible();
          for (const name of [labels[lang].account, labels[lang].logout])
            await expect(
              bar.getByRole("button", { name, exact: true }),
            ).toHaveCount(authenticated.has(surface) ? 1 : 0);
          if (authenticated.has(surface))
            await expect(
              page.getByRole("button", {
                name: labels[lang].logout,
                exact: true,
              }),
            ).toHaveCount(1);
          await expect(
            bar.getByRole("button", {
              name: labels[lang].administration,
              exact: true,
            }),
          ).toHaveCount(surface === "staff" ? 1 : 0);
          await expect(
            bar.getByRole("button", { name: labels[lang].return, exact: true }),
          ).toHaveCount(0);
          if (surface === "staff") {
            const workspace = bar.locator(".system-header-workspace");
            const marker = (await workspace
              .locator(".system-header-marker")
              .boundingBox())!;
            const toggle = (await workspace
              .getByRole("button", {
                name: labels[lang].administration,
                exact: true,
              })
              .boundingBox())!;
            expect(
              Math.min(marker.y + marker.height, toggle.y + toggle.height) -
                Math.max(marker.y, toggle.y),
            ).toBeGreaterThan(0);
            const gap =
              lang === "ar"
                ? marker.x - (toggle.x + toggle.width)
                : toggle.x - (marker.x + marker.width);
            expect(gap).toBeGreaterThanOrEqual(0);
            expect(gap).toBeLessThanOrEqual(16);
          }
          if (surface === "admin")
            await expect(page.locator(".mobile-overlay")).toHaveCount(0);
          const capture =
            test.info().project.name === "chromium" &&
            ((lang === "ar" && [390, 1440].includes(width)) ||
              (lang === "en" &&
                width === 1440 &&
                ["public", "staff", "admin"].includes(surface)));
          if (capture)
            await page.screenshot({
              path: `../.local/shared-header-review/${lang}-${width}-${surface === "staff" ? "work" : surface}.png`,
              fullPage: true,
            });
          await page.locator("main").evaluate((element) => {
            element.style.minHeight = "1800px";
          });
          await page.evaluate(() => window.scrollTo(0, 500));
          await expect
            .poll(() => page.evaluate(() => window.scrollY))
            .toBeGreaterThanOrEqual(499);
          await expect
            .poll(async () => {
              const box = (await bar.boundingBox())!;
              return box.y + box.height;
            })
            .toBeLessThanOrEqual(0);
          if (hasSidebar && width > 850) {
            const sidebar = page.locator(".sidebar");
            await expect
              .poll(async () => (await sidebar.boundingBox())!.y)
              .toBeLessThanOrEqual(1);
            await expect(
              sidebar.locator("nav button").first(),
            ).toBeInViewport();
          }
        });
      }
    });
  }
}

for (const surface of ["public", "staff", "guardian", "admin"] as const) {
  test(`${surface} header language and appearance choices work and survive reload`, async ({
    page,
  }) => {
    const { show } = await fixture(page);
    await show(surface);
    await header(page)
      .getByRole("button", { name: labels.en.theme, exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await header(page)
      .getByRole("button", { name: labels.en.language, exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    if (surface === "public")
      await expect(header(page).locator(".brand-symbol")).toHaveAttribute(
        "src",
        /^data:image\/png;base64,/,
      );
    else
      await expect(header(page).locator(".clinic-header-name")).toHaveText(
        clinic.nameAr,
      );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(
      header(page).getByRole("button", { name: labels.ar.theme, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    if (surface === "public")
      await expect(header(page).locator(".brand-name")).toHaveText("PraxisRX");
    else
      await expect(header(page).locator(".clinic-header-name")).toHaveText(
        clinic.nameAr,
      );
  });
}

for (const surface of ["guardian"] as const) {
  test(`${surface} mobile menu fills the viewport and closes before or after scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { show } = await fixture(page);
    await show(surface);
    const originalURL = page.url();
    const sidebar = page.locator(".sidebar");
    const openMenu = header(page).getByRole("button", {
      name: labels.en.menu,
      exact: true,
    });
    const closeMenu = sidebar.getByRole("button", {
      name: labels.en.closeMenu,
      exact: true,
    });
    await page.locator("main").evaluate((element) => {
      element.style.minHeight = "1800px";
    });
    for (const scroll of [0, 500]) {
      await openMenu.click();
      await expect(sidebar).toHaveClass(/\bshow\b/);
      const overlay = page.locator(".mobile-overlay.show");
      await expect(overlay).toBeVisible();
      await page.evaluate((top) => window.scrollTo(0, top), scroll);
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThanOrEqual(scroll);
      for (const element of [sidebar, overlay]) {
        const box = (await element.boundingBox())!;
        expect(box.y).toBe(0);
        expect(box.height).toBe(844);
      }
      await expect(closeMenu).toBeInViewport();
      await closeMenu.click();
      await expect(sidebar).not.toHaveClass(/\bshow\b/);
      await expect(overlay).toHaveCount(0);
    }
    await expect(page).toHaveURL(originalURL);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(header(page)).toBeInViewport();
  });
}

test("shared staff header switches administration only with actual account grants", async ({
  page,
}) => {
  const { show, requests } = await fixture(page, {
    permissions: ["patients.read"],
  });
  await show("staff");
  await expect(
    header(page).getByRole("button", {
      name: labels.en.administration,
      exact: true,
    }),
  ).toHaveCount(0);
  await show("staff", "/staff/admin/clinic?section=contact");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-app-cards")).toBeVisible();
  expect(
    requests.some((request) =>
      /\/staff\/(settings|users)(?:\/|$)/.test(request.path),
    ),
  ).toBe(false);
});

test("shared header returns an authorized clinician from administration to the application cards", async ({
  page,
}) => {
  const { show } = await fixture(page);
  await show("staff");
  await header(page)
    .getByRole("button", { name: labels.en.administration, exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".sidebar, .mobile-overlay")).toHaveCount(0);
  await expect(
    header(page).getByRole("button", {
      name: labels.en.menu,
      exact: true,
      includeHidden: true,
    }),
  ).toHaveCount(0);
  await header(page)
    .getByRole("button", { name: labels.en.return, exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".doctor-app-cards")).toBeVisible();
});

for (const surface of ["staff", "guardian", "admin"] as const) {
  test(`${surface} header account and logout controls operate in their own portal`, async ({
    page,
  }) => {
    const { show, requests } = await fixture(page);
    await show(surface);
    await header(page)
      .getByRole("button", { name: labels.en.account, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: labels.en.account, exact: true }),
    ).toBeVisible();
    await header(page)
      .getByRole("button", { name: labels.en.logout, exact: true })
      .click();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveCount(0);
    await expect(header(page)).toBeVisible();
    await expect(
      header(page).getByRole("button", {
        name: labels.en.account,
        exact: true,
      }),
    ).toHaveCount(0);
    const expected =
      surface === "guardian" ? "/guardian/auth/logout" : "/staff/auth/logout";
    expect(
      requests.filter((request) => request.path.endsWith("/auth/logout")),
    ).toEqual([{ path: expected, method: "POST" }]);
  });
}

async function palette(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(
      [
        "--teal",
        "--teal-soft",
        "--workspace-accent",
        "--surface",
        "--text",
        "--border",
        "--bg",
      ].map((name) => [name, style.getPropertyValue(name).trim()]),
    );
  });
}

async function headerColors(page: Page) {
  return header(page).evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      border: style.borderBottomColor,
      text: style.color,
    };
  });
}

async function buttonColors(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      border: style.borderColor,
      text: style.color,
    };
  });
}

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number);
    const linear = channels.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const a = luminance(foreground),
    b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme} navy theme keeps header and editable account data readable`, async ({
    page,
  }) => {
    const { show } = await fixture(page, { theme, lang: "ar" });
    for (const surface of ["public", "staff", "guardian", "admin"] as const) {
      await show(surface);
      const colors = await header(page).evaluate((element) => {
        const style = getComputedStyle(element);
        const brand = getComputedStyle(element.querySelector(".brand")!);
        return { background: style.backgroundColor, text: brand.color };
      });
      expect(
        contrastRatio(colors.text, colors.background),
      ).toBeGreaterThanOrEqual(7);
      // The approved shared header remains a dark navy identity in both themes.
      expect(
        colors.background
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
          .every((v) => v < 100),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`theme-${theme}-${surface}.png`),
        fullPage: true,
      });
    }
    await show("staff");
    const statusColors = await page.evaluate(() => {
      const badge = document.createElement("span");
      badge.className = "badge badge-completed";
      badge.textContent = "تم";
      document.querySelector("main")!.append(badge);
      const style = getComputedStyle(badge);
      const colors = { text: style.color, background: style.backgroundColor };
      badge.remove();
      return colors;
    });
    expect(
      contrastRatio(statusColors.text, statusColors.background),
    ).toBeGreaterThanOrEqual(4.5);
    await header(page)
      .getByRole("button", { name: labels.ar.account, exact: true })
      .click();
    await page
      .locator(".account-personal-form")
      .getByRole("button", { name: "تعديل", exact: true })
      .click();
    const control = page
      .locator('main input:not([type="hidden"]):visible')
      .first();
    const colors = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        text: style.color,
        background: style.backgroundColor,
        border: style.borderTopColor,
      };
    });
    expect(
      contrastRatio(colors.text, colors.background),
    ).toBeGreaterThanOrEqual(7);
    expect(
      contrastRatio(colors.border, colors.background),
    ).toBeGreaterThanOrEqual(3);
    const primary = await buttonColors(
      page.locator('main button.primary[type="submit"]:visible'),
    );
    expect(
      contrastRatio(primary.text, primary.background),
    ).toBeGreaterThanOrEqual(4.5);
  });
}

test("theme styling preserves shared screen geometry while switching appearance", async ({
  page,
}) => {
  const { show } = await fixture(page, { lang: "ar" });
  await show("admin");
  const geometry = () =>
    page
      .locator(".system-header, main, .administration-tool")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height, text: element.textContent };
        }),
      );
  const before = await geometry();
  await header(page)
    .getByRole("button", { name: labels.ar.theme, exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await geometry()).toEqual(before);
});

test("printing from dark appearance keeps paper surfaces and readable ink", async ({
  page,
}) => {
  const { show } = await fixture(page, { theme: "dark", lang: "ar" });
  await show("staff");
  await header(page)
    .getByRole("button", { name: labels.ar.account, exact: true })
    .click();
  await page.emulateMedia({ media: "print" });
  const colors = await page.locator("html").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      surface: style.getPropertyValue("--surface").trim(),
      scheme: style.colorScheme,
      text: getComputedStyle(document.body).color,
      background: style.backgroundColor,
    };
  });
  expect(colors.surface).toBe("#fff");
  expect(colors.scheme).toBe("light");
  expect(contrastRatio(colors.text, colors.background)).toBeGreaterThanOrEqual(
    7,
  );
  const statusInk = await page.evaluate(() => {
    return ["--warning-text", "--info-text", "--danger"].map((token) => {
      const sample = document.createElement("span");
      sample.style.color = `var(${token})`;
      document.body.append(sample);
      const color = getComputedStyle(sample).color;
      sample.remove();
      return color;
    });
  });
  for (const ink of statusInk) {
    expect(contrastRatio(ink, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(
      4.5,
    );
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme} administration uses the same system palette, header and primary actions as work`, async ({
    page,
  }) => {
    const { show } = await fixture(page, { theme });
    await show("public");
    const publicHeader = await headerColors(page);
    await show("staff");
    const workPalette = await palette(page.locator(".app-shell"));
    expect(workPalette["--workspace-accent"]).toBe(workPalette["--teal"]);
    expect(await headerColors(page)).toEqual(publicHeader);
    await header(page)
      .getByRole("button", { name: labels.en.account, exact: true })
      .click();
    await page
      .locator(".account-personal-form")
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    const workAction = await buttonColors(
      page.locator('main button.primary[type="submit"]:visible'),
    );
    await page.screenshot({
      path: test.info().outputPath(`account-profile-${theme}-en.png`),
      fullPage: true,
    });
    await header(page)
      .getByRole("button", { name: labels.en.administration, exact: true })
      .click();
    await expect(page).toHaveURL(/\/staff\/admin$/);
    expect(await palette(page.locator(".app-shell"))).toEqual(workPalette);
    expect(await headerColors(page)).toEqual(publicHeader);
    await show("staff", "/staff/admin/clinic?section=contact");
    await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const adminAction = await buttonColors(
      page.locator('main button.primary[type="submit"]'),
    );
    expect(adminAction).toEqual(workAction);
    expect(await palette(page.locator(".app-shell"))).toEqual(workPalette);
  });
}

for (const lang of ["ar", "en"] as const)
  for (const english of ["Synthetic English Doctor", ""])
    test(`${lang} header account name follows the interface language${english ? "" : " and falls back when one name is empty"}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const arabic = "طبيب اصطناعي للاختبار";
      const { show } = await fixture(page, {
        lang,
        names: { ar: arabic, en: english },
      });
      await show("staff");
      await expect(header(page).locator(".system-account-name")).toHaveText(
        lang === "en" && english ? english : arabic,
      );
    });

// Separators belong only between items on the same line: wrapped rows must not
// start a line with a bar.
for (const lang of ["ar", "en"] as const)
  test(`${lang} header and footer separators only show between items on one line`, async ({
    page,
  }) => {
    const { show } = await fixture(page, { lang });
    await page.setViewportSize({ width: 1440, height: 900 });
    await show("staff");
    const seen = { start: 0, inline: 0 };
    for (const width of [1440, 1100, 900, 760, 640, 560, 480, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const previousItem = (element: Element) => {
                let node: Element | null = element;
                while (node && node !== document.body) {
                  let previous = node.previousElementSibling;
                  while (previous && previous.getClientRects().length === 0)
                    previous = previous.previousElementSibling;
                  if (previous) return previous;
                  node = node.parentElement;
                }
                return null;
              };
              return [
                ...document.querySelectorAll(
                  "header.system-header [data-line-separator], footer.attribution [data-line-separator]",
                ),
              ]
                .filter((item) => item.getClientRects().length)
                .map((item) => {
                  const box = item.getBoundingClientRect(),
                    before = previousItem(item)?.getBoundingClientRect(),
                    style = getComputedStyle(item);
                  const sameLine =
                    !!before &&
                    Math.min(box.bottom, before.bottom) -
                      Math.max(box.top, before.top) >
                      1;
                  const visible =
                    style.borderInlineStartStyle !== "none" &&
                    parseFloat(style.borderInlineStartWidth) > 0 &&
                    !/rgba\(0, 0, 0, 0\)|transparent/.test(
                      style.borderInlineStartColor,
                    );
                  return sameLine || !visible;
                })
                .every(Boolean);
            }),
          { message: `separators at ${width}px` },
        )
        .toBe(true);
      const items = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            "header.system-header [data-line-separator], footer.attribution [data-line-separator]",
          ),
        ]
          .filter((item) => item.getClientRects().length)
          .map((item) => ({
            start: item.getAttribute("data-line-start") === "true",
            padding: parseFloat(getComputedStyle(item).paddingInlineStart),
          })),
      );
      for (const { start, padding } of items) {
        seen[start ? "start" : "inline"]++;
        // A wrapped item's text starts at the line edge.
        if (start) expect(padding).toBe(0);
      }
      if ([1440, 640, 390].includes(width))
        await page.screenshot({
          path: test.info().outputPath(`separators-${lang}-${width}.png`),
          fullPage: true,
        });
    }
    expect(seen.start).toBeGreaterThan(0);
    expect(seen.inline).toBeGreaterThan(0);
  });
