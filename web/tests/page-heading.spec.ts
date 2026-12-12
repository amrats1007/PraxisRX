import { expect, test, type Locator, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

async function expectAlignedHeading(
  heading: Locator,
  selectors: { title: string; description: string; icon: string; copy: string },
) {
  const bounds = await heading.evaluate((element, selectors) => {
    const rect = (selector: string) =>
      element.querySelector(selector)!.getBoundingClientRect();
    const title = rect(selectors.title);
    const description = rect(selectors.description);
    const icon = rect(selectors.icon);
    const copy = rect(selectors.copy);
    const rtl = getComputedStyle(element).direction === "rtl";
    return {
      startDifference: rtl
        ? title.right - description.right
        : title.left - description.left,
      centerDifference: icon.y + icon.height / 2 - (copy.y + copy.height / 2),
      separateColumn: rtl
        ? description.right <= icon.left
        : icon.right <= description.left,
      titleBottom: title.bottom,
      descriptionTop: description.top,
    };
  }, selectors);
  expect(Math.abs(bounds.startDifference)).toBeLessThan(1);
  expect(Math.abs(bounds.centerDifference)).toBeLessThan(1);
  expect(bounds.separateColumn).toBe(true);
  expect(bounds.titleBottom).toBeLessThanOrEqual(bounds.descriptionTop);
}

async function expectCompactHeading(heading: Locator) {
  const layout = await heading.evaluate((element) => {
    const title = element.querySelector<HTMLElement>(".page-heading-title")!;
    const description = element.querySelector<HTMLElement>(
      ".page-heading-description",
    )!;
    const titleBox = title.getBoundingClientRect();
    const descriptionBox = description.getBoundingClientRect();
    const content = Array.from(element.children).map((child) =>
      child.getBoundingClientRect(),
    );
    const occupied =
      Math.max(...content.map((box) => box.bottom)) -
      Math.min(...content.map((box) => box.top));
    return {
      emptyHeight: element.getBoundingClientRect().height - occupied,
      separated:
        descriptionBox.top >= titleBox.bottom - 1 ||
        descriptionBox.right <= titleBox.left + 1 ||
        descriptionBox.left >= titleBox.right - 1,
      unclipped:
        title.scrollWidth <= title.clientWidth &&
        description.scrollWidth <= description.clientWidth,
    };
  });
  expect(
    layout.emptyHeight,
    "heading should not reserve large empty top/bottom padding",
  ).toBeLessThanOrEqual(18);
  expect(layout.separated, "title and description must not overlap").toBe(true);
  expect(
    layout.unclipped,
    "heading text must remain available on narrow screens",
  ).toBe(true);
}

test("an unauthorized patient-file route returns to one workspace heading", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: [],
    lang: "en",
    path: "/staff/patient-file",
  });
  await expect(page.locator("main h1")).toHaveCount(1);
  await expect(page.locator("main h1")).toHaveText("Reception Workspace");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
});

test("guardian profile keeps one correct heading while policy acknowledgement is pending", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: ["*"],
    lang: "en",
    portal: "guardian",
    path: "/guardian/home",
  });
  await page.route("**/api/v1/public/clinic", (route) =>
    route.fulfill({
      json: {
        data: {
          clinic: { nameEn: "Synthetic clinic" },
          guardianPortalEnabled: true,
          visitTypes: [],
          policies: [],
        },
      },
    }),
  );
  await page.route("**/api/v1/guardian/auth/me", (route) =>
    route.fulfill({
      json: {
        data: {
          actor: {
            id: "guardian-1",
            name: "Guardian",
            portal: "guardian",
            permissions: ["*"],
            mustChangePassword: false,
          },
          csrf: "fixture",
          policiesAcknowledged: false,
        },
      },
    }),
  );
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Review Current Clinic Policies",
  );
  await page
    .locator(".system-header")
    .getByRole("button", { name: "My Profile", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "My Profile",
  );
});

// Guardians navigate from the menu: no page banner or Back to Home link,
// only a hidden title for assistive technology.
for (const lang of ["ar", "en"] as const)
  test(`${lang} guardian pages carry no page banner`, async ({ page }) => {
    test.setTimeout(90000);
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions: ["*"],
      lang,
      portal: "guardian",
      path: "/guardian/home",
    });
    await page.route("**/api/v1/public/clinic", (route) =>
      route.fulfill({
        json: {
          data: {
            guardianPortalEnabled: true,
            clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
            visitTypes: [],
            policies: [],
          },
        },
      }),
    );
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const path of [
        "/guardian/home",
        "/guardian/children",
        "/guardian/appointments",
        "/guardian/records",
        "/guardian/finance",
        "/guardian/profile",
      ]) {
        await page.goto(path);
        const context = `${path} at ${width}px`;
        const title = page.locator("main h1");
        await expect(title, context).toHaveCount(1);
        await expect(title, context).toHaveClass(/visually-hidden/);
        await expect(
          page.locator("main .workspace-page-heading"),
          context,
        ).toHaveCount(0);
        await expect(page.locator(".page-heading-home"), context).toHaveCount(
          0,
        );
      }
    }
  });

const surfaces = [
  {
    role: "assistant",
    portal: "staff",
    paths: [
      "/staff/dashboard",
      "/staff/reception",
      "/staff/booking-requests",
      "/staff/patients",
      "/staff/patient-file",
      "/staff/patient-merge",
    ],
  },
  {
    role: "doctor",
    portal: "staff",
    paths: [
      "/staff/dashboard",
      "/staff/clinical",
      "/staff/patient-file",
      "/staff/collections",
    ],
  },
  {
    role: "admin",
    portal: "staff",
    paths: [
      "/staff/admin",
      "/staff/admin/clinic",
      "/staff/admin/team?section=new",
      "/staff/admin/hours?section=workday",
      "/staff/admin/security",
      "/staff/admin/portal-messages",
      "/staff/admin/diagnoses",
      "/staff/admin/print-templates",
      "/staff/admin/clinic?section=identity",
      "/staff/admin/clinic?section=services",
      "/staff/admin/vitals",
    ],
  },
] as const;

// Reception and doctor applications name the open page in the system header
// instead of a page banner; their home pages keep the banner.
const titledInHeader = (surface: (typeof surfaces)[number], path: string) =>
  surface.portal === "staff" &&
  (surface.role === "assistant" || surface.role === "doctor") &&
  !path.startsWith("/staff/dashboard") &&
  // Collections, settings and reports open on the administration surface.
  !/^\/staff\/(collections|settings|reports)(\/|\?|$)/.test(path);

async function expectHeaderTitle(page: Page, context: string) {
  await expect(
    page.locator("main .workspace-page-heading:visible"),
    context,
  ).toHaveCount(0);
  await expect(page.locator(".page-heading-home"), context).toHaveCount(0);
  const title = page.locator("main h1");
  await expect(title, context).toHaveCount(1);
  await expect(title, context).toHaveClass(/visually-hidden/);
  await expect(
    page.locator("header.system-header .system-header-application"),
    context,
  ).toHaveText((await title.textContent())!.trim());
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    context,
  ).toBe(true);
}

for (const lang of ["ar", "en"] as const)
  for (const surface of surfaces)
    test(`${lang} ${surface.portal} ${surface.role} keeps the same system-to-page header gap`, async ({
      page,
      browserName,
    }) => {
      test.setTimeout(120000);
      await serveRegistrationBuild(page);
      await receptionFixture(page, {
        permissions: ["*"],
        lang,
        role: surface.role,
        portal: surface.portal,
        path: surface.paths[0],
      });
      const heading = page.locator(
        "main .workspace-page-heading:has(h1):visible",
      );
      const checkGap = async (context: string, width: number) => {
        await expect(heading, context).toHaveCount(1);
        const expected = width <= 700 ? 16 : 24;
        await expect
          .poll(
            () =>
              heading.evaluate(
                (element) =>
                  (
                    element.closest(".administration-app-header") || element
                  ).getBoundingClientRect().top -
                  document
                    .querySelector(".system-header")!
                    .getBoundingClientRect().bottom,
              ),
            { message: `${context}: ${expected}px header gap` },
          )
          .toBeCloseTo(expected, 0);
      };
      for (const width of [1440, 768, 700, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        // Sweep every route in Chromium; cover each layout in the other engines.
        const paths: string[] =
          width === 768 || width === 700
            ? [surface.paths[1]]
            : browserName === "chromium"
              ? [...surface.paths]
              : [surface.paths[0], surface.paths[1], surface.paths.at(-1)!];
        if (
          surface.portal === "staff" &&
          surface.role === "doctor" &&
          width !== 768 &&
          width !== 700
        )
          paths.push("/staff/patients");
        for (const path of paths) {
          await page.goto(path);
          if (titledInHeader(surface, path))
            await expectHeaderTitle(page, `${lang} ${path} at ${width}px`);
          else await checkGap(`${lang} ${path} at ${width}px`, width);
          if (
            lang === "ar" &&
            path === surface.paths[1] &&
            [1440, 390].includes(width)
          )
            await page.screenshot({
              path: test
                .info()
                .outputPath(
                  `header-gap-${surface.portal}-${surface.role}-${width}.png`,
                ),
            });
        }
        await page
          .locator(".system-header")
          .getByRole("button", {
            name: lang === "ar" ? "الملف الشخصي" : "My Profile",
            exact: true,
          })
          .click();
        await checkGap(`${lang} ${surface.role} account at ${width}px`, width);
      }
      await page.emulateMedia({ media: "print" });
      await expect(page.locator("main.workspace-main")).toHaveCSS(
        "padding-top",
        "0px",
      );
    });

for (const lang of ["ar", "en"] as const)
  for (const surface of surfaces)
    test(`${lang} ${surface.portal} ${surface.role} page headings preserve content and workspace presentation on desktop and phone`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      await serveRegistrationBuild(page);
      await receptionFixture(page, {
        permissions: ["*"],
        lang,
        role: surface.role,
        portal: surface.portal,
        path: surface.paths[0],
      });
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const path of surface.paths) {
          await page.goto(path);
          if (titledInHeader(surface, path)) {
            await expectHeaderTitle(page, `${path} at ${width}px`);
            await page
              .locator("header.system-header .system-header-workspace-home")
              .click();
            await expect(page).toHaveURL(/\/staff\/dashboard$/);
            await expect(
              page.locator("header.system-header .system-header-application"),
            ).toHaveCount(0);
            continue;
          }
          const title = page.locator("main h1");
          await expect(title, path).toHaveCount(1);
          await expect(title, path).toHaveCSS("padding-inline-end", "0px");
          const heading = page.locator(
            "main .workspace-page-heading:has(h1):visible",
          );
          await expect(
            heading.locator(".page-heading-icon svg"),
            path,
          ).toBeVisible();
          await expect(
            heading.locator(".page-heading-icon svg"),
          ).toHaveAttribute("aria-hidden", "true");
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          for (const group of await page
            .locator(".workspace-page-heading:has(.page-heading-description)")
            .all())
            await expectCompactHeading(group);
          for (const card of await page
            .locator(".home-app-launch .home-app-card")
            .all())
            await expectAlignedHeading(card, {
              title: ".home-app-card-copy strong",
              description: ".home-app-card-copy small",
              icon: ":scope > svg:first-child",
              copy: ".home-app-card-copy",
            });
          const resolvedSurface = await page
            .locator(".system-header")
            .getAttribute("data-header-surface");
          const operational = resolvedSurface === "work";
          const administrationApplication =
            resolvedSurface === "admin" &&
            new URL(page.url()).pathname !== "/staff/admin";
          const presentation = await heading.evaluate((element) => ({
            boxedAncestor: !!element.closest(
              ".card, .reception-app-page, .administration-app-content, .account-content",
            ),
            background: getComputedStyle(element).backgroundColor,
            border: getComputedStyle(element).borderTopWidth,
            radius: getComputedStyle(element).borderRadius,
            gradient: getComputedStyle(element).backgroundImage,
            fillsParent:
              element.getBoundingClientRect().width >=
              element.parentElement!.clientWidth -
                parseFloat(
                  getComputedStyle(element.parentElement!).paddingLeft,
                ) -
                parseFloat(
                  getComputedStyle(element.parentElement!).paddingRight,
                ) -
                2,
          }));
          expect(presentation.boxedAncestor, path).toBe(false);
          expect(presentation.background, path).not.toBe("rgba(0, 0, 0, 0)");
          expect(parseFloat(presentation.border), path).toBeGreaterThan(0);
          expect(presentation.gradient, path).toContain("linear-gradient");
          expect(presentation.fillsParent, path).toBe(true);
          const home = heading.getByRole("button", {
            name: lang === "ar" ? "العودة إلى الرئيسية" : "Back to Home",
            exact: true,
          });
          await expect(home).toHaveCount(
            (operational || administrationApplication) &&
              path !== "/staff/dashboard"
              ? 1
              : 0,
          );
          if (
            (operational || administrationApplication) &&
            path !== "/staff/dashboard" &&
            width === 1440
          ) {
            const buttonBox = (await home.boundingBox())!;
            const titleBox = (await title.boundingBox())!;
            if (lang === "ar")
              expect(buttonBox.x + buttonBox.width).toBeLessThan(titleBox.x);
            else
              expect(buttonBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
          }
          if (width === 390 && (await home.count())) {
            const buttonBox = (await home.boundingBox())!;
            expect(buttonBox.width).toBeGreaterThanOrEqual(44);
            expect(buttonBox.height).toBeGreaterThanOrEqual(44);
            await expect(home).toHaveAccessibleName(
              lang === "ar" ? "العودة إلى الرئيسية" : "Back to Home",
            );
          }
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            path,
          ).toBe(true);
          if (path === "/staff/booking-requests") {
            await expect(
              heading.locator(".page-heading-description"),
            ).toHaveText(
              lang === "ar"
                ? "راجع طلبات حجز المتابعة واستكمل حجز الزيارات."
                : "Review follow-up booking requests and complete visit bookings.",
            );
            const headerBox = (await heading.boundingBox())!;
            const contentBox = (await page
              .locator(".reception-app-page")
              .boundingBox())!;
            expect(headerBox.y + headerBox.height).toBeLessThan(contentBox.y);
            await page.screenshot({
              path: test
                .info()
                .outputPath(`booking-requests-heading-${lang}-${width}.png`),
              fullPage: true,
            });
          }
          if (path.includes("section=")) {
            await expect(
              page.locator(".administration-section-heading"),
            ).toHaveCount(0);
            const tabs = page.locator(".administration-app-tabs button");
            await expect(tabs.first().locator("svg")).toHaveCount(0);
            for (const tab of (await tabs.all()).slice(1)) {
              await expect(tab.locator("svg")).toBeVisible();
              await expect(tab.locator("svg")).toHaveAttribute(
                "aria-hidden",
                "true",
              );
            }
            if (lang === "ar" && path.endsWith("section=services"))
              await page.screenshot({
                path: test
                  .info()
                  .outputPath(`administration-services-${width}.png`),
              });
          }
          if (
            lang === "ar" &&
            [
              "/staff/reception",
              "/staff/clinical",
              "/staff/admin/clinic",
            ].includes(path)
          ) {
            await page.screenshot({
              path: test
                .info()
                .outputPath(`workspace-banner-${surface.role}-${width}.png`),
            });
          }
          if (administrationApplication) {
            await home.click();
            await expect(page).toHaveURL(/\/staff\/admin$/);
            await expect(page.locator("main h1")).toHaveText(
              lang === "ar" ? "مساحة الإدارة" : "Administration",
            );
          }
          if (operational && path !== "/staff/dashboard") {
            await home.click();
            await expect(page).toHaveURL(/\/staff\/dashboard$/);
            await expect(page.locator("main h1")).toHaveText(
              surface.role === "doctor"
                ? lang === "ar"
                  ? "مساحة الطبيب"
                  : "Doctor Workspace"
                : lang === "ar"
                  ? "مساحة الاستقبال"
                  : "Reception Workspace",
            );
          }
        }
      }
    });

for (const role of ["assistant", "doctor", "admin"] as const)
  test(`Arabic ${role} heading and home navigation remain readable in dark mode`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const path =
      role === "admin"
        ? "/staff/admin/clinic"
        : role === "assistant"
          ? "/staff/reception"
          : "/staff/clinical";
    await receptionFixture(page, {
      permissions: ["*"],
      role,
      lang: "ar",
      theme: "dark",
      path,
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(path);
      if (role !== "admin") {
        const application = page.locator(
          "header.system-header .system-header-application",
        );
        await expect(application).toBeVisible();
        const colors = await application.evaluate((element) => ({
          surface: getComputedStyle(element.closest("header")!).backgroundColor,
          text: getComputedStyle(element).color,
        }));
        expect(colors.text).not.toBe(colors.surface);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page
          .locator("header.system-header .system-header-workspace-home")
          .click();
        await expect(page).toHaveURL(/\/staff\/dashboard$/);
        continue;
      }
      const heading = page.locator(
        "main .workspace-page-heading:has(h1):visible",
      );
      const home = heading.getByRole("button", {
        name: "العودة إلى الرئيسية",
        exact: true,
      });
      await expect(home).toBeVisible();
      const colors = await heading.evaluate((element) => ({
        surface: getComputedStyle(element).backgroundColor,
        text: getComputedStyle(element.querySelector("h1")!).color,
        button: getComputedStyle(element.querySelector("button")!).color,
      }));
      expect(colors.text).not.toBe(colors.surface);
      expect(colors.button).not.toBe(colors.surface);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test
          .info()
          .outputPath(`workspace-banner-${role}-dark-${width}.png`),
      });
      await home.click();
      await expect(page).toHaveURL(
        role === "admin" ? /\/staff\/admin$/ : /\/staff\/dashboard$/,
      );
    }
  });
