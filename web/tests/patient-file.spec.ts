import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  options: {
    registryOnly?: boolean;
    merged?: boolean;
    permissions?: string[];
  } = {},
) {
  await page.clock.install({ time: new Date("2030-01-14T06:00:00Z") });
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const patient = {
    id: options.merged ? "alias" : "child",
    patientNumber: options.merged ? "2468" : "1234",
    canonicalPatientNumber: "1234",
    canonicalId: options.merged ? "child" : undefined,
    name: "Maya Hassan",
    dob: "2020-05-12",
    gender: "female",
    phone: "01000000000",
    address: "Synthetic Garden Street",
    version: 1,
  };
  const visit = {
    id: "visit",
    patientId: options.merged ? "alias" : "child",
    canonicalPatientId: "child",
    patientName: patient.name,
    visitType: "consult",
    priority: "normal",
    status: "waiting",
    arrivedAt: "2030-01-14T05:00:00Z",
    slotAt: "2030-01-14T05:00:00Z",
    createdAt: "2030-01-14T05:00:00Z",
    version: 1,
    chiefComplaint: "Cough",
    observations: {},
    requirements: {},
  };
  const record = {
    id: "record",
    patientId: visit.patientId,
    visitId: "visit",
    kind: "note",
    status: "signed",
    body: { text: "Prior respiratory assessment" },
    signedAt: "2030-01-13T10:00:00Z",
    createdAt: "2030-01-13T09:00:00Z",
    version: 2,
  };
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  const reads: string[] = [],
    posts: string[] = [],
    forbidden: string[] = [];
  const permissions =
    options.permissions ||
    (options.registryOnly
      ? ["patients.read"]
      : [
          "patients.read",
          "clinical.read",
          "appointments.manage",
          "queue.read",
          "tasks.manage",
          "payments.record",
          "chat.use",
        ]);
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    if (req.method() !== "GET") posts.push(path);
    else reads.push(path + url.search);
    if (
      options.registryOnly &&
      /\/(records|clinical-profiles|test-orders|external-results|charges|payments|financial-summary|chat|tasks|attachments|print-artifacts|visits)/.test(
        path,
      )
    ) {
      forbidden.push(path);
      return route.fulfill({
        status: 403,
        json: {
          error: { code: "forbidden", message: "Forbidden file section" },
        },
      });
    }
    let data: any = [];
    let more = false;
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameEn: "Synthetic clinic" },
        policies: [],
        schedule: {},
        visitTypes: [
          {
            id: "consult",
            nameEn: "Consultation",
            nameAr: "كشف",
            enabled: true,
            priceMinor: 15000,
          },
        ],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "staff",
          portal: "staff",
          workspaceRole: "assistant",
          name: "File reader",
          permissions,
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/patients") data = [patient];
    else if (path === `/staff/patients/${patient.id}`)
      data = { ...patient, history: [], historyHasMore: false };
    else if (path.endsWith("/history")) data = [];
    else if (path === "/staff/visits") {
      if (url.searchParams.get("offset"))
        data = [{ ...visit, id: "older", arrivedAt: "2029-12-01T08:00:00Z" }];
      else {
        data = [visit];
        more = true;
      }
    } else if (path === "/staff/records") data = [record];
    else if (path === "/staff/records/record") data = record;
    else if (path === "/staff/clinical-profiles") data = null;
    else if (path === "/staff/reception/day")
      data = {
        day: "2030-01-14",
        serverNow: "2030-01-14T06:00:00Z",
        nextDayAt: "2030-01-14T22:00:00Z",
        rows: [
          {
            ...visit,
            id: "visit:visit",
            kind: "visit",
            visitId: "visit",
            operatingDay: "2030-01-14",
            source: "staff",
            notes: "",
            dob: patient.dob,
          },
        ],
        counts: { expected: 0, waiting: 1, inRoom: 0, previous: 0 },
        room: null,
        hasMore: false,
      };
    else if (path === "/staff/reception/preferences")
      data = {
        version: 0,
        layout: "queue",
        queueShare: 55,
        density: "comfortable",
        columns: ["name"],
        views: [],
      };
    else if (path === "/staff/workflow-settings")
      data = {
        schedule: {
          visitTypes: [
            {
              id: "consult",
              enabled: true,
              nameEn: "Consultation",
              priceMinor: 15000,
            },
          ],
        },
        vitals: { fields: [] },
      };
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": String(more),
        "X-Page-Limit": "25",
        "X-Page-Offset": url.searchParams.get("offset") || "0",
      },
    });
  });
  await page.goto("/staff/patient-file");
  return {
    reads,
    posts,
    forbidden,
    patient,
    merge: () =>
      socket?.send(
        JSON.stringify({
          action: "patient.merge",
          resource: "child",
          createdAt: "2030-01-14T06:00:00Z",
        }),
      ),
  };
}
async function select(page: Page) {
  await page
    .getByRole("combobox", { name: "Find a patient file", exact: true })
    .fill("Maya");
  await page
    .getByRole("option")
    .filter({ hasText: "Maya Hassan" })
    .first()
    .click();
}

test("patient file displays numeric source and canonical references while requests retain original anchors", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  await select(page);
  const header = page.locator(".reception-file-identity");
  await expect(header.locator(".reception-file-number bdi")).toHaveText("2468");
  await header
    .getByRole("button", { name: "Current patient identifier", exact: true })
    .click();
  const identifiers = header.locator("#patient-file-identifier");
  await expect(identifiers.locator("bdi")).toHaveText(["2468", "1234"]);
  await expect(identifiers).not.toContainText("alias");
  expect(f.reads).toContain("/staff/patients/alias");
  expect(f.posts).toEqual([]);
});
test("patient file registry reader never fetches clinical or finance", async ({
  page,
}) => {
  const f = await fixture(page, { registryOnly: true });
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Clinical visits", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("tab", { name: "Patient account", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Synthetic Garden Street", { exact: false }),
  ).toBeVisible();
  expect(f.forbidden).toEqual([]);
  expect(f.posts).toEqual([]);
});
test("clinical reader sees paged visits and historical record details without implicit editing", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Load older visits", exact: true })
    .click();
  await expect
    .poll(() =>
      f.reads.some(
        (p) => p.startsWith("/staff/visits?") && p.includes("offset=25"),
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Open visit", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign record", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Create amendment", exact: true }),
  ).toHaveCount(0);
  expect(f.posts).toEqual([]);
});
test("alias selects original visit anchors while grouping reference stays canonical", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Open visit", exact: true })
    .first()
    .click();
  await expect
    .poll(() =>
      f.reads.some(
        (p) =>
          p.startsWith("/staff/records?") &&
          p.includes("patientId=alias") &&
          p.includes("visitId=visit"),
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Return to reception", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/reception/);
  await expect(
    page.getByText("Maya Hassan", { exact: true }).first(),
  ).toBeVisible();
  expect(f.posts).toEqual([]);
});
test("hidden tab never requests its resource before selection", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  expect(
    f.reads.some((p) =>
      /\/(records|clinical-profiles|charges|payments|chat|test-orders|external-results|attachments)/.test(
        p,
      ),
    ),
  ).toBe(false);
  for (const path of f.reads.filter((read) =>
    read.startsWith("/staff/tasks?"),
  )) {
    const query = new URL(path, "http://clinic").searchParams;
    expect(query.has("patientId")).toBe(false);
    expect(query.get("status")).toBe("pending");
    expect(query.get("limit")).toBe("200");
  }
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await expect
    .poll(() => f.reads.some((p) => p.startsWith("/staff/appointments?")))
    .toBe(true);
  expect(f.reads.some((p) => p.startsWith("/staff/records?"))).toBe(false);
});
test("clearing the selected child does not restore its file after refresh", async ({
  page,
}) => {
  await fixture(page);
  await select(page);
  await page
    .getByRole("button", { name: "Clear selected child", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Refresh file", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveCount(0);
});

test("clinical-only file reader uses known child context without registry lookups", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["clinical.read"] });
  await page
    .getByLabel("Known child identifier", { exact: true })
    .fill("child");
  await page
    .getByRole("button", { name: "Open authorized sections", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "View visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Open visit", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  expect(f.reads.some((p) => p.startsWith("/staff/patients"))).toBe(false);
  expect(f.posts).toEqual([]);
});
test("payment verifier sees authorized account history without clinical fetches", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "payments.verify"],
  });
  await select(page);
  await page.getByRole("tab", { name: "Patient account", exact: true }).click();
  await expect
    .poll(() => f.reads.some((p) => p.startsWith("/staff/charges?")))
    .toBe(true);
  await expect
    .poll(() => f.reads.some((p) => p.startsWith("/staff/payments?")))
    .toBe(true);
  expect(f.reads.some((p) => p.startsWith("/staff/records"))).toBe(false);
  expect(f.posts).toEqual([]);
});
test("cleared patient file stays cleared after a merge refresh", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page
    .getByRole("button", { name: "Clear selected child", exact: true })
    .click();
  f.merge();
  await page.getByRole("button", { name: "Refresh file", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveCount(0);
});

test("merge event refreshes already opened record history without changing original selection", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Open visit", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  const count = () =>
      f.reads.filter(
        (p) => p.startsWith("/staff/records?") && p.includes("patientId=alias"),
      ).length,
    before = count();
  f.merge();
  await expect.poll(count).toBeGreaterThan(before);
  expect(f.posts).toEqual([]);
});
test("record current detail is loaded by its actual identifier", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Open visit", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Review current record", exact: true })
    .first()
    .click();
  await expect.poll(() => f.reads.includes("/staff/records/record")).toBe(true);
  expect(f.posts).toEqual([]);
});
