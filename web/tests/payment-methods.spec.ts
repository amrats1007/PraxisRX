import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { defaultPaymentMethods } from "../src/payment-methods-model";

test.use({ serviceWorkers: "block" });
async function fixture(page: Page, lang = "en", level = 5, closed = false) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  let value = defaultPaymentMethods(),
    version = 1,
    reject = false;
  let socket: WebSocketRoute | undefined;
  const writes: any[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "method-admin",
          portal: "staff",
          workspaceRole: "admin",
          name: "Synthetic admin",
          permissions: ["*"],
          applicationLevels: { "payment-methods": level },
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = [
        ...openApplicationStates(["*"]).filter(
          (item) => item.id !== "payment-methods",
        ),
        {
          id: "payment-methods",
          nameAr: "طرق الدفع",
          nameEn: "Payment methods",
          closed,
          version: 0,
          canClose: level >= 3,
          canOpen: level >= 5,
        },
      ];
    else if (path.endsWith("/payment-methods")) data = { value, version };
    else if (path.endsWith("/staff/settings"))
      data = { paymentMethods: value, _versions: { paymentMethods: version } };
    else if (path.endsWith("/settings/paymentMethods")) {
      const body = request.postDataJSON();
      writes.push(body);
      if (reject)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Settings changed on another device",
            },
          },
        });
      expect(body.version).toBe(version);
      value = body.value;
      version++;
      data = { value, version };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/payment-methods");
  await expect(page.locator(".payment-methods-settings")).toBeVisible();
  return {
    writes,
    value: () => value,
    conflict: () => {
      reject = true;
    },
    remote: () => {
      value = structuredClone(value);
      value.methods[0].nameEn = "Remote cash";
      version++;
      socket?.send(
        JSON.stringify({
          action: "settings.update",
          resource: "paymentMethods",
        }),
      );
    },
  };
}

for (const lang of ["ar", "en"])
  test(`${lang} payment methods support bilingual parents children ordering disable delete and reload`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, lang);
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const parents = page.locator(".payment-method-entry");
    await parents
      .first()
      .getByLabel(ar ? "الاسم بالإنجليزية" : "English name", { exact: true })
      .fill("Cash payment");
    await parents
      .nth(1)
      .getByRole("button", {
        name: ar ? "إضافة طريقة فرعية" : "Add submethod",
        exact: true,
      })
      .click();
    const sub = parents.nth(1).locator(".payment-submethod-entry").last();
    await sub
      .getByLabel(ar ? "الاسم بالعربية" : "Arabic name", { exact: true })
      .fill("تحويل بنكي");
    await sub
      .getByLabel(ar ? "الاسم بالإنجليزية" : "English name", { exact: true })
      .fill("Bank transfer");
    await sub
      .getByRole("button", { name: ar ? "نقل لأعلى" : "Move up", exact: true })
      .click();
    await parents
      .nth(1)
      .locator(".payment-submethod-entry")
      .first()
      .getByRole("checkbox")
      .uncheck();
    await parents
      .first()
      .getByRole("button", {
        name: ar ? "نقل لأسفل" : "Move down",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.value().methods[0].id).toBe("transfer");
    expect(f.value().methods[0].children[1].nameEn).toBe("Bank transfer");
    expect(f.value().methods[0].children[0].enabled).toBe(false);
    await page.reload();
    await expect(
      parents.first().locator(".payment-submethod-entry"),
    ).toHaveCount(3);
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  });

test("conflict and incoming changes retain the draft until latest is explicitly loaded", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = page
    .locator(".payment-method-entry")
    .first()
    .getByLabel("English name", { exact: true });
  await name.fill("Local cash");
  f.conflict();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").first()).toContainText(
    "Settings changed",
  );
  await expect(name).toHaveValue("Local cash");
  f.remote();
  await expect(
    page.getByRole("button", { name: "Load latest version", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(name).toHaveValue("Local cash");
  await page
    .getByRole("button", { name: "Load latest version", exact: true })
    .click();
  await expect(name).toHaveValue("Remote cash");
});

test("create permission can add children without altering saved definitions or deleting them", async ({
  page,
}) => {
  const f = await fixture(page, "en", 2);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const first = page.locator(".payment-method-entry").first();
  await expect(
    first.getByLabel("English name", { exact: true }),
  ).toBeDisabled();
  await expect(
    first.getByRole("button", { name: "Delete method", exact: true }),
  ).toBeDisabled();
  await first
    .getByRole("button", { name: "Add submethod", exact: true })
    .click();
  const child = first.locator(".payment-submethod-entry");
  await child.getByLabel("Arabic name", { exact: true }).fill("نقد أجنبي");
  await child.getByLabel("English name", { exact: true }).fill("Foreign cash");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.value().methods[0].children[0].nameEn).toBe("Foreign cash");
});

test("closed application retains readable methods and blocks mutations", async ({
  page,
}) => {
  const f = await fixture(page, "en", 5, true);
  await expect(
    page.locator(".payment-method-entry input").first(),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Add method", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
});

test("delete permission can remove saved definitions while unpaid remains fixed", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .locator(".payment-method-entry")
    .nth(1)
    .getByRole("button", { name: "Delete method", exact: true })
    .click();
  await page
    .locator(".payment-method-entry")
    .first()
    .getByRole("button", { name: "Delete method", exact: true })
    .click();
  await expect(
    page.getByText("Unpaid is a fixed choice and is always available.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.value().methods).toEqual([]);
});
