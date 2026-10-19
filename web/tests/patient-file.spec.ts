import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  options: {
    registryOnly?: boolean;
    merged?: boolean;
    permissions?: string[];
    lang?: "ar" | "en";
    theme?: "light" | "dark";
    realistic?: boolean;
    failRecordsOnce?: boolean;
    emptyVisits?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.clock.install({
    time: new Date(
      options.realistic ? "2026-10-19T06:00:00Z" : "2030-01-14T06:00:00Z",
    ),
  });
  await page.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
    },
    { lang: options.lang || "en", theme: options.theme || "light" },
  );
  const patient = {
    id: options.merged ? "alias" : "child",
    patientNumber: options.merged
      ? "2468"
      : options.realistic
        ? "2046"
        : "1234",
    canonicalPatientNumber: "1234",
    canonicalId: options.merged ? "child" : undefined,
    name: options.realistic ? "نور أحمد حسن" : "Maya Hassan",
    dob: options.realistic ? "2020-05-14" : "2020-05-12",
    gender: options.realistic ? "male" : "female",
    phone: options.realistic ? "01012345678" : "01000000000",
    address: options.realistic
      ? "القاهرة - مدينة نصر"
      : "Synthetic Garden Street",
    version: 1,
  };
  const visit = {
    id: "visit",
    patientId: options.merged ? "alias" : "child",
    canonicalPatientId: "child",
    patientName: patient.name,
    patientNumber: patient.patientNumber,
    visitType: "consult",
    priority: "normal",
    status: options.realistic ? "completed" : "waiting",
    arrivedAt: options.realistic
      ? "2026-10-18T07:30:00Z"
      : "2030-01-14T05:00:00Z",
    slotAt: "2030-01-14T05:00:00Z",
    createdAt: "2030-01-14T05:00:00Z",
    version: 1,
    chiefComplaint: options.realistic ? "متابعة سعال" : "Cough",
    observations: {},
    requirements: {},
  };
  const record = {
    id: "record",
    patientId: visit.patientId,
    visitId: "visit",
    kind: "note",
    status: "signed",
    body: {
      text: options.realistic
        ? "تمت مراجعة الأعراض وخطة المتابعة."
        : "Prior respiratory assessment",
    },
    signedAt: options.realistic
      ? "2026-10-18T07:30:00Z"
      : "2030-01-13T10:00:00Z",
    createdAt: options.realistic
      ? "2026-10-18T07:30:00Z"
      : "2030-01-13T09:00:00Z",
    version: 2,
  };
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  let recordFailures = options.failRecordsOnce ? 1 : 0;
  const reads: string[] = [],
    posts: string[] = [],
    forbidden: string[] = [];
  const mutations: any[] = [];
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
    if (req.method() !== "GET") {
      posts.push(path);
      mutations.push(req.postDataJSON());
    } else reads.push(path + url.search);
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
    if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameEn: "Synthetic clinic", nameAr: "عيادة تجريبية" },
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
          name: options.realistic ? "مستخدم تجريبي" : "File reader",
          permissions,
        },
        csrf: "csrf",
        policiesAcknowledged: true,
      };
    else if (path === "/staff/patients") data = [patient];
    else if (path === `/staff/patients/${patient.id}`) {
      if (req.method() === "PUT")
        Object.assign(patient, req.postDataJSON(), {
          version: patient.version + 1,
        });
      data = { ...patient, history: [], historyHasMore: false };
    } else if (path.endsWith("/history")) data = [];
    else if (path === "/staff/visits") {
      if (url.searchParams.get("id"))
        data = [
          {
            ...visit,
            id: url.searchParams.get("id"),
            arrivedAt: "2029-12-01T08:00:00Z",
          },
        ];
      else if (options.emptyVisits) data = [];
      else if (url.searchParams.get("offset"))
        data = [{ ...visit, id: "older", arrivedAt: "2029-12-01T08:00:00Z" }];
      else {
        data = options.realistic
          ? [
              visit,
              {
                ...visit,
                id: "september",
                arrivedAt: "2026-09-21T07:00:00Z",
                chiefComplaint: "مراجعة دورية",
              },
              {
                ...visit,
                id: "august",
                arrivedAt: "2026-08-15T07:00:00Z",
                chiefComplaint: "متابعة",
              },
            ]
          : [visit];
        more = true;
      }
    } else if (path === "/staff/records") {
      if (recordFailures-- > 0)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Visit records unavailable",
            },
          },
        });
      data =
        url.searchParams.get("visitId") === "older"
          ? [
              {
                ...record,
                id: "older-record",
                visitId: "older",
                body: { text: "Older visit assessment" },
              },
            ]
          : options.realistic
            ? [
                record,
                {
                  ...record,
                  id: "summary",
                  body: { text: "متابعة الحالة ومراجعة التعليمات السابقة." },
                },
              ]
            : [record];
    } else if (path === "/staff/records/record") data = record;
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
    mutations,
    forbidden,
    patient,
    visit,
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

test("selected design opens clinical visits and the latest visit records automatically", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Clinical visits", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Selected visit records", exact: true }),
  ).toBeVisible();
  expect(f.posts).toEqual([]);
});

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
    .getByRole("button", { name: /^View visit / })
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
    .getByRole("button", { name: /^View visit / })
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
test("nonclinical tabs stay lazy while the selected visits tab loads its records", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  const before = f.reads.filter((p) => p.startsWith("/staff/records?")).length;
  expect(
    f.reads.some((p) =>
      /\/(charges|payments|chat|test-orders|external-results|attachments)/.test(
        p,
      ),
    ),
  ).toBe(false);
  expect(f.reads.some((path) => path.startsWith("/staff/tasks?"))).toBe(false);
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await expect
    .poll(() => f.reads.some((p) => p.startsWith("/staff/appointments?")))
    .toBe(true);
  expect(f.reads.filter((p) => p.startsWith("/staff/records?")).length).toBe(
    before,
  );
});
test("clearing the selected child does not restore its file after refresh", async ({
  page,
}) => {
  await fixture(page);
  await select(page);
  await page
    .getByRole("button", { name: "Change patient", exact: true })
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
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: /^View visit / })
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
    .getByRole("button", { name: "Change patient", exact: true })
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
    .getByRole("button", { name: /^View visit / })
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
    .getByRole("button", { name: /^View visit / })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Review current record", exact: true })
    .first()
    .click();
  await expect.poll(() => f.reads.includes("/staff/records/record")).toBe(true);
  expect(f.posts).toEqual([]);
});

test("selecting an older visit replaces its records and closes the previous record reader", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page
    .getByRole("button", { name: "Review current record", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Clinical record", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Load older visits", exact: true })
    .click();
  await page
    .getByRole("button", { name: "View visit 01/12/2029", exact: true })
    .click();
  await expect(
    page.getByText("Older visit assessment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toHaveCount(0);
  expect(
    f.reads.some(
      (p) => p.startsWith("/staff/records?") && p.includes("visitId=older"),
    ),
  ).toBe(true);
  expect(f.posts).toEqual([]);
});

test("record read failure stays retryable for the selected visit", async ({
  page,
}) => {
  const f = await fixture(page, { failRecordsOnce: true });
  await select(page);
  const records = page.getByRole("region", {
    name: "Selected visit records",
    exact: true,
  });
  await expect(
    records.getByText("Visit records unavailable", { exact: true }),
  ).toBeVisible();
  await records.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    records.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  expect(f.posts).toEqual([]);
});

test("an older selected visit keeps its heading and selected row after tabs and refresh", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page
    .getByRole("button", { name: "Load older visits", exact: true })
    .click();
  await page
    .getByRole("button", { name: "View visit 01/12/2029", exact: true })
    .click();
  await expect(
    page.getByText("Older visit assessment", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^View visit /, pressed: true }),
  ).toContainText("01/12/2029");
  await expect(
    page
      .getByRole("region", { name: "Selected visit records", exact: true })
      .getByRole("heading", { level: 2 })
      .first(),
  ).toContainText("01/12/2029");
  await page.getByRole("button", { name: "Refresh file", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^View visit /, pressed: true }),
  ).toContainText("01/12/2029");
  expect(f.posts).toEqual([]);
});

test("file basic edit uses the demographic form and submits the original version once", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "patients.register"],
  });
  await select(page);
  await page
    .getByRole("button", { name: "Edit patient details", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Edit basic details",
    exact: true,
  });
  await dialog.getByLabel("Name", { exact: true }).fill("Maya Updated");
  await dialog
    .getByLabel("Reason", { exact: true })
    .fill("Confirmed demographic correction");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .locator(".reception-file-identity")
      .getByText("Maya Updated", { exact: true }),
  ).toBeVisible();
  expect(f.posts).toEqual(["/staff/patients/child"]);
  expect(f.mutations[0]).toMatchObject({
    name: "Maya Updated",
    version: 1,
    reason: "Confirmed demographic correction",
  });
});

for (const { width, lang, theme } of [
  { width: 1487, lang: "ar", theme: "light" },
  { width: 768, lang: "ar", theme: "light" },
  { width: 390, lang: "ar", theme: "light" },
  { width: 320, lang: "ar", theme: "light" },
  { width: 1487, lang: "en", theme: "dark" },
  { width: 390, lang: "ar", theme: "dark" },
] as const)
  test(`selected file visits layout fits ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1058 });
    const f = await fixture(page, {
      realistic: true,
      lang,
      theme,
      permissions: [
        "patients.read",
        "patients.register",
        "clinical.read",
        "appointments.manage",
        "queue.read",
        "tasks.manage",
        "payments.record",
        "chat.use",
        "guardians.manage",
      ],
    });
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن ملف المريض" : "Find a patient file",
        exact: true,
      })
      .fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    await expect(
      page.getByText("تمت مراجعة الأعراض وخطة المتابعة.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: /^(عرض زيارة|View visit) /,
        pressed: true,
      }),
    ).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`file-${width}-${lang}-${theme}.png`),
      fullPage: true,
      animations: "disabled",
    });
    expect(f.posts).toEqual([]);
  });
