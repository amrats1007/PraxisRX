import { expect, test, type Locator } from "@playwright/test";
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

test("patient file without authorized sections keeps one page heading", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await receptionFixture(page, {
    permissions: ["chat.use"],
    lang: "en",
    path: "/staff/patient-file",
  });
  await expect(page.locator("main h1")).toHaveCount(1);
  await expect(page.locator("main h1")).toHaveText("Patient files");
  await expect(
    page.getByText("No patient file sections are authorized for this account", {
      exact: true,
    }),
  ).toBeVisible();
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
    "Review current clinic policies",
  );
  await page
    .locator(".system-header")
    .getByRole("button", { name: "My profile", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "My profile",
  );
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
      "/staff/admin/team?section=new",
      "/staff/admin/hours?section=workday",
      "/staff/admin/security",
      "/staff/admin/diagnoses",
      "/staff/admin/print-templates",
      "/staff/admin/clinic?section=identity",
      "/staff/admin/vitals",
    ],
  },
  {
    role: "assistant",
    portal: "guardian",
    paths: [
      "/guardian/home",
      "/guardian/children",
      "/guardian/appointments",
      "/guardian/records",
      "/guardian/finance",
      "/guardian/chat",
      "/guardian/profile",
    ],
  },
] as const;

for (const lang of ["ar", "en"] as const)
  for (const surface of surfaces)
    test(`${lang} ${surface.portal} ${surface.role} page titles have icons outside content boxes on desktop and phone`, async ({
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
      if (surface.portal === "guardian") {
        await page.route("**/api/v1/public/clinic", (route) =>
          route.fulfill({
            json: {
              data: {
                guardianPortalEnabled: true,
                clinic: {
                  nameAr: "عيادة الاختبار",
                  nameEn: "Synthetic clinic",
                },
                visitTypes: [
                  {
                    id: "exam",
                    nameAr: "كشف",
                    nameEn: "Examination",
                    enabled: true,
                  },
                ],
                policies: [],
              },
            },
          }),
        );
      }
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const path of surface.paths) {
          await page.goto(path);
          const title = page.locator("main h1");
          await expect(title, path).toHaveCount(1);
          await expect(title, path).toHaveCSS("padding-inline-end", "0px");
          const heading = page.locator("main .workspace-page-heading:has(h1)");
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
            await expectAlignedHeading(group, {
              title: ".page-heading-title",
              description: ".page-heading-description",
              icon: ".page-heading-icon",
              copy: ".page-heading-copy",
            });
          for (const card of await page
            .locator(".home-app-launch .home-app-card")
            .all())
            await expectAlignedHeading(card, {
              title: ".home-app-card-copy strong",
              description: ".home-app-card-copy small",
              icon: ":scope > svg:first-child",
              copy: ".home-app-card-copy",
            });
          expect(
            await heading.evaluate((element) => ({
              boxedAncestor: !!element.closest(
                ".card, .reception-app-page, .administration-app-content, .account-content",
              ),
              background: getComputedStyle(element).backgroundColor,
              border: getComputedStyle(element).borderTopWidth,
            })),
            path,
          ).toEqual({
            boxedAncestor: false,
            background: "rgba(0, 0, 0, 0)",
            border: "0px",
          });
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
                ? "راجع طلبات الحجز من متابعة الطبيب وبوابة ولي الأمر واستكمل حجز الزيارات."
                : "Review doctor follow-up and guardian portal requests and complete visit bookings.",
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
            const sectionHeading = page.locator(
              ".administration-section-heading",
            );
            await expect(
              sectionHeading.locator(".page-heading-icon svg"),
            ).toBeVisible();
            expect(
              await sectionHeading.evaluate(
                (element) => !!element.closest(".administration-app-content"),
              ),
            ).toBe(false);
          }
        }
      }
    });
