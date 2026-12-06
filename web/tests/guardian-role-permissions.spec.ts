import { expect, test, type Page } from "@playwright/test";
import type { Actor } from "../src/shared/api";
import {
  resolveWorkspaceLocation,
  staffWorkspaceRole,
  workspaceNavigation,
} from "../src/workspaces/workspace-model";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

function guardian(applicationLevels?: Record<string, number>): Actor {
  return {
    id: "guardian-role-user",
    name: "Role Guardian",
    portal: "guardian",
    permissions: [],
    mustChangePassword: false,
    ...(applicationLevels === undefined ? {} : { applicationLevels }),
  };
}

test("guardian roles expose only enabled features and keep account access", () => {
  expect(
    workspaceNavigation(guardian({}), "guardian").map(({ id }) => id),
  ).toEqual(["home", "profile"]);
  expect(
    workspaceNavigation(guardian({ "guardian-records": 1 }), "guardian").map(
      ({ id }) => id,
    ),
  ).toEqual(["home", "records", "profile"]);
  expect(
    workspaceNavigation(
      guardian({ "guardian-appointments": 1, "guardian-payments": 1 }),
      "guardian",
    ).map(({ id }) => id),
  ).toEqual(["home", "appointments", "finance", "profile"]);
  expect(
    workspaceNavigation(guardian(), "guardian").map(({ id }) => id),
  ).toEqual([
    "home",
    "children",
    "appointments",
    "messages",
    "records",
    "documents",
    "finance",
    "profile",
  ]);
});

test("disabled guardian deep links resolve to home before resource components mount", () => {
  for (const page of [
    "children",
    "appointments",
    "messages",
    "records",
    "documents",
    "finance",
  ]) {
    expect(
      resolveWorkspaceLocation(guardian({}), { surface: "guardian", page }),
    ).toEqual({ surface: "guardian", page: "home" });
  }
  expect(
    resolveWorkspaceLocation(guardian({ "guardian-records": 1 }), {
      surface: "guardian",
      page: "records",
    }),
  ).toEqual({ surface: "guardian", page: "records" });
});

test("documents are reachable without medical-record access", () => {
  const actor = guardian({ "guardian-documents": 1 });
  expect(workspaceNavigation(actor, "guardian").map(({ id }) => id)).toEqual([
    "home",
    "documents",
    "profile",
  ]);
  expect(
    resolveWorkspaceLocation(actor, { surface: "guardian", page: "documents" }),
  ).toEqual({ surface: "guardian", page: "documents" });
  expect(
    resolveWorkspaceLocation(actor, { surface: "guardian", page: "records" }),
  ).toEqual({ surface: "guardian", page: "home" });
});

test("legacy staff role inference follows administrator, clinical and assistant authority", () => {
  const staff = (
    permissions: string[],
    workspaceRole?: Actor["workspaceRole"],
  ): Actor => ({
    ...guardian(),
    portal: "staff",
    permissions,
    ...(workspaceRole ? { workspaceRole } : {}),
  });
  expect(staffWorkspaceRole(staff(["*"]))).toBe("admin");
  expect(
    staffWorkspaceRole(
      staff(["users.manage", "settings.manage", "clinical.read"]),
    ),
  ).toBe("admin");
  expect(staffWorkspaceRole(staff(["clinical.create"]))).toBe("doctor");
  expect(staffWorkspaceRole(staff(["clinical.read"]))).toBe("doctor");
  expect(staffWorkspaceRole(staff(["clinical.write"]))).toBe("doctor");
  expect(staffWorkspaceRole(staff(["users.manage"]))).toBe("assistant");
  expect(staffWorkspaceRole(staff(["*"], "assistant"))).toBe("assistant");
  expect(staffWorkspaceRole(staff([], "admin"))).toBe("admin");
});

async function portal(
  page: Page,
  levels: Record<string, number>,
  path = "home",
  extra: (path: string, query: URLSearchParams) => unknown = () => undefined,
) {
  await serveRegistrationBuild(page);
  await page.addInitScript(() => {
    localStorage.setItem("praxisrx-language", "en");
    localStorage.setItem("praxisrx-theme", "light");
  });
  const calls: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    calls.push(path);
    let data: unknown = [];
    const override = extra(path, new URL(route.request().url()).searchParams);
    if (override !== undefined) data = override;
    else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        guardianPortalEnabled: true,
        clinic: {
          nameEn: "Role test clinic",
          nameAr: "عيادة اختبار",
          phone: "01000000000",
        },
        schedule: {},
        visitTypes: [],
        policies: [],
      };
    else if (path === "/guardian/auth/me")
      data = {
        actor: guardian(levels),
        csrf: "synthetic-csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/guardian/children")
      data = {
        patients: [
          {
            id: "role-child",
            name: "Role Child",
            dob: "2023-05-02",
            gender: "female",
            verified: true,
            version: 1,
          },
        ],
        requests: [],
        patientsHasMore: false,
        requestsHasMore: false,
      };
    else if (path === "/guardian/profile")
      data = {
        id: "guardian-role-user",
        name: "Role Guardian",
        phone: "01000000000",
      };
    else if (path === "/guardian/print-artifacts")
      data = [{ id: "issued-note", createdAt: "2026-10-31T08:00:00Z" }];
    else if (
      path === "/guardian/print-artifacts/issued-note" ||
      path === "/guardian/records/export"
    ) {
      await route.fulfill({
        body: "synthetic document",
        contentType: "application/octet-stream",
      });
      return;
    } else if (path === "/guardian/clinical-profile") data = {};
    else if (path === "/guardian/application-access")
      data = openApplicationStates([]);
    await route.fulfill({ json: { data } });
  });
  await page.goto("/guardian/" + path);
  await expect(page.locator(".sidebar nav")).toBeVisible();
  return calls;
}

test("a guardian home with no optional features makes no feature data requests", async ({
  page,
}) => {
  const calls = await portal(page, {});
  await expect(page.locator(".guardian-home")).toBeVisible();
  await expect(page.locator(".guardian-help")).toBeVisible();
  // Profile lives in the header, so a guardian with no features sees Home only.
  await expect(page.locator(".sidebar nav button")).toHaveCount(1);
  await expect(page.locator(".guardian-shortcut")).toHaveCount(0);
  expect(
    calls.filter(
      (path) =>
        path.startsWith("/guardian/") &&
        ![
          "/guardian/auth/me",
          "/guardian/application-access",
          "/guardian/notifications",
        ].includes(path),
    ),
  ).toEqual([]);
});

test("disabled guardian deep links cannot fetch their feature resources", async ({
  page,
}) => {
  const calls = await portal(page, {}, "finance");
  await expect(page).toHaveURL(/\/guardian\/home$/);
  await expect(page.locator(".guardian-home")).toBeVisible();
  expect(
    calls.filter((path) =>
      /children|financial|payments|charges|refunds/.test(path),
    ),
  ).toEqual([]);
});

test("patient access keeps clinical and financial actions disabled", async ({
  page,
}) => {
  const calls = await portal(page, { "guardian-children": 1 });
  await expect(page.locator(".guardian-child-card")).toBeVisible();
  await expect(
    page
      .locator(".guardian-child-actions")
      .getByRole("button", { name: /Medical Records|Payments|Book|Documents/ }),
  ).toHaveCount(0);
  await expect(page.locator(".guardian-shortcut")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Book an Appointment", exact: true }),
  ).toHaveCount(0);
  expect(calls).toContain("/guardian/children");
  expect(
    calls.filter((path) => /appointments|booking-requests|chat/.test(path)),
  ).toEqual([]);
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: "Patients", exact: true })
    .click();
  await expect(
    page.locator(".guardian-children .guardian-child-card"),
  ).toBeVisible();
  await expect(
    page
      .locator(".guardian-children .guardian-child-actions")
      .getByRole("button", { name: /Medical Records|Finance|Book|Documents/ }),
  ).toHaveCount(0);
  // Patient cards no longer offer contact edits or addition requests.
  await expect(
    page.locator(".guardian-children .guardian-child-card").getByRole("button"),
  ).toHaveCount(0);
  await expect(page.locator(".guardian-child-registration")).toHaveCount(0);
});

test("guardian profile editing remains available with no optional features", async ({
  page,
}) => {
  await portal(page, {}, "profile");
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Full name", exact: true }),
  ).toBeEditable();
});

test("record access works without patient management and does not fetch document resources", async ({
  page,
}) => {
  const calls = await portal(page, { "guardian-records": 1 }, "records");
  await page.getByLabel("Patient", { exact: true }).selectOption("role-child");
  await expect(
    page.locator(".guardian-record-tabs button[aria-pressed='true']"),
  ).toHaveText("Prescription");
  await page
    .locator(".guardian-record-tabs button")
    .filter({ hasText: "Tests" })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Export Clinical Timeline",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(calls).toContain("/guardian/test-orders");
  expect(calls).not.toContain("/guardian/print-artifacts");
  await expect(
    page
      .locator(".sidebar nav")
      .getByRole("button", { name: "Patients", exact: true }),
  ).toHaveCount(0);
});

test("guardian medical records use the tests timeline layout for prescriptions, treatment plans and follow-ups", async ({
  page,
}) => {
  const visits = [
    {
      id: "visit-new",
      patientId: "role-child",
      visitDate: "2026-11-20",
      arrivedAt: "2026-11-20T09:00:00Z",
      status: "completed",
    },
    {
      id: "visit-old",
      patientId: "role-child",
      visitDate: "2026-10-05",
      arrivedAt: "2026-10-05T09:00:00Z",
      status: "completed",
    },
  ];
  const records: Record<string, unknown>[] = [
    {
      id: "rx-new",
      patientId: "role-child",
      visitId: "visit-new",
      kind: "prescription",
      status: "saved",
      createdAt: "2026-11-20T09:30:00Z",
      body: {
        medicines: [{ name: "Synthetic Syrup", dose: "5 ml" }],
        instructions: "After meals",
        selectedTestOrderIds: [],
      },
    },
    {
      id: "rx-old",
      patientId: "role-child",
      visitId: "visit-old",
      kind: "prescription",
      status: "saved",
      createdAt: "2026-10-05T09:30:00Z",
      body: {
        medicines: [{ name: "Older Drops", dose: "2 drops" }],
        instructions: "Twice daily",
        selectedTestOrderIds: [],
      },
    },
    {
      id: "plan-new",
      patientId: "role-child",
      visitId: "visit-new",
      kind: "treatment_plan",
      status: "saved",
      createdAt: "2026-11-20T09:35:00Z",
      body: { instructions: "Read the synthetic treatment plan" },
    },
    {
      id: "fu-new",
      patientId: "role-child",
      visitId: "visit-new",
      kind: "followup",
      status: "saved",
      createdAt: "2026-11-20T09:40:00Z",
      body: {
        type: "Growth Follow-Up",
        targetDate: "2026-12-01",
        notes: "Review the cough",
      },
    },
  ];
  const orders = [
    {
      id: "order-old",
      patientId: "role-child",
      visitId: "visit-old",
      resultVisitId: "visit-old",
      name: "Synthetic Blood Count",
      category: "lab",
      status: "resulted",
      result: { text: "Within range" },
      createdAt: "2026-10-05T09:20:00Z",
    },
  ];
  const calls = await portal(
    page,
    { "guardian-records": 1 },
    "records",
    (path, query) => {
      if (path === "/guardian/visits")
        return visits.filter(
          (visit) => !query.get("id") || visit.id === query.get("id"),
        );
      if (path === "/guardian/records") {
        const kinds = query.get("kind")?.split(",");
        return records.filter(
          (record) =>
            (!kinds || kinds.includes(String(record.kind))) &&
            (!query.get("visitId") || record.visitId === query.get("visitId")),
        );
      }
      if (path === "/guardian/test-orders")
        return orders.filter(
          (order) =>
            !query.get("visitId") || order.visitId === query.get("visitId"),
        );
      return undefined;
    },
  );
  await page.getByLabel("Patient", { exact: true }).selectOption("role-child");
  const tabs = page.locator(".guardian-record-tabs button");
  await expect(tabs).toHaveText([
    "Prescription",
    "Treatment Plan",
    "Tests",
    "Vaccination",
    "Follow-Up",
  ]);

  const history = page.locator(".guardian-visit-history:visible");
  const timeline = history.getByRole("list", { name: "Visit Timeline" });
  const timelineLayout = () =>
    timeline.evaluate((list) => {
      const panel = list
        .closest(".guardian-visit-history")!
        .getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      return [
        bounds.left - panel.left,
        bounds.right - panel.right,
        bounds.top - panel.top,
      ];
    });
  await tabs.filter({ hasText: "Tests" }).click();
  await expect(history).toContainText("Synthetic Blood Count");
  const testsPanel = history.locator(".guardian-timeline-panel");
  await expect(testsPanel).toHaveCSS("border-top-width", "1px");
  await expect(testsPanel).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const testsTimelineLayout = await timelineLayout();

  await tabs.filter({ hasText: "Prescription" }).click();
  await expect(history.locator(".clinical-history-visit")).toHaveCount(2);
  await expect(history).toContainText("Synthetic Syrup");
  await expect(history).toContainText("Older Drops");
  expect(await timelineLayout()).toEqual(testsTimelineLayout);

  await tabs.filter({ hasText: "Treatment Plan" }).click();
  const treatmentPlan = history.locator(".clinical-summary-full-text");
  await expect(treatmentPlan).toHaveText("Read the synthetic treatment plan");
  await expect(treatmentPlan).toHaveCSS("border-top-width", "0px");
  await expect(treatmentPlan).toHaveCSS("padding", "0px");
  expect(await timelineLayout()).toEqual(testsTimelineLayout);

  await tabs.filter({ hasText: "Follow-Up" }).click();
  const followup = history.locator('[data-record-kind="followup"]');
  await expect(followup.locator('[data-record-field="type"]')).toContainText(
    "Growth Follow-Up",
  );
  await expect(
    followup.locator('[data-record-field="targetDate"]'),
  ).toBeVisible();
  await expect(followup.locator('[data-record-field="notes"]')).toHaveCount(0);
  expect(await timelineLayout()).toEqual(testsTimelineLayout);

  await tabs.filter({ hasText: "Tests" }).click();
  await expect(history).toContainText("Synthetic Blood Count");

  await page.screenshot({
    path: test.info().outputPath("guardian-records-tests.png"),
    fullPage: true,
  });
  expect(calls.filter((path) => path.startsWith("/staff/"))).toEqual([]);
});

test("documents-only guardian can download and export without fetching medical-record screens", async ({
  page,
}) => {
  const calls = await portal(page, { "guardian-documents": 1 }, "documents");
  await expect(page).toHaveURL(/\/guardian\/documents$/);
  await page.getByLabel("Patient", { exact: true }).selectOption("role-child");
  await expect(
    page.getByRole("heading", {
      name: "Export Clinical Timeline",
      exact: true,
    }),
  ).toBeVisible();
  const issued = page.getByRole("button", { name: /Download Issued PDF/ });
  await expect(issued).toBeVisible();
  const file = page.waitForEvent("download");
  await issued.click();
  const issuedDownload = await file;
  expect(issuedDownload.suggestedFilename()).toBe(
    "PraxisRX-record-issued-note.pdf",
  );
  await issuedDownload.saveAs(test.info().outputPath("issued-note.pdf"));
  await page.getByLabel("From", { exact: true }).fill("2026-10-01");
  await page.getByLabel("To", { exact: true }).fill("2026-10-31");
  await page.getByLabel("File Format", { exact: true }).selectOption("docx");
  const timeline = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const timelineDownload = await timeline;
  expect(timelineDownload.suggestedFilename()).toBe(
    "PraxisRX-timeline-role-child.docx",
  );
  await timelineDownload.saveAs(
    test.info().outputPath("clinical-timeline.docx"),
  );
  expect(calls).toContain("/guardian/print-artifacts");
  expect(calls).toContain("/guardian/records/export");
  expect(
    calls.filter((path) =>
      /^\/guardian\/(records$|test-orders|clinical-profiles?|external-results|growth|visits|vaccination)/.test(
        path,
      ),
    ),
  ).toEqual([]);
  await expect(
    page
      .locator(".sidebar nav")
      .getByRole("button", { name: "Medical Records", exact: true }),
  ).toHaveCount(0);
});
