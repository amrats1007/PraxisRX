import { expect, test, type Page } from "@playwright/test";
import type { Actor } from "../src/shared/api";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang: "ar" | "en",
  portal: "staff" | "guardian",
  workspace?: Pick<Actor, "workflowMode" | "workspaceRole" | "permissions">,
) {
  await serveRegistrationBuild(page);
  await page.addInitScript((language) => {
    localStorage.setItem("praxisrx-language", language);
  }, lang);
  const session = {
    actor: {
      id: "synthetic-login",
      name: "Synthetic account",
      portal,
      workspaceRole: "doctor",
      permissions: portal === "staff" ? ["clinical.read"] : [],
      mustChangePassword: false,
      ...workspace,
    },
    csrf: "synthetic-csrf",
    policiesAcknowledged: true,
  };
  const failure =
    lang === "ar"
      ? "اسم المستخدم أو كلمة المرور غير صحيحة"
      : "Incorrect username or password";
  let signedIn = false;
  const writes: string[] = [];
  await page.routeWebSocket("**/api/v1/*/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() !== "GET") writes.push(path);
    if (
      (path === `/${portal}/auth/me` && !signedIn) ||
      (path === `/${portal}/auth/login` &&
        request.postDataJSON().password !== "Synthetic password 123")
    )
      return route.fulfill({
        status: 401,
        json: {
          error: {
            code: path.endsWith("/auth/login")
              ? "invalid_credentials"
              : "unauthorized",
            message: failure,
          },
        },
      });
    let data: unknown = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
        guardianPortalEnabled: true,
        policies: [],
        visitTypes: [],
        schedule: {},
      };
    else if (path === `/${portal}/auth/login`) {
      signedIn = true;
      data = session;
    } else if (
      path === `/${portal}/auth/me` ||
      path === `/${portal}/auth/change-password`
    )
      data = session;
    else if (path === "/staff/dashboard")
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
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
    await route.fulfill({ json: { data } });
  });
  await page.goto(`/${portal}`);
  return { failure, writes };
}

for (const workflowMode of ["combined", "separate"] as const)
  test(`administrator signs in to the operational workspace in ${workflowMode} mode`, async ({
    page,
  }) => {
    await fixture(page, "en", "staff", {
      workspaceRole: "admin",
      workflowMode,
      permissions: ["*"],
    });
    const form = page.locator(".portal-login-card form");
    await form.locator('[name="username"]').fill("synthetic.user");
    await form.locator('[name="password"]').fill("Synthetic password 123");
    await form.locator('[type="submit"]').click();

    const workspace = workflowMode === "combined" ? "clinic" : "doctor";
    await expect(page).toHaveURL(`/staff/dashboard?workspace=${workspace}`);
    await page.goto("/staff/admin");
    await expect(page.locator(".administration-home")).toBeVisible();
    await expect(page).toHaveURL("/staff/admin");
  });

for (const lang of ["ar", "en"] as const)
  for (const portal of ["staff", "guardian"] as const)
    test(`${lang} ${portal} login shows errors without a saved notification on success`, async ({
      page,
    }) => {
      const { failure, writes } = await fixture(page, lang, portal);
      await expect(
        page.locator(
          '.portal-login-card button[type="submit"] svg.lucide-log-in',
        ),
      ).toHaveCount(1);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect(page.locator(".portal-login-heading h2")).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        for (const [group, title, description, icon, copy] of [
          [
            ".portal-login-heading",
            "h2",
            ".portal-login-intro",
            ".portal-login-icon",
            ":scope > div",
          ],
          [
            ".portal-guide-heading-title",
            "h2",
            "p",
            ".portal-guide-icon",
            ":scope > div",
          ],
          ...[1, 2, 3].map((index) => [
            `.portal-guide-step:nth-child(${index}) summary`,
            ".portal-guide-step-title",
            ".portal-guide-step-description",
            ".portal-guide-step-icon",
            ".portal-guide-step-copy",
          ]),
        ]) {
          const bounds = await page.locator(group).evaluate(
            (element, [title, description, icon, copy]) => {
              const rect = (selector: string) =>
                element.querySelector(selector)!.getBoundingClientRect();
              const t = rect(title),
                d = rect(description),
                i = rect(icon),
                c = rect(copy);
              const rtl = getComputedStyle(element).direction === "rtl";
              return {
                start: rtl ? t.right - d.right : t.left - d.left,
                center: i.y + i.height / 2 - (c.y + c.height / 2),
                separateColumn: rtl ? d.right <= i.left : i.right <= d.left,
              };
            },
            [title, description, icon, copy],
          );
          expect(Math.abs(bounds.start)).toBeLessThan(1);
          expect(Math.abs(bounds.center)).toBeLessThan(1);
          expect(bounds.separateColumn).toBe(true);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: test
            .info()
            .outputPath(`login-headings-${lang}-${portal}-${width}.png`),
          fullPage: true,
        });
      }
      const guideStep = page.locator(".portal-guide-step").first();
      await guideStep.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(guideStep).toHaveAttribute("open", "");
      await page.keyboard.press("Enter");
      await expect(guideStep).not.toHaveAttribute("open", "");
      const form = page.locator(".portal-login-card form");
      await form.locator('[name="username"]').fill("synthetic.user");
      await form.locator('[name="password"]').fill("Wrong password");
      await form.locator('[type="submit"]').click();
      const loginError = page.locator(".toast[role=alert]");
      await expect(loginError).toHaveText(failure);
      await expect(
        page.getByText(failure, { exact: true }).filter({ visible: true }),
      ).toHaveCount(1);
      await expect(form.getByRole("alert")).toHaveCount(0);
      for (const name of ["username", "password"]) {
        const input = form.locator(`[name="${name}"]`);
        await expect(input).toHaveAttribute("aria-invalid", "true");
        await expect(input).toHaveAccessibleDescription(failure);
      }
      await expect(form).toBeVisible();
      await expect(loginError).toBeVisible();
      await page.locator(".portal-login-card").screenshot({
        path: test.info().outputPath(`login-error-${lang}-${portal}.png`),
      });

      await form.locator('[name="password"]').fill("Synthetic password 123");
      await expect(form.getByRole("alert")).toHaveCount(0);
      await expect(form.locator('[name="username"]')).not.toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await form.locator('[type="submit"]').click();
      await expect(page.locator(".app-shell")).toBeVisible();
      await expect(page.locator(".portal-login-card")).toHaveCount(0);
      await expect(page.locator(".toast")).toHaveCount(0);
      expect(writes).toEqual([
        `/${portal}/auth/login`,
        `/${portal}/auth/login`,
      ]);

      // A real save must still confirm success through the shared form.
      if (portal === "staff") {
        await page
          .getByRole("button", {
            name: lang === "ar" ? "الملف الشخصي" : "My Profile",
            exact: true,
          })
          .click();
        await page
          .getByRole("tab", {
            name:
              lang === "ar" ? "الأمان وكلمة المرور" : "Security and Password",
            exact: true,
          })
          .click();
        const passwordForm = page.locator("form").filter({
          has: page.locator('[name="newPassword"]'),
        });
        await passwordForm
          .locator('[name="currentPassword"]')
          .fill("Synthetic password 123");
        await passwordForm
          .locator('[name="newPassword"]')
          .fill("New synthetic password 456");
        await passwordForm
          .locator('[name="confirmPassword"]')
          .fill("New synthetic password 456");
        await passwordForm.locator('[type="submit"]').click();
        await expect(page.locator(".toast[role=status]")).toContainText(
          lang === "ar" ? "تم الحفظ" : "Saved",
        );
        expect(writes.at(-1)).toBe("/staff/auth/change-password");
      }
    });
