import { expect, test, type Page, type Locator } from "@playwright/test";
import type { Actor } from "../src/api";
import { hasOperation, projectApplicationActor } from "../src/permissions";
import { applicationScopeResources } from "../src/system-role-permission-groups";
import {
  workspaceApplicationScope,
  workspaceNavigation,
} from "../src/workspace-model";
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
    identity: "SYNTHETIC-IDENTITY-1",
    phone: "01000000001",
    active: true,
    version: 1,
  };
  const laterGuardian = {
    ...firstGuardian,
    id: "portal-guardian-later",
    name: lang === "ar" ? "مريم نتيجة لاحقة" : "Mariam Later Synthetic",
    username: "synthetic.later",
    identity: "SYNTHETIC-IDENTITY-2",
  };
  const attendedVisit = {
    id: "portal-attended-visit",
    patientId: patient.id,
    status: "completed",
    arrivedAt: "2026-10-30T09:00:00Z",
    version: 1,
  };
  const requests: SeenRequest[] = [];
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
    else if (path === "/staff/guardians") {
      const later = Number(url.searchParams.get("offset") || 0) > 0;
      data = [later ? laterGuardian : firstGuardian];
      more = !later;
      pageLimit = 1;
    } else if (path === "/staff/patients") data = [patient];
    else if (path === "/staff/visits" || path.endsWith("/attended-visits"))
      data = [
        attendedVisit,
        { ...attendedVisit, id: "not-attended", arrivedAt: "" },
        { ...attendedVisit, id: "cancelled-attendance", status: "cancelled" },
        { ...attendedVisit, id: "other-child", patientId: "another-patient" },
      ];
    else if (
      path === "/staff/child-requests" &&
      url.searchParams.get("countOnly") === "true"
    )
      data = { pending: 1 };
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
    else if (path === "/staff/child-requests")
      data = [
        {
          id: "portal-child-request",
          guardianId: firstGuardian.id,
          guardianName: firstGuardian.name,
          guardianPhone: firstGuardian.phone,
          name: patient.name,
          dob: patient.dob,
          status: "pending",
          relationship: "Mother",
          version: 1,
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
          relationship: "Mother",
        },
      ];
    else if (path === "/staff/bindings") data = { id: "synthetic-binding" };
    else if (path.endsWith("/active")) {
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
        fixture.requests.some(
          (r) =>
            r.path.startsWith("/staff/guardians") ||
            r.path.startsWith("/staff/child-requests"),
        ),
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
    await expect(portal.getByRole("tab")).toHaveCount(3);
    await expect(page.locator("#reception-guardian-tab-recovery")).toHaveCount(
      0,
    );
    await expect(page.locator("#reception-guardian-tab-create")).toHaveCount(0);
    await expect(section(page, "create")).toHaveCount(0);
    for (const id of ["bindings", "requests", "bookings"]) {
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
    for (const id of ["bindings", "requests", "bookings"]) {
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
  // The whole card is the selection control: it shows the phone and the
  // national ID (not the username) and holds no separate Select button.
  await expect(card).toHaveClass(/portal-guardian-result/);
  // Phone and ID badges carry icons (labels only for screen readers); the
  // account state sits at the opposite end of the same row.
  const contact = card.locator(".portal-guardian-contact .admin-status");
  await expect(contact).toHaveText([
    `Phone${fixture.firstGuardian.phone}`,
    `ID${fixture.firstGuardian.identity}`,
  ]);
  await expect(contact.locator("svg")).toHaveCount(2);
  await expect(contact.locator(".visually-hidden")).toHaveCount(2);
  const status = card.locator(".portal-guardian-badges > .admin-status");
  await expect(status).toHaveText("Active");
  const firstBadge = (await contact.first().boundingBox())!;
  const statusBox = (await status.boundingBox())!;
  const cardBox = (await card.boundingBox())!;
  expect(
    Math.abs(
      firstBadge.y +
        firstBadge.height / 2 -
        (statusBox.y + statusBox.height / 2),
    ),
  ).toBeLessThanOrEqual(2);
  // English is left-to-right: the state badge ends at the card's far side.
  expect(statusBox.x).toBeGreaterThan(cardBox.x + cardBox.width / 2);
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
  // "Create Account" sits on the search field's row, aligned with the box.
  const searchBox = (await page
    .getByRole("searchbox", { name: "Search Guardians", exact: true })
    .boundingBox())!;
  const create = (await page
    .getByRole("button", { name: "Create Account", exact: true })
    .boundingBox())!;
  expect(
    Math.abs(searchBox.y + searchBox.height - (create.y + create.height)),
  ).toBeLessThanOrEqual(1);
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(placeholder).toHaveCount(0);
  const binding = section(page, "bindings").locator(".card").first();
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
  await expect(visits.locator("option")).toHaveCount(2);
  await visits.selectOption(fixture.attendedVisit.id);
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

test("child registration review keeps the request's guardian and relationship in the verified binding", async ({
  page,
}) => {
  const fixture = await portalFixture(page);
  await page.locator("#reception-guardian-tab-requests").click();
  const review = section(page, "requests");
  await review.locator("summary").click();
  await expect(review).toContainText(fixture.firstGuardian.name);
  await expect(review).toContainText(fixture.firstGuardian.phone);
  await choosePatient(review, fixture.patient.name);
  await review
    .getByRole("combobox", { name: "Attended Visit", exact: true })
    .selectOption(fixture.attendedVisit.id);
  await review.getByRole("checkbox").check();
  await review.locator('button[type="submit"]').click();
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
    requestId: "portal-child-request",
  });
  expectScopedMutation(saved);
  expectNoAccountAdministrationReads(fixture.requests);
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
  const phone = dialog.locator('[name="phone"]');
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
  const phone = create.locator('input[name="phone"]');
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
  await create.locator('input[name="phone"]').fill("01000000002");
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
    phone: "01000000002",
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
  await page.locator("#reception-guardian-tab-requests").click();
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
  const disclosure = recovery.getByText("Reissue Temporary Password", {
    exact: true,
  });
  const reason = recovery.locator('input[name="reason"]');
  await expect(reason).toBeVisible();
  await disclosure.click();
  await expect(reason).toBeHidden();
  await disclosure.click();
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
  await recovery.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(recovery).not.toContainText("SyntheticRecoveryOnly!42");
  await page.locator("#reception-guardian-tab-requests").click();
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
    `Phone${fixture.firstGuardian.phone}`,
    `ID${fixture.firstGuardian.identity}`,
  ]);
  // "Patients" lists each linked patient as a card with badges.
  await summary.locator("summary").filter({ hasText: "Patients" }).click();
  const linked = summary.locator(".portal-linked-patient");
  await expect(linked).toHaveCount(1);
  await expect(linked.locator(".patient-search-result-name")).toHaveText(
    fixture.patient.name,
  );
  await expect(
    linked.locator('.patient-search-result-detail[data-field="file"]'),
  ).toContainText("9001");
  await expect(linked.locator(":scope > .admin-status")).toHaveText(
    "RelationshipMother",
  );
  // Deactivation asks first, then calls the guardian-only endpoint.
  await summary
    .getByRole("button", { name: "Deactivate Account", exact: true })
    .click();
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
    body: { active: false },
  });
  expect(call!.headers["x-praxisrx-application"]).toBe(
    "reception/guardian-portal",
  );
  await expect(
    summary.locator(".portal-guardian-badges > .admin-status"),
  ).toHaveText("Inactive");
  await expect(
    summary.getByRole("button", { name: "Activate Account", exact: true }),
  ).toBeVisible();
});
