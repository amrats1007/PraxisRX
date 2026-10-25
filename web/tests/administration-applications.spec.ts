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
  "daily-capacity",
  "portal-capacity",
  "team",
  "administrators",
  "roles",
  "security",
  "vitals",
  "growth-standards",
  "medications",
  "examination",
  "medical-history",
  "allergy-conditions",
  "vaccinations",
  "diagnoses",
  "allergens",
  "investigations",
  "policies",
  "notifications",
  "payment-channels",
  "payments",
  "charges",
  "refunds",
  "refund-policy",
  "products",
  "stock-receipts",
  "containers",
  "stock-reconciliation",
  "stock-movements",
  "expiry-alerts",
  "report-visits",
  "report-queue",
  "report-finance",
  "report-clinical",
  "report-stock",
  "print-templates",
  "backups-local",
  "backups-cloud",
  "recovery-package",
  "backup-export",
  "system-health",
];

const applicationChildren: Record<string, string[]> = {
  hours: [
    "Home",
    "Automatic visit closure",
    "Booking days and hours",
    "Clinic holidays",
  ],
  clinic: ["Home", "Identity & details", "Services", "Contact & location"],
  team: ["Home", "Accounts & access", "New account"],
  administrators: ["Home", "Accounts & access", "New account"],
  policies: ["Home", "Policy versions", "New policy version"],
  vaccinations: [
    "Home",
    "Vaccination recording fields",
    "Next vaccination fields",
    "Vaccination schedule",
  ],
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
    { nameAr: "متابعة الطفل", nameEn: "Child follow-up", enabled: true },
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

type Request = { path: string; method: string; body?: any };

async function administration(
  page: Page,
  options: {
    permissions?: string[];
    role?: "doctor" | "assistant" | "admin";
    lang?: "ar" | "en";
    path?: string;
  } = {},
) {
  await serveRegistrationBuild(page);
  const requests: Request[] = [];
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
  await page.addInitScript(
    (lang) => localStorage.setItem("praxisrx-language", lang),
    options.lang || "en",
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() : undefined;
    requests.push({ path, method, body });
    let data: unknown = [];
    if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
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
          mustChangePassword: false,
        },
        csrf: "synthetic-csrf",
      };
    else if (path.endsWith("/staff/notification-settings"))
      data = {
        version: 1,
        policy: {
          enabled: true,
          portals: { staff: true, guardian: true },
          defaults: {
            bell: true,
            popup: false,
            sound: false,
            includeOwn: true,
          },
          quiet: { enabled: false, start: "22:00", end: "08:00" },
          mute: { until: "", allChannels: false },
          presentation: { durationSeconds: 6, volume: 0.35 },
          rules: [],
        },
        catalog: [],
        categories: [],
        roles: [],
        serverNow: "2026-10-23T10:00:00Z",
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

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administration enables and disables the guardian portal without changing remote access or session settings`, async ({
    page,
  }) => {
    const f = await administration(page, {
      lang,
      path: "/staff/admin/security",
    });
    const control = page.getByLabel(
      lang === "ar" ? "تشغيل بوابة ولي الأمر" : "Enable guardian portal",
      { exact: true },
    );
    await expect(control).toHaveValue("false");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await control.selectOption("true");
    await page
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
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await control.selectOption("false");
    await page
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

test("the authorized administration directory contains exactly 44 applications in eight groups", async ({
  page,
}) => {
  const { requests } = await administration(page);
  await expect(cards(page)).toHaveCount(44);
  await expect(page.locator(".administration-group")).toHaveCount(8);
  const ids = await cards(page).evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("data-application-id")),
  );
  expect(ids.slice().sort()).toEqual(applicationIds.slice().sort());
  expect(new Set(ids).size).toBe(44);
  await expect(page.getByRole("banner")).toContainText("Synthetic clinic");
  await expect(page.getByRole("banner")).toContainText(
    "Administration workspace",
  );
  await expect(page.locator(".sidebar, .sidebar-overlay")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Menu", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Return to my workspace", exact: true }),
  ).toHaveCount(0);
  expect(protectedRequests(requests)).toEqual([]);
});

test("directory search filters applications and clearing it restores the full directory", async ({
  page,
}) => {
  await administration(page);
  const search = page.getByRole("searchbox", {
    name: "Search applications",
    exact: true,
  });
  await search.fill("portal");
  await expect(application(page, "portal-capacity")).toBeVisible();
  expect(await cards(page).count()).toBeLessThan(44);
  await expect(application(page, "products")).toHaveCount(0);
  await search.fill("synthetic-no-matching-application");
  await expect(cards(page)).toHaveCount(0);
  await search.fill("");
  await expect(cards(page)).toHaveCount(44);
});

test("every directory card opens its own canonical application", async ({
  page,
}) => {
  test.setTimeout(120000);
  await administration(page);
  for (const id of applicationIds) {
    const title = await application(page, id).locator("strong").innerText();
    await application(page, id).click();
    await expect(page).toHaveURL(new RegExp(`/staff/admin/${id}$`));
    await expect(page.locator(".administration-app-header")).toBeVisible();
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
    await expect(cards(page)).toHaveCount(44);
  }
});

test("clinic navigation exposes only its own children and browser back restores each location", async ({
  page,
}) => {
  await administration(page);
  await application(page, "clinic").click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic$/);
  const sections = page.getByRole("navigation", { name: / sections$/ });
  await expect(sections.getByRole("button")).toHaveText([
    "Home",
    "Identity & details",
    "Services",
    "Contact & location",
  ]);
  await sections
    .getByRole("button", { name: "Contact & location", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/admin\/clinic\?section=contact$/);
  await expect(page.locator('input[name="email"]')).toHaveValue(clinic.email);
  await expect(page.locator('input[name="nameAr"]')).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Daily booking limits" }),
  ).toHaveCount(0);
  await sections
    .getByRole("button", { name: "Identity & details", exact: true })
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
  await expect(cards(page)).toHaveCount(44);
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

test("daily-capacity saves preserve working hours, visit types and portal limits", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    permissions: ["settings.manage"],
    path: "/staff/admin/daily-capacity",
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "Sunday daily normal limit", exact: true })
    .fill("14");
  await expect(
    page.getByRole("group", { name: "Patient portal booking limits" }),
  ).toHaveCount(0);
  await expect(page.locator('input[name="durationMinutes"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => requests.filter((request) => request.method === "PUT").length)
    .toBe(1);
  const saved = requests.find((request) => request.method === "PUT")!;
  expect(saved.path).toBe("/api/v1/staff/settings/schedule");
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...schedule,
    dailyLimits: [
      { ...schedule.dailyLimits[0], normal: 14 },
      schedule.dailyLimits[1],
    ],
  });
});

test("portal-capacity saves preserve daily limits, visit types and weekly hours", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    permissions: ["settings.manage"],
    path: "/staff/admin/portal-capacity",
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("spinbutton", {
      name: "Daily limit for all portal bookings",
      exact: true,
    })
    .fill("0");
  await expect(
    page.getByRole("group", { name: "Daily booking limits", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => requests.filter((request) => request.method === "PUT").length)
    .toBe(1);
  const saved = requests.find((request) => request.method === "PUT")!;
  expect(saved.path).toBe("/api/v1/staff/settings/schedule");
  expect(saved.body.version).toBe(11);
  expect(saved.body.value).toEqual({
    ...schedule,
    portalLimits: { ...schedule.portalLimits, daily: 0 },
  });
});

test("users-only access exposes team and administrators without requesting clinic settings", async ({
  page,
}) => {
  const { requests } = await administration(page, {
    permissions: ["users.manage"],
  });
  await expect(cards(page)).toHaveCount(3);
  await expect(application(page, "team")).toBeVisible();
  await expect(application(page, "administrators")).toBeVisible();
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
  ).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".administration-app-header")).toBeVisible();
  expect(
    requests.some((request) => /\/staff\/settings(?:\/|$)/.test(request.path)),
  ).toBe(false);
  await page.goto("/staff/admin/administrators?section=accounts");
  await expect(
    page.getByText("Synthetic administrator account", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic doctor account", { exact: true }),
  ).toHaveCount(0);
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

for (const id of ["growth-metrics", "growth-references"]) {
  test(`retired ${id} redirects to integrated vitals without widening access`, async ({
    page,
  }) => {
    const { requests } = await administration(page, {
      permissions: ["settings.manage"],
      path: `/staff/admin/${id}`,
    });
    await expect(page).toHaveURL(/\/staff\/admin\/vitals$/);
    await expect(page.locator(".vitals-settings")).toBeVisible();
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
  ["stock", "products"],
  ["reports", "report-visits"],
  ["finance", "refunds"],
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
      await expect(cards(page)).toHaveCount(44);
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
          name: lang === "ar" ? "التواصل والموقع" : "Contact & location",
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
