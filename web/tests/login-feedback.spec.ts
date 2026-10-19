import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang: "ar" | "en",
  portal: "staff" | "guardian",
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
        json: { error: { code: "unauthorized", message: failure } },
      });
    let data: unknown = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة الاختبار", nameEn: "Synthetic clinic" },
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
        tasks: [],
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

for (const lang of ["ar", "en"] as const)
  for (const portal of ["staff", "guardian"] as const)
    test(`${lang} ${portal} login shows errors without a saved notification on success`, async ({
      page,
    }) => {
      const { failure, writes } = await fixture(page, lang, portal);
      const form = page.locator(".portal-login-card form");
      await form.locator('[name="username"]').fill("synthetic.user");
      await form.locator('[name="password"]').fill("Wrong password");
      await form.locator('[type="submit"]').click();
      await expect(page.getByRole("alert")).toHaveText(failure);
      await expect(form).toBeVisible();
      await page.locator(".toast button").click();

      await form.locator('[name="password"]').fill("Synthetic password 123");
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
            name: lang === "ar" ? "الملف الشخصي" : "My profile",
            exact: true,
          })
          .click();
        await page
          .getByRole("tab", {
            name:
              lang === "ar" ? "الأمان وكلمة المرور" : "Security and password",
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
