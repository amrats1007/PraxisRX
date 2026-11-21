import { expect, test } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

test("page actions retain their workspace actors and request contexts", async ({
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
            attachments: 5,
          },
          applicationBaseLevels: {},
          applicationScopesConfigured: true,
          applicationScopes: {
            "doctor/patients": { patients: 2, guardians: 1, visits: 1 },
            "doctor/clinical": { patients: 1, visits: 1, clinical: 1 },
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
    else if (path.endsWith("/dashboard"))
      data = { counts: {}, room: null, queue: [] };
    else if (path.endsWith("/reception/day"))
      data = { rows: [], counts: {}, day: "2026-10-31" };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/patients");
  await expect(
    page.getByRole("button", { name: "Add Patient", exact: true }),
  ).toBeVisible();
  await page.getByRole("cell", { name: patient.name, exact: true }).click();
  await expect(page.locator(".patient-edit-button")).toHaveCount(0);
  expect(
    requests
      .filter((request) => request.path.endsWith("/patients"))
      .every((request) => request.scope === "doctor/patients"),
  ).toBe(true);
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
      .getByRole("button", { name: "Patient Files", exact: true }),
  ).toHaveCount(0);
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/clinical$/);
  await expect
    .poll(() => requests.some((request) => request.scope === "doctor/clinical"))
    .toBe(true);
});
