import { expect, test, type Page, type Locator } from "@playwright/test";
import type { Actor } from "../src/shared/api";
import { hasOperation, projectApplicationActor } from "../src/access/permissions";
import { applicationScopeResources } from "../src/access/system-role-permission-groups";
import {
  workspaceApplicationScope,
  workspaceNavigation,
} from "../src/workspaces/workspace-model";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
test.setTimeout(90000);

function portalActor(guardians = 3, visits = 1, appointments = 0): Actor {
  return {
    id: "portal-reception-synthetic",
    name: "Synthetic portal receptionist",
    portal: "staff",
    workspaceRole: "assistant",
    permissions: ["*"],
    mustChangePassword: false,
    applicationLevels: {
      patients: 5,
      guardians: 5,
      visits: 5,
      appointments: 5,
    },
    applicationBaseLevels: { patients: 0, guardians: 0, visits: 0 },
    applicationScopesConfigured: true,
    applicationScopes: {
      "reception/guardian-portal": {
        patients: 1,
        guardians,
        visits,
        appointments,
      },
      "reception/reception": { patients: 0, guardians: 0, visits: 0 },
      "reception/patients": { patients: 0 },
      "reception/patient-file": { patients: 0, guardians: 0 },
      "reception/booking-requests": { patients: 0, guardians: 0, visits: 0 },
      "reception/patient-merge": { patients: 0 },
    },
  };
}

test("guardian portal model keeps navigation and action grants in its own application scope", () => {
  const actor = portalActor();
  expect(applicationScopeResources["reception/guardian-portal"]).toEqual([
    "patients",
    "guardians",
    "visits",
    "appointments",
    "intake",
  ]);
  expect(
    workspaceNavigation(actor, "work", "assistant").map(({ id }) => id),
  ).toEqual(["dashboard", "guardian-portal"]);
  expect(
    workspaceApplicationScope(
      actor,
      { surface: "work", page: "guardian-portal" },
      "assistant",
    ),
  ).toBe("reception/guardian-portal");
  const portal = projectApplicationActor(actor, "reception/guardian-portal");
  expect(hasOperation(portal, "guardians.create")).toBe(true);
  expect(hasOperation(portal, "guardians.manage")).toBe(true);
  expect(hasOperation(portal, "appointments.read")).toBe(false);
  const bookingOnly = portalActor(0, 0, 3);
  expect(
    workspaceNavigation(bookingOnly, "work", "assistant").map(({ id }) => id),
  ).toContain("guardian-portal");
  expect(
    hasOperation(
      projectApplicationActor(bookingOnly, "reception/guardian-portal"),
      "appointments.review",
    ),
  ).toBe(true);
  expect(
    hasOperation(
      projectApplicationActor(actor, "reception/reception"),
      "guardians.manage",
    ),
  ).toBe(false);
  expect(
    hasOperation(
      projectApplicationActor(portalActor(1), "reception/guardian-portal"),
      "guardians.create",
    ),
  ).toBe(false);
  const siblingOnly = {
    ...actor,
    applicationScopes: {
      ...actor.applicationScopes,
      "reception/guardian-portal": { patients: 0, guardians: 0, visits: 0 },
      "reception/patient-file": { patients: 1, guardians: 5 },
    },
  };
  expect(
    workspaceNavigation(siblingOnly, "work", "assistant").map(({ id }) => id),
  ).not.toContain("guardian-portal");
});

type SeenRequest = {
  path: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
};

async function portalFixture(
  page: Page,
  {
    lang = "en",
    path = "/staff/guardian-portal",
    guardians = 3,
    visits = 1,
    patients = 1,
    appointments = 0,
  }: {
    lang?: "ar" | "en";
    path?: string;
    guardians?: number;
    visits?: number;
    patients?: number;
    appointments?: number;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.addInitScript((language) => {
    localStorage.setItem("praxisrx-language", language);
    localStorage.setItem("praxisrx-theme", "light");
  }, lang);
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  const actor = portalActor(guardians, visits, appointments);
  actor.applicationScopes!["reception/guardian-portal"].patients = patients;
  const patient = {
    id: "portal-patient",
    patientNumber: "9001",
    name: lang === "ar" ? "نور للاختبار الاصطناعي" : "Nour Synthetic",
    dob: "2023-05-01",
    gender: "female",
    version: 1,
  };
  const firstGuardian = {
    id: "portal-guardian",
    name: lang === "ar" ? "مريم للاختبار الاصطناعي" : "Mariam Synthetic",
    username: "synthetic.mariam",
    identity: "29001010100011",
    phone: "01000000001",
    address: "Synthetic Street 1",
    active: true,
    version: 1,
  };
  const laterGuardian = {
    ...firstGuardian,
    id: "portal-guardian-later",
    name: lang === "ar" ? "مريم نتيجة لاحقة" : "Mariam Later Synthetic",
    username: "synthetic.later",
    identity: "29001010100022",
  };
  const attendedVisit = {
    id: "portal-attended-visit",
    patientId: patient.id,
    status: "completed",
    arrivedAt: "2026-10-30T09:00:00Z",
    version: 1,
  };
  const requests: SeenRequest[] = [];
  // Links revoked through the portal, kept like the server for later reads.
  const revokedLinks = new Set<string>();
  // Every API path is intercepted. These checks never contact a clinic service.
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    requests.push({
      path: path + url.search,
      method: request.method(),
      body: request.postData() ? request.postDataJSON() : undefined,
      headers: request.headers(),
    });
    let data: unknown = [];
    let more = false;
    let pageLimit = 200;
    if (path.endsWith("/setup")) data = { required: false, development: true };
    else if (path.endsWith("/auth/me"))
      data = { actor, csrf: "synthetic-csrf" };
    else if (path === "/public/clinic")
      data = {
        clinic: {
          nameAr: "عيادة اختبار اصطناعية",
          nameEn: "Synthetic clinic",
        },
        visitTypes: [],
        policies: [],
      };
    else if (path === "/staff/data-access")
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path === "/staff/application-access")
      data = openApplicationStates(["*"]);
    else if (
      path === "/staff/guardians" &&
      url.searchParams.get("view") === "matches"
    ) {
      // Exact ID or phone matches, as the server's duplicate check.
      const identity = url.searchParams.get("identity") || "";
      const phone = (url.searchParams.get("phone") || "").replace(/\D/g, "");
      data = [
        ...(identity === firstGuardian.identity
          ? [{ ...firstGuardian, field: "identity" }]
          : []),
        ...(identity !== firstGuardian.identity &&
        phone.endsWith(firstGuardian.phone.slice(1))
          ? [{ ...firstGuardian, field: "phone" }]
          : []),
      ];
    } else if (path === "/staff/guardians") {
      const offset = Number(url.searchParams.get("offset") || 0);
      const status = url.searchParams.get("status");
      const matching = [firstGuardian, laterGuardian].filter(
        (guardian) => !status || guardian.active === (status === "active"),
      );
      data = matching.slice(offset, offset + 1);
      more = matching.length > offset + 1;
      pageLimit = 1;
    } else if (path === "/staff/patients") data = [patient];
    else if (path === "/staff/visits" || path.endsWith("/attended-visits"))
      data = [
        attendedVisit,
        // Same day, later: both get their time so they stay distinguishable.
        {
          ...attendedVisit,
          id: "portal-same-day-visit",
          arrivedAt: "2026-10-30T13:00:00Z",
        },
        {
          ...attendedVisit,
          id: "portal-earlier-visit",
          arrivedAt: "2026-10-20T09:00:00Z",
        },
        { ...attendedVisit, id: "not-attended", arrivedAt: "" },
        { ...attendedVisit, id: "cancelled-attendance", status: "cancelled" },
        { ...attendedVisit, id: "other-child", patientId: "another-patient" },
      ];
    else if (path === "/staff/reception/followups")
      data = [
        {
          id: "portal-booking-request",
          source: "guardian_portal",
          patientId: patient.id,
          patientName: patient.name,
          requestedDate: "2026-11-12T09:00:00Z",
          visitType: "consult",
          bookingStatus: "pending",
        },
      ];
    else if (path === "/staff/guardian-accounts")
      data = {
        user: { id: "created-synthetic-guardian", username: "synthetic.new" },
        temporaryPassword: "SyntheticTemporaryOnly!42",
      };
    else if (path.endsWith("/temporary-password"))
      data = {
        user: firstGuardian,
        temporaryPassword: "SyntheticRecoveryOnly!42",
        expiresAt: "2026-11-02T09:00:00Z",
      };
    else if (path === "/staff/bindings" && request.method() === "GET")
      data = [
        {
          id: "synthetic-linked",
          guardianId: firstGuardian.id,
          patientId: patient.id,
          patientName: patient.name,
          patientNumber: "9001",
          patientDob: patient.dob,
          patientGender: patient.gender,
          patientPhone: "01000000077",
          patientAddress: "Synthetic Road 7",
          relationship: "Mother",
          revokedAt: revokedLinks.has("synthetic-linked")
            ? "2026-11-01T09:00:00Z"
            : null,
        },
      ];
    else if (path === "/staff/bindings") data = { id: "synthetic-binding" };
    else if (/^\/staff\/bindings\/[^/]+\/revoke$/.test(path)) {
      const id = decodeURIComponent(path.split("/")[3]);
      revokedLinks.add(id);
      data = { id };
    } else if (path.endsWith("/active")) {
      // Remember the change, as the server does, for the following reload.
      firstGuardian.active = request.postDataJSON()?.active;
      data = { id: firstGuardian.id, active: firstGuardian.active };
    } else if (path === "/staff/reception/day")
      data = {
        day: "2026-11-01",
        serverNow: "2026-11-01T09:00:00Z",
        rows: [],
        rooms: [],
        counts: {},
      };
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": String(more),
        "X-Page-Limit": String(pageLimit),
      },
    });
  });
  await page.goto(path);
  await expect(page.locator("main")).toBeVisible();
  return { requests, patient, firstGuardian, laterGuardian, attendedVisit };
}

const scope = "reception/guardian-portal";
// One field both searches for and chooses the patient to link.
async function choosePatient(scope: Locator, name: string) {
  const field = scope.getByRole("combobox", { name: "Patient", exact: true });
  await field.fill(name);
  await scope.getByRole("option").filter({ hasText: name }).first().click();
  await expect(field).toHaveValue(name);
}

/** Opens the attended-visit list and picks the visit with that label. */
async function chooseVisit(scope: Locator, label: string | RegExp) {
  const field = scope.getByRole("combobox", {
    name: "Attended Visit",
    exact: true,
  });
  await field.click();
  await scope
    .getByRole("listbox", { name: "Attended Visit" })
    .getByRole("option", { name: label, exact: true })
    .click();
}

const section = (page: Page, id: string) =>
  page.locator(`[data-portal-section="${id}"]`);

for (const appointments of [0, 1, 3]) {
  test(`portal booking tab uses its own appointment level ${appointments}`, async ({
    page,
  }) => {
    const fixture = await portalFixture(page, {
      appointments,
      guardians: appointments ? 0 : 3,
    });
    const tab = page.getByRole("tab", {
      name: "Booking Requests",
      exact: true,
    });
    await tab.click();
    const bookings = section(page, "bookings");
    if (!appointments) {
      await expect(bookings).toContainText("requires appointment read access");
      expect(
        fixture.requests.some((r) =>
          r.path.startsWith("/staff/reception/followups"),
        ),
      ).toBe(false);
    } else {
      await expect(bookings.locator(".reception-followup-request")).toHaveCount(
        1,
      );
      await expect(
        bookings.getByRole("button", { name: "Complete Booking", exact: true }),
      ).toHaveCount(appointments === 3 ? 1 : 0);
      const read = fixture.requests.find((r) =>
        r.path.startsWith("/staff/reception/followups"),
      )!;
      expect(read.headers["x-praxisrx-application"]).toBe(scope);
      expect(
        new URL(read.path, "http://synthetic").searchParams.get("source"),
      ).toBe("guardian_portal");
      expect(
        fixture.requests.some((r) => r.path.startsWith("/staff/guardians")),
      ).toBe(false);
    }
    expect(fixture.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });
}

function expectScopedMutation(request: SeenRequest) {
  expect(request.headers["x-praxisrx-application"]).toBe(scope);
  expect(request.headers["x-csrf-token"]).toBe("synthetic-csrf");
  expect(request.headers["idempotency-key"]).toBeTruthy();
}

function expectNoAccountAdministrationReads(requests: SeenRequest[]) {
  expect(
    requests.filter(
      (request) =>
        request.method === "GET" &&
        (/^\/staff\/application-access\/guardians(?:[/?]|$)/.test(
          request.path,
        ) ||
          /^\/staff\/data-access\?/.test(request.path)),
    ),
  ).toEqual([]);
}

for (const lang of ["ar", "en"] as const) {
  test(`guardian portal ${lang} combines account actions and has child and booking request tabs`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await portalFixture(page, {
      lang,
      path: "/staff/dashboard",
    });
    const apps = page.locator(".reception-home .reception-app-cards");
    await expect(apps.getByRole("button")).toHaveCount(1);
    await apps
      .getByRole("button", {
        name: ar ? "بوابة ولي الأمر" : "Guardian Portal",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/guardian-portal$/);
    const portal = page.locator(".reception-guardian-portal");
    await expect(portal).toBeVisible();
    // Two tabs: child requests were removed; the clinic links in person.
    await expect(portal.getByRole("tab")).toHaveCount(2);
    await expect(page.locator("#reception-guardian-tab-requests")).toHaveCount(
      0,
    );
    await expect(page.locator("#reception-guardian-tab-recovery")).toHaveCount(
      0,
    );
    await expect(page.locator("#reception-guardian-tab-create")).toHaveCount(0);
    await expect(section(page, "create")).toHaveCount(0);
    for (const id of ["bindings", "bookings"]) {
      await page.locator(`#reception-guardian-tab-${id}`).click();
      await expect(section(page, id)).toBeVisible();
      await expect(page.locator('[role="tabpanel"]:visible')).toHaveCount(1);
    }
    await page.locator("#reception-guardian-tab-bindings").click();
    await portal
      .getByRole("button", {
        name: `${ar ? "اختيار" : "Select"} ${fixture.firstGuardian.name}`,
        exact: true,
      })
      .click();
    await expect(portal.locator(".portal-account-summary")).toContainText(
      fixture.firstGuardian.name,
    );
    const bindings = section(page, "bindings").locator(":scope > .card");
    const recovery = section(page, "recovery");
    const reason = recovery.locator("[name=reason]");
    await expect(recovery).toContainText(
      ar ? "استعادة دخول ولي الأمر" : "Guardian Account Access Recovery",
    );
    await expect(reason).toBeVisible();
    const linkingBox = (await bindings.boundingBox())!;
    const recoveryBox = (await recovery.boundingBox())!;
    expect(Math.abs(linkingBox.y - recoveryBox.y)).toBeLessThanOrEqual(1);
    if (ar)
      expect(recoveryBox.x + recoveryBox.width).toBeLessThan(linkingBox.x);
    else expect(linkingBox.x + linkingBox.width).toBeLessThan(recoveryBox.x);
    if (testInfo.project.name === "chromium")
      await page.screenshot({
        path: testInfo.outputPath(`guardian-portal-${lang}-desktop.png`),
        fullPage: true,
      });
    await page.setViewportSize({ width: 320, height: 800 });
    await expect(portal).toBeVisible();
    const search = (await portal
      .getByRole("searchbox", {
        name: ar ? "البحث عن ولي أمر" : "Search Guardians",
      })
      .boundingBox())!;
    const filter = (await portal
      .getByRole("combobox", {
        name: ar ? "حالة الحساب" : "Account Status",
      })
      .boundingBox())!;
    const create = (await portal
      .getByRole("button", {
        name: ar ? "إنشاء حساب" : "Create Account",
        exact: true,
      })
      .boundingBox())!;
    expect(Math.abs(search.y - filter.y)).toBeLessThanOrEqual(2);
    expect(create.y).toBeGreaterThanOrEqual(
      Math.max(search.y + search.height, filter.y + filter.height),
    );
    expect(
      Math.abs(create.x - Math.min(search.x, filter.x)),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        create.x +
          create.width -
          Math.max(search.x + search.width, filter.x + filter.width),
      ),
    ).toBeLessThanOrEqual(1);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    const mobileLinking = (await bindings.boundingBox())!;
    expect((await recovery.boundingBox())!.y).toBeGreaterThanOrEqual(
      mobileLinking.y + mobileLinking.height,
    );
    if (testInfo.project.name === "chromium")
      await page.screenshot({
        path: testInfo.outputPath(`guardian-portal-${lang}-320.png`),
        fullPage: true,
      });
    for (const id of ["bindings", "bookings"]) {
      await page.locator(`#reception-guardian-tab-${id}`).click();
      const bounds = await section(page, id).boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(-1);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(321);
      if (id === "bindings") {
        await expect(section(page, "recovery")).toBeVisible();
      }
    }
    expect(
      fixture.requests.filter((request) => request.method !== "GET"),
    ).toEqual([]);
  });
}

test("guardian lookup searches the server and pages through the guardian directory for linking and recovery", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  fixture.laterGuardian.active = false;
  const portal = page.locator(".reception-guardian-portal");
  await portal
    .getByRole("searchbox", { name: "Search Guardians" })
    .fill("Mariam Synthetic");
  await expect
    .poll(() =>
      fixture.requests.some((request) => {
        const url = new URL(request.path, "http://synthetic");
        return (
          url.pathname === "/staff/guardians" &&
          url.searchParams.get("search") === "Mariam Synthetic"
        );
      }),
    )
    .toBe(true);
  await portal.getByRole("button", { name: "Next Page", exact: true }).click();
  await expect(
    portal.getByRole("button", {
      name: `Select ${fixture.laterGuardian.name}`,
      exact: true,
    }),
  ).toBeVisible();
  await portal
    .getByRole("button", {
      name: `Select ${fixture.laterGuardian.name}`,
      exact: true,
    })
    .click();
  await expect(section(page, "recovery")).toBeVisible();
  await expect(portal.locator(".portal-account-summary")).toContainText(
    fixture.laterGuardian.name,
  );
  const status = portal.getByRole("combobox", { name: "Account Status" });
  const cards = portal.locator(".portal-guardian-result");
  await status.selectOption("active");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(fixture.firstGuardian.name);
  await status.selectOption("inactive");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(fixture.laterGuardian.name);
  await status.selectOption("");
  await expect(cards).toContainText(fixture.firstGuardian.name);
  const lookup = fixture.requests.filter((request) =>
    request.path.startsWith("/staff/guardians?"),
  );
  expect(
    lookup.some(
      (request) =>
        new URL(request.path, "http://synthetic").searchParams.get("offset") ===
        "1",
    ),
  ).toBe(true);
  for (const status of ["active", "inactive"])
    expect(
      lookup.some((request) => {
        const params = new URL(request.path, "http://synthetic").searchParams;
        return (
          params.get("status") === status &&
          params.get("search") === "Mariam Synthetic" &&
          !Number(params.get("offset"))
        );
      }),
    ).toBe(true);
  for (const request of lookup)
    expect(request.headers["x-praxisrx-application"]).toBe(scope);
});

test("binding without general visit access requires in-person evidence and submits only the chosen child's actual attended visit", async ({
  page,
}) => {
  const fixture = await portalFixture(page, { visits: 0 });
  const card = page.getByRole("button", {
    name: `Select ${fixture.firstGuardian.name}`,
    exact: true,
  });
  // The selection button covers the whole card: it shows the national ID and
  // the phone (not the username or the address).
  await expect(card).toHaveClass(/portal-guardian-select/);
  const result = page.locator(".portal-guardian-result").filter({ has: card });
  // ID and phone badges carry icons (labels only for screen readers).
  const contact = card.locator(".portal-guardian-contact .admin-status");
  await expect(contact).toHaveText([
    `ID${fixture.firstGuardian.identity}`,
    `Phone${fixture.firstGuardian.phone}`,
  ]);
  await expect(contact.locator("svg")).toHaveCount(2);
  await expect(contact.locator(".visually-hidden")).toHaveCount(2);
  await expect(result).not.toContainText(fixture.firstGuardian.address);
  const status = card.getByText("Active", { exact: true });
  await expect(status).toHaveText("Active");
  const statusBox = (await status.boundingBox())!;
  const nameBox = (await card.locator("strong").boundingBox())!;
  const cardBox = (await result.boundingBox())!;
  const rowCenter = (box: { y: number; height: number }) =>
    box.y + box.height / 2;
  expect(
    Math.abs(rowCenter(nameBox) - rowCenter(statusBox)),
  ).toBeLessThanOrEqual(2);
  for (const badge of await contact.all())
    expect((await badge.boundingBox())!.y).toBeGreaterThanOrEqual(
      statusBox.y + statusBox.height,
    );
  // English is left-to-right: the state badge ends at the card's far side.
  expect(statusBox.x).toBeGreaterThan(cardBox.x + cardBox.width / 2);
  // Hovering tints the whole card, not just the selection button inside it.
  await card.hover();
  await expect(result).toHaveCSS("background-color", "rgb(220, 236, 239)");
  await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // Until a guardian is chosen the display area is the selection prompt,
  // stretched to the list's height, with no "Guardian Details" title.
  const placeholder = page.locator(".portal-guardian-placeholder");
  await expect(
    placeholder.getByRole("heading", { name: "Select a Guardian" }),
  ).toBeVisible();
  await expect(placeholder.locator(".card-title")).toHaveCount(0);
  await expect(placeholder).not.toContainText("Guardian Details");
  const directory = (await page
    .locator(".portal-guardian-directory")
    .boundingBox())!;
  const prompt = (await placeholder.boundingBox())!;
  expect(prompt.height).toBeGreaterThanOrEqual(directory.height - 1);
  // The search has no visible title; the box keeps its accessible name.
  await expect(
    page.locator(".portal-guardian-search-row .field > span"),
  ).toHaveCount(0);
  await expect(page.locator(".portal-guardian-directory")).not.toContainText(
    "Search Guardians",
  );
  await expect(card).not.toContainText(fixture.firstGuardian.username);
  await expect(card.locator("button")).toHaveCount(0);
  await expect(card).toHaveAttribute("aria-pressed", "false");
  const searchBox = (await page
    .getByRole("searchbox", { name: "Search Guardians", exact: true })
    .boundingBox())!;
  const create = (await page
    .getByRole("button", { name: "Create Account", exact: true })
    .boundingBox())!;
  const filter = (await page
    .getByRole("combobox", { name: "Account Status" })
    .boundingBox())!;
  expect(Math.abs(searchBox.y - filter.y)).toBeLessThanOrEqual(1);
  expect(create.y).toBeGreaterThanOrEqual(
    Math.max(searchBox.y + searchBox.height, filter.y + filter.height),
  );
  expect(Math.abs(create.x - searchBox.x)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(create.x + create.width - filter.x - filter.width),
  ).toBeLessThanOrEqual(1);
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(placeholder).toHaveCount(0);
  const binding = section(page, "bindings").locator(".card").first();
  // Where linking is possible, the card explains how it works.
  await expect(binding.locator(".callout").first()).toContainText(
    "Linking requires",
  );
  // Searching and choosing the patient happen in one field.
  await expect(
    binding.getByRole("textbox", { name: "Find a Patient", exact: true }),
  ).toHaveCount(0);
  await choosePatient(binding, fixture.patient.name);
  expect(
    fixture.requests.some(
      (request) =>
        new URL(request.path, "http://synthetic").searchParams.get("search") ===
        fixture.patient.name,
    ),
  ).toBe(true);
  const visits = binding.getByRole("combobox", {
    name: "Attended Visit",
    exact: true,
  });
  const visitList = binding.getByRole("listbox", { name: "Attended Visit" });
  // Closed, the list stays out of sight; it opens as a panel of choices.
  await expect(visits).toHaveAttribute("aria-expanded", "false");
  await expect(visitList).toHaveCount(0);
  await expect(visits).toHaveText("Choose attended visit");
  await visits.click();
  await expect(visitList).toBeVisible();
  // Each visit shows its date only; a date shared by two visits adds the
  // time. The prompt is not a choice.
  const visitChoices = visitList.getByRole("option");
  await expect(visitChoices).toHaveText([
    /^30\/10\/2026\D+\d{2}:\d{2}/,
    /^30\/10\/2026\D+\d{2}:\d{2}/,
    /^20\/10\/2026$/,
  ]);
  const [first, second] = await visitChoices.allTextContents();
  expect(first).not.toBe(second);
  // The panel matches the patient search results: bordered and rounded,
  // right next to the field (below or above it) and as wide as it.
  const fieldBox = (await visits.boundingBox())!;
  const listBox = (await visitList.boundingBox())!;
  expect(
    listBox.y >= fieldBox.y + fieldBox.height ||
      listBox.y + listBox.height <= fieldBox.y,
  ).toBe(true);
  expect(Math.abs(listBox.width - fieldBox.width)).toBeLessThanOrEqual(1);
  await expect(visitList).toHaveCSS("border-radius", "8px");
  await page.keyboard.press("Escape");
  await expect(visitList).toHaveCount(0);
  // The keyboard opens the list and moves through it.
  await visits.focus();
  await page.keyboard.press("ArrowDown");
  await expect(visitList).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(visitList).toHaveCount(0);
  await expect(visits).toHaveText(second);
  await expect(binding.locator('select[name="visitId"]')).toHaveValue(
    "portal-same-day-visit",
  );
  // Clearing the patient field drops the patient and its visits too.
  const patientField = binding.getByRole("combobox", {
    name: "Patient",
    exact: true,
  });
  await patientField.fill("");
  await expect(patientField).toHaveValue("");
  await expect(visits).toBeDisabled();
  await expect(binding.locator('select[name="visitId"]')).toHaveValue("");
  await choosePatient(binding, fixture.patient.name);
  await chooseVisit(binding, first);
  await expect(binding.locator('select[name="visitId"]')).toHaveValue(
    fixture.attendedVisit.id,
  );
  // The chosen visit stays on one line of the field.
  const visitBox = (await visits.boundingBox())!;
  const relationshipBox = (await binding
    .locator('input[name="relationship"]')
    .boundingBox())!;
  expect(
    Math.abs(visitBox.height - relationshipBox.height),
  ).toBeLessThanOrEqual(1);
  await binding.locator('input[name="relationship"]').fill("Mother");
  // The form has no identity and relationship evidence field.
  await expect(binding.locator("[name=evidenceNote]")).toHaveCount(0);
  const checkbox = binding.getByRole("checkbox", {
    name: "I verified guardian identity and relationship in person during this visit",
  });
  await expect(checkbox).not.toBeChecked();
  await expect(binding.locator('button[type="submit"]')).toBeDisabled();
  expect(
    fixture.requests.filter(
      (request) =>
        request.path === "/staff/bindings" && request.method === "POST",
    ),
  ).toEqual([]);
  await checkbox.check();
  await binding
    .getByRole("textbox", { name: "Guardian Link Code" })
    .fill("ABCD-EFGH-JKLM");
  await binding.locator('button[type="submit"]').click();
  await expect
    .poll(
      () =>
        fixture.requests.filter(
          (request) =>
            request.path === "/staff/bindings" && request.method === "POST",
        ).length,
    )
    .toBe(1);
  const saved = fixture.requests.find(
    (request) =>
      request.path === "/staff/bindings" && request.method === "POST",
  )!;
  expect(saved.body).toEqual({
    guardianId: fixture.firstGuardian.id,
    patientId: fixture.patient.id,
    visitId: fixture.attendedVisit.id,
    inPerson: true,
    relationship: "Mother",
    linkCode: "ABCD-EFGH-JKLM",
  });
  expectScopedMutation(saved);
  expectNoAccountAdministrationReads(fixture.requests);
  const attendedRead = fixture.requests.find((request) =>
    request.path.startsWith(
      `/staff/patients/${fixture.patient.id}/attended-visits?`,
    ),
  );
  expect(attendedRead).toBeDefined();
  expect(attendedRead!.headers["x-praxisrx-application"]).toBe(scope);
  expect(
    fixture.requests.filter((request) =>
      request.path.startsWith("/staff/visits"),
    ),
  ).toEqual([]);
});

test("Arabic guardian account creation keeps its layout readable in both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await portalFixture(page, { lang: "ar" });
  const trigger = page.getByRole("button", { name: "إنشاء حساب", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: "إنشاء حساب ولي أمر في العيادة",
  });
  const name = dialog.locator('[name="name"]');
  const phone = dialog.locator('[data-phone-name="phone"]');
  await expect(name).toBeFocused();
  const nameBox = (await name.boundingBox())!;
  const phoneBox = (await phone.boundingBox())!;
  expect(nameBox.x).toBeGreaterThan(phoneBox.x + phoneBox.width);
  expect(Math.abs(nameBox.y - phoneBox.y)).toBeLessThanOrEqual(1);
  if (testInfo.project.name === "chromium")
    await dialog.screenshot({
      path: testInfo.outputPath("guardian-create-ar.png"),
    });

  await page.setViewportSize({ width: 390, height: 780 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  expect((await phone.boundingBox())!.y).toBeGreaterThan(
    (await name.boundingBox())!.y,
  );
  await expect(dialog.locator('button[type="submit"]')).toBeInViewport({
    ratio: 1,
  });
  if (testInfo.project.name === "chromium")
    await dialog.screenshot({
      path: testInfo.outputPath("guardian-create-ar-dark-mobile.png"),
    });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("guardian account creation opens a dialog, sends its application scope and displays the synthetic one-time credential", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  await page
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  const create = page.locator("#reception-guardian-create-dialog");
  await expect(create).toBeVisible();
  await expect(create).toContainText(
    "Creating an account does not automatically link a child.",
  );
  const name = create.locator('input[name="name"]');
  const phone = create.locator('input[data-phone-name="phone"]');
  const username = create.locator('input[name="username"]');
  const submit = create.locator('button[type="submit"]');
  await expect(name).toBeFocused();
  const nameBox = (await name.boundingBox())!;
  const phoneBox = (await phone.boundingBox())!;
  expect(Math.abs(nameBox.y - phoneBox.y)).toBeLessThanOrEqual(1);
  expect((await username.boundingBox())!.width).toBeGreaterThan(
    nameBox.width + phoneBox.width,
  );
  await page.setViewportSize({ width: 320, height: 430 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  const content = create.locator(".modal-content");
  const body = (await content.boundingBox())!;
  expect((await submit.boundingBox())!.y).toBeGreaterThanOrEqual(
    body.y + body.height - 1,
  );
  expect((await phone.boundingBox())!.y).toBeGreaterThan(
    (await name.boundingBox())!.y,
  );
  expect(
    await content.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(1);
  await create.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(create).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Create Account", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  await create.locator('input[name="name"]').fill("New Synthetic Guardian");
  await create.locator('input[data-phone-name="phone"]').fill("01000000002");
  await create.locator('input[name="identity"]').fill("SYNTHETIC-NEW-IDENTITY");
  await create
    .locator('input[name="address"]')
    .fill("Synthetic clinic test address");
  await create.locator('input[name="username"]').fill("synthetic.new");
  await submit.click();
  const credentials = create.locator(".portal-guardian-created-credentials");
  await expect(credentials).toContainText("SyntheticTemporaryOnly!42");
  await expect(credentials).toBeFocused();
  const saved = fixture.requests.find(
    (request) =>
      request.path === "/staff/guardian-accounts" && request.method === "POST",
  )!;
  expect(saved.body).toEqual({
    name: "New Synthetic Guardian",
    phone: "+20 1000000002",
    identity: "SYNTHETIC-NEW-IDENTITY",
    address: "Synthetic clinic test address",
    username: "synthetic.new",
  });
  expectScopedMutation(saved);
  expectNoAccountAdministrationReads(fixture.requests);
  await create
    .getByRole("button", { name: "Link a Child to This Account", exact: true })
    .click();
  await expect(create).toHaveCount(0);
  await expect(section(page, "bindings")).toBeFocused();
  await expect(page.locator(".portal-account-summary")).toContainText(
    "New Synthetic Guardian",
  );
  await expect(
    section(page, "bindings").locator("[name=relationship]"),
  ).toHaveValue("");
});

test("guardian account creation finds an existing account by ID number and opens it instead of creating a duplicate", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  await page
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  const create = page.locator("#reception-guardian-create-dialog");
  await create.locator('input[name="name"]').fill("Mariam Again");
  await create
    .locator('input[name="identity"]')
    .fill(fixture.firstGuardian.identity);
  const duplicate = create.locator('[data-duplicate="identity"]');
  await expect(duplicate).toContainText(
    "A guardian account with this ID number already exists.",
  );
  await expect(duplicate).toContainText(fixture.firstGuardian.name);
  await expect(create.locator('button[type="submit"]')).toBeDisabled();
  await duplicate
    .getByRole("button", {
      name: `Open Account of ${fixture.firstGuardian.name}`,
    })
    .click();
  await expect(create).toHaveCount(0);
  await expect(page.locator(".portal-account-summary")).toContainText(
    fixture.firstGuardian.name,
  );
  expect(
    fixture.requests.some(
      (request) =>
        request.path === "/staff/guardian-accounts" &&
        request.method === "POST",
    ),
  ).toBe(false);
  const lookup = fixture.requests.find((request) =>
    request.path.startsWith("/staff/guardians?view=matches"),
  );
  expect(lookup?.headers["x-praxisrx-application"]).toBe(scope);
});

test("guardian account creation asks to confirm a phone shared with another guardian", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  await page
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  const create = page.locator("#reception-guardian-create-dialog");
  await create.locator('input[name="name"]').fill("Father Synthetic");
  await create
    .locator('input[data-phone-name="phone"]')
    .fill(fixture.firstGuardian.phone);
  await create.locator('input[name="identity"]').fill("SYNTHETIC-FATHER-ID");
  await create.locator('input[name="address"]').fill("Synthetic Street 1");
  const duplicate = create.locator('[data-duplicate="phone"]');
  await expect(duplicate).toContainText(fixture.firstGuardian.name);
  const submit = create.locator('button[type="submit"]');
  await expect(submit).toBeDisabled();
  await duplicate
    .getByRole("checkbox", {
      name: "This is a different person who shares this phone number",
    })
    .check();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(create.locator(".portal-guardian-created")).toContainText(
    "Account created for Father Synthetic",
  );
  await expect(
    create.locator(".portal-guardian-created-credentials"),
  ).toContainText("Valid Until");
  const saved = fixture.requests.find(
    (request) =>
      request.path === "/staff/guardian-accounts" && request.method === "POST",
  )!;
  expect(saved.body).toMatchObject({
    name: "Father Synthetic",
    identity: "SYNTHETIC-FATHER-ID",
    allowSharedPhone: true,
  });
  // A second account starts from an empty form.
  await create
    .getByRole("button", { name: "Create Another Account", exact: true })
    .click();
  await expect(create.locator('input[name="name"]')).toHaveValue("");
  await expect(create.locator(".portal-guardian-created")).toHaveCount(0);
});

test("a delayed credential response cannot reappear after leaving and reopening recovery", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  let release!: () => void;
  let signal!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    signal = resolve;
  });
  await page.route(
    "**/api/v1/staff/guardians/*/temporary-password",
    async (route) => {
      signal();
      await gate;
      await route.fulfill({
        json: {
          data: {
            user: fixture.firstGuardian,
            temporaryPassword: "LateSyntheticOnly!42",
          },
        },
      });
    },
  );
  await page
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const recovery = section(page, "recovery");
  await recovery
    .locator("[name=reason]")
    .fill("Synthetic in-person verification");
  await recovery.getByRole("checkbox").check();
  await recovery.locator("button[type=submit]").click();
  await started;
  await page.locator("#reception-guardian-tab-bookings").click();
  await page.locator("#reception-guardian-tab-bindings").click();
  release();
  await expect(recovery.locator("button[type=submit]")).toBeEnabled();
  await expect(recovery).not.toContainText("LateSyntheticOnly!42");
});

test("guardian account recovery targets the selected guardian with an auditable reason and scope", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  await page
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const recovery = section(page, "recovery");
  const reason = recovery.locator('input[name="reason"]');
  // The form is always shown here, so it has no collapsible heading.
  await expect(reason).toBeVisible();
  await expect(recovery.locator("summary")).toHaveCount(0);
  // One line under the title, and no second line above the form.
  await expect(recovery.locator(".card-title")).toHaveCSS(
    "border-bottom-width",
    "1px",
  );
  await expect(recovery.locator(".credential-reissue-open")).toHaveCSS(
    "border-top-width",
    "0px",
  );
  // The reason and the issue button share one row, the reason taking the
  // rest of it.
  const reasonBox = (await reason.boundingBox())!;
  const formBox = (await recovery.locator("form").boundingBox())!;
  const issueBox = (await recovery
    .locator('button[type="submit"]')
    .boundingBox())!;
  expect(reasonBox.width).toBeGreaterThan(formBox.width / 2);
  expect(
    Math.abs(
      issueBox.y + issueBox.height - (reasonBox.y + reasonBox.height),
    ),
  ).toBeLessThan(4);
  // Its consequences read as a green notice.
  await expect(
    recovery.locator(".callout", { hasText: "This closes account sessions" }),
  ).toBeVisible();
  await expect(recovery).not.toContainText("Reissue Temporary Password");
  await reason.fill("Synthetic guardian verified at reception");
  await recovery.getByRole("checkbox").check();
  await recovery.locator('button[type="submit"]').click();
  await expect(recovery).toContainText("SyntheticRecoveryOnly!42");
  const saved = fixture.requests.find(
    (request) =>
      request.path.endsWith(
        `/guardians/${fixture.firstGuardian.id}/temporary-password`,
      ) && request.method === "POST",
  )!;
  expect(saved.body).toEqual({
    reason: "Synthetic guardian verified at reception",
  });
  expectScopedMutation(saved);
  expectNoAccountAdministrationReads(fixture.requests);
  // No copy or dismiss buttons: leaving the tab is what clears it.
  await expect(
    recovery.getByRole("button", { name: "Dismiss", exact: true }),
  ).toHaveCount(0);
  await expect(
    recovery.getByRole("button", { name: "Copy Credentials", exact: true }),
  ).toHaveCount(0);
  await page.locator("#reception-guardian-tab-bookings").click();
  await page.locator("#reception-guardian-tab-bindings").click();
  await expect(recovery).not.toContainText("SyntheticRecoveryOnly!42");
});

test("account creation remains available without patient read access while linking is blocked", async ({
  page,
}) => {
  const fixture = await portalFixture(page, { patients: 0 });
  await page
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const binding = section(page, "bindings").locator(".card").first();
  await expect(binding).toContainText(
    "Selecting a child requires patient read access.",
  );
  await expect(binding.locator("button[type=submit]")).toBeDisabled();
  await page
    .getByRole("button", { name: "Create Account", exact: true })
    .click();
  const create = page.locator("#reception-guardian-create-dialog");
  await expect(create.locator('input[name="name"]')).toBeEnabled();
  expect(
    fixture.requests.some((r) => r.path.startsWith("/staff/patients")),
  ).toBe(false);
});

for (const level of [1, 2]) {
  test(`guardian portal level ${level} preserves independent create and recovery grants`, async ({
    page,
  }) => {
    const fixture = await portalFixture(page, { guardians: level });
    await expect(page.locator(".reception-guardian-portal")).toBeVisible();
    if (level === 2) {
      await page
        .getByRole("button", { name: "Create Account", exact: true })
        .click();
      await expect(
        page.locator("#reception-guardian-create-dialog").locator("form"),
      ).toHaveCount(1);
    } else {
      await expect(
        page.getByRole("button", { name: "Create Account", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator("#reception-guardian-create-dialog"),
      ).toHaveCount(0);
    }
    await expect(
      section(page, "recovery").locator("form, summary"),
    ).toHaveCount(0);
    if (level === 1)
      await expect(
        section(page, "bindings").locator('button[type="submit"]:enabled'),
      ).toHaveCount(0);
    expect(
      fixture.requests.filter((request) => request.method !== "GET"),
    ).toEqual([]);
  });
}

test("selected account survives search and tabs; verification evidence never moves to another account", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  const portal = page.locator(".reception-guardian-portal");
  await portal
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const binding = section(page, "bindings");
  await choosePatient(binding, fixture.patient.name);
  await binding
    .locator("[name=relationship]")
    .fill("Relationship for first guardian only");
  await binding.locator("[name=linkCode]").fill("ABCD-EFGH-JKLM");
  const recovery = section(page, "recovery");
  await recovery
    .locator("[name=reason]")
    .fill("Recovery for first guardian only");
  await recovery.getByRole("checkbox").check();
  await portal
    .getByRole("searchbox", { name: "Search Guardians" })
    .fill("different search");
  await expect(portal.locator(".portal-account-summary")).toContainText(
    fixture.firstGuardian.name,
  );
  await portal.getByRole("button", { name: "Next Page", exact: true }).click();
  await portal
    .getByRole("button", {
      name: `Select ${fixture.laterGuardian.name}`,
      exact: true,
    })
    .click();
  await expect(binding.locator("[name=relationship]")).toHaveValue("");
  await expect(binding.locator("[name=linkCode]")).toHaveValue("");
  await expect(section(page, "recovery")).toBeVisible();
  await expect(recovery.locator("[name=reason]")).toBeVisible();
  await expect(recovery.locator("[name=reason]")).toHaveValue("");
  await expect(recovery.getByRole("checkbox")).not.toBeChecked();
  await expect(portal.locator(".portal-account-summary")).toContainText(
    fixture.laterGuardian.name,
  );
  expect(fixture.requests.filter((r) => r.method !== "GET")).toEqual([]);
});

test("selected guardian summary shows badges, linked patient cards and deactivation", async ({
  page,
}) => {
  // Deactivating needs the guardian app's delete level.
  const fixture = await portalFixture(page, { guardians: 5 });
  const portal = page.locator(".reception-guardian-portal");
  await portal
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const summary = portal.locator(".portal-account-summary");
  await expect(summary.locator("h2")).toHaveText(fixture.firstGuardian.name);
  // No selection banner, "Change Selection" button, username or status line.
  await expect(summary).not.toContainText("Selected account for this action");
  await expect(
    summary.getByRole("button", { name: "Change Selection" }),
  ).toHaveCount(0);
  await expect(summary).not.toContainText(fixture.firstGuardian.username);
  await expect(summary).not.toContainText("Active Account");
  await expect(
    summary.locator(".portal-guardian-contact .admin-status"),
  ).toHaveText([
    `ID${fixture.firstGuardian.identity}`,
    `Phone${fixture.firstGuardian.phone}`,
    `Address${fixture.firstGuardian.address}`,
  ]);
  // The name and badges are centered over the summary.
  const summaryBox = (await summary.boundingBox())!;
  const middle = (box: { x: number; width: number }) => box.x + box.width / 2;
  for (const part of [
    summary.locator("h2"),
    summary.locator(".portal-guardian-contact"),
  ]) {
    const box = (await part.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      return { x: rect.x, width: rect.width };
    }))!;
    expect(Math.abs(middle(box) - middle(summaryBox))).toBeLessThanOrEqual(2);
  }
  await expect(
    summary.getByRole("button", {
      name: /Activate Account|Deactivate Account/,
    }),
  ).toHaveCount(0);
  // The summary shows no account state; the list card carries it.
  await expect(
    summary.locator(".portal-guardian-badges > .admin-status"),
  ).toHaveCount(0);
  // The linked patients are always shown, with no toggle heading.
  const patients = summary.getByRole("region", { name: "Patients" });
  await expect(patients).toBeVisible();
  await expect(summary.locator("details, summary")).toHaveCount(0);
  await expect(summary).not.toContainText("Patients");
  const linked = summary.locator(".portal-linked-patient");
  await expect(linked).toHaveCount(1);
  await expect(linked.locator(".patient-search-result-name")).toHaveText(
    fixture.patient.name,
  );
  await expect(
    linked.locator('.patient-search-result-detail[data-field="file"]'),
  ).toContainText("9001");
  // The linked patient also shows its phone and address.
  await expect(
    linked.locator('.patient-search-result-detail[data-field="phone"]'),
  ).toContainText("01000000077");
  await expect(
    linked.locator('.patient-search-result-detail[data-field="address"]'),
  ).toContainText("Synthetic Road 7");
  await expect(
    linked.locator(".portal-linked-patient-side > .admin-status"),
  ).toHaveText("Relationship: Mother");
  const result = portal.locator(".portal-guardian-result").filter({
    hasText: fixture.firstGuardian.name,
  });
  await expect(result.getByRole("button")).toHaveCount(1);
  const accountStatus = section(page, "activation");
  await expect(accountStatus.getByRole("heading")).toHaveText("Account Status");
  const statusBox = (await accountStatus.boundingBox())!;
  const recoveryBox = (await section(page, "recovery").boundingBox())!;
  expect(statusBox.y + statusBox.height).toBeLessThan(recoveryBox.y);
  const action = accountStatus.getByRole("button", {
    name: "Deactivate Account",
    exact: true,
  });
  const reason = accountStatus.getByRole("textbox", { name: "Reason" });
  const notice = accountStatus.locator(".callout");
  await expect(notice).toContainText("signs the guardian out");
  await expect(accountStatus.locator(".admin-status")).toHaveCount(0);
  await expect(reason).toBeVisible();
  await expect(action).toBeDisabled();
  await reason.fill("  ");
  await expect(action).toBeDisabled();
  await reason.fill("  Guardian requested suspension  ");
  const rowBadges = await result
    .locator(".portal-guardian-badges .admin-status")
    .all();
  expect(rowBadges).toHaveLength(2);
  const centers = await Promise.all(
    rowBadges.map(async (badge) => {
      const box = (await badge.boundingBox())!;
      return box.y + box.height / 2;
    }),
  );
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
  await action.click();
  const dialog = page.getByRole("dialog", {
    name: "Deactivate Guardian Account",
  });
  await expect(dialog).toContainText("signed out everywhere");
  await dialog
    .getByRole("button", { name: "Deactivate Account", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const call = fixture.requests.find((request) =>
    request.path.endsWith("/active"),
  );
  expect(call).toMatchObject({
    method: "POST",
    path: `/staff/guardians/${fixture.firstGuardian.id}/active`,
    body: { active: false, reason: "Guardian requested suspension" },
  });
  expect(call!.headers["x-praxisrx-application"]).toBe(
    "reception/guardian-portal",
  );
  await expect(
    summary.locator(".admin-status", { hasText: "Inactive" }),
  ).toHaveCount(0);
  const activate = accountStatus.getByRole("button", {
    name: "Activate Account",
    exact: true,
  });
  await expect(activate).toBeVisible();
  await expect(notice).toContainText("sign in again");
  await expect(reason).toHaveValue("");
  await expect(activate).toBeDisabled();
  await reason.fill("Identity verified");
  // Reactivating is solid teal, apart from Create (teal on white) and
  // Deactivate (red).
  await expect(activate).toHaveCSS("background-color", "rgb(0, 116, 118)");
  await expect(activate).toHaveCSS("color", "rgb(255, 255, 255)");
  const inactive = result.getByText("Inactive", { exact: true });
  await expect(inactive).toBeVisible();
  const inactiveBox = (await inactive.boundingBox())!;
  const nameBox = (await result.locator("strong").boundingBox())!;
  expect(
    Math.abs(
      inactiveBox.y + inactiveBox.height / 2 - nameBox.y - nameBox.height / 2,
    ),
  ).toBeLessThanOrEqual(2);
  expect(inactiveBox.x).toBeGreaterThanOrEqual(nameBox.x + nameBox.width);
  const unavailable = portal.locator(".portal-guardian-binding .callout", {
    hasText: "Linking is unavailable for this account or your permissions.",
  });
  await expect(unavailable).toHaveClass("callout warning");
  await expect(unavailable).toHaveCSS("background-color", "rgb(255, 247, 231)");
  await activate.click();
  const activateDialog = page.getByRole("dialog", {
    name: "Activate Guardian Account",
  });
  await activateDialog
    .getByRole("button", { name: "Activate Account" })
    .click();
  await expect(activateDialog).toHaveCount(0);
  expect(
    fixture.requests
      .filter((request) => request.path.endsWith("/active"))
      .map((request) => request.body),
  ).toEqual([
    { active: false, reason: "Guardian requested suspension" },
    { active: true, reason: "Identity verified" },
  ]);
  await expect(action).toBeVisible();
  await expect(reason).toHaveValue("");
});

test("a linked patient can be unlinked from the selected guardian with a recorded reason", async ({
  page,
}) => {
  const fixture = await portalFixture(page, { guardians: 5 });
  const portal = page.locator(".reception-guardian-portal");
  await portal
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const summary = portal.locator(".portal-account-summary");
  const linked = summary.locator(".portal-linked-patient");
  await expect(linked).toHaveCount(1);
  const unlink = linked.getByRole("button", {
    name: `Unlink ${fixture.patient.name}`,
    exact: true,
  });
  await expect(unlink).toBeVisible();
  // The action sits under the relationship badge and reads as destructive.
  const badgeBox = (await linked
    .locator(".portal-linked-patient-side > .admin-status")
    .boundingBox())!;
  const unlinkBox = (await unlink.boundingBox())!;
  expect(unlinkBox.y).toBeGreaterThanOrEqual(badgeBox.y + badgeBox.height);
  await expect(unlink).toHaveCSS("color", "rgb(179, 68, 68)");
  await unlink.click();
  const dialog = page.getByRole("dialog", { name: "Unlink Patient" });
  await expect(dialog).toContainText(fixture.patient.name);
  await expect(dialog).toContainText(fixture.firstGuardian.name);
  const confirm = dialog.getByRole("button", {
    name: "Unlink Patient",
    exact: true,
  });
  // A reason is required before anything is sent.
  await expect(confirm).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "Reason for Unlinking" })
    .fill("Linked to the wrong child");
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  const call = fixture.requests.find((request) =>
    request.path.endsWith("/revoke"),
  );
  expect(call).toMatchObject({
    method: "POST",
    path: "/staff/bindings/synthetic-linked/revoke",
    body: { reason: "Linked to the wrong child" },
  });
  expect(call!.headers["x-praxisrx-application"]).toBe(scope);
  // The reloaded list no longer shows the patient.
  await expect(linked).toHaveCount(0);
  await expect(summary.locator(".portal-linked-patients-empty")).toBeVisible();
});

test("unlinking is hidden without the guardian app's delete level", async ({
  page,
}) => {
  const fixture = await portalFixture(page, { guardians: 4 });
  const portal = page.locator(".reception-guardian-portal");
  await portal
    .getByRole("button", {
      name: `Select ${fixture.firstGuardian.name}`,
      exact: true,
    })
    .click();
  const linked = portal.locator(".portal-linked-patient");
  await expect(linked).toHaveCount(1);
  await expect(linked.getByRole("button", { name: /Unlink/ })).toHaveCount(0);
});

test("Arabic portal keeps numeric names visible, tight sidebar spacing, a steady binding form and a visit list that fits the window", async ({
  page,
}) => {
  const fixture = await portalFixture(page, { lang: "ar", guardians: 5 });
  fixture.firstGuardian.name = "666";
  await page.reload();
  const result = page
    .locator(".portal-guardian-result")
    .filter({ hasText: "666" });
  const nameText = await result.locator("strong").evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return { left: rect.left, width: rect.width };
  });
  expect(nameText.width).toBeGreaterThan(0);
  const badgeBox = (await result
    .getByText("نشط", { exact: true })
    .boundingBox())!;
  const nameBox = (await result.locator("strong").boundingBox())!;
  expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(nameText.left);
  expect(
    Math.abs(badgeBox.y + badgeBox.height / 2 - nameBox.y - nameBox.height / 2),
  ).toBeLessThanOrEqual(2);
  await expect(result.getByRole("button")).toHaveCount(1);
  // The directory card keeps its fields and cards close to its border.
  const directory = page.locator(".portal-guardian-directory");
  await expect(directory).toHaveCSS("padding-top", "16px");
  // The list pages ten guardians at a time.
  expect(
    fixture.requests.some(
      (request) =>
        request.path.startsWith("/staff/guardians?") &&
        new URL(request.path, "http://synthetic").searchParams.get("limit") ===
          "10",
    ),
  ).toBe(true);
  // Creating is teal on white; deactivating reads as a warning.
  await expect(
    page.getByRole("button", { name: "إنشاء حساب", exact: true }),
  ).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const directoryBox = (await directory.boundingBox())!;
  const resultBox = (await result.boundingBox())!;
  expect(resultBox.x - directoryBox.x).toBeLessThanOrEqual(18);
  expect(
    directoryBox.x + directoryBox.width - (resultBox.x + resultBox.width),
  ).toBeLessThanOrEqual(18);

  // With no active links, the message sits in the middle of "Patients".
  await page.route("**/api/v1/staff/bindings?**", async (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: { data: [] },
          headers: { "X-Has-More": "false", "X-Page-Limit": "25" },
        })
      : route.fallback(),
  );
  await result.locator(".portal-guardian-select").click();
  const activation = section(page, "activation");
  await expect(activation.getByRole("heading")).toHaveText("حالة الحساب");
  const action = activation.getByRole("button", {
    name: "إيقاف الحساب",
    exact: true,
  });
  await expect(activation.locator(".callout")).toContainText("تسجيل خروج");
  await activation
    .getByRole("textbox", { name: "السبب" })
    .fill("طلب ولي الأمر");
  await expect(action).toHaveCSS("background-color", "rgb(252, 235, 236)");
  await expect(action).toHaveCSS("color", "rgb(179, 68, 68)");
  // With no active links, the message sits in the middle of "Patients",
  // which is open from the start.
  const summary = page.locator(".portal-account-summary");
  await expect(summary.getByRole("region", { name: "المرضى" })).toBeVisible();
  const empty = summary.locator(".portal-linked-patients-empty");
  await expect(empty).toHaveText("لا توجد روابط فعالة في النتائج المحمّلة.");
  const emptyBox = (await empty.boundingBox())!;
  const emptyText = await empty.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
  expect(
    Math.abs(
      emptyText.x + emptyText.width / 2 - (emptyBox.x + emptyBox.width / 2),
    ),
  ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(
      emptyText.y + emptyText.height / 2 - (emptyBox.y + emptyBox.height / 2),
    ),
  ).toBeLessThanOrEqual(2);

  // Choosing or clearing the patient never moves the fields below, even
  // while the visits load.
  await page.route(
    "**/api/v1/staff/patients/*/attended-visits**",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fallback();
    },
  );
  const binding = section(page, "bindings").locator(".card").first();
  const visits = binding.getByRole("combobox", {
    name: "الزيارة التي حضر فيها المريض فعلياً",
    exact: true,
  });
  const watchCheckbox = () =>
    page.evaluate(() => {
      const tops: number[] = [];
      (window as unknown as { checkboxTops: number[] }).checkboxTops = tops;
      const tick = () => {
        const box = document
          .querySelector<HTMLInputElement>(
            '[data-portal-section="bindings"] input[type="checkbox"]',
          )
          ?.getBoundingClientRect();
        // Measured against the page, so scrolling does not count as a move.
        if (box) tops.push(Math.round(box.top + scrollY));
        if (tops.length < 90) requestAnimationFrame(tick);
      };
      tick();
    });
  const checkboxMoved = () =>
    page.evaluate(() => {
      const tops = (window as unknown as { checkboxTops: number[] })
        .checkboxTops;
      return Math.max(...tops) - Math.min(...tops);
    });
  const patientField = binding.getByRole("combobox", {
    name: "المريض",
    exact: true,
  });
  await watchCheckbox();
  await patientField.fill(fixture.patient.name);
  await binding
    .getByRole("option")
    .filter({ hasText: fixture.patient.name })
    .first()
    .click();
  await expect(visits).toBeEnabled();
  await page.waitForTimeout(500);
  expect(await checkboxMoved()).toBe(0);
  // A real press on the field's clear button (held like a person's click)
  // neither flashes the results list open nor moves the fields.
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => {
    const seen = { listbox: false };
    (window as unknown as { patientList: typeof seen }).patientList = seen;
    const started = performance.now();
    const tick = () => {
      if (
        document.querySelector(
          '[data-portal-section="bindings"] .verify-binding-patient [role="listbox"]',
        )
      )
        seen.listbox = true;
      if (performance.now() - started < 1500) requestAnimationFrame(tick);
    };
    tick();
  });
  await watchCheckbox();
  const patientBox = (await patientField.boundingBox())!;
  // Right-to-left: the clear button is at the field's left end.
  await page.mouse.move(
    patientBox.x + 16,
    patientBox.y + patientBox.height / 2,
  );
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(patientField).toHaveValue("");
  await expect(patientField).toBeFocused();
  await expect(visits).toBeDisabled();
  await page.waitForTimeout(500);
  expect(await checkboxMoved()).toBe(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { patientList: { listbox: boolean } }).patientList
          .listbox,
    ),
  ).toBe(false);
  await patientField.fill(fixture.patient.name);
  await binding
    .getByRole("option")
    .filter({ hasText: fixture.patient.name })
    .first()
    .click();
  await expect(visits).toBeEnabled();

  // The visit list opens toward the side with room.
  const visitList = binding.getByRole("listbox", {
    name: "الزيارة التي حضر فيها المريض فعلياً",
  });
  await visits.evaluate((node) =>
    window.scrollBy(0, node.getBoundingClientRect().bottom - innerHeight + 40),
  );
  await visits.click();
  let fieldBox = (await visits.boundingBox())!;
  let listBox = (await visitList.boundingBox())!;
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(fieldBox.y);
  await page.keyboard.press("Escape");
  await visits.evaluate((node) =>
    window.scrollBy(0, node.getBoundingClientRect().top - 120),
  );
  await visits.click();
  fieldBox = (await visits.boundingBox())!;
  listBox = (await visitList.boundingBox())!;
  expect(listBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
});

test("a full page of ten guardians shows every card without scrolling inside the list", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  const ten = Array.from({ length: 10 }, (_, index) => ({
    ...fixture.firstGuardian,
    id: `ten-guardian-${index}`,
    name: `Synthetic Guardian ${index + 1}`,
  }));
  await page.route("**/api/v1/staff/guardians?**", (route) =>
    route.fulfill({
      json: { data: ten },
      headers: { "X-Has-More": "true", "X-Page-Limit": "10" },
    }),
  );
  await page.reload();
  const list = page.locator(".portal-directory-results");
  await expect(list.locator(".portal-guardian-result")).toHaveCount(10);
  // The list is as tall as its cards: nothing is hidden behind a scrollbar.
  const overflow = await list.evaluate(
    (node) => node.scrollHeight - node.clientHeight,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(list).not.toHaveCSS("overflow-y", "auto");
  const last = (await list
    .locator(".portal-guardian-result")
    .last()
    .boundingBox())!;
  const listBox = (await list.boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(
    listBox.y + listBox.height + 1,
  );
});

test("the display area fills its space, matches the list height, keeps the footer still and refuses recovery for a deactivated account", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1100 });
  const fixture = await portalFixture(page, { guardians: 5 });
  const guardians = [
    { ...fixture.firstGuardian, id: "still-one", name: "Synthetic Still One" },
    { ...fixture.firstGuardian, id: "still-two", name: "Synthetic Still Two" },
    {
      ...fixture.firstGuardian,
      id: "still-off",
      name: "Synthetic Deactivated",
      active: false,
    },
  ];
  await page.route("**/api/v1/staff/guardians?**", (route) =>
    route.fulfill({
      json: { data: guardians },
      headers: { "X-Has-More": "false", "X-Page-Limit": "10" },
    }),
  );
  // Several linked patients, loaded slowly, make the display area the taller
  // column, so its loading would move the footer.
  await page.route("**/api/v1/staff/bindings?**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 250));
    await route.fulfill({
      json: {
        data: [1, 2, 3, 4].map((index) => ({
          id: `still-link-${index}`,
          patientId: `still-patient-${index}`,
          patientName: `Synthetic Child ${index}`,
          patientNumber: String(9100 + index),
          relationship: "Mother",
        })),
      },
      headers: { "X-Has-More": "false", "X-Page-Limit": "25" },
    });
  });
  await page.reload();
  await expect(page.locator(".portal-guardian-result")).toHaveCount(3);

  // Before a choice, the prompt card fills the display area and ends level
  // with the guardian list.
  const directory = (await page
    .locator(".portal-guardian-directory")
    .boundingBox())!;
  const prompt = (await page
    .locator(".portal-guardian-placeholder")
    .boundingBox())!;
  const stack = (await page.locator(".portal-actions-stack").boundingBox())!;
  expect(Math.abs(prompt.width - stack.width)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(prompt.y + prompt.height - (directory.y + directory.height)),
  ).toBeLessThanOrEqual(1);

  const choose = (name: string) =>
    page.getByRole("button", { name: `Select ${name}`, exact: true }).click();
  await choose("Synthetic Still One");
  await expect(page.locator(".portal-linked-patient")).toHaveCount(4);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const tops: number[] = [];
    (window as unknown as { footerTops: number[] }).footerTops = tops;
    const started = performance.now();
    const tick = () => {
      const footer = document.querySelector("footer");
      if (footer)
        tops.push(Math.round(footer.getBoundingClientRect().top + scrollY));
      if (performance.now() - started < 4000) requestAnimationFrame(tick);
    };
    tick();
  });
  for (const name of [
    "Synthetic Still Two",
    "Synthetic Still One",
    "Synthetic Still Two",
  ]) {
    await choose(name);
    await expect(page.locator(".portal-linked-patient")).toHaveCount(4);
    await page.waitForTimeout(350);
  }
  const footerTops = await page.evaluate(
    () => (window as unknown as { footerTops: number[] }).footerTops,
  );
  expect(footerTops.length).toBeGreaterThan(10);
  expect(Math.max(...footerTops) - Math.min(...footerTops)).toBe(0);

  // A deactivated account offers no access recovery.
  await choose("Synthetic Deactivated");
  const recovery = section(page, "recovery");
  await expect(
    recovery.locator(".callout.warning", {
      hasText: "Access cannot be recovered for a deactivated account.",
    }),
  ).toBeVisible();
  await expect(recovery.locator('input[name="reason"]')).toHaveCount(0);
  // The recovery title keeps its dividing line, as with the form.
  await expect(recovery.locator(".card-title")).toHaveCSS(
    "border-bottom-width",
    "1px",
  );
  // Linking is unavailable, so its how-to notice is not shown either.
  const bindingCard = page.locator(".portal-guardian-binding");
  await expect(bindingCard.locator(".callout.warning")).toBeVisible();
  await expect(bindingCard).not.toContainText("Linking requires");
  await expect(recovery.locator('button[type="submit"]')).toHaveCount(0);
});
