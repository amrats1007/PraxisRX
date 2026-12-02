import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function openWaitingAction(page: Page, label: string) {
  const menu = page
    .locator(".reception-queue-panel .reception-action-menu > summary")
    .first();
  await menu.click();
  await page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: label, exact: true })
    .click();
}

async function openWaitingMeasurements(page: Page) {
  await openWaitingAction(page, "Complaint and Measurements");
}

async function workflow(
  page: Page,
  role: "doctor" | "assistant",
  permissions: string[],
  path = role === "assistant" ? "/staff/reception" : "/staff",
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const patient = {
    id: "child-1",
    name: "Workflow child",
    dob: "2023-05-01",
    phone: "01000000000",
    version: 1,
  };
  let visit = {
    id: "visit-1",
    patientId: patient.id,
    patientName: patient.name,
    version: 1,
    status: role === "doctor" ? "in_room" : "waiting",
    chiefComplaint: "Initial complaint",
    requirements: ["weight"],
    observations: {},
    arrivedAt: "2026-10-12T08:00:00Z",
    visitType: "exam",
  };
  const requests: string[] = [];
  const reads: string[] = [];
  const mutations: { path: string; body: any }[] = [];
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    if (route.request().method() === "GET")
      reads.push(url.pathname + url.search);
    let data: unknown = [];
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      mutations.push({ path: url.pathname, body });
      if (
        url.pathname.endsWith("/observations") &&
        body.version !== visit.version
      ) {
        await route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Visit changed. Review the latest version.",
            },
          },
        });
        return;
      }
      data = {
        ...visit,
        id: url.pathname.endsWith("/records") ? "record-1" : visit.id,
        ...(url.pathname.endsWith("/records")
          ? { ...body, status: "saved", version: 1 }
          : {}),
      };
    } else if (url.pathname.endsWith("/setup"))
      data = { required: false, development: true };
    else if (url.pathname.endsWith("/public/clinic"))
      data = {
        clinic: {
          nameEn: "Workflow clinic",
          visitTypes: [{ id: "exam", nameEn: "Examination", enabled: true }],
        },
        policies: [],
      };
    else if (url.pathname.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (url.pathname.endsWith("/clinical-master-data"))
      data = {
        version: 1,
        value: {
          examinationFields: [
            {
              id: "general",
              nameAr: "الحالة العامة",
              nameEn: "General condition",
              type: "textarea",
              enabled: true,
              required: true,
              options: [],
            },
          ],
        },
      };
    else if (url.pathname.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff-1",
          name: "Workflow staff",
          portal: "staff",
          workspaceRole: role,
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (url.pathname.endsWith("/reception/day"))
      data = {
        day: "2026-10-13",
        serverNow: "2026-10-13T09:00:00Z",
        nextDayAt: "2026-10-13T21:00:00Z",
        rows: [
          {
            ...visit,
            id: "visit:" + visit.id,
            visitId: visit.id,
            kind: "visit",
            canonicalPatientId: patient.id,
            dob: patient.dob,
            slotAt: visit.arrivedAt,
            operatingDay: "2026-10-13",
            priority: "normal",
            source: "walk-in",
            notes: "",
          },
        ],
        counts: {
          expected: 0,
          waiting: 1,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        room: null,
        hasMore: false,
      };
    else if (url.pathname.endsWith("/preparation"))
      data = {
        visit: {
          ...visit,
          visitId: visit.id,
          kind: "visit",
          canonicalPatientId: patient.id,
          dob: patient.dob,
          slotAt: visit.arrivedAt,
          operatingDay: "2026-10-13",
          priority: "normal",
          source: "walk-in",
          notes: "",
          readiness: {
            paymentStatus: "outstanding",
            settled: false,
            hasPendingTransfer: false,
            preparationStatus: "incomplete",
          },
        },
        intake: {
          version: visit.version,
          chiefComplaint: visit.chiefComplaint,
          observations: visit.observations,
          requirements: visit.requirements,
          observationHistory: [],
          fields: [
            { key: "weight", nameEn: "Weight", nameAr: "الوزن", unit: "kg" },
          ],
        },
      };
    else if (url.pathname.endsWith("/reception/preferences"))
      data = {
        version: 0,
        layout: "split",
        queueShare: 55,
        density: "comfortable",
        columns: ["name", "status", "slot"],
        views: [],
      };
    else if (url.pathname.endsWith("/dashboard"))
      data = {
        counts: { appointmentsToday: 1, waiting: 1, completedToday: 0 },
        queue: [visit],
        room:
          role === "doctor"
            ? {
                patientId: patient.id,
                patientName: patient.name,
                visitId: visit.id,
                enteredAt: visit.arrivedAt,
              }
            : null,
      };
    else if (url.pathname.endsWith("/workflow-settings"))
      data = {
        vitals: {
          fields: [
            { key: "weight", nameEn: "Weight", unit: "kg", required: true },
          ],
        },
        schedule: {
          visitTypes: [{ id: "exam", nameEn: "Examination", enabled: true }],
        },
      };
    else if (url.pathname.endsWith("/patients"))
      data = [
        patient,
        { ...patient, id: "child-2", name: "Second workflow child" },
      ];
    else if (url.pathname.endsWith("/patients/child-1")) data = patient;
    else if (url.pathname.endsWith("/visits")) data = [visit];
    else if (url.pathname.endsWith("/financial-summary"))
      data = {
        chargesMinor: 10000,
        receiptsMinor: 0,
        accountBalanceMinor: 10000,
        chargeOutstandingMinor: 10000,
        unallocatedCreditMinor: 0,
      };
    else if (url.pathname.endsWith("/register")) data = null;
    await route.fulfill({ json: { data } });
  });
  await page.goto(path);
  if (role === "doctor")
    await expect(page.locator(".doctor-app-cards")).toBeVisible();
  else await expect(page.locator(".reception-app-cards")).toHaveCount(0);
  return {
    patient,
    requests,
    reads,
    mutations,
    async updatePermissions(next: string[]) {
      permissions.splice(0, permissions.length, ...next);
      await expect.poll(() => !!socket).toBe(true);
      const previousSocket = socket;
      const auth = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/staff/auth/me" &&
          response.request().method() === "GET",
      );
      previousSocket!.send(
        JSON.stringify({ action: "session.changed", resource: "session" }),
      );
      await auth;
      // Permission changes reconnect the live stream; the next change must use it.
      await expect.poll(() => socket !== previousSocket).toBe(true);
    },
    async updateVisit() {
      visit = {
        ...visit,
        version: 2,
        chiefComplaint: "Remote complaint",
        observations: { weight: { value: 21, unit: "kg" } },
      };
      await expect.poll(() => !!socket).toBe(true);
      socket!.send(
        JSON.stringify({ action: "visit.observations", resource: visit.id }),
      );
    },
  };
}

test("assistant retains the selected child and separate intake and payment-method drafts", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const fixture = await workflow(page, "assistant", [
    "patients.read",
    "visits.manage",
    "visits.intake",
    "visits.intake.create",
    "payments.record",
  ]);
  await openWaitingMeasurements(page);
  const intake = page.getByRole("dialog");
  await expect(intake).toHaveAccessibleName("Complaint and Measurements");
  await intake.getByRole("button", { name: "Edit", exact: true }).click();
  await intake
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Intake retained across sections");
  await intake.getByLabel("Weight · kg", { exact: true }).fill("19");
  await page.keyboard.press("Escape");
  await openWaitingAction(page, "Edit Visit");
  const edit = page.getByRole("dialog", { name: "Edit Visit", exact: true });
  await expect(edit.locator(".modal-subtitle")).toHaveText(
    "Visit details, type and schedule",
  );
  await edit.getByRole("button", { name: "Edit", exact: true }).click();
  await edit.getByLabel("Payment Method", { exact: true }).selectOption("cash");
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openWaitingMeasurements(page);
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Intake retained across sections");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "19",
  );
  await page.keyboard.press("Escape");
  await openWaitingAction(page, "Edit Visit");
  await expect(edit.getByLabel("Payment Method", { exact: true })).toHaveValue(
    "cash",
  );
  expect(fixture.mutations).toEqual([]);
});

test("live visit refresh retains intake edits and submits the version the staff edited", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const fixture = await workflow(
    page,
    "assistant",
    ["patients.read", "visits.manage", "visits.intake", "visits.intake.create"],
    "/staff/queue",
  );
  await openWaitingMeasurements(page);
  const intake = page.getByRole("dialog");
  await intake.getByRole("button", { name: "Edit", exact: true }).click();
  await intake
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Unsaved staff complaint");
  await intake.getByLabel("Weight · kg", { exact: true }).fill("18.5");
  const refresh = page.waitForResponse(
    (response) =>
      response.url().includes("/preparation") &&
      response.request().method() === "GET",
  );
  await fixture.updateVisit();
  await refresh;
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Unsaved staff complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "18.5",
  );

  await intake.getByRole("button", { name: "Edit", exact: true }).click();
  await intake.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Visit changed" }),
  ).toBeVisible();
  expect(
    fixture.mutations.find((command) => command.path.endsWith("/observations"))
      ?.body.version,
  ).toBe(1);
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "18.5",
  );
  await intake
    .getByRole("button", {
      name: "Use Reviewed Current Version",
      exact: true,
    })
    .click();
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Unsaved staff complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "18.5",
  );

  await intake.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.mutations
          .filter((command) => command.path.endsWith("/observations"))
          .at(-1)?.body.version,
    )
    .toBe(2);
});

test("passive live intake refresh uses the latest fields before the first staff edit", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const fixture = await workflow(
    page,
    "assistant",
    ["patients.read", "visits.manage", "visits.intake"],
    "/staff/queue",
  );
  await openWaitingMeasurements(page);
  const intake = page.getByRole("dialog");
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Initial complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "",
  );
  await fixture.updateVisit();
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Remote complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "21",
  );
  await intake.getByRole("button", { name: "Edit", exact: true }).click();
  await intake
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Staff edit after refresh");

  await intake.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.mutations.filter((command) =>
          command.path.endsWith("/observations"),
        ).length,
    )
    .toBe(1);
  const saved = fixture.mutations.find((command) =>
    command.path.endsWith("/observations"),
  )!.body;
  expect(saved.version).toBe(2);
  expect(saved.chiefComplaint).toBe("Staff edit after refresh");
  expect(saved.observations.weight.value).toBe(21);
});

test("doctor cannot finalize unsaved local work and drafts survive the administration switch", async ({
  page,
}) => {
  const fixture = await workflow(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
    "visits.finish",
    "settings.manage",
  ]);
  await page
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page.locator('.clinical-room-option[data-visit-id="visit-1"]').click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "General condition", exact: true })
    .fill("Unsaved doctor examination");
  await page
    .getByRole("button", {
      name: "Finish Consultation: Workflow child",
      exact: true,
    })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Finish Consultation", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("alert").filter({ hasText: "unsaved work" }),
  ).toBeVisible();
  expect(
    fixture.mutations.some((command) => command.path.endsWith("/finish")),
  ).toBe(false);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to My Workspace", exact: true })
    .click();
  await page.locator('.clinical-room-option[data-visit-id="visit-1"]').click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "General condition", exact: true }),
  ).toHaveValue("Unsaved doctor examination");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.mutations.find((command) => command.path.endsWith("/records"))
          ?.body,
    )
    .toMatchObject({
      patientId: "child-1",
      visitId: "visit-1",
      kind: "medical_examination",
      body: { answers: { general: "Unsaved doctor examination" } },
    });
});

test("write-only doctor opens authorized documentation without clinical read requests", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const fixture = await workflow(page, "doctor", [
    "patients.read",
    "clinical.write",
    "clinical.create",
  ]);
  await page
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page.locator('.clinical-room-option[data-visit-id="visit-1"]').click();
  const tabs = page.locator(".clinical-workflow-tabs");
  await tabs
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await expect(
    tabs.getByRole("button", { name: "Medical Examination", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    tabs.getByRole("button", { name: "Medical Records", exact: true }),
  ).toHaveCount(0);
  await expect(
    tabs.getByRole("button", { name: "Medical History", exact: true }),
  ).toHaveCount(0);
  await expect(
    tabs.getByRole("button", { name: "Growth", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".clinical-patient-summary")).toContainText(
    "Clinical history is not available to this account",
  );
  const note = page.locator(".configured-examination-form");
  await note
    .getByRole("textbox", { name: "General condition", exact: true })
    .fill("Write-only authorized examination");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.mutations.find((command) => command.path.endsWith("/records"))
          ?.body,
    )
    .toEqual({
      patientId: "child-1",
      visitId: "visit-1",
      kind: "medical_examination",
      body: { answers: { general: "Write-only authorized examination" } },
    });
  expect(
    fixture.reads.filter((path) =>
      /\/staff\/(records|print-artifacts|clinical-profiles)(\?|\/|$)|\/growth(\?|$)/.test(
        path,
      ),
    ),
  ).toEqual([]);
});

test("patient reader sees a readable file without unauthorized account or editing actions", async ({
  page,
}) => {
  const fixture = await workflow(
    page,
    "assistant",
    ["patients.read"],
    "/staff/patients",
  );
  await page
    .getByRole("textbox", { name: "Search", exact: true })
    .fill(fixture.patient.name);
  await page
    .locator(".patient-directory")
    .getByRole("row")
    .filter({ hasText: fixture.patient.name })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: fixture.patient.name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add Patient", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit Basic Details", exact: true }),
  ).toHaveCount(0);
  expect(
    fixture.requests.some((path) =>
      /\/(guardians|bindings|duplicates)(\?|$)/.test(path),
    ),
  ).toBe(false);
});

test("live visit updates retain the selected clinical context and draft", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const fixture = await workflow(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "clinical.create",
  ]);
  await page
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page.locator('.clinical-room-option[data-visit-id="visit-1"]').click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "General condition", exact: true })
    .fill("Draft retained after a remote visit update");
  await fixture.updateVisit();
  await expect(page.locator(".clinical-patient-summary")).toContainText(
    "Remote complaint",
  );
  await expect(
    page.getByRole("textbox", { name: "General condition", exact: true }),
  ).toHaveValue("Draft retained after a remote visit update");
  await page
    .locator("header.system-header")
    .getByRole("button", { name: "Doctor Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page.locator('.clinical-room-option[data-visit-id="visit-1"]').click();
  await page
    .locator(".clinical-workflow-tabs")
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "General condition", exact: true }),
  ).toHaveValue("Draft retained after a remote visit update");
});

test("reception intake survives collapse and admin switch then loses only revoked editing", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const base = [
    "patients.read",
    "appointments.read",
    "visits.manage",
    "visits.intake",
    "visits.intake.create",
    "settings.manage",
  ];
  const fixture = await workflow(page, "assistant", [...base], "/staff/queue");
  await openWaitingMeasurements(page);
  const intake = page.getByRole("dialog");
  await intake.getByRole("button", { name: "Edit", exact: true }).click();
  await intake
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Reception retained draft");
  await intake.getByLabel("Weight · kg", { exact: true }).fill("19");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Collapse Queue", exact: true })
    .click();
  await page.getByRole("button", { name: "Both Lists", exact: true }).click();
  await openWaitingMeasurements(page);
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Reception retained draft");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to My Workspace", exact: true })
    .click();
  await openWaitingMeasurements(page);
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Reception retained draft");
  await fixture.updatePermissions(
    base.filter((p) => !p.startsWith("visits.intake")),
  );
  await page.keyboard.press("Escape");
  await page
    .locator(".reception-queue-table .reception-action-menu > summary")
    .first()
    .click();
  const measurementsAction = page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Complaint and Measurements", exact: true });
  await expect(measurementsAction).toHaveCount(0);
  await fixture.updatePermissions(base);
  const menu = page
    .locator(".reception-queue-table .reception-action-menu > summary")
    .first();
  if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
  await expect(measurementsAction).toBeEnabled();
  await page.keyboard.press("Escape");
  await openWaitingMeasurements(page);
  await expect(
    intake.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Initial complaint");
});

test("registration draft survives Escape and a real administration workspace round trip", async ({
  page,
}) => {
  const f = await workflow(
    page,
    "assistant",
    [
      "patients.read",
      "patients.register",
      "visits.manage",
      "visits.create",
      "appointments.manage",
      "settings.manage",
    ],
    "/staff/reception",
  );
  const selectChild = async () => {
    await page
      .getByRole("combobox", { name: "Find the Patient First", exact: true })
      .fill(f.patient.name);
    await page
      .getByRole("listbox")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .first()
      .click();
  };
  await selectChild();
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  await page.locator(".registration-arrival-time > summary").click();
  await page.getByLabel("Time", { exact: true }).fill("2030-01-14T11:00");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to My Workspace", exact: true })
    .click();
  await selectChild();
  await expect(
    page.getByLabel("Selected Patient Details", { exact: true }),
  ).toContainText(f.patient.name);
  await expect(page.getByLabel("Visit Type", { exact: true })).toHaveValue(
    "exam",
  );
  await page.locator(".registration-arrival-time > summary").click();
  await expect(page.getByLabel("Time", { exact: true })).toHaveValue(
    "2030-01-14T11:00",
  );
  expect(f.mutations).toHaveLength(0);
});
