import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function workflow(
  page: Page,
  role: "doctor" | "assistant",
  permissions: string[],
  path = "/staff",
) {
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
    status: "waiting",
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
        counts: { expected: 0, waiting: 1, inRoom: 0, previous: 0 },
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
        room: null,
        tasks: [],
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
  if (role === "doctor") await expect(page.locator(".sidebar")).toBeVisible();
  else await expect(page.locator(".reception-app-cards")).toBeVisible();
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

test("assistant carries the child and visit from waiting through intake to payment", async ({
  page,
}) => {
  await workflow(page, "assistant", [
    "patients.read",
    "visits.manage",
    "visits.intake",
    "payments.record",
  ]);
  await page
    .getByRole("button", { name: "Workflow child", exact: true })
    .click();
  const intake = page.getByRole("dialog");
  await expect(intake.locator(".reception-dialog-identity strong")).toHaveText(
    "Workflow child",
  );
  await intake
    .getByLabel("Chief complaint", { exact: true })
    .fill("Intake retained across sections");
  await intake.getByLabel("Weight · kg", { exact: true }).fill("19");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    // A supported deep link keeps the selected child's in-memory history context.
    const state = history.state;
    history.pushState(state, "", "/staff/reception?section=payments");
    dispatchEvent(new PopStateEvent("popstate", { state }));
  });
  await expect(page).toHaveURL(/\/staff\/reception\?section=payments$/);
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "child-1",
  );
  const receipt = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "Cash receipt", exact: true }),
  });
  await expect(receipt.getByLabel("Visit", { exact: true })).toHaveValue(
    "visit-1",
  );
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() => {
    const state = history.state;
    history.pushState(state, "", "/staff/reception");
    dispatchEvent(new PopStateEvent("popstate", { state }));
  });
  await page
    .getByRole("button", { name: "Continue preparation", exact: true })
    .click();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Intake retained across sections");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "19",
  );
});

test("live visit refresh retains intake edits and submits the version the staff edited", async ({
  page,
}) => {
  const fixture = await workflow(
    page,
    "assistant",
    ["patients.read", "visits.manage", "visits.intake"],
    "/staff/queue",
  );
  await page
    .locator(".reception-queue-table")
    .getByRole("button", { name: fixture.patient.name, exact: true })
    .click();
  const intake = page.getByRole("dialog");
  await intake
    .getByLabel("Chief complaint", { exact: true })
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
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Unsaved staff complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "18.5",
  );
  await intake
    .getByLabel("Correction reason", { exact: true })
    .fill("Reviewed intake correction");
  await intake
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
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
      name: "Use reviewed current version",
      exact: true,
    })
    .click();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Unsaved staff complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "18.5",
  );
  await intake
    .getByLabel("Correction reason", { exact: true })
    .fill("Reviewed intake correction");
  await intake
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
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
  const fixture = await workflow(
    page,
    "assistant",
    ["patients.read", "visits.manage", "visits.intake"],
    "/staff/queue",
  );
  await page
    .locator(".reception-queue-table")
    .getByRole("button", { name: fixture.patient.name, exact: true })
    .click();
  const intake = page.getByRole("dialog");
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Initial complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "",
  );
  await fixture.updateVisit();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Remote complaint");
  await expect(intake.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "21",
  );
  await intake
    .getByLabel("Chief complaint", { exact: true })
    .fill("Staff edit after refresh");
  await intake
    .getByLabel("Correction reason", { exact: true })
    .fill("Reviewed intake correction");
  await intake
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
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
    "clinical.sign",
    "settings.manage",
  ]);
  await page.getByRole("button", { name: "Open visit", exact: true }).click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Clinical note", exact: true })
    .click();
  await page
    .getByLabel("Examination", { exact: true })
    .fill("Unsaved doctor examination");
  await page
    .getByRole("button", { name: "Finalize clinically", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "unsaved work" }),
  ).toBeVisible();
  expect(
    fixture.mutations.some((command) => command.path.endsWith("/finalize")),
  ).toBe(false);
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Clinical note", exact: true })
    .click();
  await expect(page.getByLabel("Examination", { exact: true })).toHaveValue(
    "Unsaved doctor examination",
  );
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "child-1",
  );
});

test("write-only doctor opens authorized documentation without clinical read requests", async ({
  page,
}) => {
  const fixture = await workflow(
    page,
    "doctor",
    ["patients.read", "clinical.write"],
    "/staff/clinical",
  );
  await page.getByLabel("Patient", { exact: true }).selectOption("child-1");
  await page
    .getByLabel("Consultation & records", { exact: true })
    .selectOption("visit-1");
  const tabs = page.locator(".clinical-workflow-tabs");
  await expect(
    tabs.getByRole("button", { name: "Clinical note", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    tabs.getByRole("button", { name: "Medical records", exact: true }),
  ).toHaveCount(0);
  await expect(
    tabs.getByRole("button", { name: "Allergies & history", exact: true }),
  ).toHaveCount(0);
  await expect(
    tabs.getByRole("button", { name: "Growth", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".clinical-context")).toContainText(
    fixture.patient.name,
  );
  const note = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "Clinical note", exact: true }),
  });
  await note
    .getByLabel("Examination", { exact: true })
    .fill("Write-only authorized examination");
  await note
    .getByLabel("Diagnosis", { exact: true })
    .fill("Write-only diagnosis");
  await note.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.mutations.find((command) => command.path.endsWith("/records"))
          ?.body,
    )
    .toEqual({
      patientId: "child-1",
      visitId: "visit-1",
      kind: "note",
      body: {
        history: "",
        examination: "Write-only authorized examination",
        diagnosis: "Write-only diagnosis",
        instructions: "",
      },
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
    .getByRole("combobox", { name: "Search child", exact: true })
    .fill(fixture.patient.name);
  await page
    .getByRole("option")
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
    page.getByRole("button", { name: "New Patient", exact: true }),
  ).toHaveCount(0);
  expect(
    fixture.requests.some((path) =>
      /\/(guardians|bindings|duplicates)(\?|$)/.test(path),
    ),
  ).toBe(false);
});

test("booking patient changes replace the previous shared child context", async ({
  page,
}) => {
  await workflow(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
    "appointments.manage",
  ]);
  await page.getByRole("button", { name: "Open visit", exact: true }).click();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "child-1",
  );
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Appointments", exact: true })
    .click();
  await page.getByLabel("Patient", { exact: true }).selectOption("child-2");
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Clinical workspace", exact: true })
    .click();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "child-2",
  );
  await expect(
    page.getByLabel("Consultation & records", { exact: true }),
  ).toHaveValue("");
});

test("explicitly clearing the clinical patient does not restore the live room selection", async ({
  page,
}) => {
  const fixture = await workflow(page, "doctor", [
    "patients.read",
    "clinical.read",
    "clinical.write",
  ]);
  await page.getByRole("button", { name: "Open visit", exact: true }).click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Clinical note", exact: true })
    .click();
  await page
    .getByLabel("Examination", { exact: true })
    .fill("Draft retained after clearing selection");
  await page.getByLabel("Patient", { exact: true }).selectOption("");
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Examination", { exact: true })).toHaveCount(0);
  await fixture.updateVisit();
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Examination", { exact: true })).toHaveCount(0);
  await page.getByLabel("Patient", { exact: true }).selectOption("child-1");
  await page
    .getByLabel("Consultation & records", { exact: true })
    .selectOption("visit-1");
  await expect(page.getByLabel("Examination", { exact: true })).toHaveValue(
    "Draft retained after clearing selection",
  );
});

test("reception intake survives collapse and admin switch then loses only revoked editing", async ({
  page,
}) => {
  const base = [
    "patients.read",
    "visits.manage",
    "visits.intake",
    "settings.manage",
  ];
  const fixture = await workflow(page, "assistant", [...base], "/staff/queue");
  await page
    .locator(".reception-queue-table")
    .getByRole("button", { name: fixture.patient.name, exact: true })
    .click();
  const intake = page.getByRole("dialog");
  await intake
    .getByLabel("Chief complaint", { exact: true })
    .fill("Reception retained draft");
  await intake.getByLabel("Weight · kg", { exact: true }).fill("19");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Collapse queue", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Restore queue", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continue preparation", exact: true })
    .click();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Reception retained draft");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continue preparation", exact: true })
    .click();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Reception retained draft");
  await fixture.updatePermissions(base.filter((p) => p !== "visits.intake"));
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("button", { name: "Measurements", exact: true }),
  ).toHaveCount(0);
  await fixture.updatePermissions(base);
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("button", { name: "Measurements", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Continue preparation", exact: true })
    .click();
  await expect(
    intake.getByLabel("Chief complaint", { exact: true }),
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
      "appointments.manage",
      "settings.manage",
    ],
    "/staff/reception",
  );
  await page
    .getByRole("button", { name: "Register arrival", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Search child", exact: true })
    .fill(f.patient.name);
  await page
    .getByRole("listbox")
    .getByRole("option")
    .filter({ hasText: f.patient.name })
    .first()
    .click();
  await page.getByLabel("Visit type", { exact: true }).selectOption("exam");
  await page.getByLabel("Time", { exact: true }).fill("2030-01-14T11:00");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Register arrival", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Open administration workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to my workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Register arrival", exact: true })
    .click();
  await expect(
    page.getByText("Selected child: " + f.patient.name, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Visit type", { exact: true })).toHaveValue(
    "exam",
  );
  await expect(page.getByLabel("Time", { exact: true })).toHaveValue(
    "2030-01-14T11:00",
  );
  expect(f.mutations).toHaveLength(0);
});
