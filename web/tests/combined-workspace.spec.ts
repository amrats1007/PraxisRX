import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import type { Actor } from "../src/api";
import { accountStatus } from "../src/account-status";
import { projectApplicationActor } from "../src/permissions";
import {
  applicationScopeLevel,
  applicationScopeResources,
  seedApplicationScopes,
} from "../src/system-role-permission-groups";
import {
  activeWorkspaceRole,
  administratorWorkspaces,
  defaultWorkspaceRole,
  clinicianPageRole,
  resolveWorkspaceLocation,
  staffWorkspaceRole,
  workspaceApplicationScope,
  workspaceNavigation,
  workspacePath,
  workspaceTitle,
} from "../src/workspace-model";

// Accounts keep their doctor or reception role; the combined workflow opens
// the clinic workspace, whose applications come from the role's clinic grants.
const doctor: Actor = {
  id: "d",
  name: "Doctor",
  portal: "staff",
  workspaceRole: "doctor",
  workflowMode: "combined",
  permissions: ["*"],
  mustChangePassword: false,
};
const admin: Actor = { ...doctor, id: "m", workspaceRole: "admin" };
const clinicScopes = (
  levels: Record<string, number>,
): Record<string, Record<string, number>> => ({
  "doctor/clinical": { clinical: 3 },
  "reception/reception": { visits: 3, payments: 3 },
  ...Object.fromEntries(
    Object.entries(levels).map(([scope, level]) => [
      `clinic/${scope}`,
      { patients: level },
    ]),
  ),
});
const scopedDoctor = (levels: Record<string, number>): Actor => ({
  ...doctor,
  permissions: [],
  applicationLevels: { patients: 3, clinical: 3, visits: 3, payments: 3 },
  applicationScopesConfigured: true,
  applicationScopes: clinicScopes(levels),
});

test("the combined workflow opens the clinic workspace for doctor and reception roles", () => {
  expect(staffWorkspaceRole(doctor)).toBe("doctor");
  expect(defaultWorkspaceRole(doctor)).toBe("clinician");
  expect(defaultWorkspaceRole({ ...doctor, workspaceRole: "assistant" })).toBe(
    "clinician",
  );
  expect(defaultWorkspaceRole({ ...doctor, workflowMode: "separate" })).toBe(
    "doctor",
  );
  expect(defaultWorkspaceRole(admin)).toBe("admin");
  const ids = workspaceNavigation(doctor, "work").map((item) => item.id);
  expect(ids).toEqual([
    "dashboard",
    "clinical",
    "booking-requests",
    "guardian-portal",
    "patients",
    "patient-file",
    "patient-merge",
    "messages",
  ]);
});

test("clinic workspace applications follow the role's clinic grants only", () => {
  const ids = (actor: Actor) =>
    workspaceNavigation(actor, "work", "clinician").map((item) => item.id);
  expect(ids(scopedDoctor({ patients: 1 }))).toEqual(["dashboard", "patients"]);
  // Doctor and reception workspace grants do not open clinic applications.
  expect(ids(scopedDoctor({}))).toEqual(["dashboard"]);
});

test("combined pages run as the workspace they come from", () => {
  expect(clinicianPageRole({ surface: "work", page: "clinical" })).toBe(
    "doctor",
  );
  expect(
    clinicianPageRole({ surface: "work", page: "clinical", section: "desk" }),
  ).toBe("assistant");
  expect(clinicianPageRole({ surface: "work", page: "patient-merge" })).toBe(
    "assistant",
  );
});

test("clinic workspace pages use clinic applications", () => {
  const scoped = { ...doctor, applicationScopesConfigured: true } as Actor;
  const at = (page: string, section?: string) =>
    workspaceApplicationScope(scoped, { surface: "work", page, section });
  expect(at("clinical")).toBe("clinic/clinical");
  expect(at("clinical", "desk")).toBe("clinic/clinical");
  expect(at("booking-requests")).toBe("clinic/booking-requests");
  expect(at("patients")).toBe("clinic/patients");
  expect(at("dashboard")).toBe("clinic/dashboard");
});

test("the clinic dashboard scope summarises the clinic workspace only", () => {
  const projected = projectApplicationActor(
    scopedDoctor({ "patient-file": 3 }),
    "clinic/dashboard",
  );
  expect(projected?.applicationLevels?.patients).toBe(1);
  expect(projected?.applicationLevels?.clinical).toBe(0);
  expect(projected?.applicationLevels?.payments).toBe(0);
});

test("the clinic workspace is a separate role section that is never seeded", () => {
  expect(applicationScopeResources["clinic/clinical"]).toContain("payments");
  const seeded = seedApplicationScopes({ patients: 3, clinical: 3 });
  expect(applicationScopeLevel(seeded["doctor/clinical"])).toBe(3);
  expect(applicationScopeLevel(seeded["clinic/clinical"])).toBe(0);
});

test("the clinical desk tab survives location resolution", () => {
  const location = resolveWorkspaceLocation(doctor, {
    surface: "work",
    page: "clinical",
    section: "desk",
  });
  expect(location.section).toBe("desk");
  expect(
    resolveWorkspaceLocation(doctor, {
      surface: "work",
      page: "clinical",
      section: "other",
    }).section,
  ).toBeUndefined();
});

test("administrators see only the workspaces of the active mode", () => {
  expect(administratorWorkspaces(admin)).toEqual(["clinician"]);
  expect(
    administratorWorkspaces({ ...admin, workflowMode: "separate" }),
  ).toEqual(["doctor", "assistant"]);
  const location = {
    surface: "work" as const,
    page: "dashboard",
    workspace: "clinician" as const,
  };
  expect(activeWorkspaceRole(admin, location)).toBe("clinician");
  expect(workspacePath(location)).toBe("/staff/dashboard?workspace=clinic");
});

test("combined workspace title", () => {
  expect(workspaceTitle(doctor, "work", "ar")).toBe("مساحة العيادة");
  expect(workspaceTitle(doctor, "work", "en")).toBe("Clinic Workspace");
  expect(
    workspaceTitle({ ...doctor, workflowMode: "separate" }, "work", "en"),
  ).toBe("Doctor Workspace");
});

test.describe("combined clinic workspace in the browser", () => {
  test.use({ serviceWorkers: "block" });

  async function bookedPatient(
    page: Page,
    workflowMode: "separate" | "combined",
  ) {
    await serveRegistrationBuild(page);
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: "assistant",
      workflowMode,
      path:
        workflowMode === "combined"
          ? "/staff/clinical?section=desk"
          : "/staff/reception",
    });
    f.setDay({
      ...f.day(),
      day: "2026-10-13",
      serverNow: "2026-10-13T09:00:00Z",
      nextDayAt: "2026-10-13T21:00:00Z",
    });
    const appointment = {
      id: "book-a",
      patientId: "child-a",
      canonicalPatientId: "child-a",
      patientNumber: "41",
      patientName: "Booked child",
      dob: "2023-01-01",
      version: 3,
      status: "scheduled",
      startAt: "2026-10-13T10:00:00Z",
      bookingDay: "2026-10-13",
      visitType: "exam",
      priority: "normal",
      source: "phone",
    };
    const writes: any[] = [];
    await page.route("**/api/v1/staff/appointments?**", (route) =>
      route.fulfill({
        json: { data: writes.length ? [] : [appointment] },
        headers: { "X-Has-More": "false" },
      }),
    );
    await page.route("**/api/v1/staff/visits", async (route) => {
      const body = route.request().postDataJSON();
      writes.push(body);
      await route.fulfill({
        json: {
          data: {
            ...appointment,
            id: "visit-a",
            appointmentId: "book-a",
            version: 2,
            status: body.enterRoom ? "in_room" : "waiting",
          },
        },
      });
    });
    await page.reload();
    await expect(
      page
        .locator(".reception-booking-panel")
        .getByRole("button", { name: "Record Attendance", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    return writes;
  }

  test("a booked patient is admitted straight into the room and the examination opens", async ({
    page,
  }) => {
    const writes = await bookedPatient(page, "combined");
    await expect(
      page.getByRole("tab", { name: "Booking & Registration" }),
    ).toHaveAttribute("aria-selected", "true");
    await page
      .locator(".reception-booking-panel")
      .getByRole("button", { name: "Register and Enter Room", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Confirm Attendance and Room Entry" })
      .getByRole("button", { name: "Register and Enter Room", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toEqual({
      patientId: "child-a",
      appointmentId: "book-a",
      appointmentVersion: 3,
      enterRoom: true,
    });
    await expect(
      page.getByRole("tab", { name: "Examination" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page).not.toHaveURL(/section=desk/);
  });

  test("separate workspaces keep attendance without direct room entry", async ({
    page,
  }) => {
    await bookedPatient(page, "separate");
    await expect(
      page
        .locator(".reception-booking-panel")
        .getByRole("button", { name: "Record Attendance", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Register and Enter Room" }),
    ).toHaveCount(0);
    await expect(page.getByRole("tablist")).toHaveCount(0);
  });
});

test("account status names accounts outside the current workflow mode", () => {
  expect(accountStatus({ active: true }, true)).toMatchObject({
    tone: "success",
    label: "نشط",
  });
  expect(
    accountStatus({ active: true, workflowAvailable: false }, true),
  ).toMatchObject({ tone: "warning", label: "غير متاح" });
  expect(
    accountStatus({ active: true, workflowAvailable: false }, false)
      .description,
  ).toMatch(/current workflow mode/);
  // A suspended account stays suspended whatever the workflow mode.
  expect(
    accountStatus({ active: false, workflowAvailable: false }, true),
  ).toMatchObject({ tone: "danger", label: "موقوف" });
});
