import { expect, test } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

test("page actions and global chat use independent actors and request contexts", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const requests: { path: string; scope: string | undefined }[] = [];
  const patient = {
    id: "scope-patient",
    name: "Scoped patient",
    dob: "2023-01-01",
    version: 1,
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push({
      path,
      scope: route.request().headers()["x-praxisrx-application"],
    });
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "scoped-doctor",
          name: "Scoped doctor",
          portal: "staff",
          workspaceRole: "doctor",
          permissions: ["*"],
          mustChangePassword: false,
          applicationLevels: {
            patients: 5,
            guardians: 5,
            clinical: 5,
            visits: 5,
            chat: 5,
            attachments: 5,
          },
          applicationBaseLevels: {},
          applicationScopesConfigured: true,
          applicationScopes: {
            "doctor/patients": { patients: 2, guardians: 1, visits: 1 },
            "doctor/clinical": { patients: 1, visits: 1, clinical: 1 },
            "doctor/chat": { patients: 1, chat: 1, attachments: 1 },
          },
        },
        csrf: "scope-fixture",
      };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Clinic" }, policies: [] };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/patients")) data = [patient];
    else if (path.endsWith("/patients/scope-patient")) data = patient;
    else if (path.endsWith("/visits")) data = { count: 0 };
    else if (path.endsWith("/chat"))
      data = [
        {
          id: "scope-thread",
          patientId: patient.id,
          title: "Scoped conversation",
        },
      ];
    else if (path.endsWith("/dashboard"))
      data = { counts: {}, room: null, queue: [] };
    else if (path.endsWith("/reception/day"))
      data = { rows: [], counts: {}, day: "2026-10-31" };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/patients");
  await expect(
    page.getByRole("button", { name: "Add patient", exact: true }),
  ).toBeVisible();
  await page.getByRole("cell", { name: patient.name, exact: true }).click();
  await expect(page.locator(".patient-edit-button")).toHaveCount(0);
  expect(
    requests
      .filter((request) => request.path.endsWith("/patients"))
      .every((request) => request.scope === "doctor/patients"),
  ).toBe(true);
  await page.locator(".system-chat").click();
  const chat = page.getByRole("dialog");
  await expect(
    chat.getByRole("button", { name: "Add thread", exact: true }),
  ).toBeEnabled();
  await chat.getByRole("button", { name: "Scoped conversation" }).click();
  await expect
    .poll(() =>
      requests.some(
        (request) =>
          request.path.endsWith("/attachments") &&
          request.scope === "doctor/chat",
      ),
    )
    .toBe(true);
  expect(
    requests
      .filter((request) => request.path.endsWith("/chat"))
      .every((request) => request.scope === "doctor/chat"),
  ).toBe(true);
  await page.keyboard.press("Escape");
  const before = requests.length;
  await page
    .getByRole("textbox", { name: "Search", exact: true })
    .fill("Scoped");
  await expect
    .poll(() =>
      requests
        .slice(before)
        .some(
          (request) =>
            request.path.endsWith("/patients") &&
            request.scope === "doctor/patients",
        ),
    )
    .toBe(true);
  await page.goto("/staff/dashboard");
  await expect(
    page
      .locator(".doctor-app-cards")
      .getByRole("button", { name: "Patient files", exact: true }),
  ).toHaveCount(0);
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", { name: "Clinical workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/clinical$/);
  await expect
    .poll(() => requests.some((request) => request.scope === "doctor/clinical"))
    .toBe(true);
});

for (const doctorVisible of [false, true]) {
  test(`administrator with ${doctorVisible ? "a Doctor app and " : ""}retired Reception Chat grants can message without gaining a reception workspace`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await page.addInitScript(() =>
      localStorage.setItem("praxisrx-language", "en"),
    );
    const chatScopes: (string | undefined)[] = [];
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let data: any = [];
      if (path.endsWith("/setup"))
        data = { required: false, development: true };
      else if (path.endsWith("/auth/me"))
        data = {
          actor: {
            id: "chat-admin",
            name: "Chat administrator",
            portal: "staff",
            workspaceRole: "admin",
            permissions: [
              "chat.use",
              ...(doctorVisible ? ["clinical.read"] : []),
            ],
            mustChangePassword: false,
            applicationLevels: {
              chat: 1,
              ...(doctorVisible ? { clinical: 1 } : {}),
            },
            applicationBaseLevels: {},
            applicationScopesConfigured: true,
            applicationScopes: {
              "reception/chat": { chat: 1 },
              ...(doctorVisible ? { "doctor/clinical": { clinical: 1 } } : {}),
            },
          },
          csrf: "scope-fixture",
        };
      else if (path.endsWith("/public/clinic"))
        data = { clinic: { nameEn: "Clinic" }, policies: [] };
      else if (path.endsWith("/application-access"))
        data = openApplicationStates(["*"]);
      else if (path.endsWith("/chat"))
        chatScopes.push(route.request().headers()["x-praxisrx-application"]);
      await route.fulfill({ json: { data } });
    });
    await page.goto("/staff/admin");
    await expect(page.locator(".system-chat")).toBeVisible();
    await page.locator(".system-chat").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect.poll(() => chatScopes).toEqual(["doctor/chat"]);
    await page.keyboard.press("Escape");
    if (doctorVisible) {
      await page
        .getByRole("button", { name: "Switch workspace", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Open doctor workspace", exact: true })
        .click();
      await expect(page).toHaveURL(/\/staff\/dashboard\?workspace=doctor$/);
      await expect(page.locator(".system-chat")).toBeVisible();
      await page.locator(".system-chat").click();
      await expect.poll(() => chatScopes.length).toBe(2);
      expect(chatScopes).toEqual(["doctor/chat", "doctor/chat"]);
      await page.keyboard.press("Escape");
    }
    const switcher = page.getByRole("button", {
      name: "Switch workspace",
      exact: true,
    });
    if (await switcher.isVisible()) await switcher.click();
    await expect(
      page.getByRole("button", {
        name: "Open reception workspace",
        exact: true,
      }),
    ).toHaveCount(0);
  });
}

test("global Chat staff-member lookup uses the minimal messaging directory in the chat context", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const usersScopes: (string | undefined)[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: any = [];
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "directory-admin",
          name: "Directory administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions: [],
          mustChangePassword: false,
          applicationLevels: {},
          applicationBaseLevels: {},
          applicationScopesConfigured: true,
          applicationScopes: { "doctor/chat": { chat: 2 } },
        },
        csrf: "scope-fixture",
      };
    else if (path.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Clinic" }, policies: [] };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/chat/staff")) {
      const scope = route.request().headers()["x-praxisrx-application"];
      usersScopes.push(scope);
      data = [{ id: "staff-colleague", name: "Available colleague" }];
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin");
  await page.locator(".system-chat").click();
  await expect.poll(() => usersScopes).toEqual(["doctor/chat"]);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add thread", exact: true })
    .click();
  const colleague = page.getByRole("checkbox", {
    name: "Available colleague",
    exact: true,
  });
  await expect(colleague).toBeVisible();
  await colleague.check();
  await expect(colleague).toBeChecked();
});
