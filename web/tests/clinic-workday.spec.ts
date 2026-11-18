import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { receptionFixture } from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

const schedule = {
  days: [0],
  opens: "09:00",
  closes: "16:00",
  weeklyHours: [{ day: 0, opens: "09:00", closes: "16:00" }],
  visitTypes: [
    {
      id: "exam",
      nameAr: "كشف",
      nameEn: "Examination",
      enabled: true,
      priceMinor: 25000,
    },
  ],
  dailyLimits: [{ day: 0, normal: 12, urgent: 2 }],
  portalLimits: { daily: 5, total: 20 },
  retainedExtension: { value: "keep" },
};
const definition = { closesAt: "06:00", closesNextDay: true };
const currentWorkday = {
  id: "workday",
  day: "2026-10-22",
  startsAt: "2026-10-22T03:00:00Z",
  endsAt: "2026-10-23T03:00:00Z",
  nextDayAt: "2026-10-23T03:00:00Z",
};

async function settingsFixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    configured?: boolean;
    permissions?: string[];
    closed?: boolean;
    conflict?: boolean;
    legacy?: boolean;
    path?: string;
  } = {},
) {
  await serveRegistrationBuild(page);
  const lang = options.lang || "en";
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const permissions = options.permissions || [
    "settings.create",
    "settings.manage",
  ];
  const settings: Record<string, any> = {
    clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
    schedule: {
      ...structuredClone(schedule),
      ...(options.configured
        ? {
            workday: options.legacy
              ? { startsAt: "12:00", endsAt: "22:00", endsNextDay: false }
              : { ...definition },
          }
        : {}),
    },
    _versions: { schedule: 11 },
    ...(options.configured ? { _workday: currentWorkday } : {}),
  };
  const writes: { body: any; headers: Record<string, string> }[] = [];
  const lockState = {
    closed: false,
    version: 0,
    canClose: true,
    canOpen: true,
  };
  const lockWrites: any[] = [];
  let reads = 0;
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.replace("/api/v1", "");
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: settings.clinic,
        visitTypes: schedule.visitTypes,
        policies: [],
      };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "admin",
          portal: "staff",
          workspaceRole: "admin",
          name: "Synthetic admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path.endsWith("/data-access")) {
      if (request.method() === "POST") {
        const command = request.postDataJSON();
        lockWrites.push(command);
        lockState.closed = command.closed;
        lockState.version++;
      }
      data = lockState;
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions).map((item) =>
        item.id === "hours" ? { ...item, closed: !!options.closed } : item,
      );
    else if (path === "/staff/settings") {
      reads++;
      data = settings;
    } else if (
      path === "/staff/settings/schedule" &&
      request.method() === "PUT"
    ) {
      writes.push({ body: request.postDataJSON(), headers: request.headers() });
      if (options.conflict) {
        settings.schedule.workday = { ...definition, closesAt: "07:00" };
        settings._versions.schedule = 12;
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message:
                lang === "ar"
                  ? "تغيرت الإعدادات. راجع الإصدار الحالي."
                  : "Settings changed. Review the current version.",
            },
          },
        });
      }
      settings.schedule = structuredClone(request.postDataJSON().value);
      settings._versions.schedule++;
      settings._workday = currentWorkday;
      data = { value: settings.schedule, version: settings._versions.schedule };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(options.path || "/staff/admin/hours?section=workday");
  return { settings, writes, lockWrites, reads: () => reads };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} workday definition saves centrally with a version and preserves booking settings`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await settingsFixture(page, { lang });
    const starts = page.getByLabel(
      ar ? "موعد إغلاق الزيارات" : "Visit closure time",
      {
        exact: true,
      },
    );
    await expect(starts).toBeEnabled();
    await expect(
      page
        .locator(".clinic-workday-settings .form-actions")
        .getByRole("button"),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: ar ? "حفظ" : "Save", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".clinic-workday-settings")).toContainText(
      ar ? "سيغلق التفعيل" : "Activation will close",
    );
    await expect(
      page.locator('.clinic-workday-settings input[type="time"]'),
    ).toHaveCount(1);
    await starts.fill("06:00");
    await page
      .getByLabel(ar ? "يوم الإغلاق" : "Closure day", { exact: true })
      .selectOption("next");
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body).toEqual({
      version: 11,
      value: { ...schedule, workday: definition },
    });
    expect(f.writes[0].headers["x-csrf-token"]).toBe("fixture");
    const actions = page.locator(".clinic-workday-settings .form-actions");
    const edit = actions.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    const close = actions.getByRole("button", {
      name: ar ? "إغلاق" : "Close",
      exact: true,
    });
    const cancel = actions.getByRole("button", {
      name: ar ? "إلغاء" : "Cancel",
      exact: true,
    });
    await expect(edit).toBeEnabled();
    await expect(close).toBeVisible();
    await expect(cancel).toHaveCount(0);
    await edit.click();
    await expect(close).toHaveCount(0);
    await expect(cancel).toBeVisible();
    await starts.fill("08:00");
    await cancel.click();
    await expect(starts).toHaveValue("06:00");
    await expect(starts).toBeDisabled();
    await close.click();
    const open = actions.getByRole("button", {
      name: ar ? "فتح" : "Reopen",
      exact: true,
    });
    await expect(open).toBeEnabled();
    await expect(edit).toHaveCount(0);
    await expect(actions.getByRole("button")).toHaveCount(1);
    await open.click();
    await expect(edit).toBeEnabled();
    await expect(starts).toBeDisabled();
    expect(f.writes).toHaveLength(1);
    expect(f.lockWrites.map((command) => command.closed)).toEqual([
      true,
      false,
    ]);
    expect(f.writes[0].headers["idempotency-key"]).toBeTruthy();
    await expect(starts).toBeDisabled();
    await expect.poll(f.reads).toBeGreaterThan(1);
    await page.reload();
    await expect(starts).toHaveValue("06:00");
    expect(
      (
        await page
          .locator(".clinic-workday-settings .callout")
          .allTextContents()
      ).join(" "),
    ).not.toMatch(/[٠-٩]/);
    await page.screenshot({
      path: test.info().outputPath(`workday-${lang}-desktop.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`workday-${lang}.png`),
      fullPage: true,
    });
  });
}

test("hours administration exposes separate workday and booking hours sections", async ({
  page,
}) => {
  await settingsFixture(page, { path: "/staff/admin/hours" });
  await expect(
    page.locator(".administration-sections-grid").getByRole("button"),
  ).toHaveCount(3);
  await page
    .locator(".administration-sections-grid")
    .getByRole("button", { name: /Automatic visit closure/ })
    .click();
  await expect(page).toHaveURL(/\/hours\?section=workday$/);
  await expect(
    page.getByRole("button", { name: "Back to home", exact: true }),
  ).toBeVisible();
  await page
    .locator(".administration-app-navigation")
    .getByRole("button", { name: "Working hours", exact: true })
    .click();
  await expect(
    page.getByLabel("Sunday opening time", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toHaveCount(0);
});

for (const configured of [false, true])
  test(`${configured ? "edit" : "create"} permission saves only its allowed workday operation`, async ({
    page,
  }) => {
    const f = await settingsFixture(page, {
      configured,
      permissions: [configured ? "settings.manage" : "settings.create"],
    });
    if (configured)
      await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Visit closure time", { exact: true }).fill("07:00");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body.value).toEqual({
      ...schedule,
      workday: { ...definition, closesAt: "07:00" },
    });
  });

test("booking hours edits preserve the central workday definition", async ({
  page,
}) => {
  const f = await settingsFixture(page, {
    configured: true,
    path: "/staff/admin/hours?section=booking-hours",
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Sunday opening time", { exact: true }).fill("08:00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value.workday).toEqual(definition);
  expect(f.writes[0].body.value.dailyLimits).toEqual(schedule.dailyLimits);
  expect(f.writes[0].body.value.visitTypes).toEqual(schedule.visitTypes);
});

test("legacy workday keeps its actual noon closure until explicitly saved", async ({
  page,
}) => {
  const f = await settingsFixture(page, { configured: true, legacy: true });
  await expect(
    page.locator('.clinic-workday-settings input[type="time"]'),
  ).toHaveCount(1);
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toHaveValue("12:00");
  await expect(page.getByLabel("Closure day", { exact: true })).toHaveValue(
    "next",
  );
  expect(f.writes).toHaveLength(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value.workday).toEqual({
    closesAt: "12:00",
    closesNextDay: true,
  });
});

test("cutoff changes explain immediate application to the current day", async ({
  page,
}) => {
  const f = await settingsFixture(page, { configured: true });
  f.settings.schedule.workday = { ...definition, closesAt: "07:00" };
  await page.reload();
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toHaveValue("07:00");
  await expect(page.locator(".clinic-workday-settings")).toContainText(
    "Saving applies the new cutoff to the current visit date",
  );
  await expect(page.locator(".clinic-workday-settings")).not.toContainText(
    "The new cutoff applies after it",
  );
  expect(f.writes).toEqual([]);
});

test("cutoff cancellation never saves and same-day closure uses one clock", async ({
  page,
}) => {
  const f = await settingsFixture(page, { configured: true });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Visit closure time", { exact: true }).fill("07:00");
  await expect(page.locator(".clinic-workday-settings")).toContainText(
    "saved closure",
  );
  await expect(page.locator(".clinic-workday-settings")).toContainText(
    "23/10/2026",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/hours\?section=workday$/);
  expect(f.writes).toEqual([]);
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toHaveValue("06:00");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Closure day", { exact: true }).selectOption("same");
  await page.getByLabel("Visit closure time", { exact: true }).fill("22:00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value.workday).toEqual({
    closesAt: "22:00",
    closesNextDay: false,
  });
});

for (const options of [
  {
    name: "read-only account",
    permissions: ["settings.read"],
    configured: true,
  },
  {
    name: "create-only account cannot change a definition",
    permissions: ["settings.create"],
    configured: true,
  },
  {
    name: "edit-only account cannot activate",
    permissions: ["settings.manage"],
    configured: false,
  },
  { name: "closed hours application", closed: true, configured: true },
])
  test(`${options.name} keeps workday changes disabled`, async ({ page }) => {
    const f = await settingsFixture(page, options);
    await expect(
      page.getByLabel("Visit closure time", { exact: true }),
    ).toBeDisabled();
    if (options.configured && !options.closed)
      await expect(
        page.getByRole("button", { name: "Edit", exact: true }),
      ).toBeDisabled();
    else
      await expect(
        page.getByRole("button", { name: "Edit", exact: true }),
      ).toHaveCount(0);
    await page
      .locator("main form")
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(f.writes).toEqual([]);
  });

test("a stale workday save reports a conflict and rereads the current definition", async ({
  page,
}) => {
  const f = await settingsFixture(page, { configured: true, conflict: true });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Visit closure time", { exact: true }).fill("08:00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast.error")).toContainText("Settings changed");
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toHaveValue("07:00");
  await expect(
    page.getByLabel("Visit closure time", { exact: true }),
  ).toBeDisabled();
  expect(f.writes[0].body.version).toBe(11);
  expect(f.writes).toHaveLength(1);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} reception defaults to the operating booking date and retains the Cairo calendar age`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await page.clock.install({ time: new Date("2026-10-23T06:00:00Z") });
    const f = await receptionFixture(page, {
      permissions: [
        "queue.read",
        "queue.manage",
        "appointments.manage",
        "appointments.create",
      ],
      lang,
    });
    f.setDay({
      ...f.day(),
      day: "2026-10-22",
      serverNow: "2026-10-23T06:00:00Z",
      nextDayAt: "2026-10-23T09:00:00Z",
      rows: f.day().rows.map((row: Record<string, any>) => ({
        ...row,
        dob: "2026-10-22",
        operatingDay: "2026-10-22",
      })),
    });
    await page.reload();
    await expect(
      page.getByLabel(lang === "ar" ? "تاريخ الحجز" : "Booking date", {
        exact: true,
      }),
    ).toHaveValue("2026-10-22");
    await expect(page.locator(".reception-queue-panel header")).toBeVisible();
    await expect(
      page.locator(".reception-queue-panel header input[type=date]"),
    ).toHaveCount(0);
    await expect(page.locator(".reception-row-identity").first()).toContainText(
      lang === "ar" ? "يوم واحد" : "1 day",
    );
    expect(
      f.requests
        .filter((url) => url.includes("/reception/day?"))
        .every(
          (url) => !new URL(url, "http://fixture").searchParams.has("day"),
        ),
    ).toBe(true);
    await page
      .locator(".reception-queue-panel header")
      .screenshot({ path: test.info().outputPath(`queue-header-${lang}.png`) });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} closed in-room history opens the original visit for diagnosis correction without a finish action`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await page.addInitScript(
      (value) => localStorage.setItem("praxisrx-language", value),
      lang,
    );
    const ar = lang === "ar",
      permissions = [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "visits.finish",
      ];
    const patient = {
      id: "child",
      name: "Synthetic child",
      patientNumber: "2046",
      dob: "2020-01-01",
      gender: "female",
      version: 1,
    };
    const visit = {
      id: "closed-visit",
      patientId: patient.id,
      patientName: patient.name,
      patientNumber: patient.patientNumber,
      status: "in_room",
      lifecycle: "closed",
      closedAt: "2026-10-23T09:00:00Z",
      operatingDay: "2026-10-22",
      arrivedAt: "2026-10-22T10:00:00Z",
      visitType: "exam",
      version: 4,
    };
    let record = {
      id: "diagnosis-record",
      patientId: patient.id,
      visitId: visit.id,
      kind: "diagnosis",
      status: "saved",
      version: 2,
      body: {
        diagnosisType: "provisional",
        diagnosisId: "cough",
        description: "Prior diagnosis",
        diagnosisNameEn: "Cough",
        diagnosisNameAr: "سعال",
      },
    };
    const writes: { path: string; body: any }[] = [],
      reads: string[] = [];
    let socket: WebSocketRoute | undefined,
      connections = 0,
      newRoom = false;
    const otherVisit = {
      ...visit,
      id: "other-visit",
      patientId: "other-child",
      patientName: "Other child",
      lifecycle: "open",
      closedAt: "",
      version: 1,
    };
    await page.routeWebSocket("**/api/v1/staff/events", (route) => {
      socket = route;
      connections++;
    });
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname.replace("/api/v1", "");
      if (request.method() === "GET") reads.push(path + url.search);
      else writes.push({ path, body: request.postDataJSON() });
      let data: any = [];
      if (path === "/setup") data = { required: false };
      else if (path === "/public/clinic")
        data = {
          clinic: { nameEn: "Synthetic clinic" },
          visitTypes: schedule.visitTypes,
          policies: [],
        };
      else if (path === "/staff/auth/me")
        data = {
          actor: {
            id: "doctor",
            name: "Synthetic doctor",
            portal: "staff",
            workspaceRole: "doctor",
            permissions,
            mustChangePassword: false,
          },
          csrf: "fixture",
        };
      else if (path.endsWith("/data-access"))
        data = { closed: false, version: 0, canClose: false, canOpen: false };
      else if (path.endsWith("/application-access"))
        data = openApplicationStates(permissions);
      else if (path === "/staff/patients") data = [patient];
      else if (path === "/staff/patients/child") data = patient;
      else if (path === "/staff/patients/other-child")
        data = { ...patient, id: "other-child", name: "Other child" };
      else if (path === "/staff/dashboard")
        data = {
          counts: {},
          queue: [visit, ...(newRoom ? [otherVisit] : [])],
          room: newRoom
            ? {
                visitId: otherVisit.id,
                patientId: otherVisit.patientId,
                patientName: otherVisit.patientName,
              }
            : {
                visitId: visit.id,
                patientId: visit.patientId,
                patientName: visit.patientName,
                lifecycle: "closed",
              },
        };
      // Deliberately include a stale closed room row: presentation must still guard it.
      else if (path === "/staff/visits")
        data =
          newRoom && url.searchParams.get("status") === "in_room"
            ? [otherVisit]
            : [visit];
      else if (path === "/staff/records")
        data =
          url.searchParams.get("patientId") === "other-child" ||
          (url.searchParams.get("kind") &&
            url.searchParams.get("kind") !== "diagnosis")
            ? []
            : [record];
      else if (
        path === "/staff/records/diagnosis-record" &&
        request.method() === "PUT"
      ) {
        record = { ...record, body: request.postDataJSON().body, version: 3 };
        data = record;
      } else if (path === "/staff/clinical-master-data")
        data = {
          version: 1,
          value: {
            diagnoses: [
              { id: "cough", nameEn: "Cough", nameAr: "سعال", enabled: true },
            ],
          },
        };
      else if (path === "/staff/reception/intake-settings")
        data = { fields: [], visitTypes: [] };
      else if (path === "/staff/clinical-profiles") data = null;
      await route.fulfill({ json: { data } });
    });
    await page.goto("/staff/dashboard");
    await expect(page.locator(".doctor-home-room")).toBeVisible();
    await expect(page.locator(".doctor-home-room-row")).toHaveCount(0);
    await page.goto("/staff/patient-file");
    const search = page.getByRole("combobox", {
      name: ar ? "ابحث عن المريض أولًا" : "Find the patient first",
      exact: true,
    });
    await search.fill("Synthetic");
    await page.getByRole("option").first().click();
    await page
      .getByRole("tab", {
        name: ar ? "تفاصيل الزيارات" : "Visit details",
        exact: true,
      })
      .click();
    await expect(page.locator(".file-visit-options")).toContainText(
      ar ? "زيارة مغلقة" : "Closed visit",
    );
    await expect(page.locator(".file-visit-options")).toContainText(
      ar ? "بالغرفة" : "In room",
    );
    await page
      .getByRole("button", {
        name: ar ? "فتح الزيارة" : "Open visit",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(page.locator(".clinical-room-option")).toHaveCount(0);
    await expect(page.locator(".clinical-finish-action")).toHaveCount(0);
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .click();
    const form = page.locator(".encounter-form"),
      description = form.getByLabel(
        ar ? "الوصف التفصيلي" : "Detailed description",
        { exact: true },
      );
    await expect(description).toHaveValue("Prior diagnosis");
    await page
      .locator(".encounter-card")
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await description.fill("Corrected historical diagnosis");
    // A new entry and a reconnect may refresh room context, but cannot replace
    // the historical visit whose draft the doctor is correcting.
    newRoom = true;
    socket?.send(
      JSON.stringify({ action: "visit.room_entry", resource: otherVisit.id }),
    );
    await expect(
      page.locator(`.clinical-room-option[data-visit-id="${otherVisit.id}"]`),
    ).toBeVisible();
    await expect(description).toHaveValue("Corrected historical diagnosis");
    const beforeReconnect = connections;
    socket?.close({ code: 1012, reason: "Synthetic reconnect" });
    await expect.poll(() => connections).toBeGreaterThan(beforeReconnect);
    await expect(description).toHaveValue("Corrected historical diagnosis");
    await page
      .locator(".encounter-card")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      path: "/staff/records/diagnosis-record",
      body: {
        version: 2,
        body: { description: "Corrected historical diagnosis" },
      },
    });
    expect(reads.some((url) => url.includes("/visits?id=closed-visit"))).toBe(
      true,
    );
    expect(visit.lifecycle).toBe("closed");
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} finishing the consultation clears the selected patient and clinical forms`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    await page.addInitScript(
      (value) => localStorage.setItem("praxisrx-language", value),
      lang,
    );
    const permissions = ["patients.read", "clinical.read", "visits.finish"];
    const patient = {
      id: "room-child",
      name: "Room child",
      patientNumber: "2046",
      dob: "2020-01-01",
      version: 1,
    };
    const visit = {
      id: "room-visit",
      patientId: patient.id,
      patientName: patient.name,
      patientNumber: patient.patientNumber,
      status: "in_room",
      lifecycle: "open",
      arrivedAt: "2026-10-22T10:00:00Z",
      operatingDay: "2026-10-22",
      version: 1,
    };
    const finishes: unknown[] = [];
    await page.routeWebSocket("**/api/v1/staff/events", () => {});
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname.replace("/api/v1", "");
      let data: any = [];
      if (path === "/staff/visits/room-visit/finish") {
        finishes.push(request.postDataJSON());
        Object.assign(visit, { status: "post_consultation", version: 2 });
        data = { id: visit.id, status: visit.status, version: visit.version };
      } else if (path === "/setup") data = { required: false };
      else if (path === "/public/clinic")
        data = {
          clinic: { nameEn: "Synthetic clinic" },
          visitTypes: schedule.visitTypes,
          policies: [],
        };
      else if (path === "/staff/auth/me")
        data = {
          actor: {
            id: "doctor",
            name: "Synthetic doctor",
            portal: "staff",
            workspaceRole: "doctor",
            permissions,
            mustChangePassword: false,
          },
          csrf: "fixture",
        };
      else if (path.endsWith("/data-access"))
        data = { closed: false, version: 0, canClose: false, canOpen: false };
      else if (path.endsWith("/application-access"))
        data = openApplicationStates(permissions);
      else if (path === "/staff/patients/room-child") data = patient;
      else if (path === "/staff/dashboard")
        data = { counts: {}, room: null, queue: [] };
      else if (path === "/staff/visits")
        data =
          url.searchParams.get("status") === "in_room" &&
          visit.status !== "in_room"
            ? []
            : [{ ...visit }];
      else if (path === "/staff/reception/intake-settings")
        data = { fields: [], visitTypes: [] };
      else if (path === "/staff/clinical-profiles") data = null;
      await route.fulfill({ json: { data } });
    });
    await page.goto("/staff/clinical");
    await expect(
      page.locator(`.clinical-room-option[data-visit-id="${visit.id}"]`),
    ).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
    await expect(
      page.locator('.clinical-patient-summary[data-empty="true"]'),
    ).toHaveCount(0);
    await page.locator(".clinical-finish-action").click();
    await page
      .locator(".app-modal .reception-dialog-footer button.primary")
      .click();
    await expect.poll(() => finishes).toEqual([{ version: 1 }]);
    await expect(page.locator(".clinical-room-option")).toHaveCount(0);
    await expect(
      page.locator('.clinical-patient-summary[data-empty="true"]'),
    ).toBeVisible();
    await expect(page.locator(".clinical-context")).toHaveCount(0);
    await expect(page.locator("#clinical-tab-panel")).toHaveText(
      lang === "ar"
        ? "اختر مريضًا من قائمة المرضى بالغرفة لبدء الكشف."
        : "Select a patient from the patients in the room to start the consultation.",
    );
    await expect(page.locator(".clinical-workspace")).not.toContainText(
      patient.name,
    );
    await page
      .locator(".clinical-workflow-tabs")
      .getByRole("button", {
        name: lang === "ar" ? "التاريخ المرضى" : "Medical history",
        exact: true,
      })
      .click();
    await expect(page.locator("#clinical-tab-panel")).toHaveText(
      lang === "ar"
        ? "اختر مريضًا من قائمة المرضى بالغرفة لبدء الكشف."
        : "Select a patient from the patients in the room to start the consultation.",
    );
  });

for (const lang of ["ar", "en"] as const)
  for (const refresh of ["rollover", "reconnect"] as const)
    test(`${lang} workday closure clears the selected patient and clinical forms after ${refresh}`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      await page.addInitScript(
        (value) => localStorage.setItem("praxisrx-language", value),
        lang,
      );
      const permissions = ["patients.read", "clinical.read", "visits.finish"];
      const patient = {
        id: "room-child",
        name: "Room child",
        patientNumber: "2046",
        dob: "2020-01-01",
        version: 1,
      };
      const visit = {
        id: "room-visit",
        patientId: patient.id,
        patientName: patient.name,
        patientNumber: patient.patientNumber,
        status: "in_room",
        lifecycle: "open",
        arrivedAt: "2026-10-22T10:00:00Z",
        operatingDay: "2026-10-22",
        version: 1,
      };
      let closed = false,
        socket: WebSocketRoute | undefined;
      let releaseClosure = () => {};
      const closureGate = new Promise<void>((resolve) => {
        releaseClosure = resolve;
      });
      await page.routeWebSocket("**/api/v1/staff/events", (route) => {
        socket = route;
      });
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          path = url.pathname.replace("/api/v1", "");
        if (
          closed &&
          path === "/staff/visits" &&
          (refresh === "rollover"
            ? url.searchParams.get("status") === "in_room"
            : url.searchParams.get("status") !== "in_room")
        )
          await closureGate;
        let data: any = [];
        if (path === "/setup") data = { required: false };
        else if (path === "/public/clinic")
          data = {
            clinic: { nameEn: "Synthetic clinic" },
            visitTypes: schedule.visitTypes,
            policies: [],
          };
        else if (path === "/staff/auth/me")
          data = {
            actor: {
              id: "doctor",
              name: "Synthetic doctor",
              portal: "staff",
              workspaceRole: "doctor",
              permissions,
              mustChangePassword: false,
            },
            csrf: "fixture",
          };
        else if (path.endsWith("/data-access"))
          data = { closed: false, version: 0, canClose: false, canOpen: false };
        else if (path.endsWith("/application-access"))
          data = openApplicationStates(permissions);
        else if (path === "/staff/patients/room-child") data = patient;
        else if (path === "/staff/dashboard")
          data = { counts: {}, room: null, queue: [] };
        else if (path === "/staff/visits")
          data = closed
            ? url.searchParams.get("status") === "in_room"
              ? []
              : [
                  {
                    ...visit,
                    lifecycle: "closed",
                    closedAt: "2026-10-23T09:00:00Z",
                    version: 2,
                  },
                ]
            : [visit];
        else if (path === "/staff/reception/intake-settings")
          data = { fields: [], visitTypes: [] };
        else if (path === "/staff/clinical-profiles") data = null;
        await route.fulfill({ json: { data } });
      });
      await page.goto("/staff/clinical");
      await expect(
        page.locator(`.clinical-room-option[data-visit-id="${visit.id}"]`),
      ).toHaveAttribute("aria-pressed", "true", { timeout: 15000 });
      await expect(page.locator(".clinical-finish-action")).toHaveCount(1);
      closed = true;
      try {
        if (refresh === "rollover") {
          socket?.send(
            JSON.stringify({ action: "workday_rollover", resource: "workday" }),
          );
          // Closure details arrive first while the old room list is held.
          await expect(
            page.locator('.clinical-patient-summary[data-empty="true"]'),
          ).toBeVisible();
        } else {
          socket?.close({ code: 1012, reason: "Synthetic cutoff reconnect" });
          // The room empties before the selected visit's closure is returned.
          await expect(page.locator(".clinical-room-option")).toHaveCount(0);
        }
      } finally {
        releaseClosure();
      }
      await expect(page.locator(".clinical-room-option")).toHaveCount(0);
      await expect(page.locator(".clinical-finish-action")).toHaveCount(0);
      await expect(
        page.locator('.clinical-patient-summary[data-empty="true"]'),
      ).toBeVisible();
      await expect(page.locator(".clinical-context")).toHaveCount(0);
      await expect(page.locator("#clinical-tab-panel")).toHaveText(
        lang === "ar"
          ? "اختر مريضًا من قائمة المرضى بالغرفة لبدء الكشف."
          : "Select a patient from the patients in the room to start the consultation.",
      );
      await expect(page.locator(".clinical-workspace")).not.toContainText(
        patient.name,
      );
      await page
        .locator(".clinical-workflow-tabs")
        .getByRole("button", {
          name: lang === "ar" ? "التاريخ المرضى" : "Medical history",
          exact: true,
        })
        .click();
      await expect(page.locator("#clinical-tab-panel")).toHaveText(
        lang === "ar"
          ? "اختر مريضًا من قائمة المرضى بالغرفة لبدء الكشف."
          : "Select a patient from the patients in the room to start the consultation.",
      );
    });
