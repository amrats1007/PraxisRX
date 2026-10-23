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
    tabDesign?: boolean;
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
    temporary: false,
    version: 1,
    ...(options.tabDesign && {
      nationalId: "32005140112357",
      guardianName: "Contact parent",
      guardianPhone: "01022222222",
      contacts:
        options.lang === "ar"
          ? JSON.stringify([
              {
                name: "Contact parent",
                relationship: "Mother",
                phone: "01022222222",
                address: "Family address",
              },
            ])
          : [
              {
                name: "Contact parent",
                relationship: "Mother",
                phone: "01022222222",
                address: "Family address",
              },
            ],
    }),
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
    status: "saved",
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
  let connections = 0;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
    connections++;
  });
  const resources: Record<string, any> = {};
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
    if (Object.hasOwn(resources, path)) data = resources[path];
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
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
    else if (options.tabDesign && path === "/staff/appointments")
      data = [
        {
          id: "appointment",
          patientId: patient.id,
          bookingDay: "2026-10-25",
          bookingOrder: 3,
          visitType: "consult",
          status: "scheduled",
        },
      ];
    else if (options.tabDesign && path === "/staff/test-orders")
      data = [
        {
          id: "test",
          patientId: patient.id,
          name: "Complete blood count",
          status: "resulted",
          instructions: "Morning sample",
          result: { text: "Recorded laboratory result" },
        },
      ];
    else if (options.tabDesign && path === "/staff/external-results")
      data = [{ id: "external" }];
    else if (options.tabDesign && path === "/staff/external-results/external")
      data = {
        id: "external",
        name: "External laboratory report",
        status: "captured",
        testDate: "2026-10-18",
        provider: "Laboratory",
        result: { text: "External result detail" },
        attachmentIds: [],
      };
    else if (options.tabDesign && path === "/staff/attachments")
      data = [
        {
          id: "attachment",
          name: "Laboratory-report.pdf",
          createdAt: "2026-10-18T07:30:00Z",
        },
      ];
    else if (options.tabDesign && path === "/staff/financial-summary")
      data = {
        chargesMinor: 60000,
        receiptsMinor: 45000,
        chargeOutstandingMinor: 15000,
        unallocatedCreditMinor: 0,
      };
    else if (options.tabDesign && path === "/staff/charges")
      data = [
        {
          id: "charge",
          createdAt: "2026-10-18T07:30:00Z",
          amountMinor: 20000,
          visitId: "visit",
        },
      ];
    else if (options.tabDesign && path === "/staff/payments")
      data = [
        {
          id: "payment",
          createdAt: "2026-10-18T07:30:00Z",
          amountMinor: 5000,
          method: "cash",
        },
      ];
    else if (options.tabDesign && path === "/staff/chat")
      data = [
        {
          id: "thread",
          title: "Follow-up conversation",
          createdAt: "2026-10-18T07:30:00Z",
        },
      ];
    else if (options.tabDesign && path === "/staff/chat/thread/messages")
      data = [
        {
          id: "message",
          actorName: "Contact parent",
          body: "Can we confirm the follow-up appointment?",
          createdAt: "2026-10-18T07:30:00Z",
        },
      ];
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
    record,
    resources,
    connections: () => connections,
    disconnect: () => socket?.close({ code: 1012, reason: "Reconnect test" }),
    emit: (action: string) =>
      socket?.send(
        JSON.stringify({ action, resource: "patients", createdAt: "now" }),
      ),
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
    .getByRole("combobox", {
      name: "Find the patient first",
      exact: true,
    })
    .fill("Maya");
  await page
    .getByRole("option")
    .filter({ hasText: "Maya Hassan" })
    .first()
    .click();
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`patient file uses desk search by identity and address at ${width}px ${lang}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { registryOnly: true, lang });
      const searchLabel =
        lang === "ar" ? "ابحث عن المريض أولًا" : "Find the patient first";
      const search = page.getByRole("combobox", {
        name: searchLabel,
        exact: true,
      });
      const requests: URL[] = [];
      await page.route("**/api/v1/staff/patients?**", async (route) => {
        requests.push(new URL(route.request().url()));
        await route.fulfill({
          json: {
            data: Array.from({ length: 11 }, (_, index) => ({
              ...f.patient,
              id: index ? `match-${index}` : f.patient.id,
              name: index ? `Other patient ${index}` : f.patient.name,
            })),
          },
        });
      });
      await expect(search).toHaveAttribute(
        "placeholder",
        lang === "ar"
          ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
          : "Patient name, patient number, phone or address",
      );
      const field = page.locator(".file-search-field .patient-search");
      await expect(field).toHaveAttribute(
        "data-field-presentation",
        "reception",
      );
      await expect(field).toHaveAttribute(
        "data-result-presentation",
        "reception",
      );
      for (const term of [
        f.patient.name,
        f.patient.patientNumber,
        f.patient.phone,
        f.patient.address,
      ]) {
        await search.fill(term);
        await expect
          .poll(() =>
            requests.some(
              (url) =>
                url.searchParams.get("search") === term &&
                url.searchParams.get("limit") === "10",
            ),
          )
          .toBe(true);
        await expect(field.getByRole("option")).toHaveCount(10);
      }
      const first = field.getByRole("option").first();
      for (const [name, value] of [
        ["file", f.patient.patientNumber],
        ["phone", f.patient.phone],
        ["address", f.patient.address],
      ])
        await expect(first.locator(`[data-field="${name}"]`)).toHaveText(value);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`file-search-${width}-${lang}.png`),
        fullPage: true,
      });
      await page
        .getByRole("heading", {
          name: lang === "ar" ? "ملفات المرضى" : "Patient files",
          level: 1,
          exact: true,
        })
        .click();
      await expect(field.getByRole("listbox")).toHaveCount(0);
      await expect(search).toHaveValue(f.patient.address);
      await search.focus();
      await search.press("ArrowDown");
      await search.press("Enter");
      await expect(page.getByRole("tabpanel")).toContainText(f.patient.name);
      await expect(search).toHaveValue(f.patient.name);
      await expect(field.getByRole("listbox")).toHaveCount(0);
      expect(f.forbidden).toEqual([]);
      expect(f.posts).toEqual([]);
    });

test("selecting a patient defaults to details and loads clinical visits only when opened", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.phone);
  expect(
    f.reads.some((path) =>
      /^\/staff\/(visits|records|clinical-profiles)[?]/.test(path),
    ),
  ).toBe(false);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Clinical visits", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Selected visit records", exact: true }),
  ).toBeVisible();
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Patient details", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect(f.posts).toEqual([]);
});

test("patient file omits the identity summary while requests retain original anchors", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  await select(page);
  await expect(page.locator(".reception-file-identity")).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveValue(f.patient.name);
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
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tab", { name: "Clinical visits", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("tab", { name: "Patient account", exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("tabpanel", { name: "Patient details", exact: true })
      .getByText("Synthetic Garden Street", { exact: true }),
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
  expect(f.posts).toEqual([]);
});
test("nonclinical tabs stay lazy while the selected visits tab loads its records", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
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
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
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
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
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

test("an older selected visit keeps its heading and selected row after tabs and live changes", async ({
  page,
}) => {
  const f = await fixture(page);
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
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
  const before = f.reads.filter((path) =>
    path.startsWith("/staff/visits?"),
  ).length;
  f.emit("visit.update");
  await expect
    .poll(
      () => f.reads.filter((path) => path.startsWith("/staff/visits?")).length,
    )
    .toBeGreaterThan(before);
  await expect(
    page.getByRole("button", { name: /^View visit /, pressed: true }),
  ).toContainText("01/12/2029");
  expect(f.posts).toEqual([]);
});

test("patient file updates identity and the open record live while retaining original anchors", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  await select(page);
  await page.getByRole("tab", { name: "Clinical visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Review current record", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Clinical record",
    exact: true,
  });
  await expect(
    dialog.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  Object.assign(f.patient, {
    name: "Maya Hassan Updated",
    phone: "01098765432",
    address: "Updated family address",
    version: 2,
  });
  f.record.body.text = "Updated assessment from another workstation";
  f.emit("reception.identity.changed");
  f.emit("record.sign");
  await expect(page.locator(".patient-file-header")).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveValue(f.patient.name);
  await expect(
    dialog.getByText(f.record.body.text, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^View visit /, pressed: true }),
  ).toContainText("14/01/2030");
  expect(
    f.reads
      .filter((path) => path.startsWith("/staff/records?"))
      .every(
        (path) =>
          path.includes("patientId=alias") && path.includes("visitId=visit"),
      ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Refresh file", exact: true }),
  ).toHaveCount(0);
  const before = f.reads.filter((path) =>
    path.startsWith("/staff/clinical-profiles?"),
  ).length;
  f.emit("profile.create");
  await expect
    .poll(
      () =>
        f.reads.filter((path) => path.startsWith("/staff/clinical-profiles?"))
          .length,
    )
    .toBeGreaterThan(before);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("tab", { name: "Patient details", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.phone);
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.address);
  expect(f.posts).toEqual([]);
});

test("opened patient file sections receive live appointment result attachment and account changes", async ({
  page,
}) => {
  const f = await fixture(page, {
    tabDesign: true,
    permissions: [
      "patients.read",
      "clinical.read",
      "appointments.read",
      "payments.read",
      "chat.use",
      "guardians.read",
    ],
  });
  await select(page);
  await page.getByRole("tab", { name: "Appointments", exact: true }).click();
  await expect(page.locator('[data-booking-day="2026-10-25"]')).toBeVisible();
  f.resources["/staff/appointments"] = [
    {
      id: "appointment",
      patientId: "child",
      bookingDay: "2026-10-27",
      bookingOrder: 3,
      visitType: "consult",
      status: "scheduled",
    },
  ];
  f.emit("appointment.update");
  await expect(page.locator('[data-booking-day="2026-10-27"]')).toBeVisible();
  await page
    .getByRole("tab", { name: "Results and attachments", exact: true })
    .click();
  await expect(
    page.getByText("External result detail", { exact: true }),
  ).toBeVisible();
  f.resources["/staff/external-results/external"] = {
    id: "external",
    name: "Corrected laboratory report",
    status: "captured",
    result: { text: "Corrected external result" },
    attachmentIds: [],
  };
  f.resources["/staff/attachments"] = [
    {
      id: "new-attachment",
      name: "New-report.pdf",
      createdAt: "2026-10-21T07:30:00Z",
    },
  ];
  f.emit("external.correct");
  f.emit("attachment.changed");
  await expect(
    page.getByText("Corrected external result", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /New-report.pdf/ }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Patient account", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Visit charge history table" }),
  ).toContainText("visit");
  f.resources["/staff/charges"] = [
    {
      id: "charge",
      createdAt: "2026-10-18T07:30:00Z",
      amountMinor: 21000,
      visitId: "new-charge-reference",
    },
  ];
  f.emit("charge.create");
  await expect(
    page.getByRole("region", { name: "Visit charge history table" }),
  ).toContainText("new-charge-reference");
  expect(
    f.reads.some((path) => /^\/staff\/(chat\/|bindings\?)/.test(path)),
  ).toBe(false);
  expect(f.posts).toEqual([]);
});

test("reconnecting an open patient file catches up external results and preserves its selected tab", async ({
  page,
}) => {
  const f = await fixture(page, { tabDesign: true });
  await select(page);
  await page
    .getByRole("tab", { name: "Results and attachments", exact: true })
    .click();
  await expect(
    page.getByText("External result detail", { exact: true }),
  ).toBeVisible();
  const before = f.reads.filter((path) => path === "/staff/auth/me").length;
  f.disconnect();
  await expect
    .poll(() => f.reads.filter((path) => path === "/staff/auth/me").length)
    .toBeGreaterThan(before);
  f.resources["/staff/external-results/external"] = {
    id: "external",
    name: "Laboratory report",
    status: "captured",
    result: { text: "Result saved while disconnected" },
    attachmentIds: [],
  };
  await page.clock.runFor(1500);
  await expect.poll(f.connections).toBe(2);
  await expect(
    page.getByText("Result saved while disconnected", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Results and attachments", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect(f.posts).toEqual([]);
});

test("a live patient change preserves an unfinished search and refreshes its matching results", async ({
  page,
}) => {
  const f = await fixture(page, { registryOnly: true });
  await select(page);
  const search = page.getByRole("combobox");
  await search.fill("Different search in progress");
  await expect(page.getByRole("option").first()).toContainText("Maya Hassan");
  f.patient.name = "Maya Updated Elsewhere";
  f.emit("reception.identity.changed");
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.name);
  await expect(search).toHaveValue("Different search in progress");
  await expect(page.getByRole("option").first()).toContainText(f.patient.name);
  expect(f.forbidden).toEqual([]);
  expect(f.posts).toEqual([]);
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
        "payments.record",
        "chat.use",
        "guardians.manage",
      ],
    });
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the patient first",
        exact: true,
      })
      .fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "الزيارات السريرية" : "Clinical visits",
        exact: true,
      })
      .click();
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

for (const { width, lang, theme } of [
  { width: 1440, lang: "ar", theme: "light" },
  { width: 390, lang: "ar", theme: "light" },
  { width: 320, lang: "ar", theme: "light" },
  { width: 1440, lang: "en", theme: "dark" },
  { width: 390, lang: "en", theme: "light" },
] as const)
  test(`patient file tabs keep their data and actions accessible at ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    // Review the remaining sections and their responsive layouts.
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page, {
      realistic: true,
      lang,
      theme,
      tabDesign: true,
      permissions: [
        "patients.read",
        "patients.register",
        "clinical.read",
        "appointments.manage",
        "queue.read",
        "payments.record",
        "chat.use",
        "guardians.manage",
        "guardians.create",
      ],
    });
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the patient first",
        exact: true,
      })
      .fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    await expect(
      page.getByRole("tab", {
        name: lang === "ar" ? "بيانات المريض" : "Patient details",
        exact: true,
      }),
    ).toHaveAttribute("aria-selected", "true");
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "الزيارات السريرية" : "Clinical visits",
        exact: true,
      })
      .click();
    await expect(
      page.getByText("تمت مراجعة الأعراض وخطة المتابعة.", { exact: true }),
    ).toBeVisible();
    for (const name of [
      lang === "ar" ? "نظرة عامة" : "Overview",
      lang === "ar" ? "روابط الأسرة" : "Family links",
      lang === "ar" ? "مراسلات الأسرة" : "Family messages",
    ])
      await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
    await expect(page.getByRole("tab")).toHaveCount(5);
    const tabs = [
      ["details", "بيانات المريض", "Patient details"],
      ["appointments", "المواعيد", "Appointments"],
      ["results", "النتائج والمرفقات", "Results and attachments"],
      ["account", "الحساب", "Patient account"],
    ];
    for (const [id, ar, en] of tabs) {
      await page
        .getByRole("tab", { name: lang === "ar" ? ar : en, exact: true })
        .click();
      const panel = page.getByRole("tabpanel");
      if (id === "details") {
        const identity = panel.locator(".file-details-facts");
        await expect(identity.locator("dt")).toHaveText(
          lang === "ar"
            ? [
                "الاسم",
                "رقم الملف",
                "الرقم القومى",
                "السن",
                "تاريخ الميلاد",
                "النوع",
                "الهاتف",
                "العنوان",
              ]
            : [
                "Name",
                "File number",
                "National ID",
                "Age",
                "Date of birth",
                "Gender",
                "Phone",
                "Address",
              ],
        );
        await expect(identity.locator("dd")).toHaveText([
          f.patient.name,
          f.patient.patientNumber,
          f.patient.nationalId!,
          lang === "ar" ? "6 سنوات و5 أشهر" : "6 years 5 months",
          f.patient.dob,
          lang === "ar" ? "ذكر" : "Male",
          f.patient.phone,
          f.patient.address,
        ]);
        const contact = panel.locator(".file-contact-facts");
        await expect(contact.locator("dt")).toHaveText(
          lang === "ar"
            ? ["الاسم", "صلة القرابة", "الهاتف", "العنوان"]
            : ["Name", "Relationship", "Phone", "Address"],
        );
        await expect(contact.locator("dd")).toHaveText([
          "Contact parent",
          "Mother",
          "01022222222",
          "Family address",
        ]);
        await expect(
          panel.getByText("Family address", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText("Contact parent", { exact: true }).first(),
        ).toBeVisible();
        await expect(panel).not.toContainText("temporary");
        await expect(
          panel.getByRole("heading", {
            name:
              lang === "ar"
                ? "سجل تعديلات البيانات"
                : "Demographic amendment history",
            exact: true,
          }),
        ).toHaveCount(0);
        expect(f.reads.some((p) => p.includes("/history?"))).toBe(false);
      }
      if (id === "appointments") {
        await expect(
          panel.getByRole("heading", {
            name: lang === "ar" ? "مواعيد المريض" : "Patient appointments",
            exact: true,
          }),
        ).toBeVisible();
        await expect(panel.locator("[data-booking-order]")).toHaveText("3");
      }
      if (id === "results") {
        await expect(
          panel.getByText("Recorded laboratory result", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText("External result detail", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", { name: /Laboratory-report.pdf/ }),
        ).toBeVisible();
      }
      if (id === "account") {
        await expect(
          panel.getByRole("heading", {
            name: lang === "ar" ? "إجمالي الرسوم" : "Total charges",
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          panel.getByText(lang === "ar" ? "نقدي" : "Cash", { exact: true }),
        ).toBeVisible();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(
          `file-tab-${id}-${width}-${lang}-${theme}.png`,
        ),
        fullPage: true,
        animations: "disabled",
      });
    }
    expect(f.posts).toEqual([]);
  });
