import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

const initialVitals = {
  fields: [
    {
      key: "chiefComplaint",
      nameAr: "الشكوى الرئيسية",
      nameEn: "Chief Complaint",
      required: true,
    },
    {
      key: "weight",
      nameAr: "الوزن",
      nameEn: "Weight",
      unit: "kg",
      required: true,
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      required: false,
    },
  ],
};

async function accessFixture(
  page: Page,
  permissions: string[],
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    "en",
  );
  const settings: Record<string, any> = {
    clinic: {
      nameAr: "عيادة الاختبار",
      nameEn: "Application permissions fixture",
    },
    schedule: {
      days: [0],
      weeklyHours: [{ day: 0, opens: "09:00", closes: "15:00" }],
      visitTypes: [],
    },
    vitals: structuredClone(initialVitals),
    _versions: { clinic: 1, schedule: 1, vitals: 1 },
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: settings.clinic, policies: [], visitTypes: [] };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "application-access-fixture",
          name: "Synthetic application access",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (request.method() === "PUT" && path.includes("/staff/settings/")) {
      const body = request.postDataJSON();
      const key = path.split("/").at(-1)!;
      settings[key] = body.value;
      settings._versions[key]++;
      data = { value: body.value, version: settings._versions[key] };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/vitals?section=complaint");
  await expect(page.locator(".vitals-settings")).toBeVisible({ timeout: 20_000 });

}

test("a read-only grant loads definitions without enabling editing, creation or deletion", async ({
  page,
}) => {
  await accessFixture(page, ["settings.read"]);
  const editor = page.locator(".vitals-settings");
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Measurements & Vital Signs", exact: true })
    .click();
  await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
  await editor.locator(".vitals-settings-option").first().click();
  await expect(editor.locator('[name="nameEn"]')).toHaveValue("Weight");
  await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Add Measurement", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Delete", exact: true }),
  ).toHaveCount(0);
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Complaint", exact: true })
    .click();
  await expect(editor.locator('[name="nameEn"]')).toHaveValue(
    "Chief Complaint",
  );
});

test("saved settings edit without any manual close or reopen requests", async ({ page }) => {
  const retiredRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/v1\/staff\/(?:data-access|application-access)(?:\/|$)/.test(path))
      retiredRequests.push(path);
  });
  await accessFixture(page, ["settings.read", "settings.manage"]);
  const editor = page.locator(".vitals-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor.locator('[name="nameEn"]')).toBeEditable();
  await expect(editor.getByRole("button", { name: /^(Close|Open|Reopen)$/ })).toHaveCount(0);
  expect(retiredRequests).toEqual([]);
});
