import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

// Keep the expected public directory independent of the implementation catalog.
const applicationIds = [
  "clinic",
  "hours",
  "visit-types",
  "registration-sources",
  "registration-policy",
  "payment-methods",
  "booking-capacity",
  "team",
  "roles",
  "security",
  "vitals",
  "growth-standards",
  "medications",
  "treatment-plans",
  "examination",
  "clinical-tabs",
  "medical-history",
  "vaccinations",
  "diagnoses",
  "investigations",
  "policies",
  "notifications",
  "portal-messages",
  "workflow-mode",
  "report-visits",
  "collections",
  "report-queue",
  "report-clinical",
  "print-templates",
  "backups-local",
  "backups-cloud",
  "recovery-package",
  "backup-export",
  "system-health",
  "internet-access",
];

const applicationChildren: Record<string, string[]> = {
  hours: [
    "Home",
    "Automatic Visit Closure",
    "Working Hours",
    "Clinic Holidays",
  ],
  clinic: ["Home", "Clinic Identity", "Clinic Services", "Address & Contacts"],
  team: ["Home", "Accounts & Access", "New Account"],
  vitals: ["Home", "Complaint", "Measurements & Vital Signs"],
  policies: ["Home", "Policy Versions", "New Policy Version"],
  notifications: ["Home", "Notification Settings", "Notification Log"],
};

const applicationSectionIds: Record<string, string[]> = {
  clinic: ["identity", "services", "contact"],
  hours: ["workday", "booking-hours", "holidays"],
  team: ["accounts", "new"],
  vitals: ["complaint", "measurements"],
  policies: ["versions", "new"],
};

const clinic = {
  nameAr: "عيادة الاختبار الاصطناعية",
  nameEn: "Synthetic clinic",
  physicianNameAr: "طبيب الاختبار",
  physicianNameEn: "Synthetic physician",
  sloganAr: "رعاية الطفل",
  sloganEn: "Child care",
  specialtyAr: "طب الأطفال",
  specialtyEn: "Pediatrics",
  address: "عنوان اصطناعي\nالطابق الأول",
  addressEn: "Synthetic address\nFirst floor",
  phone: "+201000000001",
  phones: [{ number: "+201000000001", kind: "mobile", label: "Reception" }],
  email: "before@example.test",
  mapsUrl: "https://maps.example.test/fixture",
  logo: "",
  services: [
    {
      nameAr: "متابعة الطفل",
      nameEn: "Child follow-up",
      enabled: true,
    },
  ],
  retainedClinicExtension: { enabled: true, value: "keep clinic extension" },
};

const schedule = {
  days: [0, 2],
  opens: "09:00",
  closes: "15:00",
  weeklyHours: [
    { day: 0, opens: "09:00", closes: "15:00" },
    { day: 2, opens: "10:00", closes: "16:00" },
  ],
  visitTypes: [
    {
      id: "consultation",
      nameAr: "كشف",
      nameEn: "Consultation",
      enabled: true,
      durationMinutes: 20,
      urgentDurationMinutes: 20,
      priceMinor: 25000,
      urgentPriceMinor: 30000,
      retainedVisitExtension: "keep visit extension",
    },
  ],
  dailyLimits: [
    {
      day: 0,
      normal: 10,
      urgent: 2,
      visitTypes: [{ visitType: "consultation", normal: 5, urgent: 1 }],
    },
    {
      day: 2,
      normal: 8,
      urgent: 1,
      visitTypes: [{ visitType: "consultation", normal: 4, urgent: 1 }],
    },
  ],
  portalLimits: {
    daily: 5,
    total: 12,
    visitTypes: [{ visitType: "consultation", daily: 3 }],
  },
  retainedScheduleExtension: { mode: "keep schedule extension" },
};

type Request = { path: string; method: string; body?: any; scope?: string };

async function administration(
  page: Page,
  options: {
    permissions?: string[];
    levels?: Record<string, number>;
    scopesConfigured?: boolean;
    role?: "doctor" | "assistant" | "admin";
    lang?: "ar" | "en";
    path?: string;
    medicationCatalog?: boolean;
    lockControls?: boolean;
    closedMedicine?: boolean;
    vitalsCatalog?: boolean;
    workflowMode?: {
      mode: "separate" | "combined";
      accounts: {
        administrators: number;
        staff: number;
        separate: number;
        combined: number;
      };
    };
  } = {},
) {
  await serveRegistrationBuild(page);
  const requests: Request[] = [];
  const workflowState =
    options.workflowMode && structuredClone(options.workflowMode);
  const settings: Record<string, any> = structuredClone({
    clinic,
    schedule,
    security: {
      sessionMinutes: 480,
      guardianSessionMinutes: 240,
      remoteStaffEnabled: false,
      remoteGuardianEnabled: false,
    },
    vitals: { fields: [] },
    paymentChannels: [],
    stock: { nearExpiryDays: 30 },
    refundPolicy: { requireSeparateApprover: true, instructions: "Fixture" },
    clinicalMasterData: {},
    "growth.optionalMetrics": [],
    _versions: { clinic: 7, schedule: 11, security: 2 },
  });
  if (options.medicationCatalog) {
    settings.clinicalMasterData = {
      medications: [
        {
          id: "medicine-a",
          nameAr: "دواء الاختبار",
          nameEn: "Test medicine",
          enabled: true,
          doses: [],
        },
      ],
    };
    settings._versions.clinicalMasterData = 4;
  }
  if (options.vitalsCatalog) {
    settings.vitals = {
      allowRoomEntryWithoutMeasurements: true,
      allowRoomEntryWithoutComplaint: false,
      retainedVitalsExtension: "keep shared setting metadata",
      fields: [
        {
          key: "chiefComplaint",
          nameAr: "الشكوى الرئيسية",
          nameEn: "Chief Complaint",
          type: "textarea",
          required: true,
        },
        {
          key: "height",
          nameAr: "الطول",
          nameEn: "Height",
          type: "number",
          unit: "cm",
          protected: true,
          defaultPosture: "standing",
        },
        {
          key: "temperature",
          nameAr: "الحرارة",
          nameEn: "Temperature",
          type: "number",
          unit: "°C",
          required: false,
          retainedFieldExtension: "keep field metadata",
        },
      ],
    };
    settings._versions.vitals = 7;
  }
  const lockStates = new Map<string, { closed: boolean; version: number }>();
  if (options.closedMedicine)
    lockStates.set(
      JSON.stringify([
        "setting-item",
        "clinicalMasterData",
        "medications/medicine-a",
      ]),
      { closed: true, version: 1 },
    );
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() : undefined;
    requests.push({
      path,
      method,
      body,
      scope: request.headers()["x-praxisrx-application"],
    });
    let data: unknown = [];
    if (path.endsWith("/data-access")) {
      const target =
        method === "POST"
          ? body
          : Object.fromEntries(new URL(request.url()).searchParams);
      const key = JSON.stringify([
        target.resourceType,
        target.resourceId,
        target.itemKey || "",
      ]);
      const prior = lockStates.get(key) || { closed: false, version: 0 };
      const state =
        method === "POST"
          ? { closed: body.closed, version: prior.version + 1 }
          : prior;
      if (method === "POST") lockStates.set(key, state);
      data = {
        ...state,
        canClose: !!options.lockControls && !state.closed,
        canOpen: !!options.lockControls && state.closed,
      };
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(options.permissions || ["*"]);
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = { clinic, policies: [], visitTypes: schedule.visitTypes };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "synthetic-staff",
          name: "Synthetic staff",
          portal: "staff",
          workspaceRole: options.role || "admin",
          permissions: options.permissions || ["*"],
          ...(workflowState ? { workflowMode: workflowState.mode } : {}),
          ...(options.levels ? { applicationLevels: options.levels } : {}),
          ...(options.scopesConfigured
            ? { applicationScopesConfigured: true, applicationScopes: {} }
            : {}),
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/staff/notification-settings"))
      data = {
        version: 1,
        policy: {
          schema: 2,
          enabled: true,
          portals: { staff: true, guardian: true },
          popup: true,
          sound: false,
          quiet: { enabled: false, start: "22:00", end: "08:00" },
          kinds: {},
        },
        kinds: [],
        serverNow: "2026-10-23T10:00:00Z",
      };
    else if (path.endsWith("/staff/workflow-mode")) {
      if (workflowState && method === "PUT") {
        workflowState.mode = body.mode;
        data = { mode: body.mode };
      } else
        data = workflowState || {
          mode: "separate",
          accounts: {
            administrators: 1,
            staff: 1,
            separate: 1,
            combined: 0,
          },
        };
    } else if (path.endsWith("/staff/settings/internet-access"))
      data = {
        version: 0,
        value: {
          mode: "single",
          staffEnabled: false,
          guardianEnabled: false,
          localPort: 9081,
        },
        status: {
          available: true,
          listener: "off",
          token: { configured: false },
          tunnel: {
            state: "off",
            connections: 0,
            restarts: 0,
            since: "2026-11-23T00:00:00Z",
          },
        },
        listener: "lan",
        canChange: true,
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (method === "PUT" && path.includes("/staff/settings/")) {
      const key = path.split("/").at(-1)!;
      settings[key] = body.section
        ? { ...settings[key], ...body.value }
        : body.value;
      settings._versions[key] = (settings._versions[key] || 0) + 1;
      data = { value: settings[key], version: settings._versions[key] };
    } else if (path.endsWith("/staff/dashboard"))
      data = {
        counts: { appointmentsToday: 0, waiting: 0 },
        queue: [],
        room: null,
      };
    else if (path.endsWith("/staff/permissions"))
      data = [
        "users.manage",
        "settings.manage",
        "patients.read",
        "clinical.read",
      ];
    else if (path.endsWith("/staff/users"))
      data = [
        {
          id: "fixture-doctor",
          name: "Synthetic doctor account",
          username: "fixture-doctor",
          portal: "staff",
          workspaceRole: "doctor",
          permissions: ["patients.read", "clinical.read"],
          enabled: true,
          version: 1,
        },
        {
          id: "fixture-administrator",
          name: "Synthetic administrator account",
          username: "fixture-administrator",
          portal: "staff",
          workspaceRole: "admin",
          permissions: ["users.manage"],
          enabled: true,
          version: 1,
        },
      ];
    else if (path.endsWith("/staff/holidays/availability"))
      data = {
        action: "receptionBooking",
        dayBasis: "workday",
        workdayConfigured: true,
        today: "2026-10-26",
        operatingDay: "2026-10-26",
        days: [],
      };
    else if (path.endsWith("/staff/stock"))
      data = {
        products: [],
        batches: [],
        containers: [],
        movements: [],
        alerts: [],
      };
    else if (path.endsWith("/staff/health"))
      data = { status: "ok", storage: {}, backups: {} };
    else if (path.endsWith("/staff/backups/r2")) data = { configured: false };
    await route.fulfill({ json: { data } });
  });
  await page.goto(options.path || "/staff/admin");
  await expect(page.locator("main")).toBeVisible();
  return { requests, settings };
}

function cards(page: Page) {
  return page.locator(".administration-tool[data-application-id]");
}

async function expectHeadingWithoutBreadcrumb(page: Page) {
  const header = page.locator(".administration-app-header");
  const heading = header.locator(".administration-app-title");
  await expect(heading).toBeVisible();
  await expect(header.locator(".administration-app-breadcrumb")).toHaveCount(0);
  await expect(header.locator(":scope > :first-child")).toHaveClass(
    /page-heading/,
  );
}

test("a working day can be saved with more than one period", async ({
  page,
}) => {
  const f = await administration(page, {
    lang: "ar",
    path: "/staff/admin/hours?section=booking-hours",
  });
  const content = page.locator(".administration-app-content");
  await content.getByRole("button", { name: "تعديل", exact: true }).click();
  const row = content.locator(".clinic-hours-row.is-open").first();
  await row.locator('input[type="time"]').nth(0).fill("09:00");
  await row.locator('input[type="time"]').nth(1).fill("12:00");
  await row.getByRole("button", { name: /^إضافة فترة/ }).click();
  await row.locator('input[type="time"]').nth(2).fill("11:00");
  await row.locator('input[type="time"]').nth(3).fill("21:00");
  const save = content.getByRole("button", { name: /^حفظ/ });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("متداخلة أو متصلة");
  expect(f.requests.filter((r) => r.method === "PUT")).toEqual([]);
  await row.locator('input[type="time"]').nth(2).fill("17:00");
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/working-periods/${width}.png`,
      fullPage: true,
    });
  }
  await save.click();
  await expect
    .poll(() => f.requests.filter((r) => r.method === "PUT").length)
    .toBe(1);
  const saved = f.requests.find((r) => r.method === "PUT")!.body.value;
  const { day } = saved.weeklyHours[0];
  expect(saved.weeklyHours.slice(0, 2)).toEqual([
    { day, opens: "09:00", closes: "12:00" },
    { day, opens: "17:00", closes: "21:00" },
  ]);
  await expect(row.locator('input[type="time"]')).toHaveCount(4);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} working hours uses the section title without a repeated editor heading`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const label = ar ? "مواعيد العمل" : "Working Hours";
    await administration(page, { lang, path: "/staff/admin/hours" });
    await expect(
      page.locator(".administration-sections-grid .administration-tool strong"),
    ).toContainText([label]);
    await page
      .locator(".administration-app-navigation")
      .getByRole("button", { name: label, exact: true })
      .click();
    await expect(page).toHaveURL(/\/hours\?section=booking-hours$/);
    const content = page.locator(".administration-app-content");
    await expect(
      page
        .locator(".administration-app-navigation")
        .locator('[aria-current="page"]'),
    ).toHaveText(label);
    await expect(content.locator(".admin-section-heading")).toHaveCount(0);
    await expect(content.locator(".clinic-hours-row")).toHaveCount(7);
    await expect(content.locator('input[type="checkbox"]')).toHaveCount(7);
    await expect(content.locator('input[type="time"]')).toHaveCount(14);
    const edit = content.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await expect(edit).toBeEnabled();
    const openDay = content.locator(".clinic-hours-row.is-open").first();
    const closedDay = content.locator(".clinic-hours-row").filter({
      has: page.getByRole("checkbox", {
        name: ar ? "الأربعاء" : "Wednesday",
        exact: true,
      }),
    });
    await expect(openDay.locator(".admin-status")).toHaveText(
      ar ? "يوم عمل" : "Open",
    );
    await expect(closedDay.locator(".admin-status")).toHaveText(
      ar ? "مغلق" : "Closed",
    );
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 950 });
      await expectHeadingWithoutBreadcrumb(page);
      for (const row of [openDay, closedDay]) {
        const day = (await row
          .locator(".clinic-hours-day > span")
          .first()
          .boundingBox())!;
        const badge = (await row.locator(".admin-status").boundingBox())!;
        expect(badge.y + badge.height / 2).toBeCloseTo(day.y + day.height / 2);
        if (ar) expect(badge.x + badge.width).toBeLessThan(day.x);
        else expect(badge.x).toBeGreaterThan(day.x + day.width);
      }
    }
    await edit.click();
    await closedDay.getByRole("checkbox").check();
    await expect(closedDay.locator(".admin-status")).toHaveText(
      ar ? "يوم عمل" : "Open",
    );
    await content
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} vitals application has a home with icon sections and direct navigation`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await administration(page, {
      lang,
      path: "/staff/admin/vitals",
      vitalsCatalog: true,
    });
    const navigation = page.locator(".administration-app-navigation");
    const measurements = ar
      ? "القياسات والعلامات الحيوية"
      : "Measurements & Vital Signs";
    const complaint = ar ? "الشكوى" : "Complaint";
    await expect(navigation.getByRole("button")).toHaveText([
      ar ? "الرئيسية" : "Home",
      complaint,
      measurements,
    ]);
    await expect(
      navigation
        .getByRole("button", { name: complaint, exact: true })
        .locator("svg.lucide-clipboard-list"),
    ).toBeVisible();
    await expect(
      navigation
        .getByRole("button", { name: measurements, exact: true })
        .locator("svg.lucide-heart-pulse"),
    ).toBeVisible();
    await expect(
      page.locator(".administration-sections-grid .administration-tool strong"),
    ).toHaveText([complaint, measurements]);
    await expect(page.locator("main form")).toHaveCount(0);
    expect(
      f.requests.filter((r) => r.path === "/api/v1/staff/settings"),
    ).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page
      .locator(".administration-application")
      .screenshot({ path: test.info().outputPath(`vitals-home-${lang}.png`) });
    await page
      .locator(".administration-sections-grid")
      .getByRole("button", { name: new RegExp(complaint) })
      .click();
    await expect(page).toHaveURL(/\/admin\/vitals\?section=complaint$/);
    await expect(page.locator(".vitals-settings-form")).toBeVisible();
    await expect(page.locator(".vitals-settings-tabs")).toHaveCount(0);
    await navigation
      .getByRole("button", { name: measurements, exact: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/vitals\?section=measurements$/);
    await expect(page.locator(".vitals-settings-option strong")).toHaveText(
      ar ? "الحرارة" : "Temperature",
    );
    await page.reload();
    await expect(page.locator(".vitals-settings-option strong")).toHaveText(
      ar ? "الحرارة" : "Temperature",
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/vitals\?section=complaint$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/vitals$/);
    await expect(page.locator("main form")).toHaveCount(0);
    expect(f.requests.filter((r) => r.method === "PUT")).toEqual([]);
  });

  test(`${lang} vitals sections retain a shared edit draft and save both sections together`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await administration(page, {
      lang,
      path: "/staff/admin/vitals?section=measurements",
      vitalsCatalog: true,
    });
    const original = structuredClone(f.settings.vitals);
    const navigation = page.locator(".administration-app-navigation");
    const editor = page.locator(".vitals-settings");
    await editor.locator(".vitals-settings-option").first().click();
    await editor
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await editor.locator('[name="nameEn"]').fill("Edited temperature");
    await navigation
      .getByRole("button", {
        name: ar ? "الشكوى" : "Complaint",
        exact: true,
      })
      .click();
    await editor.locator('[name="nameEn"]').fill("Edited chief complaint");
    await navigation
      .getByRole("button", {
        name: ar ? "القياسات والعلامات الحيوية" : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await expect(editor.locator('[name="nameEn"]')).toHaveValue(
      "Edited temperature",
    );
    await editor.locator('[name="nameEn"]').fill("");
    await navigation
      .getByRole("button", {
        name: ar ? "الشكوى" : "Complaint",
        exact: true,
      })
      .click();
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/vitals\?section=measurements$/);
    await expect(editor.getByRole("alert")).toBeVisible();
    await editor.locator('[name="nameEn"]').fill("Edited temperature");
    await editor
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(
        () =>
          f.requests.filter(
            (r) => r.method === "PUT" && r.path.endsWith("/settings/vitals"),
          ).length,
      )
      .toBe(1);
    const write = f.requests.find(
      (r) => r.method === "PUT" && r.path.endsWith("/settings/vitals"),
    )!;
    expect(write.body).toEqual({
      version: 7,
      value: {
        ...original,
        fields: [
          { ...original.fields[0], nameEn: "Edited chief complaint" },
          original.fields[1],
          { ...original.fields[2], nameEn: "Edited temperature" },
        ],
      },
    });
  });
}

test("fixed measurement requirements and comparison toggles save and reload", async ({
  page,
}) => {
  const f = await administration(page, {
    lang: "ar",
    path: "/staff/admin/vitals?section=measurements",
    vitalsCatalog: true,
  });
  const editor = page.locator(".vitals-settings");
  await editor.locator(".vitals-settings-option").first().click();
  const fixedCard = editor.locator(".vitals-system-card").filter({
    has: page.getByRole("heading", { name: "الطول", exact: true }),
  });
  const openHeight = () =>
    fixedCard.getByRole("button", { name: "عرض التفاصيل" }).click();
  const dialog = page.getByRole("dialog", { name: "الطول", exact: true });
  const closeHeight = () =>
    dialog.getByRole("button", { name: "تم", exact: true }).click();
  const height = dialog.getByRole("switch", {
    name: "إظهار الطول في مقارنة القياسات",
  });
  const requireHeight = dialog.getByRole("switch", {
    name: "إلزام قياس الطول",
  });
  const temperature = editor.getByRole("switch", {
    name: "إظهار الحرارة في مقارنة القياسات",
  });
  await expect(fixedCard.getByRole("switch")).toHaveCount(0);
  await openHeight();
  await expect(
    dialog
      .locator('[data-detail="requirement"] + [data-detail="comparison"]')
      .getByRole("switch"),
  ).toBeChecked();
  await expect(height).toBeDisabled();
  await expect(requireHeight).not.toBeChecked();
  await expect(requireHeight).toBeDisabled();
  await closeHeight();
  await expect(temperature).toBeChecked();
  await editor.getByRole("button", { name: "تعديل", exact: true }).click();
  await openHeight();
  await height.uncheck();
  await requireHeight.check();
  await closeHeight();
  await temperature.uncheck();
  await editor.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect
    .poll(() =>
      f.settings.vitals.fields.map(
        (field: { excludeFromComparison?: boolean }) =>
          field.excludeFromComparison,
      ),
    )
    .toEqual([undefined, true, true]);
  expect(f.settings.vitals.fields[1].required).toBe(true);
  await page.reload();
  await openHeight();
  await expect(height).not.toBeChecked();
  await expect(requireHeight).toBeChecked();
  await closeHeight();
  await editor.locator(".vitals-settings-option").first().click();
  await expect(temperature).not.toBeChecked();
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administration enables and disables the guardian portal without changing remote access or session settings`, async ({
    page,
  }) => {
    const f = await administration(page, {
      lang,
      path: "/staff/admin/security",
    });
    const control = page.getByLabel(
      lang === "ar" ? "تشغيل بوابة ولي الأمر" : "Enable Guardian Portal",
      { exact: true },
    );
    await expect(
      page.getByLabel(lang === "ar" ? "حالة الرسائل" : "Messages Status", {
        exact: true,
      }),
    ).toHaveCount(0);
    const portalForm = page.locator("form").filter({ has: control });
    await expect(control).toHaveValue("false");
    await portalForm
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await control.selectOption("true");
    await portalForm
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect
      .poll(() => f.settings.security.guardianPortalEnabled)
      .toBe(true);
    expect(f.settings.security).toMatchObject({
      sessionMinutes: 480,
      guardianSessionMinutes: 240,
      remoteStaffEnabled: false,
      remoteGuardianEnabled: false,
    });
    await expect(control).toHaveValue("true");
    await portalForm
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await control.selectOption("false");
    await portalForm
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect
      .poll(() => f.settings.security.guardianPortalEnabled)
      .toBe(false);
    expect(
      f.requests
        .filter(
          (r) =>
            r.path === "/api/v1/staff/settings/security" && r.method === "PUT",
        )
        .map((r) => r.body.value.guardianPortalEnabled),
    ).toEqual([true, false]);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administration controls guardian portal messages from the portal-messages app`, async ({
    page,
  }) => {
    const f = await administration(page, {
      lang,
      path: "/staff/admin/portal-messages",
    });
    const ar = lang === "ar";
    await expect(
      page.getByLabel(
        ar ? "تشغيل بوابة ولي الأمر" : "Enable Guardian Portal",
        { exact: true },
      ),
    ).toHaveCount(0);
    const mode = page.getByLabel(ar ? "حالة الرسائل" : "Messages Status", {
      exact: true,
    });
    const form = page.locator("form").filter({ has: mode });
    await expect(mode).toHaveValue("enabled");
    // guardianMessages is initially absent, so the form starts unlocked for first creation.
    await form
      .getByLabel(ar ? "الرسائل الصوتية" : "Voice Messages", { exact: true })
      .selectOption("false");
    await form
      .getByLabel(ar ? "مواعيد الإرسال" : "Sending Hours", { exact: true })
      .selectOption("true");
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(() => f.settings.security.guardianMessages)
      .toEqual({
        mode: "enabled",
        photos: true,
        files: true,
        voice: false,
        workingHoursOnly: true,
      });
    expect(f.settings.security).toMatchObject({
      sessionMinutes: 480,
      guardianSessionMinutes: 240,
    });

    await form
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await mode.selectOption("disabled");
    await expect(
      form.getByLabel(ar ? "إرسال الصور" : "Send Photos", { exact: true }),
    ).toBeDisabled();
    await form
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(() => f.settings.security.guardianMessages?.mode)
      .toBe("disabled");
    // Restricted modes keep the saved attachment and hours choices.
    expect(f.settings.security.guardianMessages).toMatchObject({
      voice: false,
      workingHoursOnly: true,
    });
  });
}

test("portal-messages and security admit only their own scoped grants", async ({
  page,
}) => {
  const pmFixture = await administration(page, {
    levels: { "portal-messages": 3 },
    scopesConfigured: true,
  });
  await expect(application(page, "portal-messages")).toBeVisible();
  await expect(application(page, "security")).toHaveCount(0);
  await application(page, "portal-messages").click();
  await expect(page).toHaveURL(/\/staff\/admin\/portal-messages$/);
  const mode = page.getByLabel("Messages Status", { exact: true });
  const form = page.locator("form").filter({ has: mode });
  await mode.selectOption("readOnly");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => pmFixture.settings.security.guardianMessages?.mode)
    .toBe("readOnly");
  expect(
    pmFixture.requests
      .filter(
        (r) =>
          r.path === "/api/v1/staff/settings/security" && r.method === "PUT",
      )
      .map((r) => r.scope),
  ).toEqual(["administration/portal-messages"]);
  expect(pmFixture.settings.security).toMatchObject({
    sessionMinutes: 480,
    guardianSessionMinutes: 240,
  });

  await administration(page, {
    levels: { security: 3 },
    scopesConfigured: true,
  });
  await expect(application(page, "security")).toBeVisible();
  await expect(application(page, "portal-messages")).toHaveCount(0);
});

function application(page: Page, id: string) {
  return page.locator(`.administration-tool[data-application-id="${id}"]`);
}

function protectedRequests(requests: Request[]) {
  return requests.filter((request) =>
    /\/staff\/(?:settings|users|permissions|policies|payments|charges|refunds|register|stock|reports|print-templates|growth-packs|backups|health)(?:\/|$)/.test(
      request.path,
    ),
  );
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} clicking the medicine status cell opens its details without saving`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1440 : 390, height: 950 });
    const fixture = await administration(page, {
      lang,
      medicationCatalog: true,
    });
    fixture.settings.clinicalMasterData.medications.push({
      id: "medicine-b",
      nameAr: "الدواء الثاني",
      nameEn: "Second medicine",
      enabled: false,
      doses: [
        {
          id: "dose-b",
          nameAr: "جرعة الاختبار",
          nameEn: "Test dose",
          enabled: true,
        },
      ],
    });
    await page.goto("/staff/admin/medications");
    const catalog = page.locator(".medication-catalog-list");
    const details = page.locator(".medication-definition");
    const englishName = details.getByRole("textbox", {
      name: ar ? "الاسم بالإنجليزية" : "English Name",
      exact: true,
    });
    const add = page.getByRole("button", {
      name: ar ? "إضافة دواء" : "Add Medicine",
      exact: true,
    });
    await expect(add).toBeVisible();
    const toolbar = await page
      .locator(".medication-builder .admin-toolbar")
      .boundingBox();
    const addBounds = await add.boundingBox();
    expect(addBounds!.x).toBeCloseTo(toolbar!.x, 0);
    expect(addBounds!.width).toBeCloseTo(toolbar!.width, 0);
    const order = catalog.getByRole("columnheader", {
      name: ar ? "الترتيب" : "Order",
      exact: true,
    });
    await expect(order).toHaveCSS("text-align", "center");
    await catalog.locator("tbody tr").nth(1).getByRole("cell").last().click();
    await expect(
      details.getByRole("heading", {
        name: ar ? "الدواء الثاني" : "Second medicine",
        exact: true,
      }),
    ).toBeVisible({ timeout: 5000 });
    await expect(englishName).toHaveValue("Second medicine");
    await expect(
      details.getByLabel(ar ? "الاسم بالإنجليزية 1" : "English Name 1", {
        exact: true,
      }),
    ).toHaveValue("Test dose");

    const first = catalog.getByRole("button", {
      name: ar ? "دواء الاختبار" : "Test medicine",
      exact: true,
    });
    await first.press("Enter");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(englishName).toHaveValue("Test medicine");
    await page
      .locator(".medication-form-actions")
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await catalog
      .locator("tbody tr")
      .nth(1)
      .locator(".medication-order-controls button")
      .first()
      .click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(englishName).toHaveValue("Test medicine");
    expect(fixture.requests.filter(({ method }) => method === "PUT")).toEqual(
      [],
    );
  });
}

for (const { lang, width } of [
  { lang: "ar", width: 1440 },
  { lang: "en", width: 390 },
] as const) {
  test(`clinical catalog add buttons fill the list width: ${lang} ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const { settings } = await administration(page, {
      lang,
      vitalsCatalog: true,
    });
    settings._versions.clinicalMasterData = 1;
    const catalogs = [
      ["vaccinations", "إضافة جرعة", "Add Dose"],
      ["vitals?section=measurements", "إضافة قياس", "Add Measurement"],
      ["examination", "إضافة بند", "Add Field"],
      ["medical-history", "إضافة بند", "Add Field"],
      ["investigations", "إضافة فحص", "Add Investigation"],
    ];
    for (const [path, arabic, english] of catalogs) {
      await page.goto(`/staff/admin/${path}`);
      const actions = page.locator(".admin-record-list-actions");
      const add = actions.getByRole("button", {
        name: lang === "ar" ? arabic : english,
        exact: true,
      });
      await expect(add).toBeVisible();
      const listBounds = (await actions.boundingBox())!;
      const buttonBounds = (await add.boundingBox())!;
      expect
        .soft(Math.abs(buttonBounds.x - listBounds.x), path)
        .toBeLessThan(1);
      expect
        .soft(Math.abs(buttonBounds.width - listBounds.width), path)
        .toBeLessThan(1);
    }
  });
}

for (const scenario of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 320, theme: "light" },
] as const)
  test(`shared toggle styling across settings: ${scenario.lang} ${scenario.width}px ${scenario.theme}`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: scenario.width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      scenario.theme,
    );
    const f = await administration(page, {
      lang: scenario.lang,
      medicationCatalog: true,
      vitalsCatalog: true,
    });
    f.settings.clinicalMasterData.investigations = [
      {
        id: "test-cbc",
        nameAr: "سي بي سي",
        nameEn: "CBC",
        category: "laboratory",
        enabled: true,
      },
    ];
    f.settings.clinicalMasterData.diagnoses = [
      {
        id: "test-diagnosis",
        nameAr: "تشخيص الاختبار",
        nameEn: "Test diagnosis",
        enabled: true,
      },
    ];
    for (const path of [
      "visit-types",
      "clinic?section=services",
      "hours?section=booking-hours",
      "medications",
      "investigations",
      "diagnoses",
      "notifications?section=settings",
      "vitals?section=complaint",
    ]) {
      await page.goto(`/staff/admin/${path}`);
      if (path === "visit-types")
        await page.locator(".visit-type-select").first().click();
      const toggle = page.locator('input[type="checkbox"]').first();
      await expect(toggle).toBeVisible({ timeout: 20000 });
      const style = await toggle.evaluate((input: HTMLInputElement) => {
        const track = getComputedStyle(input);
        const thumb = getComputedStyle(input, "::after");
        const label = getComputedStyle(input.parentElement!);
        return {
          width: input.getBoundingClientRect().width,
          height: input.getBoundingClientRect().height,
          appearance: track.appearance,
          thumbWidth: parseFloat(thumb.width),
          thumbHeight: parseFloat(thumb.height),
          labelWidth: input.parentElement!.getBoundingClientRect().width,
          labelHeight: input.parentElement!.getBoundingClientRect().height,
          borderStyle: label.borderStyle,
          radius: parseFloat(label.borderRadius),
        };
      });
      expect(style, path).toMatchObject({
        width: 44,
        height: 26,
        appearance: "none",
        thumbWidth: 20,
        thumbHeight: 20,
        borderStyle: "solid",
      });
      expect(style.labelHeight, path).toBeGreaterThanOrEqual(44);
      expect(style.radius, path).toBeGreaterThan(0);
      if (["visit-types", "investigations", "diagnoses"].includes(path))
        expect(style.labelWidth, path).toBeLessThan(180);
      if (path === "visit-types") {
        await expect(toggle).toBeDisabled();
        await page
          .getByRole("button", {
            name: scenario.lang === "ar" ? "تعديل" : "Edit",
            exact: true,
          })
          .first()
          .click();
        await expect(toggle).toBeEnabled();
        const original = await toggle.isChecked();
        const originalBackground = await toggle.evaluate(
          (input) => getComputedStyle(input.parentElement!).backgroundColor,
        );
        await toggle.focus();
        await toggle.press("Space");
        await expect(toggle).toBeChecked({ checked: !original });
        await expect
          .poll(() =>
            toggle.evaluate(
              (input) => getComputedStyle(input.parentElement!).backgroundColor,
            ),
          )
          .not.toBe(originalBackground);
        expect(
          await toggle.evaluate((input) =>
            parseFloat(getComputedStyle(input.parentElement!).outlineWidth),
          ),
        ).toBeGreaterThanOrEqual(2);
        await toggle.press("Space");
        await expect(toggle).toBeChecked({ checked: original });
        await expect
          .poll(() =>
            toggle.evaluate(
              (input) => getComputedStyle(input.parentElement!).backgroundColor,
            ),
          )
          .toBe(originalBackground);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        path,
      ).toBe(true);
      await toggle.locator("..").screenshot({
        path: test
          .info()
          .outputPath(`toggle-${path.split("?")[0]}-${scenario.lang}.png`),
      });
    }
    expect(f.requests.filter((request) => request.method !== "GET")).toEqual(
      [],
    );
  });

test("the authorized administration directory contains exactly 35 applications in six groups", async ({
  page,
}) => {
  const { requests } = await administration(page);
  await expect(cards(page)).toHaveCount(applicationIds.length);
  await expect(page.locator(".administration-group")).toHaveCount(6);
  const ids = await cards(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-application-id")),
  );
  expect(ids.slice().sort()).toEqual(applicationIds.slice().sort());
  expect(new Set(ids).size).toBe(applicationIds.length);
  await expect(page.getByRole("banner")).toContainText("Synthetic clinic");
  await expect(page.getByRole("banner")).toContainText(
    "Administration Workspace",
  );
  await expect(page.locator(".sidebar, .sidebar-overlay")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Menu", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Return to My Workspace", exact: true }),
  ).toHaveCount(0);
  expect(protectedRequests(requests)).toEqual([]);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administration heading shows the workspace subtitle and today's date`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await administration(page, { lang });
    const heading = page.locator(
      "main .workspace-page-heading:has(h1):visible",
    );
    await expect(heading.locator("h1")).toHaveText(
      ar ? "مساحة الإدارة" : "Administration",
    );
    const date = heading.locator(".administration-heading-date");
    await expect(
      heading.locator(".page-heading-actions .administration-heading-date"),
    ).toHaveCount(1);
    await expect(date).toHaveText(
      new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-GB-u-nu-latn", {
        dateStyle: "full",
        timeZone: "Africa/Cairo",
      }).format(new Date()),
    );
    await expect(date.locator("svg")).toBeVisible();
    await expect(heading.locator(".page-heading-eyebrow")).toHaveCount(0);
    const dateBox = (await date.boundingBox())!;
    const titleBox = (await heading.locator("h1").boundingBox())!;
    if (ar) expect(dateBox.x + dateBox.width).toBeLessThan(titleBox.x);
    else expect(dateBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    await expect(heading.locator(".page-heading-description")).toHaveText(
      ar
        ? "أدر تطبيقات العيادة وإعداداتها وصلاحيات الفريق من مكان واحد."
        : "Manage clinic applications, settings and team permissions in one place.",
    );
  });
}

test("directory search filters applications and clearing it restores the full directory", async ({
  page,
}) => {
  await administration(page);
  const search = page.getByRole("searchbox", {
    name: "Search Applications",
    exact: true,
  });
  await search.fill("portal");
  await expect(application(page, "booking-capacity")).toBeVisible();
  expect(await cards(page).count()).toBeLessThan(applicationIds.length);
  await expect(application(page, "print-templates")).toHaveCount(0);
  await search.fill("synthetic-no-matching-application");
  await expect(cards(page)).toHaveCount(0);
  await search.fill("");
  await expect(cards(page)).toHaveCount(applicationIds.length);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} retired financial administration links return home without loading financial resources`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const { requests } = await administration(page, { lang });
    await expect(page.locator("#administration-group-finance")).toHaveCount(0);
    await expect(application(page, "visit-types")).toBeVisible();
    const search = page.getByRole("searchbox", {
      name: lang === "ar" ? "البحث في تطبيقات الإدارة" : "Search Applications",
      exact: true,
    });
    await search.fill(lang === "ar" ? "الإدارة المالية" : "financial");
    await expect(cards(page)).toHaveCount(0);
    requests.length = 0;
    for (const path of [
      "payment-channels",
      "payments",
      "charges",
      "refunds",
      "refund-policy",
      "report-finance",
      "finance",
      "settings?section=paymentChannels",
      "settings?section=refundPolicy",
    ]) {
      await page.goto(`/staff/admin/${path}`);
      await expect(page.locator(".administration-home")).toBeVisible({
        timeout: 15000,
      });
      await expect(page).toHaveURL(/\/staff\/admin$/);
      await expect(cards(page)).toHaveCount(applicationIds.length);
    }
    expect(protectedRequests(requests)).toEqual([]);
    await page.reload();
    await expect(page).toHaveURL(/\/staff\/admin$/);
    await expect(cards(page)).toHaveCount(applicationIds.length);
  });
}

test("every directory card opens its own canonical application", async ({
  page,
}) => {
  test.setTimeout(120000);
  await administration(page);
  const directoryIds = await cards(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-application-id")!),
  );
  expect(directoryIds.length).toBeGreaterThan(0);
  for (const id of directoryIds) {
    const title = await application(page, id).locator("strong").innerText();
    await application(page, id).click();
    await expect(page).toHaveURL(new RegExp(`/staff/admin/${id}$`));
    await expect(page.locator(".administration-app-header")).toBeVisible();
    await expectHeadingWithoutBreadcrumb(page);
    await expect(
      page.locator(".administration-app-header").getByRole("heading", {
        name: title,
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator(".administration-home")).toHaveCount(0);
    await expect(page.locator(".sidebar, .sidebar-overlay")).toHaveCount(0);
    const navigation = page.locator(".administration-app-navigation");
    if (applicationChildren[id]) {
      await expect(navigation).toBeVisible();
      await expect(navigation.getByRole("button")).toHaveText(
        applicationChildren[id],
      );
      await expect(page.locator("main form")).toHaveCount(0);
    } else await expect(navigation).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/staff\/admin$/);
    await expect(cards(page)).toHaveCount(directoryIds.length);
  }
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} retired inventory administration links return home without loading inventory resources`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const { requests } = await administration(page, { lang });
    await expect(page.locator("#administration-group-stock")).toHaveCount(0);
    const search = page.getByRole("searchbox", {
      name: lang === "ar" ? "البحث في تطبيقات الإدارة" : "Search Applications",
      exact: true,
    });
    await search.fill(lang === "ar" ? "المخزون" : "inventory");
    await expect(cards(page)).toHaveCount(0);
    requests.length = 0;
    for (const path of [
      "products",
      "stock-receipts",
      "containers",
      "stock-reconciliation",
      "stock-movements",
      "expiry-alerts",
      "report-stock",
      "stock",
      "settings?section=stock",
    ]) {
      await page.goto(`/staff/admin/${path}`);
      await expect(page.locator(".administration-home")).toBeVisible({
        timeout: 15000,
      });
      await expect(page).toHaveURL(/\/staff\/admin$/);
      await expect(cards(page)).toHaveCount(applicationIds.length);
    }
    expect(protectedRequests(requests)).toEqual([]);
    await page.reload();
    await expect(page).toHaveURL(/\/staff\/admin$/);
    await expect(cards(page)).toHaveCount(applicationIds.length);
  });
}

test("clinic navigation exposes only its own children and browser back restores each location", async ({
  page,
}) => {
  await administration(page);
  await application(page, "clinic").click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic$/);
  const sections = page.getByRole("navigation", { name: / sections$/ });
  await expect(sections.getByRole("button")).toHaveText([
    "Home",
    "Clinic Identity",
    "Clinic Services",
    "Address & Contacts",
  ]);
  await sections
    .getByRole("button", { name: "Address & Contacts", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=contact$/);
  await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
  await expect(page.locator('input[name="nameAr"]')).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Daily Booking Limits" }),
  ).toHaveCount(0);
  await sections
    .getByRole("button", { name: "Clinic Identity", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=identity$/);
  await expect(page.locator('input[name="nameEn"]')).toHaveValue(clinic.nameEn);
  await expect(page.locator('input[name="email"]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=contact$/);
  await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(cards(page)).toHaveCount(applicationIds.length);
});

test("opening an application from the bottom of the directory starts at its header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await administration(page);
  await application(page, "print-templates").click();
  await expect(page).toHaveURL(/\/staff\/admin\/print-templates$/);
  await expect(page.locator(".administration-app-header")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("a contact-only clinic save retains identity, services and hidden extension fields", async ({
  page,
}) => {
  const { requests, settings } = await administration(page, {
    permissions: ["settings.manage"],
    path: "/staff/admin/clinic?section=contact",
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('input[name="email"]').fill("after@example.test");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => requests.filter((request) => request.method === "PUT").length)
    .toBe(1);
  const saved = requests.find((request) => request.method === "PUT")!;
  expect(saved.path).toBe("/api/v1/staff/settings/clinic");
  expect(saved.body.version).toBe(7);
  expect(saved.body.section).toBe("contact");
  expect(saved.body.value).toEqual({
    address: clinic.address,
    addressEn: clinic.addressEn,
    mapsUrl: clinic.mapsUrl,
    phone: clinic.phone,
    phones: clinic.phones,
    email: "after@example.test",
    emails: ["after@example.test"],
  });
  expect(settings.clinic).toEqual({
    ...clinic,
    email: "after@example.test",
    emails: ["after@example.test"],
  });
  await page.reload();
  await expect(page.locator('input[name="email"]')).toHaveValue(
    "after@example.test",
  );
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} booking capacity edits daily and portal limits on one screen`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const ar = lang === "ar";
    const { requests, settings } = await administration(page, {
      lang,
      levels: { "booking-capacity": 5 },
      scopesConfigured: true,
    });
    const button = (arabic: string, english: string) =>
      page.getByRole("button", { name: ar ? arabic : english, exact: true });
    const puts = () => requests.filter((request) => request.method === "PUT");
    const portalDaily = page.getByRole("spinbutton", {
      name: ar
        ? "الحد اليومي لجميع حجوزات البوابة"
        : "Daily Limit for All Portal Bookings",
      exact: true,
    });
    const sundayNormal = page.getByRole("spinbutton", {
      name: ar
        ? "الحد اليومي للزيارات العادية يوم الأحد"
        : "Sunday daily normal limit",
      exact: true,
    });
    await application(page, "booking-capacity").click();
    await expect(page.locator(".administration-app-navigation")).toHaveCount(0);
    await expect(page.locator(".daily-capacity-sidebar")).toBeVisible();
    await expect(portalDaily).toBeDisabled();
    await button("الأحد", "Sunday").click();
    await button("تعديل", "Edit").click();
    await expect(
      button("تعديل حدود البوابة", "Edit Portal Limits"),
    ).toBeDisabled();
    await sundayNormal.fill("14");
    await button("حفظ", "Save").click();
    await expect.poll(() => puts().length).toBe(1);
    await button("تعديل حدود البوابة", "Edit Portal Limits").click();
    await expect(portalDaily).toBeFocused();
    await expect(button("تعديل", "Edit")).toBeDisabled();
    await portalDaily.fill("0");
    await button("حفظ حدود البوابة", "Save Portal Limits").click();
    await expect.poll(() => puts().length).toBe(2);
    expect(puts().map((request) => request.scope)).toEqual([
      "administration/booking-capacity",
      "administration/booking-capacity",
    ]);
    // The second save builds on the first instead of conflicting with it.
    expect(puts().map((request) => request.body.version)).toEqual([11, 12]);
    expect(settings.schedule).toEqual({
      ...schedule,
      dailyLimits: [
        { ...schedule.dailyLimits[0], normal: 14 },
        schedule.dailyLimits[1],
      ],
      portalLimits: { ...schedule.portalLimits, daily: 0 },
    });
    await page.reload();
    await expect(portalDaily).toHaveValue("0");
    await button("الأحد", "Sunday").click();
    await expect(sundayNormal).toHaveValue("14");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 950 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
  });

for (const level of [1, 3])
  test(`booking capacity level ${level} applies to daily and portal limits`, async ({
    page,
  }) => {
    await administration(page, {
      levels: { "booking-capacity": level },
      path: "/staff/admin/booking-capacity",
    });
    await page.getByRole("button", { name: "Sunday", exact: true }).click();
    for (const name of ["Edit", "Edit Portal Limits"]) {
      const edit = page.getByRole("button", { name, exact: true });
      if (level === 3) await expect(edit).toBeEnabled();
      else await expect(edit).toBeDisabled();
    }
  });

for (const old of [
  "daily-capacity",
  "portal-capacity",
  "booking-capacity?section=portal",
])
  test(`former ${old} link opens the merged booking capacity screen`, async ({
    page,
  }) => {
    await administration(page, {
      permissions: ["settings.manage"],
      path: `/staff/admin/${old}`,
    });
    await expect(page).toHaveURL(/\/staff\/admin\/booking-capacity$/);
    await expect(page.locator(".daily-capacity-sidebar")).toBeVisible();
    await expect(page.locator(".portal-capacity-editor")).toBeVisible();
  });

test("users-only access exposes a merged team application without requesting clinic settings", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    permissions: ["users.manage"],
  });
  await expect(cards(page)).toHaveCount(2);
  await expect(application(page, "team")).toBeVisible();
  await expect(application(page, "administrators")).toHaveCount(0);
  await application(page, "team").click();
  await expect(page).toHaveURL(/\/staff\/admin\/team$/);
  const sections = page.getByRole("navigation", { name: / sections$/ });
  await expect(sections.getByRole("button")).toHaveCount(3);
  await sections.getByRole("button", { name: /accounts/i }).click();
  await expect
    .poll(() =>
      requests.some((request) => request.path.endsWith("/staff/users")),
    )
    .toBe(true);
  await expect(
    page.getByText("Synthetic doctor account", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic administrator account", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".administration-app-header")).toBeVisible();
  expect(
    requests.some((request) => /\/staff\/settings(?:\/|$)/.test(request.path)),
  ).toBe(false);
  await page.goto("/staff/admin/administrators?section=accounts");
  await expect(page).toHaveURL(/\/staff\/admin\/team\?section=accounts$/);
  await expect(
    page.getByText("Synthetic administrator account", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic doctor account", { exact: true }),
  ).toBeVisible();
  expect(
    requests.some((request) => /\/staff\/settings(?:\/|$)/.test(request.path)),
  ).toBe(false);
});

test("a child section from another application cannot reach protected account data", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    permissions: ["settings.manage"],
    path: "/staff/admin/clinic?section=accounts",
  });
  await expect(page).toHaveURL(/\/staff\/admin\/clinic$/);
  await expect(page.locator('input[name="nameAr"]')).toHaveCount(0);
  expect(protectedRequests(requests)).toEqual([]);
});

for (const id of ["allergens", "allergy-conditions"])
  for (const lang of ["ar", "en"] as const)
    test(`${lang} retired ${id} application cannot reopen through a deep link`, async ({
      page,
    }) => {
      const { requests } = await administration(page, {
        permissions: ["settings.manage", `applications.${id}.open`],
        lang,
        path: `/staff/admin/${id}`,
      });
      await expect(page).toHaveURL(/\/staff\/admin$/);
      await expect(application(page, id)).toHaveCount(0);
      expect(protectedRequests(requests)).toEqual([]);
    });

for (const id of ["growth-metrics", "growth-references"]) {
  test(`retired ${id} redirects to integrated vitals without widening access`, async ({
    page,
  }) => {
    const { requests } = await administration(page, {
      permissions: ["settings.manage"],
      path: `/staff/admin/${id}`,
    });
    await expect(page).toHaveURL(/\/staff\/admin\/vitals$/);
    await expect(page.locator(".administration-sections-grid")).toBeVisible();
    expect(
      requests.some((request) => request.path.includes("/growth-packs")),
    ).toBe(false);
    await page.goto("/staff/admin");
    await expect(application(page, "growth-metrics")).toHaveCount(0);
    await expect(application(page, "growth-references")).toHaveCount(0);
  });
  test(`legacy growth grant cannot open retired ${id} or integrated settings`, async ({
    page,
  }) => {
    const { requests } = await administration(page, {
      permissions: ["growth.manage"],
      path: `/staff/admin/${id}`,
    });
    await expect(page).toHaveURL(/\/staff\/admin$/);
    expect(protectedRequests(requests)).toEqual([]);
    await expect(cards(page)).toHaveCount(0);
  });
}

for (const id of [
  "clinic",
  "products",
  "report-finance",
  "print-templates",
  "backups-cloud",
  "refunds",
]) {
  test(`users-only access denies the ${id} deep link before any protected resource request`, async ({
    page,
  }) => {
    const { requests } = await administration(page, {
      permissions: ["users.manage"],
      path: `/staff/admin/${id}`,
    });
    await expect(page).toHaveURL(/\/staff\/admin$/);
    await expect(cards(page)).toHaveCount(3);
    expect(protectedRequests(requests)).toEqual([]);
  });
}

test("a work-only assistant cannot open a new administration application", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    role: "assistant",
    permissions: ["patients.read", "appointments.manage"],
    path: "/staff/admin/clinic?section=contact",
  });
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".administration-header")).toHaveCount(0);
  expect(protectedRequests(requests)).toEqual([]);
});

for (const [legacy, canonical] of [
  ["settings?section=clinic", "clinic"],
  ["reports", "report-visits"],
]) {
  test(`the legacy ${legacy} link canonicalizes to ${canonical} and survives refresh`, async ({
    page,
  }) => {
    await administration(page, { path: `/staff/admin/${legacy}` });
    await expect(page).toHaveURL(new RegExp(`/staff/admin/${canonical}$`));
    await expect(page.locator(".administration-app-header")).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`/staff/admin/${canonical}$`));
    await expect(page.locator(".sidebar, .sidebar-overlay")).toHaveCount(0);
  });
}

for (const lang of ["ar", "en"] as const) {
  for (const width of [390, 768, 1440]) {
    test(`${lang} administration and its contact application fit a ${width}px viewport without a sidebar`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await administration(page, { lang });
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(cards(page)).toHaveCount(applicationIds.length);
      const capture =
        test.info().project.name === "chromium" &&
        [390, 1440].includes(width) &&
        (lang === "ar" || width === 1440);
      const screenshot = async (view: string) => {
        if (capture)
          await page.screenshot({
            path: `../.local/administration-applications/${lang}-${width}-${view}.png`,
            fullPage: true,
          });
      };
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await screenshot("directory");
      await application(page, "clinic").click();
      await screenshot("clinic");
      await page
        .getByRole("navigation", { name: /(?: sections| أقسام)$/ })
        .getByRole("button", {
          name: lang === "ar" ? "العنوان والتواصل" : "Address & Contacts",
          exact: true,
        })
        .click();
      await expect(page.locator('input[name="email"]')).toBeVisible();
      await expect(page.locator(".sidebar, .sidebar-overlay")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await screenshot("clinic-contact");
    });
  }
}

test("a stock-only manager has no remaining administration applications", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    path: "/staff/admin/products",
    permissions: ["stock.manage", "stock.create"],
  });
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(cards(page)).toHaveCount(0);
  await expect(
    page.getByText(
      "This account has no available administrative tasks. Contact the clinic administrator.",
    ),
  ).toBeVisible();
  expect(protectedRequests(requests)).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} investigation catalog shares categories and retains hidden legacy codes`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await administration(page, { lang });
    f.settings.clinicalMasterData = {
      investigations: [
        {
          id: "cbc",
          nameAr: "صورة دم",
          nameEn: "Blood count",
          code: "OLD-CBC",
          category: "Legacy category",
          enabled: true,
        },
      ],
      diagnoses: [
        { id: "d", nameAr: "تشخيص", nameEn: "Diagnosis", enabled: true },
      ],
    };
    f.settings._versions.clinicalMasterData = 2;
    const retainedDiagnoses = structuredClone(
      f.settings.clinicalMasterData.diagnoses,
    );
    await page.goto("/staff/admin/investigations");
    await page.locator(".investigation-select").first().click();
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      page.getByLabel(ar ? "الرمز الاختياري" : "Optional code", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel(ar ? "التصنيف الاختياري" : "Optional category", {
        exact: true,
      }),
    ).toHaveCount(0);
    const category = page.getByLabel(ar ? "الفئة" : "Category", {
      exact: true,
    });
    await expect(category).toHaveValue("Legacy category");
    await expect(category.locator("option").last()).toHaveAttribute(
      "value",
      "other",
    );
    await page
      .getByRole("button", {
        name: ar ? "إضافة فئة" : "Add Category",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel(ar ? "اسم الفئة" : "Category Name", { exact: true })
      .fill("وظائف القلب");
    await dialog
      .getByRole("button", { name: ar ? "إضافة" : "Add", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(category).toHaveValue("وظائف القلب");
    await expect(category.locator("option").last()).toHaveAttribute(
      "value",
      "other",
    );
    await page
      .getByRole("button", {
        name: ar ? "إضافة فئة" : "Add Category",
        exact: true,
      })
      .click();
    await dialog
      .getByLabel(ar ? "اسم الفئة" : "Category Name", { exact: true })
      .fill("وظائف القلب");
    await dialog
      .getByRole("button", { name: ar ? "إضافة" : "Add", exact: true })
      .click();
    await expect(category.locator('option[value="وظائف القلب"]')).toHaveCount(
      1,
    );
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(() => f.requests.filter((r) => r.method === "PUT").length)
      .toBe(1);
    const saved = f.requests.find((r) => r.method === "PUT")!.body.value;
    expect(saved.investigationCategories).toEqual(["وظائف القلب"]);
    expect(saved.investigations[0]).toMatchObject({
      code: "OLD-CBC",
      category: "وظائف القلب",
    });
    expect(saved.diagnoses).toEqual(retainedDiagnoses);
    await page.reload();
    await page.locator(".investigation-select").first().click();
    await expect(category).toHaveValue("وظائف القلب");
    await expect(category.locator("option").last()).toHaveAttribute(
      "value",
      "other",
    );
    const search = page.getByLabel(
      ar ? "البحث في الفحوصات" : "Search Investigations",
      {
        exact: true,
      },
    );
    await search.fill("OLD-CBC");
    await expect(page.locator(".investigation-select")).toHaveCount(0);
    await search.fill("وظائف القلب");
    await expect(page.locator(".investigation-select")).toHaveCount(1);
    await search.clear();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".administration-application").screenshot({
      path: test.info().outputPath(`investigation-categories-${lang}.png`),
    });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} choosing Other lets an investigation category be named, cancelled and saved`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await administration(page, { lang });
    f.settings.clinicalMasterData = {
      investigations: [
        {
          id: "cbc",
          nameAr: "صورة دم",
          nameEn: "Blood count",
          code: "OLD-CBC",
          category: "laboratory",
          enabled: true,
        },
        {
          id: "legacy",
          nameAr: "فحص قديم",
          nameEn: "Legacy test",
          category: "other",
          enabled: true,
        },
      ],
      diagnoses: [
        { id: "d", nameAr: "تشخيص", nameEn: "Diagnosis", enabled: true },
      ],
    };
    f.settings._versions.clinicalMasterData = 2;
    const retained = structuredClone(f.settings.clinicalMasterData);
    await page.goto("/staff/admin/investigations");
    await page.locator(".investigation-select").first().click();
    const entry = page.locator(".investigation-details");
    const category = entry.getByLabel(ar ? "الفئة" : "Category", {
      exact: true,
    });
    const name = entry.getByLabel(ar ? "اسم الفئة" : "Category Name", {
      exact: true,
    });
    const edit = page.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    const save = page.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await edit.click();
    await category.selectOption("other");
    await expect(name).toBeVisible();
    await name.fill("Unsaved category");
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(category).toHaveValue("laboratory");
    await expect(name).toHaveCount(0);
    expect(
      f.requests.filter((request) => request.method === "PUT"),
    ).toHaveLength(0);
    await edit.click();
    await category.selectOption("other");
    const custom = ar ? "وظائف التنفس" : "Respiratory function";
    await name.fill("  " + custom + "  ");
    await expect(category).toHaveValue("other");
    await entry.screenshot({
      path: test.info().outputPath(`other-category-edit-${lang}.png`),
    });
    await category.selectOption("imaging");
    await expect(name).toHaveCount(0);
    await category.selectOption("other");
    await expect(name).toHaveValue("  " + custom + "  ");
    let fail = true;
    await page.route(
      "**/api/v1/staff/settings/clinicalMasterData",
      async (route) => {
        if (route.request().method() === "PUT" && fail) {
          fail = false;
          await route.fulfill({
            status: 503,
            json: {
              error: { code: "unavailable", message: "Synthetic save failure" },
            },
          });
        } else await route.fallback();
      },
    );
    await save.click();
    await expect.poll(() => fail).toBe(false);
    await expect(name).toBeEnabled();
    await expect(name).toHaveValue("  " + custom + "  ");
    await save.click();
    await expect
      .poll(
        () => f.requests.filter((request) => request.method === "PUT").length,
      )
      .toBe(1);
    const saved = f.requests.find((request) => request.method === "PUT")!.body
      .value;
    expect(saved.investigations[0]).toEqual({
      ...retained.investigations[0],
      category: custom,
    });
    expect(saved.investigations[1]).toEqual(retained.investigations[1]);
    expect(saved.diagnoses).toEqual(retained.diagnoses);
    await expect(category).toHaveValue(custom);
    await expect(name).toHaveCount(0);
    await page.reload();
    await page.locator(".investigation-select").first().click();
    await expect(category).toHaveValue(custom);
    await expect(category.locator("option").last()).toHaveAttribute(
      "value",
      "other",
    );
    await page
      .getByRole("button", {
        name: ar ? "فحص قديم" : "Legacy test",
        exact: true,
      })
      .click();
    await expect(
      page
        .locator(".investigation-details")
        .getByLabel(ar ? "الفئة" : "Category", { exact: true })
        .locator("option")
        .filter({ hasText: custom }),
    ).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".administration-application").screenshot({
      path: test.info().outputPath(`other-category-${lang}.png`),
    });
  });

test("Arabic workflow settings use the administration panel on desktop and mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const fixture = await administration(page, {
    lang: "ar",
    path: "/staff/admin/workflow-mode",
    workflowMode: {
      mode: "separate",
      // Five staff accounts open the reception workspace and none the clinic
      // workspace, so all five would lose access in the combined workflow.
      accounts: { administrators: 1, staff: 5, separate: 5, combined: 0 },
    },
  });
  const panel = page.locator(".admin-panel").filter({
    has: page.getByRole("group", { name: "طريقة العمل" }),
  });
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel.locator(".card-title")).toHaveCount(0);
  await expect(panel).toHaveCSS("border-top-width", "1px");
  await expect(panel).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const group = panel.getByRole("group", { name: "طريقة العمل" });
  const separate = group.getByRole("radio", {
    name: /مساحتا الطبيب والاستقبال/,
  });
  const combined = group.getByRole("radio", { name: /مساحة العيادة المدمجة/ });
  const save = panel.getByRole("button", { name: "حفظ" });
  expect(
    await save.evaluate((button) => {
      const buttonEdge = button.getBoundingClientRect().right;
      const actionsEdge = button.parentElement!.getBoundingClientRect().right;
      return Math.abs(buttonEdge - actionsEdge);
    }),
  ).toBeLessThan(1);
  await expect(separate).toBeChecked();
  await expect(separate).toHaveAccessibleName(/الوضع الحالي/);
  await expect(save).toBeDisabled();
  await combined.check();
  await expect(separate).toHaveAccessibleName(/الوضع الحالي/);
  await expect(panel.getByRole("status")).toContainText("5");
  await save.click();
  const confirmation = page.getByRole("dialog", {
    name: "تأكيد تغيير طريقة العمل",
  });
  await expect(confirmation).toContainText("مساحة العيادة المدمجة");
  const impact = confirmation.locator(".workflow-mode-impact");
  await expect(impact).toHaveAttribute("data-restricts-access", "true");
  await expect(impact).toContainText("5");
  const confirm = confirmation.getByRole("button", { name: "تأكيد التغيير" });
  const cancel = confirmation.getByRole("button", {
    name: "إلغاء",
    exact: true,
  });
  await expect(confirm).toBeEnabled();
  await cancel.click();
  await expect(confirmation).toBeHidden();
  await expect(combined).toBeChecked();

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await save.click();
  await expect(confirm).toBeInViewport();
  await expect(cancel).toBeInViewport();
  await cancel.click();
  await expect(confirmation).toBeHidden();

  await save.click();
  await confirm.click();
  await expect(combined).toHaveAccessibleName(/الوضع الحالي/);
  await expect(save).toBeDisabled();
  await separate.check();
  await expect(panel.getByRole("status")).toContainText(
    "ستستعيد 5 من الحسابات إمكانية الدخول",
  );
  await save.click();
  await expect(impact).toContainText("ستستعيد 5 من الحسابات إمكانية الدخول");
  await expect(impact).not.toHaveAttribute("data-restricts-access", "true");
  await confirm.click();
  await expect(separate).toHaveAccessibleName(/الوضع الحالي/);
  expect(
    fixture.requests
      .filter(
        ({ path, method }) =>
          path.endsWith("/workflow-mode") && method === "PUT",
      )
      .map(({ body }) => body.mode),
  ).toEqual(["combined", "separate"]);
});

test("workflow settings preview both losses and restored access with overlapping roles", async ({
  page,
}) => {
  await administration(page, {
    path: "/staff/admin/workflow-mode",
    workflowMode: {
      mode: "separate",
      accounts: { administrators: 1, staff: 4, separate: 3, combined: 2 },
    },
  });
  await page.getByRole("radio", { name: /Combined Clinic Workspace/ }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirm Workflow Change",
  });
  await expect(confirmation).toContainText(
    "2 active accounts will lose access",
  );
  await expect(confirmation).toContainText(
    "1 active account will regain access",
  );
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} diagnosis navigation shows a branch and all of its descendants in the table`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 950 });
    const fixture = await administration(page, { lang });
    const diagnoses = [
      { id: "main", nameAr: "رئيسي", nameEn: "Main", code: "DX-1" },
      { id: "child", nameAr: "فرعي", nameEn: "Child", parentId: "main" },
      { id: "leaf", nameAr: "نهائي", nameEn: "Leaf", parentId: "child" },
      { id: "other", nameAr: "آخر", nameEn: "Other" },
    ];
    fixture.settings.clinicalMasterData = {
      diagnoses: diagnoses.map((item) => ({ ...item, enabled: true })),
    };
    fixture.settings._versions.clinicalMasterData = 2;
    await page.goto("/staff/admin/diagnoses");
    const branches = page.getByRole("navigation", {
      name: ar ? "مستويات التشخيصات" : "Diagnosis Levels",
    });
    const table = page.getByRole("region", {
      name: ar ? "جدول التشخيصات" : "Diagnoses Table",
    });
    const breadcrumb = page.getByRole("navigation", {
      name: ar ? "مسار التشخيص" : "Diagnosis Breadcrumb",
    });
    const allDiagnoses = ar ? "كل التشخيصات" : "All Diagnoses";
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(4);
    await expect(rows.locator(".admin-record-name strong")).toHaveText(
      ar
        ? ["1. · رئيسي", "1.1. · فرعي", "1.1.1. · نهائي", "2. · آخر"]
        : ["1. · Main", "1.1. · Child", "1.1.1. · Leaf", "2. · Other"],
    );
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(
      allDiagnoses,
    );
    await expect(
      branches.getByRole("button", { name: allDiagnoses, exact: true }),
    ).toHaveCount(0);
    const main = branches.getByRole("button", {
      name: ar ? "1. DX-1 رئيسي" : "1. DX-1 Main",
      exact: true,
    });
    await expect(main.locator(".diagnosis-branch-label")).toHaveText(
      ar ? "1. · DX-1 · رئيسي" : "1. · DX-1 · Main",
    );
    await expect(main.locator(".diagnosis-branch-count")).toHaveText("1");
    await main.click();
    await expect(main).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(3);
    await expect(rows.last()).toContainText(ar ? "نهائي" : "Leaf");
    const collapse = branches.getByRole("button", {
      name: ar ? "إخفاء فروع رئيسي" : "Hide branches of Main",
      exact: true,
    });
    await collapse.click();
    await expect(branches.locator("li")).toHaveCount(2);
    await expect(rows).toHaveCount(3);
    await branches
      .getByRole("button", {
        name: ar ? "عرض فروع رئيسي" : "Show branches of Main",
        exact: true,
      })
      .click();
    await expect(
      branches.locator('li[data-depth="2"] .diagnosis-branch-leaf'),
    ).toBeVisible();
    await branches
      .getByRole("button", {
        name: ar ? "1.1. فرعي" : "1.1. Child",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(ar ? "فرعي" : "Child");
    await expect(breadcrumb.locator("li")).toHaveText([
      allDiagnoses,
      ar ? "رئيسي" : "Main",
      ar ? "فرعي" : "Child",
    ]);
    const addLabel = ar ? "إضافة تشخيص" : "Add Diagnosis";
    const add = page
      .locator(".diagnosis-catalog-results > .card-title")
      .getByRole("button", { name: addLabel, exact: true });
    const pathBounds = (await breadcrumb.boundingBox())!;
    const addBounds = (await add.boundingBox())!;
    expect(
      ar ? addBounds.x + addBounds.width : pathBounds.x + pathBounds.width,
    ).toBeLessThanOrEqual(ar ? pathBounds.x : addBounds.x);
    await add.click();
    const dialog = page.getByRole("dialog", { name: addLabel });
    const parent = dialog.getByRole("combobox", {
      name: ar ? "يندرج تحت التشخيص" : "Parent Diagnosis",
    });
    await expect(parent).toHaveValue("child");
    await parent.selectOption("");
    await expect(parent).toHaveValue("");
    await dialog
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await breadcrumb
      .getByRole("button", { name: ar ? "رئيسي" : "Main", exact: true })
      .click();
    await expect(rows).toHaveCount(3);
    await breadcrumb
      .getByRole("button", {
        name: allDiagnoses,
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(4);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      )
      .toBeLessThanOrEqual(1);
  });
}

test("catalog search keeps incomplete entries reachable and retains filtered records when saving", async ({
  page,
}) => {
  const fixture = await administration(page);
  const existing = [
    {
      id: "diagnosis-one",
      nameAr: "تشخيص أول",
      nameEn: "First diagnosis",
      enabled: true,
      extension: { retained: 1 },
    },
    {
      id: "diagnosis-two",
      nameAr: "تشخيص ثان",
      nameEn: "Second diagnosis",
      enabled: false,
      extension: { retained: 2 },
    },
  ];
  const sibling = [
    {
      id: "allergen-one",
      nameAr: "مسبب حساسية",
      nameEn: "Allergen",
      enabled: true,
    },
  ];
  fixture.settings.clinicalMasterData = {
    diagnoses: existing,
    allergens: sibling,
    retainedCatalogExtension: { keep: true },
  };
  fixture.settings._versions.clinicalMasterData = 4;
  await page.goto("/staff/admin/diagnoses");
  await page
    .getByRole("searchbox", { name: "Search Catalog", exact: true })
    .fill("no-matching-diagnosis");
  await expect(
    page.getByText("No entries match your search.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Add Diagnosis", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add Diagnosis" });
  await expect(
    dialog.getByRole("combobox", { name: "Parent Diagnosis" }),
  ).toHaveValue("");
  const arabicName = dialog.getByRole("textbox", {
    name: "Arabic Name",
    exact: true,
  });
  const englishName = dialog.getByRole("textbox", {
    name: "English Name",
    exact: true,
  });
  await expect(arabicName).toBeVisible();
  await expect(englishName).toBeVisible();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  expect(
    fixture.requests.filter((request) => request.method === "PUT"),
  ).toHaveLength(0);
  await arabicName.fill("تشخيص جديد");
  await englishName.pressSequentially("Fresh diagnosis");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () =>
        fixture.requests.filter((request) => request.method === "PUT").length,
    )
    .toBe(1);
  const saved = fixture.requests.find(
    (request) => request.method === "PUT",
  )!.body;
  expect(saved.version).toBe(4);
  expect(saved.value.diagnoses.slice(0, 2)).toEqual(existing);
  expect(saved.value.diagnoses[2]).toMatchObject({
    nameAr: "تشخيص جديد",
    nameEn: "Fresh diagnosis",
    enabled: true,
  });
  expect(saved.value.diagnoses[2]).not.toHaveProperty("parentId");
  expect(saved.value.allergens).toEqual(sibling);
  expect(saved.value.retainedCatalogExtension).toEqual({ keep: true });
});

test("diagnosis catalog records nested levels and saves each entry under its parent", async ({
  page,
}) => {
  const fixture = await administration(page);
  fixture.settings.clinicalMasterData = {
    diagnoses: [
      {
        id: "resp",
        nameAr: "أمراض تنفسية",
        nameEn: "Respiratory diseases",
        enabled: true,
      },
      {
        id: "gi",
        nameAr: "أمراض هضمية",
        nameEn: "Digestive diseases",
        enabled: true,
      },
      {
        id: "uri",
        nameAr: "عدوى تنفسية علوية",
        nameEn: "Upper respiratory infection",
        parentId: "resp",
        enabled: true,
      },
    ],
  };
  fixture.settings._versions.clinicalMasterData = 2;
  await page.goto("/staff/admin/diagnoses");
  const branches = page.getByRole("navigation", { name: "Diagnosis Levels" });
  const levels = branches.locator("li");
  const names = levels.locator(".diagnosis-branch-label");
  await expect(names).toHaveText([
    "1. · Respiratory diseases",
    "1.1. · Upper respiratory infection",
    "2. · Digestive diseases",
  ]);
  await expect(levels.nth(1)).toHaveAttribute("data-depth", "1");
  await branches
    .getByRole("button", {
      name: "Hide branches of Respiratory diseases",
      exact: true,
    })
    .click();
  await expect(names).toHaveCount(2);
  await branches
    .getByRole("button", {
      name: "Show branches of Respiratory diseases",
      exact: true,
    })
    .press("Enter");
  await expect(names).toHaveCount(3);

  const add = page.getByRole("button", { name: "Add Diagnosis", exact: true });
  const create = page.getByRole("dialog", { name: "Add Diagnosis" });
  await add.click();
  await create
    .getByRole("combobox", { name: "Parent Diagnosis" })
    .selectOption("uri");
  await create.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(create).toHaveCount(0);
  expect(
    fixture.requests.filter((request) => request.method === "PUT"),
  ).toHaveLength(0);
  await add.click();
  await create
    .getByRole("combobox", { name: "Parent Diagnosis" })
    .selectOption("uri");
  await create
    .getByRole("textbox", { name: "Arabic Name", exact: true })
    .fill("التهاب البلعوم");
  await create
    .getByRole("textbox", { name: "English Name", exact: true })
    .fill("Pharyngitis");
  await create.getByRole("button", { name: "Save", exact: true }).click();
  await expect(create).toHaveCount(0);
  const created = levels.filter({ hasText: "Pharyngitis" });
  await expect(created).toHaveAttribute("data-depth", "2");
  await expect(created).toHaveText("1.1.1. · Pharyngitis");
  await expect(
    page.getByRole("region", { name: "Diagnoses Table" }).locator("tbody tr"),
  ).toHaveCount(2);
  await page
    .getByRole("navigation", { name: "Diagnosis Breadcrumb" })
    .getByRole("button", { name: "All Diagnoses", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Edit Respiratory diseases", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Edit Diagnosis" });
  const parent = editor.getByRole("combobox", {
    name: "Parent Diagnosis",
    exact: true,
  });
  await expect(parent.locator("option")).toHaveText([
    "Main Diagnosis (Top Level)",
    "2. Digestive diseases",
  ]);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();

  await page
    .getByRole("button", { name: "Edit Digestive diseases", exact: true })
    .click();
  await parent.selectOption("resp");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(names).toHaveText([
    "1. · Respiratory diseases",
    "1.1. · Upper respiratory infection",
    "1.1.1. · Pharyngitis",
    "1.2. · Digestive diseases",
  ]);
  const writes = fixture.requests.filter((request) => request.method === "PUT");
  expect(writes.map(({ body }) => body.version)).toEqual([2, 3]);
  const saved = writes[1].body;
  const byId = Object.fromEntries(
    saved.value.diagnoses.map((item: any) => [item.id, item]),
  );
  expect(byId.gi.parentId).toBe("resp");
  expect(byId.uri.parentId).toBe("resp");
  expect(byId.resp.parentId).toBeUndefined();
  const added = saved.value.diagnoses.find(
    (item: any) => item.nameEn === "Pharyngitis",
  );
  expect(added).toMatchObject({
    nameAr: "التهاب البلعوم",
    parentId: "uri",
    enabled: true,
  });
});

test("diagnosis catalog finds entries to complete, flags duplicates and collapses levels", async ({
  page,
}) => {
  const fixture = await administration(page);
  fixture.settings.clinicalMasterData = {
    diagnoses: [
      {
        id: "resp",
        nameAr: "أمراض تنفسية",
        nameEn: "Respiratory",
        code: "J00",
        enabled: true,
      },
      {
        id: "quick",
        nameAr: "التهاب اللوزتين",
        nameEn: "التهاب اللوزتين",
        parentId: "resp",
        enabled: true,
      },
      { id: "old", nameAr: "قديم", nameEn: "Old group", enabled: false },
      {
        id: "rash",
        nameAr: "طفح",
        nameEn: "Rash",
        code: "j00",
        parentId: "old",
        enabled: true,
      },
    ],
  };
  fixture.settings._versions.clinicalMasterData = 5;
  await page.goto("/staff/admin/diagnoses");
  const table = page.getByRole("region", { name: "Diagnoses Table" });
  const rows = table.locator("tbody tr");
  const headings = rows.locator(".admin-record-name strong");
  const branches = page.getByRole("navigation", { name: "Diagnosis Levels" });
  await expect(table).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Diagnosis Catalog Overview" }),
  ).toHaveCount(0);
  await expect(rows.nth(3)).toContainText(
    "Name or Code Also Used by: Respiratory",
  );
  await expect(rows.nth(3)).toContainText(
    "“Old group” is disabled, so clinicians see this entry as a main diagnosis.",
  );

  const show = page.getByRole("combobox", {
    name: "Show Entries",
    exact: true,
  });
  // Only the status views remain; the English-name, code and duplicate views were removed.
  await expect(show.locator("option")).toHaveText([
    "All Entries",
    "Enabled",
    "Disabled",
  ]);
  // The table shows only the name in the current language, with no hint lines.
  await expect(
    rows
      .filter({ hasText: "التهاب اللوزتين" })
      .locator(".admin-record-name small"),
  ).toHaveCount(0);
  await show.selectOption("all");

  const collapseAll = branches.getByRole("button", {
    name: "Collapse All",
    exact: true,
  });
  const expandAll = branches.getByRole("button", {
    name: "Expand All",
    exact: true,
  });
  await expect(
    collapseAll.locator("svg.lucide-chevrons-down-up"),
  ).toBeVisible();
  await expect(expandAll.locator("svg.lucide-chevrons-up-down")).toBeVisible();
  await collapseAll.click();
  await expect(branches.locator("li .diagnosis-branch-label")).toHaveText([
    "1. · J00 · Respiratory",
    "2. · Old group",
  ]);
  await expect(rows).toHaveCount(4);
  await expandAll.click();
  await expect(branches.locator("li")).toHaveCount(4);

  await rows
    .nth(1)
    .getByRole("button", { name: "Edit التهاب اللوزتين", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Edit Diagnosis" });
  await editor
    .getByRole("textbox", { name: "English Name", exact: true })
    .fill("Tonsillitis");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rows.nth(1)).not.toContainText("Needs English name");
  await expect
    .poll(
      () =>
        fixture.requests.filter((request) => request.method === "PUT").length,
    )
    .toBe(1);
  const saved = fixture.requests.find(
    (request) => request.method === "PUT",
  )!.body;
  expect(
    saved.value.diagnoses.find((item: any) => item.id === "quick"),
  ).toMatchObject({ nameEn: "Tonsillitis", parentId: "resp" });
});

test("removing a diagnosis moves its sub-diagnoses up one level", async ({
  page,
}) => {
  const fixture = await administration(page);
  fixture.settings.clinicalMasterData = {
    diagnoses: [
      { id: "a", nameAr: "أ", nameEn: "Level one", enabled: true },
      {
        id: "b",
        nameAr: "ب",
        nameEn: "Level two",
        parentId: "a",
        enabled: true,
      },
      {
        id: "c",
        nameAr: "ج",
        nameEn: "Level three",
        parentId: "b",
        enabled: true,
      },
    ],
  };
  fixture.settings._versions.clinicalMasterData = 3;
  await page.goto("/staff/admin/diagnoses");
  const branches = page.getByRole("navigation", { name: "Diagnosis Levels" });
  await branches
    .getByRole("button", { name: "1.1. Level two", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove Level two", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Remove Diagnosis" })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(branches.locator("li .diagnosis-branch-label")).toHaveText([
    "1. · Level one",
    "1.1. · Level three",
  ]);
  await expect(
    branches.getByRole("button", { name: "1. Level one", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(
      () =>
        fixture.requests.filter((request) => request.method === "PUT").length,
    )
    .toBe(1);
  const saved = fixture.requests.find(
    (request) => request.method === "PUT",
  )!.body;
  expect(saved.value.diagnoses).toEqual([
    { id: "a", nameAr: "أ", nameEn: "Level one", enabled: true },
    {
      id: "c",
      nameAr: "ج",
      nameEn: "Level three",
      parentId: "a",
      enabled: true,
    },
  ]);
});

test("a stale diagnosis edit retains its draft until the catalog is reopened", async ({
  page,
}) => {
  const fixture = await administration(page);
  const diagnosis = {
    id: "dx",
    nameAr: "تشخيص",
    nameEn: "Diagnosis before update",
    enabled: true,
  };
  fixture.settings.clinicalMasterData = { diagnoses: [diagnosis] };
  fixture.settings._versions.clinicalMasterData = 2;
  await page.goto("/staff/admin/diagnoses");
  await page
    .getByRole("button", { name: "Edit Diagnosis before update", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "Edit Diagnosis" });
  const name = editor.getByRole("textbox", { name: "English Name" });
  await name.fill("Local draft");
  await page.route(
    "**/api/v1/staff/settings/clinicalMasterData",
    async (route) => {
      fixture.settings.clinicalMasterData.diagnoses = [
        { ...diagnosis, nameEn: "Saved elsewhere" },
      ];
      fixture.settings._versions.clinicalMasterData = 3;
      await route.fulfill({
        status: 409,
        json: { error: { code: "conflict", message: "Settings changed" } },
      });
    },
    { times: 1 },
  );
  const save = editor.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(
    editor.getByText("The current catalog version could not be confirmed.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(name).toHaveValue("Local draft");
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit Saved elsewhere", exact: true })
    .click();
  await expect(name).toHaveValue("Saved elsewhere");
  await name.fill("Updated diagnosis");
  await save.click();
  await expect(editor).toHaveCount(0);
  expect(
    fixture.requests
      .filter(({ method }) => method === "PUT")
      .map(({ body }) => body.version),
  ).toEqual([3]);
});

for (const width of [320, 1440]) {
  test(`account and role names remain visible with selected details at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    await administration(page, { path: "/staff/admin/team?section=accounts" });
    await expect(
      page.getByText("Synthetic doctor account", { exact: true }),
    ).toBeVisible();
    const account = page.getByRole("button", {
      name: "Synthetic doctor account",
      exact: true,
    });
    await account.click();
    await expect(account).toHaveAttribute("aria-pressed", "true");
    await page.route("**/api/v1/staff/access-roles", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "role-one",
              nameAr: "دور العيادة",
              nameEn: "Clinic role",
              description: "Synthetic access role",
              levels: { clinic: 1 },
              version: 2,
              assignedAccounts: [],
            },
          ],
        },
      }),
    );
    await page.goto("/staff/admin/roles");
    await expect(page.getByText("Clinic role", { exact: true })).toBeVisible();
    const role = page.getByRole("button", { name: "Clinic role", exact: true });
    await role.click();
    await expect(role).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("heading", { name: "Role: Clinic role", exact: true }),
    ).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      actual: document.documentElement.scrollWidth,
      available: document.documentElement.clientWidth,
    }));
    expect(dimensions.actual).toBeLessThanOrEqual(dimensions.available + 1);
  });
}

for (const scenario of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 320, theme: "light" },
] as const) {
  test(`vitals actions follow the shared form reading edge: ${scenario.lang} ${scenario.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: scenario.width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      scenario.theme,
    );
    await administration(page, { lang: scenario.lang, vitalsCatalog: true });
    for (const section of ["complaint", "measurements"]) {
      await page.goto(`/staff/admin/vitals?section=${section}`);
      await page.waitForLoadState("networkidle");
      const form = page.locator(".vitals-settings-form");
      const edit = form.getByRole("button", {
        name: scenario.lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      });
      await expect(edit).toBeVisible();
      const formBounds = (await form.boundingBox())!;
      const actionBounds = (await edit.boundingBox())!;
      const gap =
        scenario.lang === "ar"
          ? formBounds.x +
            formBounds.width -
            actionBounds.x -
            actionBounds.width
          : actionBounds.x - formBounds.x;
      expect(gap, section).toBeLessThanOrEqual(16);
      if (section === "measurements") {
        const table = form.locator(
          ".administration-vitals-measurements .admin-table",
        );
        expect(
          await table.evaluate(
            (element) => element.scrollWidth <= element.clientWidth + 1,
          ),
        ).toBe(true);
      }
      await page.screenshot({
        path: test.info().outputPath(`vitals--${section}.png`),
        fullPage: true,
      });
    }
    for (const id of ["visit-types"]) {
      await page.goto(`/staff/admin/${id}`);
      await page.waitForLoadState("networkidle");
      await page.screenshot({
        path: test.info().outputPath(`${id}.png`),
        fullPage: true,
      });
    }
  });
}

for (const scenario of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 320, theme: "light" },
] as const) {
  test(`all administration applications and children contain their content: ${scenario.lang} ${scenario.width}px ${scenario.theme}`, async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: scenario.width, height: 950 });
    await page.addInitScript(
      (theme) => localStorage.setItem("praxisrx-theme", theme),
      scenario.theme,
    );
    const fixture = await administration(page, {
      lang: scenario.lang,
      medicationCatalog: true,
      vitalsCatalog: true,
    });
    const evidence: {
      id: string;
      path: string;
      width: number;
      documentWidth: number;
    }[] = [];
    for (const id of applicationIds) {
      for (const section of [undefined, ...(applicationSectionIds[id] || [])]) {
        const path = `/staff/admin/${id}${section ? `?section=${section}` : ""}`;
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expect(page.locator(".administration-app-header")).toBeVisible();
        await expect(
          page.locator(".administration-application .admin-summary"),
          path,
        ).toHaveCount(0);
        if (section) {
          await expect(
            page.locator(".administration-app-content"),
            path,
          ).toBeVisible();
        }
        const bounds = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
        }));
        expect(bounds.documentWidth, path).toBeLessThanOrEqual(
          bounds.width + 1,
        );
        evidence.push({ id, path, ...bounds });
        if (test.info().project.name === "chromium") {
          await page.screenshot({
            path: test
              .info()
              .outputPath(`${id}${section ? `--${section}` : ""}.png`),
            fullPage: true,
          });
        }
      }
    }
    expect(errors).toEqual([]);
    expect(
      fixture.requests.filter((request) => request.method !== "GET"),
    ).toEqual([]);
    await test.info().attach("administration-coverage", {
      body: JSON.stringify(evidence, null, 2),
      contentType: "application/json",
    });
  });
}
