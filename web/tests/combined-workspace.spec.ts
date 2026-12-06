import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import type { Actor } from "../src/shared/api";
import { accountStatus } from "../src/accounts/account-status";
import { projectApplicationActor } from "../src/access/permissions";
import {
  applicationScopeLevel,
  applicationScopeResources,
  seedApplicationScopes,
  uniformApplicationScope,
} from "../src/access/system-role-permission-groups";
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
} from "../src/workspaces/workspace-model";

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

test("separate mode opens the granted workspace for a role based on the other workspace", () => {
  const crossWorkspace: Actor = {
    ...scopedDoctor({ clinical: 3 }),
    workflowMode: "separate",
    applicationScopes: {
      "reception/patients": { patients: 3 },
      "clinic/clinical": { clinical: 3 },
    },
  };
  expect(staffWorkspaceRole(crossWorkspace)).toBe("doctor");
  expect(defaultWorkspaceRole(crossWorkspace)).toBe("assistant");
  const patients = resolveWorkspaceLocation(crossWorkspace, {
    surface: "work",
    page: "patients",
  });
  expect(patients.page).toBe("patients");
  expect(workspaceApplicationScope(crossWorkspace, patients)).toBe(
    "reception/patients",
  );
  expect(
    defaultWorkspaceRole({
      ...crossWorkspace,
      applicationScopes: {
        ...crossWorkspace.applicationScopes,
        "doctor/clinical": { clinical: 1 },
      },
    }),
  ).toBe("doctor");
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

  test("clinic home lays out four application cards per desktop row", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1828, height: 900 });
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions: ["*"],
      role: "doctor",
      workflowMode: "combined",
      lang: "ar",
      path: "/staff",
    });
    const cards = page.locator(".doctor-home .home-app-card");
    await expect(cards).toHaveCount(7);
    const rowPositions = () =>
      cards.evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().top),
      );
    const [first, second, third, fourth, fifth, sixth, seventh] =
      await rowPositions();
    expect([second, third, fourth]).toEqual([first, first, first]);
    expect(fifth).toBeGreaterThan(first);
    expect([sixth, seventh]).toEqual([fifth, fifth]);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => new Set(await rowPositions()).size).toBe(7);
  });

  test("the combined booking desk matches the standalone desk frame", async ({
    page,
  }) => {
    const frame = async (tab: Page, workflowMode: "separate" | "combined") => {
      await tab.setViewportSize({ width: 1903, height: 751 });
      await serveRegistrationBuild(tab);
      await receptionFixture(tab, {
        permissions: ["*"],
        workflowMode,
        lang: "ar",
        path:
          workflowMode === "combined"
            ? "/staff/clinical?section=desk"
            : "/staff/reception",
      });
      const desk = tab.locator(".reception-desk");
      await expect(desk.locator(".reception-queue-panel")).toBeVisible();
      await expect(desk.locator(".reception-booking-panel")).toBeVisible();
      return desk.evaluate((element) => {
        const { backgroundColor, borderWidth, padding } = getComputedStyle(
          element.parentElement!,
        );
        return { backgroundColor, borderWidth, padding };
      });
    };
    const standalone = await page.context().newPage();
    const standaloneFrame = await frame(standalone, "separate");
    await standalone.close();
    expect(await frame(page, "combined")).toEqual(standaloneFrame);
    await expect(
      page.getByRole("tab", { name: "الحجز والتسجيل", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  });

  test("combined home opens the full waiting and booking lists in the desk tab", async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions: ["*"],
      workflowMode: "combined",
      path: "/staff/dashboard",
    });
    const desk = page.getByRole("tab", { name: "Booking & Registration" });
    await page.getByRole("button", { name: "View the Full Waiting List" }).click();
    await expect(desk).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("region", { name: "Waiting List" }),
    ).toBeVisible();
    await page.goBack();
    await page.getByRole("button", { name: "View the Full Booking List" }).click();
    await expect(desk).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("region", { name: "Booking List" }),
    ).toBeVisible();
  });

  test("a live workflow change updates an open staff workspace in both directions", async ({
    page,
  }) => {
    const applicationScopes = {
      "reception/reception": uniformApplicationScope("reception/reception", 3),
      "clinic/clinical": uniformApplicationScope("clinic/clinical", 3),
    };
    await serveRegistrationBuild(page);
    const preview = await receptionFixture(page, {
      permissions: ["*"],
      applicationScopes,
      workflowMode: "separate",
      path: "/staff/dashboard",
    });
    let workflowMode = "combined";
    await page.route("**/api/v1/staff/auth/me", (route) =>
      route.fulfill({
        json: {
          data: {
            actor: {
              id: "reception-1",
              name: "Reception colleague",
              portal: "staff",
              workspaceRole: "assistant",
              permissions: ["*"],
              applicationScopesConfigured: true,
              applicationScopes,
              mustChangePassword: false,
              workflowMode,
            },
            csrf: "fixture",
          },
        },
      }),
    );
    const reception = page.getByRole("heading", { name: "Reception Workspace" });
    await expect(reception).toBeVisible();
    await expect.poll(preview.connectionCount).toBe(1);
    preview.pushEvent("workflow.mode.changed");
    await expect(page.getByRole("heading", { name: "Clinic Workspace" })).toBeVisible();
    workflowMode = "separate";
    preview.pushEvent("workflow.mode.changed");
    await expect(reception).toBeVisible();
    expect(preview.connectionCount()).toBe(1);
  });

  test("combined clinical tabs support keyboard navigation in Arabic", async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await receptionFixture(page, {
      permissions: ["*"],
      workflowMode: "combined",
      lang: "ar",
      path: "/staff/clinical?section=desk",
    });
    const desk = page.getByRole("tab", { name: "الحجز والتسجيل" });
    const exam = page.getByRole("tab", { name: "الكشف", exact: true });
    await desk.press("ArrowLeft");
    await expect(exam).toHaveAttribute("aria-selected", "true");
    await expect(exam).toBeFocused();
    await exam.press("Home");
    await expect(desk).toHaveAttribute("aria-selected", "true");
    await expect(desk).toBeFocused();
  });

  async function bookedPatient(
    page: Page,
    workflowMode: "separate" | "combined",
    lang: "ar" | "en" = "en",
  ) {
    await serveRegistrationBuild(page);
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await receptionFixture(page, {
      permissions: ["*"],
      role: "assistant",
      workflowMode,
      lang,
      path:
        workflowMode === "combined"
          ? "/staff/clinical?section=desk"
          : "/staff/reception",
    });
    if (workflowMode === "combined")
      f.setPreferences({ ...f.preferences(), layout: "stacked" });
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
        .getByRole("button", {
          name: lang === "ar" ? "الحضور" : "Record Attendance",
          exact: true,
        }),
    ).toBeVisible({ timeout: 15000 });
    return writes;
  }

  test("a booked patient is admitted straight into the room and the examination opens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    const writes = await bookedPatient(page, "combined");
    await expect(
      page.getByRole("tab", { name: "Booking & Registration" }),
    ).toHaveAttribute("aria-selected", "true");
    const bookingPanel = page.locator(".reception-booking-panel");
    const table = bookingPanel.locator('table[data-presentation="ledger"]');
    const actions = table.locator(
      ".reception-attendance-action, .reception-action-menu > summary",
    );
    await expect(actions).toHaveCount(3);
    const centers = await actions.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height / 2;
      }),
    );
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);

    await bookingPanel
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

  test("the booking room-entry icon and confirmation show the Arabic attendance label", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await bookedPatient(page, "combined", "ar");
    const label = "تسجيل حضور ودخول الغرفة";
    const icon = page
      .locator(".reception-booking-panel")
      .getByRole("button", { name: label, exact: true });
    await icon.hover();
    await expect(page.getByRole("tooltip")).toHaveText(label);
    await icon.click();
    await expect(
      page
        .getByRole("dialog", { name: "تأكيد الحضور ودخول الغرفة" })
        .getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  });

  test("selecting a patient at the desk keeps the examined patient open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await bookedPatient(page, "combined");
    const roomVisit = {
      id: "room-visit",
      patientId: "room-patient",
      patientName: "Examined child",
      patientDob: "2021-11-17",
      version: 1,
      status: "in_room",
      lifecycle: "open",
      arrivedAt: "2026-10-13T08:00:00Z",
      visitType: "exam",
      priority: "normal",
    };
    await page.route("**/api/v1/staff/visits?**", (route) =>
      route.fulfill({
        json: { data: [roomVisit] },
        headers: { "X-Has-More": "false" },
      }),
    );
    await page.route("**/api/v1/staff/patients/*", (route) =>
      route.fulfill({
        json: {
          data: {
            id: new URL(route.request().url()).pathname.split("/").pop(),
            name: "Patient",
            dob: "2021-11-17",
            version: 1,
          },
        },
      }),
    );
    await page.reload();
    await page.getByRole("tab", { name: "Examination" }).click();
    const examined = page.locator('[data-visit-id="room-visit"]');
    await expect(examined).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("tab", { name: "Booking & Registration" }).click();
    const bookings = page.locator(".reception-booking-panel");
    await bookings.locator(".reception-action-menu > summary").first().click();
    await page
      .getByRole("button", { name: "Edit Visit", exact: true })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // A replaced selection commits through a deferred transition.
    await page.waitForTimeout(1000);

    await page.getByRole("tab", { name: "Examination" }).click();
    await expect(examined).toHaveAttribute("aria-pressed", "true");
  });

  async function openRequest(
    page: Page,
    source: "doctor_followup" | "guardian_portal",
    workflowMode: "separate" | "combined",
    failAttendance = false,
  ) {
    const guardian = source === "guardian_portal";
    await serveRegistrationBuild(page);
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    await receptionFixture(page, {
      permissions: ["*"],
      role: "assistant",
      workflowMode,
      lang: "ar",
      path: "/staff",
    });
    const writes: { path: string; body: any }[] = [];
    const booked = {
      id: "book-r",
      patientId: "child-r",
      patientName: "Requested child",
      status: "scheduled",
      version: 4,
      bookingDay: "2026-10-13",
      bookingOrder: 1,
    };
    const row = {
      id: "request-r",
      rootRecordId: "request-r",
      recordVersion: 2,
      source,
      patientId: "child-r",
      patientName: "Requested child",
      patientNumber: "17",
      requestedDate: "2026-10-13",
      visitType: "exam",
      bookingStatus: "pending",
      appointmentId: "",
      ...(guardian
        ? {
            guardianRequest: {
              id: "request-r",
              patientId: "child-r",
              patientName: "Requested child",
              startAt: "2026-10-13T09:00:00Z",
              visitType: "exam",
              priority: "normal",
              status: "pending",
              version: 3,
            },
          }
        : {}),
    };
    await page.route("**/api/v1/staff/reception/followups?**", (route) =>
      route.fulfill({
        json: { data: writes.length ? [] : [row] },
        headers: { "X-Has-More": "false" },
      }),
    );
    await page.route("**/api/v1/staff/patients/child-r", (route) =>
      route.fulfill({
        json: { data: { id: "child-r", name: "Requested child", version: 1 } },
      }),
    );
    for (const path of [
      "/staff/appointments",
      "/staff/booking-requests/request-r/approve",
      "/staff/visits",
    ])
      await page.route(`**/api/v1${path}`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        writes.push({ path, body: route.request().postDataJSON() });
        if (path === "/staff/visits" && failAttendance)
          return route.fulfill({
            status: 409,
            json: {
              error: { code: "room_occupied", message: "الغرفة مشغولة" },
            },
          });
        return route.fulfill({
          json: {
            data:
              path === "/staff/visits"
                ? { ...booked, id: "visit-r", status: "in_room" }
                : path.endsWith("/approve")
                  ? { outcome: "approved", appointment: booked }
                  : booked,
          },
        });
      });
    await page.goto(
      guardian ? "/staff/guardian-portal" : "/staff/booking-requests",
    );
    if (guardian)
      await page.getByRole("tab", { name: "طلبات الحجز", exact: true }).click();
    await page
      .getByRole("button", { name: "استكمال الحجز", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "تسجيل/حجز زيارة" });
    await expect(dialog).toBeVisible();
    return {
      writes,
      dialog,
      enter: dialog.getByRole("button", {
        name: "تسجيل حضور ودخول الغرفة",
        exact: true,
      }),
    };
  }

  for (const source of ["doctor_followup", "guardian_portal"] as const) {
    test(`${source} request is booked and admitted straight into the room`, async ({
      page,
    }) => {
      const f = await openRequest(page, source, "combined");
      await expect(f.enter).toBeEnabled();
      await page.screenshot({
        path: test.info().outputPath(`request-room-${source}.png`),
      });
      // Only today's visits can be admitted.
      const date = f.dialog.getByLabel("التاريخ", { exact: true });
      await date.fill("2026/10/14");
      await date.blur();
      await expect(f.enter).toBeDisabled();
      await date.fill("2026/10/13");
      await date.blur();
      await f.enter.click();
      await expect.poll(() => f.writes.length).toBe(2);
      expect(f.writes[0].path).toBe(
        source === "guardian_portal"
          ? "/staff/booking-requests/request-r/approve"
          : "/staff/appointments",
      );
      expect(f.writes[0].body.day).toBe("2026-10-13");
      expect(f.writes[1]).toEqual({
        path: "/staff/visits",
        body: {
          patientId: "child-r",
          appointmentId: "book-r",
          appointmentVersion: 4,
          enterRoom: true,
        },
      });
      await expect(page).toHaveURL(/\/staff\/clinical/);
    });

    test(`${source} request has no room entry in separate workspaces`, async ({
      page,
    }) => {
      const f = await openRequest(page, source, "separate");
      await expect(
        f.dialog.getByRole("button", { name: "حفظ", exact: true }),
      ).toBeVisible();
      await expect(f.enter).toHaveCount(0);
    });
  }

  test("a request stays booked when room entry fails", async ({ page }) => {
    const f = await openRequest(page, "doctor_followup", "combined", true);
    await f.enter.click();
    await expect(
      page.getByText(/تم حجز الزيارة، وتعذر تسجيل الحضور ودخول الغرفة/).first(),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/staff\/booking-requests/);
    expect(f.writes).toHaveLength(2);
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
