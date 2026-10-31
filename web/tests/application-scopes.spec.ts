import { expect, test, type Page } from "@playwright/test";
import * as permissions from "../src/permissions";
import * as transport from "../src/api";
import * as workspaces from "../src/workspace-model";
import {
  canUseAdministration,
  workspaceNavigation,
} from "../src/workspace-model";
import type { Actor } from "../src/api";
import {
  applicationScopeResources,
  seedApplicationScopes,
} from "../src/system-role-permission-groups";
import {
  administrationApplications,
  administrationApplicationAllowed,
} from "../src/administration-model";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const actor: Actor = {
  id: "scoped",
  name: "Scoped",
  portal: "staff",
  workspaceRole: "doctor",
  permissions: ["*"],
  mustChangePassword: false,
  applicationLevels: { patients: 5, clinical: 5, roles: 5 },
  ...{
    applicationScopesConfigured: true,
    applicationScopes: {
      "doctor/clinical": { patients: 1, clinical: 2, documents: 0 },
      "doctor/patients": { patients: 0 },
      "doctor/patient-file": { patients: 3, clinical: 1 },
      "reception/reception": { patients: 2, visits: 1 },
      "reception/patients": { patients: 2 },
      "reception/patient-file": { patients: 0 },
    },
  },
};

test("operational navigation checks each application's own workspace scope", () => {
  expect(
    workspaceNavigation(actor, "work", "doctor").map((item) => item.id),
  ).toEqual(["dashboard", "clinical", "patient-file"]);
  const reception = workspaceNavigation(actor, "work", "assistant").map(
    (item) => item.id,
  );
  expect(reception).toContain("patients");
  expect(reception).not.toContain("patient-file");
  expect(reception).not.toContain("patient-merge");
});

test("scoped actor grants preserve create/edit separation and remove wildcard authority", () => {
  expect(permissions).toHaveProperty("projectApplicationActor");
  const project = (permissions as any).projectApplicationActor;
  const clinical = project(actor, "doctor/clinical");
  expect(clinical.applicationLevels).toMatchObject({
    patients: 1,
    clinical: 2,
    documents: 0,
    roles: 5,
  });
  expect(clinical.permissions).toContain("clinical.create");
  expect(clinical.permissions).not.toContain("clinical.write");
  expect(clinical.permissions).not.toContain("patients.create");
  expect(clinical.permissions).not.toContain("patients.register");
  expect(clinical.permissions).not.toContain("*");
  const file = project(actor, "doctor/patient-file");
  expect(file.permissions).toContain("patients.register");
  expect(file.permissions).not.toContain("clinical.create");
  expect(
    project(
      { ...actor, applicationScopesConfigured: false },
      "doctor/clinical",
    ),
  ).toEqual({ ...actor, applicationScopesConfigured: false });
});

test("all protected transport paths carry the selected scope and chat uses its workspace scope", async () => {
  expect(transport).toHaveProperty("setApplicationScope");
  const api = transport as any;
  const originalFetch = globalThis.fetch;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    "navigator",
  );
  const seen: { path: string; scope: string | null }[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { dispatchEvent: () => true },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true },
  });
  globalThis.fetch = async (input, options) => {
    seen.push({
      path: String(input),
      scope: new Headers(options?.headers).get("X-PraxisRX-Application"),
    });
    return new Response(
      String(input).includes("/blob") || String(input).includes("/preview")
        ? "output"
        : JSON.stringify({ data: {} }),
      { status: 200 },
    );
  };
  try {
    api.setApplicationScope("doctor/clinical");
    await api.api("/staff/patients");
    await api.fileBlob("/staff/blob");
    URL.revokeObjectURL(await api.preview("/staff/preview", {}));
    await api.api("/staff/chat", "GET", undefined, undefined, undefined, {
      applicationScope: "doctor/chat",
    });
    api.setApplicationScope("reception/patient-file");
    await api.api("/staff/patients");
    await api.api(
      "/staff/chat/thread/messages",
      "POST",
      {},
      undefined,
      undefined,
      { applicationScope: "reception/chat" },
    );
    api.setApplicationScope(null);
    await api.api("/guardian/children");
    expect(seen.map((item) => item.scope)).toEqual([
      "doctor/clinical",
      "doctor/clinical",
      "doctor/clinical",
      "doctor/chat",
      "reception/patient-file",
      "reception/chat",
      null,
    ]);
    expect(
      api.applicationScopeHeaders("/staff/attachments", "doctor/chat"),
    ).toEqual({ "X-PraxisRX-Application": "doctor/chat" });
  } finally {
    api.setApplicationScope(null);
    globalThis.fetch = originalFetch;
    if (originalWindow)
      Object.defineProperty(globalThis, "window", originalWindow);
    else delete (globalThis as any).window;
    if (originalNavigator)
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete (globalThis as any).navigator;
  }
});

test("operational guardian-contact access cannot expose guardian account administration", () => {
  const contactOnly = {
    ...actor,
    applicationLevels: { guardians: 5 },
    applicationBaseLevels: { guardians: 0 },
    permissions: ["guardians.manage"],
  };
  expect(canUseAdministration(contactOnly)).toBe(false);
  expect(
    workspaceNavigation(contactOnly, "admin").map((item) => item.id),
  ).not.toContain("guardians");
  expect(
    (permissions as any).projectApplicationActor(
      contactOnly,
      "administration/team",
    ).applicationLevels.guardians,
  ).toBe(0);
});

test("transport context maps reception and the legacy collections page to valid server scopes", () => {
  expect(workspaces).toHaveProperty("workspaceApplicationScope");
  const scope = (workspaces as any).workspaceApplicationScope;
  expect(scope(actor, { surface: "work", page: "patients" }, "assistant")).toBe(
    "reception/patients",
  );
  // Collections uses its existing financial-report grant independently.
  expect(
    scope(actor, { surface: "admin", page: "collections" }, "doctor"),
  ).toBe("administration/report-finance");
  expect(
    scope(
      { ...actor, applicationScopesConfigured: false },
      { surface: "work", page: "clinical" },
      "doctor",
    ),
  ).toBe(null);
});

test("scope seeds retain explicit zeros and Reception result capture dependencies", () => {
  const scopes = seedApplicationScopes({
    patients: 0,
    clinical: 3,
    results: 2,
  });
  expect(scopes["reception/reception"]).toMatchObject({
    patients: 0,
    clinical: 3,
    results: 2,
  });
  expect(scopes["doctor/patients"].patients).toBe(0);
  expect(applicationScopeResources["reception/reception"]).toContain(
    "clinical",
  );
  const configured = seedApplicationScopes(
    { patients: 5, clinical: 5 },
    { "reception/reception": { patients: 0, clinical: 0 } },
    true,
  );
  expect(configured["reception/reception"].clinical).toBe(0);
  expect(configured["doctor/clinical"].patients).toBe(0);
});

test("messaging does not grant access to unrelated operational workspaces", () => {
  const chatOnly: Actor = {
    ...actor,
    workspaceRole: "admin",
    applicationLevels: { chat: 1 },
    applicationScopes: { "reception/chat": { chat: 1 } },
  };
  expect(workspaces.administratorWorkspaces(chatOnly)).toEqual([]);
  expect(workspaces.hasPermission(chatOnly, "chat.create")).toBe(true);
  expect(
    workspaces.administratorWorkspaces({
      ...chatOnly,
      applicationScopesConfigured: false,
      permissions: [],
    }),
  ).toEqual([]);
});

test("global Chat follows the preferred workspace independently of retired chat grants", () => {
  expect(workspaces).toHaveProperty("globalChatWorkspace");
  const select = (workspaces as any).globalChatWorkspace;
  const receptionChat: Actor = {
    ...actor,
    workspaceRole: "admin",
    applicationScopes: {
      "doctor/clinical": { clinical: 1 },
      "reception/chat": { chat: 1 },
    },
  };
  expect(select(receptionChat)).toBe("doctor");
  expect(select(receptionChat, "doctor")).toBe("doctor");
  expect(select(receptionChat, "assistant")).toBe("reception");
  expect(
    select(
      {
        ...receptionChat,
        applicationScopes: {
          ...receptionChat.applicationScopes,
          "doctor/chat": { chat: 1 },
        },
      },
      "doctor",
    ),
  ).toBe("doctor");
  expect(
    select({ ...receptionChat, workspaceRole: "doctor" }, "assistant"),
  ).toBe("doctor");
  expect(
    select({ ...receptionChat, workspaceRole: "assistant" }, "doctor"),
  ).toBe("reception");
  expect(select({ ...receptionChat, applicationScopesConfigured: false })).toBe(
    "doctor",
  );
});

test("every visible administration application admits only its own grant", () => {
  const owners = administrationApplications.map((app) =>
    app.id === "collections" ? "report-finance" : app.id,
  );
  for (const application of administrationApplications) {
    const owner =
      application.id === "collections" ? "report-finance" : application.id;
    for (const sibling of owners.filter((id) => id !== owner)) {
      const candidate = permissions.projectApplicationActor(
        {
          ...actor,
          workspaceRole: "admin",
          applicationLevels: { [owner]: 0, [sibling]: 5 },
          permissions: ["*"],
        },
        `administration/${owner}`,
      );
      expect(
        administrationApplicationAllowed(candidate, application),
        `${application.id} denied with only ${sibling}`,
      ).toBe(false);
    }
    expect(
      administrationApplicationAllowed(
        { ...actor, applicationLevels: { [owner]: 1 }, permissions: [] },
        application,
      ),
      `${application.id} admitted by its own read grant`,
    ).toBe(true);
  }
});

async function backupFixture(
  page: Page,
  { lang, cloudConfigured }: { lang: "ar" | "en"; cloudConfigured: boolean },
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    lang,
  );
  let levels: Record<string, number> = {};
  const setLevels = (next: Record<string, number>) => {
    levels = next;
  };
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path.endsWith("/auth/me")) {
      const current = permissions.projectApplicationActor(
        { ...actor, workspaceRole: "admin", applicationLevels: levels },
        "administration/backups-cloud",
      );
      data = { actor: current, csrf: "synthetic" };
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/backups/r2"))
      data = {
        enabled: cloudConfigured,
        credentialsConfigured: cloudConfigured,
        endpoint: cloudConfigured ? "https://synthetic.example.test" : "",
        bucket: cloudConfigured ? "synthetic" : "",
        version: cloudConfigured ? 2 : 0,
      };
    await route.fulfill({ json: { data } });
  });
  return { setLevels };
}

for (const scenario of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 320, theme: "light" },
] as const) {
  test(`backup controls use their own operation level: ${scenario.lang} ${scenario.width}px`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const ar = scenario.lang === "ar";
    await page.setViewportSize({ width: scenario.width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      scenario.theme,
    );
    const fixture = await backupFixture(page, {
      lang: scenario.lang,
      cloudConfigured: false,
    });
    const save = page.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    fixture.setLevels({ "backups-cloud": 2, "backups-local": 5 });
    await page.goto("/staff/admin/backups-cloud");
    await expect(page.getByLabel("Endpoint", { exact: true })).toBeVisible();
    await expect.soft(save).toBeDisabled();
    fixture.setLevels({ "backups-cloud": 3 });
    await page.reload();
    await expect(save).toBeEnabled();

    const recovery = page.getByRole("button", {
      name: ar ? "تنزيل حزمة الاسترداد" : "Download recovery package",
      exact: true,
    });
    for (const ownLevel of [1, 2, 3]) {
      fixture.setLevels({
        "recovery-package": ownLevel,
        "backups-local": ownLevel === 3 ? 0 : 5,
      });
      await page.goto("/staff/admin/recovery-package");
      await expect(recovery).toBeVisible();
      if (ownLevel >= 3) await expect(recovery).toBeEnabled();
      else await expect(recovery).toBeDisabled();
    }
    fixture.setLevels({ "backups-local": 2 });
    await page.goto("/staff/admin/backups-local");
    await expect(
      page.getByRole("button", {
        name: ar ? "إنشاء نسخة الآن" : "Create backup now",
        exact: true,
      }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

  test(`stored cloud configuration keeps create-only upload independent: ${scenario.lang} ${scenario.width}px`, async ({
    page,
  }) => {
    const ar = scenario.lang === "ar";
    await page.setViewportSize({ width: scenario.width, height: 950 });
    const fixture = await backupFixture(page, {
      lang: scenario.lang,
      cloudConfigured: true,
    });
    fixture.setLevels({ "backups-cloud": 2, "backups-local": 5 });
    await page.goto("/staff/admin/backups-cloud");
    await expect(
      page.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", {
        name: ar
          ? "رفع نسخة مشفرة فعلية الآن"
          : "Upload an actual encrypted backup now",
        exact: true,
      }),
    ).toBeEnabled();
    fixture.setLevels({ "backups-cloud": 3 });
    await page.reload();
    await expect(page.getByLabel("Endpoint", { exact: true })).toHaveValue(
      "https://synthetic.example.test",
      { timeout: 15000 },
    );
    await expect(
      page.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
  });
}
