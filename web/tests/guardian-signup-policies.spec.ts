import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

const titles = {
  terms: { ar: "شروط الاستخدام", en: "Terms of Use" },
  privacy: { ar: "الخصوصية وتأمين البيانات", en: "Privacy and Data Security" },
  refund: { ar: "شروط الاسترداد", en: "Refund Terms" },
};
const kinds = ["terms", "privacy", "refund"] as const;

async function mockPolicies(
  page: Page,
  options: { staff: boolean; optional?: string[] },
) {
  const required: Record<string, boolean> = {};
  for (const kind of options.optional || []) required[kind] = false;
  const policies = () =>
    kinds.flatMap((kind) =>
      (["ar", "en"] as const).map((language) => ({
        id: `${kind}-${language}-1`,
        kind,
        language,
        title: titles[kind][language],
        content: `${titles[kind][language]} text`,
        version: 1,
        published: true,
        footer: true,
        required: required[kind] ?? true,
      })),
    );
  const requirementWrites: Record<string, unknown>[] = [];
  const registrations: Record<string, unknown>[] = [];
  const permissions = ["settings.manage"];
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "ar"),
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: unknown = {};
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me")) {
      if (!options.staff) {
        await route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Sign In" } },
        });
        return;
      }
      data = {
        actor: {
          id: "synthetic-admin",
          name: "Synthetic admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    } else if (path.endsWith("/staff/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: policies(),
        visitTypes: [],
        guardianPortalEnabled: true,
      };
    else if (path.endsWith("/public/policies")) data = policies();
    else if (path.endsWith("/staff/policies/requirement")) {
      const body = request.postDataJSON();
      requirementWrites.push(body);
      required[body.kind] = body.required;
      data = body;
    } else if (path.endsWith("/staff/policies")) data = policies();
    else if (path.endsWith("/guardian/auth/register/check")) data = {};
    else if (path.endsWith("/guardian/auth/register")) {
      registrations.push(request.postDataJSON());
      data = {
        actor: { id: "new-guardian", name: "ولي أمر", portal: "guardian" },
        csrf: "synthetic-csrf",
        policiesAcknowledged: true,
      };
    } else data = [];
    await route.fulfill({ json: { data } });
  });
  return { requirementWrites, registrations };
}

test("administrator chooses which published policies are required at guardian sign-up", async ({
  page,
}) => {
  const { requirementWrites } = await mockPolicies(page, { staff: true });
  await page.goto("/staff/admin/policies?section=versions");
  const refund = page.getByRole("switch", {
    name: `إلزام أولياء الأمور بالموافقة على ${titles.refund.ar} عند إنشاء الحساب`,
  });
  await expect(refund).toBeChecked();
  await refund.click();
  await expect.poll(() => requirementWrites).toEqual([
    { kind: "refund", required: false },
  ]);
  // The choice belongs to the policy kind, so both translations follow it.
  await expect(refund).not.toBeChecked();
  await expect(
    page.getByRole("switch", {
      name: `إلزام أولياء الأمور بالموافقة على ${titles.refund.en} عند إنشاء الحساب`,
    }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("switch", {
      name: `إلزام أولياء الأمور بالموافقة على ${titles.terms.ar} عند إنشاء الحساب`,
    }),
  ).toBeChecked();
});

test("guardian sign-up step three shows and sends only the required policies", async ({
  page,
}) => {
  const { registrations } = await mockPolicies(page, {
    staff: false,
    optional: ["refund"],
  });
  await page.goto("/guardian");
  await page
    .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
    .click();
  await page.getByLabel("الاسم الكامل", { exact: true }).fill("ولي أمر");
  await page
    .getByLabel("رقم الهاتف المحمول", { exact: true })
    .fill("01012345678");
  await page.getByLabel("رقم الهوية", { exact: true }).fill("29010101");
  await page.getByLabel("العنوان", { exact: true }).fill("القاهرة");
  await page.getByRole("button", { name: "متابعة", exact: true }).click();
  await page
    .getByLabel("اسم المستخدم", { exact: true })
    .fill("synthetic.parent");
  await page
    .getByLabel("كلمة المرور", { exact: true })
    .fill("ParentPassword123!");
  await page
    .getByLabel("تأكيد كلمة المرور", { exact: true })
    .fill("ParentPassword123!");
  await page.getByRole("button", { name: "متابعة", exact: true }).click();
  const signup = page.locator(".guardian-signup");
  await expect(signup.getByRole("checkbox")).toHaveCount(2);
  await expect(signup.getByText(titles.refund.ar)).toHaveCount(0);
  await expect(signup.getByText("تمت الموافقة على 0 من 2")).toBeVisible();
  for (const checkbox of await signup.getByRole("checkbox").all())
    await checkbox.check();
  await expect(signup.getByText("تمت الموافقة على 2 من 2")).toBeVisible();
  await page
    .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
    .click();
  await expect.poll(() => registrations.length).toBe(1);
  expect(registrations[0].policyIds).toEqual(["terms-ar-1", "privacy-ar-1"]);
});
