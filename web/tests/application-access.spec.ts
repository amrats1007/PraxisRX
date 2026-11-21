import { expect, test, type Page } from "@playwright/test";
import { applicationMutationPermissions } from "../src/permissions";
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
  {
    permissions = [
      "settings.read",
      "settings.manage",
      "settings.create",
      "settings.delete",
      "applications.vitals.open",
    ],
    closed = false,
    lang = "en",
    spoofOpen = false,
    delayInitial = false,
  }: {
    permissions?: string[];
    closed?: boolean;
    lang?: "ar" | "en";
    spoofOpen?: boolean;
    delayInitial?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (language) => localStorage.setItem("praxisrx-language", language),
    lang,
  );
  const states = Object.keys(applicationMutationPermissions)
    .filter(
      (id) =>
        applicationMutationPermissions[id].length &&
        ![
          "reception",
          "patient-file",
          "patient-merge",
          "backup-export",
        ].includes(id),
    )
    .map((id) => ({
      id,
      nameAr: id === "vitals" ? "القياسات" : id,
      nameEn: id === "vitals" ? "Measurements" : id,
      closed: id === "vitals" && closed,
      version: id === "vitals" && closed ? 1 : 0,
      canClose: permissions.includes("settings.manage"),
      canOpen:
        spoofOpen ||
        (permissions.includes("settings.delete") &&
          permissions.includes("applications." + id + ".open")),
    }));
  const writes: any[] = [];
  const transitions: any[] = [];
  const settings: Record<string, any> = {
    clinic: {
      nameAr: "عيادة اختبار الإغلاق",
      nameEn: "Application lock fixture",
    },
    schedule: {
      days: [0],
      weeklyHours: [{ day: 0, opens: "09:00", closes: "15:00" }],
      visitTypes: [],
    },
    vitals: structuredClone(initialVitals),
    _versions: { clinic: 1, schedule: 1, vitals: 1 },
  };
  let reads = 0;
  let releaseInitial = () => {};
  const initialWait = new Promise<void>((resolve) => {
    releaseInitial = resolve;
  });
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
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/staff/application-access")) {
      reads++;
      if (delayInitial && reads === 1) await initialWait;
      data = states;
    } else if (/\/staff\/application-access\/[^/]+\/(open|close)$/.test(path)) {
      const id = path.split("/").at(-2)!,
        row = states.find((state) => state.id === id)!;
      const body = request.postDataJSON();
      transitions.push({ path, body });
      if (body.version !== row.version)
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Refresh application state" },
          },
        });
      row.closed = path.endsWith("/close");
      row.version++;
      data = row;
    } else if (path.endsWith("/staff/settings")) data = settings;
    else if (request.method() === "PUT" && path.includes("/staff/settings/")) {
      const body = request.postDataJSON();
      writes.push(body);
      const key = path.split("/").at(-1)!;
      settings[key] = body.value;
      settings._versions[key]++;
      data = { value: body.value, version: settings._versions[key] };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/vitals?section=complaint");
  await expect(page.locator(".vitals-settings")).toBeVisible();
  return {
    states,
    writes,
    transitions,
    releaseInitial,
    reads: () => reads,
    async setClosed(closed: boolean) {
      const state = states.find((row) => row.id === "vitals")!;
      state.closed = closed;
      state.version++;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    },
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} persistent close freezes mutation while keeping tabs, selection, and unsaved fields`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const fixture = await accessFixture(page, { lang });
    const editor = page.locator(".vitals-settings");
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await editor.locator('[name="nameEn"]').fill("Retained unsaved weight");
    await fixture.setClosed(true);
    await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
    await expect(editor.locator('[name="nameEn"]')).toHaveValue(
      "Retained unsaved weight",
    );
    await editor
      .locator("aside .vitals-settings-option")
      .filter({ hasText: "Height" })
      .click();
    await expect(editor.locator('[name="key"]')).toHaveValue("height");
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "الشكوى" : "Complaint",
        exact: true,
      })
      .click();
    await expect(editor.locator('[name="nameEn"]')).toHaveValue(
      "Chief Complaint",
    );
    await page.reload();
    await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
    await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
    await fixture.setClosed(false);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await expect(
      editor.getByRole("button", {
        name: ar ? "إضافة قياس" : "Add Measurement",
        exact: true,
      }),
    ).toBeEnabled();
    expect(fixture.writes).toHaveLength(0);
  });
}

test("closed applications remain viewable without application controls", async ({
  page,
}) => {
  await accessFixture(page, {
    closed: true,
    spoofOpen: true,
    permissions: [
      "settings.read",
      "settings.manage",
      "applications.vitals.open",
    ],
  });
  await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Measurements & Vital Signs", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /^(Open|Close)$/ }),
  ).toHaveCount(0);
  await expect(page.locator('.vitals-settings [name="nameEn"]')).toBeDisabled();
  await page
    .locator(".vitals-settings-option")
    .filter({ hasText: "Height" })
    .click();
  await expect(page.locator('.vitals-settings [name="key"]')).toHaveValue(
    "height",
  );
});

test("a read-only grant loads definitions without enabling editing, creation, deletion, or close", async ({
  page,
}) => {
  await accessFixture(page, { permissions: ["settings.read"] });
  const editor = page.locator(".vitals-settings");
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Measurements & Vital Signs", exact: true })
    .click();
  await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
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

test("initial loading blocks edits without flashing an error, and application states are independent", async ({
  page,
}) => {
  const fixture = await accessFixture(page, {
    closed: true,
    delayInitial: true,
  });
  await expect(page.locator('.vitals-settings [name="nameEn"]')).toBeDisabled();
  await expect(
    page.getByText("Unable to refresh application state", { exact: true }),
  ).toHaveCount(0);
  fixture.releaseInitial();
  await page.goto("/staff/admin/hours?section=booking-hours");
  await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
  await page
    .locator("main form")
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(
    page.locator('main form input[type="time"]').first(),
  ).toBeEnabled();
});

test("focus refresh closes a remote application without discarding a local draft", async ({
  page,
}) => {
  const fixture = await accessFixture(page);
  const editor = page.locator(".vitals-settings");
  await editor.getByRole("button", { name: "Edit", exact: true }).click();
  await editor.locator('[name="nameEn"]').fill("Draft survives remote close");
  const state = fixture.states.find((row) => row.id === "vitals")!;
  state.closed = true;
  state.version = 1;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".application-access-toolbar")).toHaveCount(0);
  await expect(editor.locator('[name="nameEn"]')).toBeDisabled();
  await expect(editor.locator('[name="nameEn"]')).toHaveValue(
    "Draft survives remote close",
  );
  expect(fixture.writes).toHaveLength(0);
});
