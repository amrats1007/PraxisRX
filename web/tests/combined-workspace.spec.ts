import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import type { Actor } from "../src/api";
import { projectApplicationActor } from "../src/permissions";
import {
  activeWorkspaceRole,
  administratorWorkspaces,
  clinicianPageRole,
  resolveWorkspaceLocation,
  staffWorkspaceRole,
  workspaceApplicationScope,
  workspaceNavigation,
  workspacePath,
  workspaceTitle,
} from "../src/workspace-model";

const clinician: Actor = {
  id: "c",
  name: "Clinician",
  portal: "staff",
  workspaceRole: "clinician",
  workflowMode: "combined",
  permissions: ["*"],
  mustChangePassword: false,
};
const admin: Actor = { ...clinician, id: "m", workspaceRole: "admin" };

test("clinician navigation merges doctor and reception applications", () => {
  expect(staffWorkspaceRole(clinician)).toBe("clinician");
  const ids = workspaceNavigation(clinician, "work").map((item) => item.id);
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

test("combined pages use the existing application scope of their origin", () => {
  const scoped = { ...clinician, applicationScopesConfigured: true } as Actor;
  const at = (page: string, section?: string) =>
    workspaceApplicationScope(scoped, { surface: "work", page, section });
  expect(at("clinical")).toBe("doctor/clinical");
  expect(at("clinical", "desk")).toBe("reception/reception");
  expect(at("booking-requests")).toBe("reception/booking-requests");
  expect(at("patients")).toBe("reception/patients");
  expect(at("dashboard")).toBe("clinic/dashboard");
});

test("the clinic dashboard scope summarises both workspaces", () => {
  const projected = projectApplicationActor(
    {
      ...clinician,
      permissions: [],
      applicationLevels: { patients: 3 },
      applicationScopesConfigured: true,
      applicationScopes: {
        "doctor/clinical": { clinical: 3 },
        "reception/reception": { payments: 3 },
      },
    },
    "clinic/dashboard",
  );
  expect(projected?.applicationLevels?.clinical).toBe(1);
  expect(projected?.applicationLevels?.payments).toBe(1);
});

test("the clinical desk tab survives location resolution", () => {
  const location = resolveWorkspaceLocation(clinician, {
    surface: "work",
    page: "clinical",
    section: "desk",
  });
  expect(location.section).toBe("desk");
  expect(
    resolveWorkspaceLocation(clinician, {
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
  expect(workspaceTitle(clinician, "work", "ar")).toBe("مساحة العيادة");
  expect(workspaceTitle(clinician, "work", "en")).toBe("Clinic Workspace");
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
      role: workflowMode === "combined" ? "clinician" : "assistant",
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
