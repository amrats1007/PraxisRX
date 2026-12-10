import {
  test,
  expect,
  type Locator,
  type Page,
  type WebSocketRoute,
} from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import {
  startLayoutSampling,
  finishLayoutSampling,
  attachLayoutFrames,
} from "./helpers/layout-sampling";
test.use({ serviceWorkers: "block" });
async function expectClinicalDetailTypography(card: Locator) {
  const differences = await card.evaluate((root) => {
    const body = root.querySelector(
      ".clinical-history-dialog-body, .clinical-history-test-groups",
    )!;
    // Compare the same fields in the clinical detail dialog's real CSS context.
    const dialog = document.createElement("dialog");
    dialog.className =
      "app-modal clinical-summary-dialog clinical-details-dialog " +
      (root.getAttribute("class") || "").replace("clinical-history-visit", "");
    dialog.style.cssText =
      "display:block;position:fixed;visibility:hidden;pointer-events:none;inset:0";
    const content = document.createElement("div");
    content.className = "modal-content";
    const reference = body.cloneNode(true) as HTMLElement;
    content.append(reference);
    dialog.append(content);
    document.body.append(dialog);
    const selector =
      "dt,dd,p,h3,h4,th,td,.record-body strong,.examination-saved-fields strong,.medical-history-summary-field > strong";
    const fields = Array.from(body.querySelectorAll(selector));
    const referenceFields = Array.from(reference.querySelectorAll(selector));
    const typography = (field: Element) => {
      const style = getComputedStyle(field);
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
      };
    };
    const differences = fields
      .map((field, index) => ({
        field: field.textContent?.trim().slice(0, 100),
        inline: typography(field),
        dialog: typography(referenceFields[index]),
      }))
      .filter(
        (field) =>
          JSON.stringify(field.inline) !== JSON.stringify(field.dialog),
      );
    dialog.remove();
    return differences;
  });
  expect(differences).toEqual([]);
}
async function fixture(
  page: Page,
  options: {
    registryOnly?: boolean;
    merged?: boolean;
    permissions?: string[];
    lang?: "ar" | "en";
    theme?: "light" | "dark";
    realistic?: boolean;
    emptyVisits?: boolean;
    tabDesign?: boolean;
    nativeTimers?: boolean;
    contacts?: Array<Record<string, string>>;
    guardians?: Array<Record<string, string>>;
    estimatedDob?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  const fixedTime = new Date(
    options.realistic ? "2026-10-19T06:00:00Z" : "2030-01-14T06:00:00Z",
  );
  if (options.nativeTimers) await page.clock.setFixedTime(fixedTime);
  else await page.clock.install({ time: fixedTime });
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
    ...(options.estimatedDob && { dobEstimated: true }),
    ...(options.tabDesign && {
      nationalId: "32005140112357",
      guardianName: "Contact parent",
      guardianPhone: "01022222222",
      contacts:
        options.contacts ??
        (options.lang === "ar"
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
            ]),
      guardians: options.guardians ?? [],
      linkedGuardians: options.guardians ?? [],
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
      /\/(records|clinical-profiles|test-orders|external-results|charges|payments|financial-summary|chat|tasks|attachments|print-artifacts|visits|patient-visit-history)/.test(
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
    if (/^\/staff\/(visits|appointments)\/[^/]+\/timeline$/.test(path)) {
      const events = resources[path] || [];
      const limit = Number(url.searchParams.get("limit") || 50);
      const offset = Number(url.searchParams.get("offset") || 0);
      return route.fulfill({
        json: { data: events.slice(offset, offset + limit) },
        headers: {
          "X-Has-More": String(events.length > offset + limit),
          "X-Page-Limit": String(limit),
          "X-Page-Offset": String(offset),
        },
      });
    }
    if (
      path === "/staff/patient-visit-history" &&
      !Object.hasOwn(resources, path)
    ) {
      const clinicalContext = url.searchParams.get("context") === "clinical";
      const clinicalRead = permissions.some((p) =>
        ["*", "clinical.read"].includes(p),
      );
      const canVisits = permissions.some((p) =>
        ["*", "clinical.read", "visits.read"].includes(p),
      );
      const canBookings =
        (clinicalContext && clinicalRead) ||
        permissions.some((p) =>
          [
            "*",
            "appointments.read",
            "appointments.manage",
            "appointments.create",
            "appointments.delete",
          ].includes(p),
        );
      const legacyClinicalPages =
        clinicalContext &&
        !Object.hasOwn(resources, "/staff/visits") &&
        !options.emptyVisits;
      let historyVisits =
        resources["/staff/visits"] ||
        (options.emptyVisits
          ? []
          : options.realistic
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
            : [visit]);
      if (legacyClinicalPages)
        historyVisits = [
          ...historyVisits,
          {
            ...visit,
            id: "older",
            slotAt: "2029-12-01T08:00:00Z",
            arrivedAt: "2029-12-01T08:00:00Z",
          },
        ];
      let historyBookings =
        resources["/staff/appointments"] ||
        (options.tabDesign
          ? [
              {
                id: "appointment",
                patientId: patient.id,
                bookingDay: "2026-10-25",
                bookingOrder: 3,
                visitType: "consult",
                status: "scheduled",
              },
            ]
          : []);
      const requestedPatient = url.searchParams.get("patientId");
      const family = new Set(
        requestedPatient === patient.id ||
          requestedPatient === patient.canonicalId
          ? [patient.id, patient.canonicalId].filter(Boolean)
          : [requestedPatient],
      );
      historyVisits = historyVisits.filter(
        (row: any) => !row.patientId || family.has(row.patientId),
      );
      historyBookings = historyBookings.filter(
        (row: any) => !row.patientId || family.has(row.patientId),
      );
      const linked = new Set(
        historyVisits.map((row: any) => row.appointmentId).filter(Boolean),
      );
      const all = [
        ...(canVisits
          ? historyVisits.map((row: any) => {
              const booking = historyBookings.find(
                (item: any) => item.id === row.appointmentId,
              );
              return {
                ...row,
                kind: "visit",
                bookingDay: row.bookingDay ?? booking?.bookingDay,
                bookingOrder: row.bookingOrder ?? booking?.bookingOrder,
                bookingStartAt: row.bookingStartAt ?? booking?.startAt,
                bookingStatus: row.bookingStatus ?? booking?.status,
              };
            })
          : []),
        ...(canBookings
          ? historyBookings
              .filter(
                (row: any) =>
                  !canVisits || (!linked.has(row.id) && !row.visitId),
              )
              .map((row: any) => ({ ...row, kind: "appointment" }))
          : []),
      ].sort(
        (a, b) =>
          String(
            b.kind === "visit"
              ? b.arrivedAt || b.slotAt || b.createdAt || ""
              : b.bookingDay || b.startAt || b.createdAt || "",
          ).localeCompare(
            String(
              a.kind === "visit"
                ? a.arrivedAt || a.slotAt || a.createdAt || ""
                : a.bookingDay || a.startAt || a.createdAt || "",
            ),
          ) || a.id.localeCompare(b.id),
      );
      const kind = url.searchParams.get("kind") || "all";
      const appointmentId = url.searchParams.get("appointmentId");
      const filtered = all.filter(
        (row) =>
          (kind === "all" || row.kind === kind) &&
          (!appointmentId ||
            (row.kind === "appointment"
              ? row.id === appointmentId
              : row.appointmentId === appointmentId)),
      );
      const limit = Number(url.searchParams.get("limit") || 10),
        offset = Number(url.searchParams.get("offset") || 0);
      const pageItems =
        legacyClinicalPages && !appointmentId
          ? filtered.filter((row) =>
              offset === 0 ? row.id !== "older" : row.id === "older",
            )
          : filtered.slice(offset, offset + limit);
      return route.fulfill({
        json: {
          data: {
            items: pageItems,
            counts: {
              all: all.length,
              visit: all.filter((row) => row.kind === "visit").length,
              appointment: all.filter((row) => row.kind === "appointment")
                .length,
            },
          },
        },
        headers: {
          "X-Has-More": String(
            legacyClinicalPages && !appointmentId
              ? offset === 0
              : filtered.length > offset + limit,
          ),
          "X-Page-Limit": String(limit),
          "X-Page-Offset": String(offset),
        },
      });
    }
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
            slotAt: "2029-12-01T08:00:00Z",
            arrivedAt: "2029-12-01T08:00:00Z",
          },
        ];
      else if (options.emptyVisits) data = [];
      else if (url.searchParams.get("offset"))
        data = [
          {
            ...visit,
            id: "older",
            slotAt: "2029-12-01T08:00:00Z",
            arrivedAt: "2029-12-01T08:00:00Z",
          },
        ];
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
          patientId: patient.id,
          testOrderId: "test",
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
// A superseded read is aborted by the page, so it may never get a response.
function requestSettled(page: Page, part: string) {
  return new Promise<void>((resolve) => {
    const done = (request: { url(): string }) => {
      if (!request.url().includes(part)) return;
      page.off("requestfinished", done);
      page.off("requestfailed", done);
      resolve();
    };
    page.on("requestfinished", done);
    page.on("requestfailed", done);
  });
}
async function select(page: Page, lang: "ar" | "en" = "en") {
  await page
    .getByRole("combobox", {
      name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
      exact: true,
    })
    .fill("Maya");
  await page
    .getByRole("option")
    .filter({ hasText: "Maya Hassan" })
    .first()
    .click();
}

async function openMedicalTab(
  page: Page,
  name: string,
  lang: "ar" | "en" = "en",
) {
  const medical = page.getByRole("tab", {
    name: lang === "ar" ? "السجلات الطبية" : "Medical Records",
    exact: true,
  });
  if ((await medical.getAttribute("aria-selected")) !== "true")
    await medical.click();
  const section = page
    .locator(".patient-file-medical-tabs")
    .getByRole("tab", { name, exact: true });
  await section.click();
  await expect(section).toHaveAttribute("aria-selected", "true");
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} timeline review preserves measurement metadata and operational event times`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, nativeTimers: true });
    f.resources["/staff/reception/intake-settings"] = {
      fields: [
        { key: "height", nameAr: "الطول", nameEn: "Height", type: "number" },
      ],
    };
    const before = {
      value: 80,
      unit: "cm",
      posture: "recumbent",
      measuredAt: "2030-01-14T04:00:00Z",
    };
    const after = {
      ...before,
      posture: "standing",
      measuredAt: "2030-01-14T04:30:00Z",
    };
    f.resources["/staff/visits/visit/timeline"] = [
      {
        id: "metadata",
        action: "visit.observations",
        occurredAt: "2030-01-14T05:00:00Z",
        snapshotAvailable: true,
        details: { observations: { height: after } },
        changes: [
          {
            field: "observations",
            before: { height: before },
            after: { height: after },
          },
        ],
      },
      {
        id: "room",
        action: "visit.room_entry",
        occurredAt: "2030-01-14T05:01:00Z",
        snapshotAvailable: true,
      },
      {
        id: "amend",
        action: "record.amend",
        occurredAt: "2030-01-14T05:02:00Z",
        snapshotAvailable: true,
      },
    ];
    await select(page, lang);
    await page
      .getByRole("tab", {
        name: ar ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    const event = page.locator('[data-event-id="metadata"]');
    await event.locator("summary").click();
    const oldValue = event.locator('[data-change-value="before"]');
    const newValue = event.locator('[data-change-value="after"]');
    await expect(oldValue).toContainText(
      ar ? "وضع القياس: مستلقي" : "Height Posture: Recumbent",
    );
    await expect(newValue).toContainText(
      ar ? "وضع القياس: واقف" : "Height Posture: Standing",
    );
    await expect(oldValue.locator("time")).toHaveAttribute(
      "datetime",
      before.measuredAt,
    );
    await expect(newValue.locator("time")).toHaveAttribute(
      "datetime",
      after.measuredAt,
    );
    await expect(event.getByRole("table").locator("time")).toHaveAttribute(
      "datetime",
      after.measuredAt,
    );
    await expect(
      page.locator('[data-event-id="room"] .visit-event-meta'),
    ).toContainText(ar ? "الوقت:" : "Time:");
    await expect(
      page.locator('[data-event-id="amend"] .visit-event-meta'),
    ).toContainText(ar ? "تعديل:" : "Updated:");
    await event.screenshot({
      path: info.outputPath(`timeline-review-metadata-${lang}.png`),
    });
    expect(f.posts).toEqual([]);
  });

  test(`${lang} timeline review distinguishes same-day entries and keeps narrow event labels readable`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 844 });
    const f = await fixture(page, { lang, nativeTimers: true });
    f.resources["/staff/visits"] = [{ ...f.visit, queueOrder: 1 }];
    f.resources["/staff/appointments"] = [2, 3].map((order) => ({
      id: `booking-${order}`,
      patientId: f.patient.id,
      bookingDay: "2030-01-14",
      bookingOrder: order,
      status: "scheduled",
      visitType: "consult",
      createdAt: "2030-01-13T08:00:00Z",
    }));
    f.resources["/staff/appointments"].push(
      ...["a", "b"].map((suffix) => ({
        id: `cancelled-${suffix}`,
        patientId: f.patient.id,
        bookingDay: "2030-01-14",
        bookingOrder: 0,
        status: "cancelled",
        createdAt: "2030-01-13T09:00:00Z",
      })),
    );
    f.resources["/staff/visits/visit/timeline"] = [
      {
        id: "narrow",
        action: "visit.arrive",
        occurredAt: f.visit.arrivedAt,
        snapshotAvailable: true,
        details: {
          visitType: "consult",
          status: "waiting",
          paymentMode: "later",
          notes: "555",
          doctorNote: "8888",
        },
      },
    ];
    await select(page, lang);
    await page
      .getByRole("tab", {
        name: ar ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    const visit = page.locator(
      '[data-history-kind="visit"][data-history-id="visit"]',
    );
    const firstBooking = page.locator('[data-history-id="booking-2"]');
    const secondBooking = page.locator('[data-history-id="booking-3"]');
    await expect(page.locator(".file-visit-option-description")).toHaveCount(0);
    await expect(visit).toHaveAttribute("aria-label", ar ? /زيارة/ : /Visit/);
    await expect(firstBooking).toHaveAttribute(
      "aria-label",
      ar ? /حجز/ : /Booking/,
    );
    await expect(firstBooking).toHaveAttribute(
      "aria-label",
      ar ? /الدور: 2/ : /Position: 2/,
    );
    await expect(secondBooking).toHaveAttribute(
      "aria-label",
      ar ? /الدور: 3/ : /Position: 3/,
    );
    expect(await firstBooking.getAttribute("aria-label")).not.toBe(
      await secondBooking.getAttribute("aria-label"),
    );
    const cancelledA = page.locator('[data-history-id="cancelled-a"]');
    const cancelledB = page.locator('[data-history-id="cancelled-b"]');
    await expect(cancelledA).toHaveAttribute(
      "aria-label",
      ar ? /الدور: 0/ : /Position: 0/,
    );
    await expect(cancelledA).toHaveAttribute(
      "aria-label",
      ar ? /البند/ : /Item/,
    );
    expect(await cancelledA.getAttribute("aria-label")).not.toBe(
      await cancelledB.getAttribute("aria-label"),
    );
    await visit.click();
    const event = page.locator('[data-event-id="narrow"]');
    await event.locator("summary").click();
    const table = event.getByRole("table");
    await expect
      .poll(() =>
        table
          .locator("tbody tr")
          .evaluateAll((rows) =>
            rows.every((row) => row.querySelectorAll("th").length === 1),
          ),
      )
      .toBe(true);
    expect(
      await table
        .locator("tbody th")
        .first()
        .evaluate((cell) => cell.getBoundingClientRect().width),
    ).toBeGreaterThan(80);
    expect(
      await table.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
    ).toBe(true);
    await table.screenshot({
      path: info.outputPath(`timeline-review-narrow-${lang}.png`),
    });
    await page.screenshot({
      path: info.outputPath(`timeline-review-mobile-${lang}.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect
      .poll(() =>
        table
          .locator("tbody tr")
          .evaluateAll((rows) =>
            rows.some((row) => row.querySelectorAll("th").length === 2),
          ),
      )
      .toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        table
          .locator("tbody tr")
          .evaluateAll((rows) =>
            rows.every((row) => row.querySelectorAll("th").length === 1),
          ),
      )
      .toBe(true);
    await expect(event.locator("details")).toHaveAttribute("open", "");
    expect(f.posts).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit details sidebar combines all bookings and deduplicates attended visits`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      nativeTimers: true,
      permissions: ["patients.read", "clinical.read"],
    });
    f.resources["/staff/visits"] = [
      { ...f.visit, id: "direct" },
      {
        ...f.visit,
        id: "linked-visit",
        appointmentId: "attended",
        arrivedAt: "2030-01-13T08:00:00Z",
      },
    ];
    f.resources["/staff/appointments"] = [
      {
        id: "future",
        patientId: f.patient.id,
        bookingDay: "2030-01-20",
        createdAt: "2030-01-01T08:00:00Z",
        status: "scheduled",
      },
      {
        id: "cancelled",
        patientId: f.patient.id,
        startAt: "2030-01-16T08:00:00Z",
        createdAt: "2030-01-02T08:00:00Z",
        status: "cancelled",
        notes: "Cancelled booking note",
      },
      {
        id: "attended",
        patientId: f.patient.id,
        bookingDay: "2030-01-13",
        status: "arrived",
      },
      {
        id: "another-patient",
        patientId: "another-child",
        bookingDay: "2030-01-22",
        status: "scheduled",
      },
    ];
    f.resources["/staff/appointments/future/timeline"] = [
      {
        id: "future-booked",
        action: "appointment.book",
        occurredAt: "2030-01-01T08:00:00Z",
        actorName: "Future booking receptionist",
        snapshotAvailable: true,
        details: {
          visitType: "consult",
          status: "scheduled",
          priority: "normal",
          source: "phone",
          bookingDay: "2030-01-20",
          bookingOrder: 2,
          createdAt: "2030-01-01T08:00:00Z",
          paymentMode: "cash",
          chiefComplaint: "Original booked complaint",
          notes: "Original booked notes",
          doctorNote: "Original doctor note",
          endAt: "",
          arrivedAt: null,
        },
      },
    ];
    f.resources["/staff/appointments/cancelled/timeline"] = [
      {
        id: "cancelled-event",
        action: "appointment.cancel",
        occurredAt: "2030-01-02T08:00:00Z",
        actorName: "Cancellation receptionist",
        snapshotAvailable: true,
      },
    ];
    await select(page, lang);
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    const rows = page.locator(".file-visit-options button");
    await expect(rows).toHaveCount(4);
    await expect(rows.locator(".file-visit-option-main > strong")).toHaveText(
      lang === "ar"
        ? ["2030/01/20", "2030/01/16", "2030/01/14", "2030/01/13"]
        : ["20/01/2030", "16/01/2030", "14/01/2030", "13/01/2030"],
    );
    await expect(
      page.locator(
        '[data-history-kind="appointment"][data-history-id="attended"]',
      ),
    ).toHaveCount(0);
    await expect(
      page.locator(
        '[data-history-kind="visit"][data-history-id="linked-visit"]',
      ),
    ).toHaveCount(1);
    const timeline = page.getByRole("region", {
      name: lang === "ar" ? "السجل الزمني للزيارة" : "Visit Timeline",
      exact: true,
    });
    await expect(timeline).toContainText("Future booking receptionist");
    await expect(timeline.locator(".visit-event-meta")).toHaveText(
      lang === "ar"
        ? "إضافة/تعديل: 2030/01/01 · 10:00 ص، بواسطة: Future booking receptionist."
        : "Added/Updated: 01/01/2030 · 10:00, by: Future booking receptionist.",
    );
    const bookingEvent = timeline.locator('[data-event-id="future-booked"]');
    await bookingEvent.locator("summary").click();
    const snapshot = bookingEvent.getByRole("table");
    await expect(snapshot).toBeVisible();
    await expect(snapshot.getByRole("rowheader")).toHaveText(
      lang === "ar"
        ? [
            "نوع الزيارة",
            "حالة الزيارة",
            "أولوية الزيارة",
            "المصدر",
            "موعد الزيارة",
            "الدور",
            "وقت الحجز",
            "طريقة الدفع",
            "الشكوى",
            "ملاحظات الزيارة",
            "ملاحظة للطبيب",
          ]
        : [
            "Visit Type",
            "Visit Status",
            "Visit Priority",
            "Source",
            "Visit Date",
            "Position",
            "Booking Time",
            "Payment Method",
            "Complaint",
            "Visit Notes",
            "Note to Doctor",
          ],
    );
    const snapshotValue = (label: string) =>
      snapshot
        .getByRole("rowheader", { name: label, exact: true })
        .locator("xpath=following-sibling::td[1]");
    await expect(
      snapshotValue(lang === "ar" ? "نوع الزيارة" : "Visit Type"),
    ).toHaveText(lang === "ar" ? "كشف" : "Consultation");
    await expect(
      snapshotValue(lang === "ar" ? "حالة الزيارة" : "Visit Status"),
    ).toHaveText(lang === "ar" ? "حجز" : "Scheduled");
    await expect(
      snapshotValue(lang === "ar" ? "طريقة الدفع" : "Payment Method"),
    ).toHaveText(lang === "ar" ? "كاش" : "Cash");
    await expect(
      snapshotValue(lang === "ar" ? "موعد الزيارة" : "Visit Date"),
    ).toContainText(lang === "ar" ? "2030/01/20" : "20/01/2030");
    await expect(
      snapshotValue(lang === "ar" ? "وقت الحجز" : "Booking Time"),
    ).toContainText(lang === "ar" ? "2030/01/01" : "01/01/2030");
    await expect(
      snapshot.getByRole("rowheader", {
        name: lang === "ar" ? "نهاية الموعد" : "Scheduled End",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      snapshot.getByRole("rowheader", {
        name: lang === "ar" ? "وقت الحضور" : "Arrival Time",
        exact: true,
      }),
    ).toHaveCount(0);
    await snapshot.screenshot({
      path: test.info().outputPath(`booking-history-table-${lang}.png`),
      animations: "disabled",
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "عرض حجز 2030/01/16" : "View Booking 16/01/2030",
        exact: false,
      })
      .click();
    await expect(timeline).toContainText("Cancellation receptionist");
    await expect(timeline.locator(".visit-event-meta")).toHaveText(
      lang === "ar"
        ? "الوقت: 2030/01/02 · 10:00 ص، بواسطة: Cancellation receptionist."
        : "Time: 02/01/2030 · 10:00, by: Cancellation receptionist.",
    );
    expect(
      f.reads.some(
        (path) =>
          path.startsWith("/staff/patient-visit-history?") &&
          path.includes("context=clinical"),
      ),
    ).toBe(true);
    expect(
      f.reads.some((path) => path.startsWith("/staff/appointments?")),
    ).toBe(false);
    expect(f.posts).toEqual([]);
  });

test("visit details sidebar opens a booking-only timeline without treating it as a clinical visit", async ({
  page,
}) => {
  const f = await fixture(page, {
    nativeTimers: true,
    permissions: ["clinical.read"],
    emptyVisits: true,
  });
  f.resources["/staff/appointments"] = [
    {
      id: "booking-only",
      patientId: "child",
      bookingDay: "2030-01-21",
      createdAt: "2030-01-02T08:00:00Z",
      status: "scheduled",
    },
  ];
  f.resources["/staff/appointments/booking-only/timeline"] = [
    {
      id: "book",
      action: "appointment.book",
      occurredAt: "2030-01-02T08:00:00Z",
      actorName: "Booking-only receptionist",
      snapshotAvailable: true,
      details: { notes: "Original booking-only notes" },
    },
    {
      id: "edit",
      action: "appointment.update",
      occurredAt: "2030-01-03T08:00:00Z",
      actorName: "Booking editor",
      snapshotAvailable: true,
      changes: [
        {
          field: "notes",
          before: "Original booking-only notes",
          after: "Updated booking-only notes",
        },
      ],
    },
  ];
  await page
    .getByLabel("Known Patient Identifier", { exact: true })
    .fill("child");
  await page
    .getByRole("button", { name: "Open Authorized Sections", exact: true })
    .click();
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "View Booking 21/01/2030",
      exact: false,
      pressed: true,
    }),
  ).toBeVisible();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline.locator(".visit-event-item")).toHaveCount(2);
  await expect(timeline).toContainText("Booking-only receptionist");
  const edit = timeline.locator('[data-event-id="edit"]');
  await expect(edit.locator(".visit-event-content")).toBeHidden();
  await edit.locator("summary").click();
  await expect(edit.locator('[data-change-value="after"]')).toBeVisible();
  await expect(edit.locator('[data-change-value="after"]')).toHaveText(
    "Updated booking-only notes",
  );
  expect(f.reads).toContain(
    "/staff/appointments/booking-only/timeline?patientId=child&limit=50",
  );
  expect(
    f.reads.some(
      (path) =>
        path.startsWith("/staff/visits/booking-only/") ||
        /^\/staff\/(records|test-orders|external-results|attachments)(\?|\/)/.test(
          path,
        ),
    ),
  ).toBe(false);
  expect(f.reads.some((path) => path.startsWith("/staff/patients"))).toBe(
    false,
  );
  expect(f.posts).toEqual([]);
});

test("visit details sidebar pages combined history while preserving equal ids across kinds", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  f.resources["/staff/visits"] = [
    ...Array.from({ length: 24 }, (_, index) => ({
      ...f.visit,
      id: `newer-${index}`,
      arrivedAt: new Date(Date.UTC(2030, 0, 31 - index, 8)).toISOString(),
    })),
    { ...f.visit, id: "shared-id", arrivedAt: "2030-01-01T08:00:00Z" },
  ];
  f.resources["/staff/appointments"] = [
    {
      id: "shared-id",
      patientId: f.patient.id,
      bookingDay: "2030-01-02",
      createdAt: "2029-12-20T08:00:00Z",
      status: "scheduled",
    },
  ];
  f.resources["/staff/records"] = [];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const rows = page.locator(".file-visit-options button");
  const visitRow = page.locator(
    '[data-history-kind="visit"][data-history-id="shared-id"]',
  );
  const bookingRow = page.locator(
    '[data-history-kind="appointment"][data-history-id="shared-id"]',
  );
  const next = page.getByRole("button", { name: "Next Page", exact: true });
  const previous = page.getByRole("button", {
    name: "Previous Page",
    exact: true,
  });
  await expect(rows).toHaveCount(10);
  await expect(
    page.getByRole("button", { name: "Load Older Visits", exact: true }),
  ).toHaveCount(0);
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(rows).toHaveCount(10);
  await expect(bookingRow).toHaveCount(0);
  await next.click();
  await expect(rows).toHaveCount(6);
  await expect(visitRow).toHaveCount(1);
  await expect(bookingRow).toHaveCount(1);
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(rows).toHaveCount(10);
  await expect(visitRow).toHaveCount(0);
  expect(
    f.reads.some(
      (path) =>
        path.startsWith("/staff/patient-visit-history?") &&
        path.includes("context=clinical") &&
        path.includes("offset=20"),
    ),
  ).toBe(true);
  expect(f.posts).toEqual([]);
});

test("visit details sidebar retains an off-page booking then follows attendance and isolates the next patient", async ({
  page,
}) => {
  const f = await fixture(page, {
    nativeTimers: true,
    permissions: ["patients.read", "clinical.read"],
  });
  const booking = {
    id: "selected-booking",
    patientId: f.patient.id,
    bookingDay: "2030-01-20",
    createdAt: "2030-01-01T08:00:00Z",
    status: "scheduled",
  };
  f.resources["/staff/visits"] = [];
  f.resources["/staff/appointments"] = [booking];
  f.resources["/staff/records"] = [];
  f.resources["/staff/appointments/selected-booking/timeline"] = [
    {
      id: "selected-booked",
      action: "appointment.book",
      occurredAt: "2030-01-01T08:00:00Z",
      actorName: "Selected booking receptionist",
      snapshotAvailable: true,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline).toContainText("Selected booking receptionist");
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  f.resources["/staff/appointments"] = [
    ...Array.from({ length: 26 }, (_, index) => ({
      ...booking,
      id: `new-booking-${index}`,
      bookingDay: `2030-02-${String(index + 1).padStart(2, "0")}`,
    })),
    booking,
  ];
  f.emit("appointment.book");
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "View Booking 20/01/2030",
      exact: false,
      pressed: true,
    }),
  ).toBeVisible();
  await expect(timeline).toContainText("Selected booking receptionist");
  await expect
    .poll(() =>
      f.reads.some(
        (path) =>
          path.startsWith("/staff/patient-visit-history?") &&
          path.includes("context=clinical") &&
          path.includes("appointmentId=selected-booking"),
      ),
    )
    .toBe(true);
  const arrived = {
    ...f.visit,
    id: "arrived-from-booking",
    appointmentId: booking.id,
    arrivedAt: "2030-01-20T08:00:00Z",
  };
  f.resources["/staff/visits"] = [arrived];
  f.resources["/staff/visits/arrived-from-booking/timeline"] = [
    {
      id: "arrival",
      action: "visit.arrive",
      occurredAt: "2030-01-20T08:00:00Z",
      actorName: "Arrival nurse",
      snapshotAvailable: true,
    },
  ];
  booking.status = "arrived";
  f.emit("visit.arrive");
  await expect(
    page.locator(
      '[data-history-kind="visit"][data-history-id="arrived-from-booking"]',
    ),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator(
      '[data-history-kind="appointment"][data-history-id="selected-booking"]',
    ),
  ).toHaveCount(0);
  await expect(timeline).toContainText("Arrival nurse");
  expect(f.reads).toContain(
    "/staff/visits/arrived-from-booking/timeline?patientId=child&limit=50",
  );
  const second = {
    ...f.patient,
    id: "second-child",
    patientNumber: "5678",
    name: "Second Child",
  };
  f.resources["/staff/patients"] = [f.patient, second];
  f.resources["/staff/patients/second-child"] = second;
  f.resources["/staff/appointments"].push({
    id: "second-booking",
    patientId: second.id,
    bookingDay: "2030-02-28",
    status: "scheduled",
  });
  f.resources["/staff/appointments/second-booking/timeline"] = [
    {
      id: "second-booked",
      action: "appointment.book",
      occurredAt: "2030-01-02T08:00:00Z",
      actorName: "Second patient receptionist",
      snapshotAvailable: true,
    },
  ];
  await page
    .getByRole("combobox", { name: "Find the Patient First", exact: true })
    .fill(second.name);
  await page.getByRole("option").filter({ hasText: second.name }).click();
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(page.locator(".file-visit-options button")).toHaveCount(1);
  await expect(timeline).toContainText("Second patient receptionist");
  await expect(timeline).not.toContainText("Arrival nurse");
  await expect(
    page.locator(
      '[data-history-id="selected-booking"], [data-history-id="arrived-from-booking"]',
    ),
  ).toHaveCount(0);
  expect(f.reads).toContain(
    "/staff/appointments/second-booking/timeline?patientId=second-child&limit=50",
  );
  expect(
    f.reads.some(
      (path) =>
        /^\/staff\/(records|test-orders|external-results)\?/.test(path) &&
        path.includes("visitId=selected-booking"),
    ),
  ).toBe(false);
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} visit details retain the current panel throughout delayed navigation at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      f.resources["/staff/visits"] = [
        { ...f.visit, id: "recent", slotAt: "2030-01-14T05:00:00Z" },
        {
          ...f.visit,
          id: "older",
          slotAt: "2029-12-01T08:00:00Z",
          arrivedAt: "2029-12-01T08:00:00Z",
        },
      ];
      for (const id of ["recent", "older"])
        f.resources[`/staff/visits/${id}/timeline`] = [
          {
            id: `${id}-event`,
            action: "visit.room_entry",
            occurredAt: f.visit.arrivedAt,
            actorName: `${id} visit data`,
            snapshotAvailable: true,
          },
        ];
      let releaseList!: () => void,
        releaseRecent!: () => void,
        releaseOlder!: () => void;
      const listGate = new Promise<void>((resolve) => {
        releaseList = resolve;
      });
      const recentGate = new Promise<void>((resolve) => {
        releaseRecent = resolve;
      });
      const olderGate = new Promise<void>((resolve) => {
        releaseOlder = resolve;
      });
      let listStarted = false,
        recentStarted = false,
        olderStarted = false;
      await page.route(
        "**/api/v1/staff/patient-visit-history?**",
        async (route) => {
          listStarted = true;
          await listGate;
          await route.fallback();
        },
      );
      await page.route(
        "**/api/v1/staff/visits/*/timeline?**",
        async (route) => {
          if (route.request().url().includes("/recent/")) {
            recentStarted = true;
            await recentGate;
          } else {
            olderStarted = true;
            await olderGate;
          }
          await route.fallback();
        },
      );
      try {
        await select(page, lang);
        const main = page.locator(".patient-file-tabs");
        const detailsTab = main.getByRole("tab", {
          name: lang === "ar" ? "البيانات الأساسية" : "Basic Information",
          exact: true,
        });
        const visitsTab = main.getByRole("tab", {
          name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
          exact: true,
        });
        await visitsTab.click();
        await expect.poll(() => listStarted).toBe(true);
        expect(await detailsTab.getAttribute("aria-selected")).toBe("true");
        await expect(
          page.getByRole("tabpanel", {
            name: lang === "ar" ? "البيانات الأساسية" : "Basic Information",
            exact: true,
          }),
        ).toBeVisible();
        releaseList();
        await expect.poll(() => recentStarted).toBe(true);
        expect(await detailsTab.getAttribute("aria-selected")).toBe("true");
        releaseRecent();
        await expect(visitsTab).toHaveAttribute("aria-selected", "true");
        const timeline = page.getByRole("region", {
          name: lang === "ar" ? "السجل الزمني للزيارة" : "Visit Timeline",
          exact: true,
        });
        await expect(timeline).toContainText("recent visit data");
        const older = page.locator(
          '.file-visit-option[data-history-id="older"]',
        );
        const recent = page.locator(
          '.file-visit-option[data-history-id="recent"]',
        );
        await older.click();
        await expect.poll(() => olderStarted).toBe(true);
        expect(await timeline.textContent()).toContain("recent visit data");
        expect(await recent.getAttribute("aria-pressed")).toBe("true");
        expect(await older.getAttribute("aria-pressed")).toBe("false");
        releaseOlder();
        await expect(timeline).toContainText("older visit data");
        await expect(timeline).not.toContainText("recent visit data");
        await expect(older).toHaveAttribute("aria-pressed", "true");
        expect(f.posts).toEqual([]);
      } finally {
        releaseList();
        releaseRecent();
        releaseOlder();
      }
    });

test("visit details cancel superseded navigation and recover from a failed target", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  f.resources["/staff/visits"] = [
    { ...f.visit, id: "recent" },
    {
      ...f.visit,
      id: "older",
      slotAt: "2029-12-01T08:00:00Z",
      arrivedAt: "2029-12-01T08:00:00Z",
    },
  ];
  for (const id of ["recent", "older"])
    f.resources[`/staff/visits/${id}/timeline`] = [
      {
        id: `${id}-event`,
        action: "visit.room_entry",
        occurredAt: f.visit.arrivedAt,
        actorName: `${id} visit data`,
        snapshotAvailable: true,
      },
    ];
  let releaseRecent!: () => void, releaseOlder!: () => void;
  const recentGate = new Promise<void>((resolve) => {
    releaseRecent = resolve;
  });
  const olderGate = new Promise<void>((resolve) => {
    releaseOlder = resolve;
  });
  let recentStarted = false,
    olderRequests = 0;
  await page.route(
    "**/api/v1/staff/visits/recent/timeline?**",
    async (route) => {
      recentStarted = true;
      await recentGate;
      await route.fallback();
    },
  );
  await page.route(
    "**/api/v1/staff/visits/older/timeline?**",
    async (route) => {
      olderRequests++;
      if (olderRequests === 1) await olderGate;
      else if (olderRequests === 2)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Target visit unavailable" },
          },
        });
      await route.fallback();
    },
  );
  try {
    await select(page);
    const main = page.locator(".patient-file-tabs");
    const detailsTab = main.getByRole("tab", {
      name: "Basic Information",
      exact: true,
    });
    const visitsTab = main.getByRole("tab", {
      name: "Visit Details",
      exact: true,
    });
    await visitsTab.click();
    await expect.poll(() => recentStarted).toBe(true);
    const cancelledMain = requestSettled(page, "/visits/recent/timeline?");
    await detailsTab.click();
    releaseRecent();
    await cancelledMain;
    await expect(detailsTab).toHaveAttribute("aria-selected", "true");
    await visitsTab.click();
    await expect(visitsTab).toHaveAttribute("aria-selected", "true");
    const timeline = page.getByRole("region", {
      name: "Visit Timeline",
      exact: true,
    });
    await expect(timeline).toContainText("recent visit data");
    const older = page.locator('.file-visit-option[data-history-id="older"]');
    const recent = page.locator('.file-visit-option[data-history-id="recent"]');
    await older.click();
    await expect.poll(() => olderRequests).toBe(1);
    const cancelledVisit = requestSettled(page, "/visits/older/timeline?");
    await recent.click();
    await expect(page.locator(".file-visits-layout")).not.toHaveAttribute(
      "aria-busy",
      "true",
    );
    releaseOlder();
    await cancelledVisit;
    await expect(timeline).toContainText("recent visit data");
    await expect(recent).toHaveAttribute("aria-pressed", "true");
    await older.click();
    await expect(timeline.getByRole("alert")).toContainText(
      "Target visit unavailable",
    );
    await expect(timeline).not.toContainText("recent visit data");
    await timeline.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(timeline).toContainText("older visit data");
    await expect(older).toHaveAttribute("aria-pressed", "true");
    expect(f.posts).toEqual([]);
  } finally {
    releaseRecent();
    releaseOlder();
  }
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} clinical timeline events show their own saved item data inline at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      f.resources["/staff/records/original-history"] = {
        ...f.record,
        id: "original-history",
        kind: "longitudinal_history",
        status: "superseded",
        body: {
          profile: {
            familyHistory: "Original family history",
            birthHistory: "Original birth history",
          },
        },
      };
      f.resources["/staff/records/amended-history"] = {
        ...f.record,
        id: "amended-history",
        kind: "longitudinal_history",
        sourceId: "original-history",
        body: {
          profile: {
            familyHistory: "Updated family history",
            birthHistory: "Updated birth history",
          },
        },
      };
      f.resources["/staff/visits/visit/timeline"] = [
        {
          id: "original",
          action: "record.create",
          occurredAt: "2030-01-14T05:00:00Z",
          actorName: "Doctor",
          snapshotAvailable: true,
          recordId: "original-history",
          details: { kind: "longitudinal_history" },
        },
        {
          id: "amended",
          action: "record.amend",
          occurredAt: "2030-01-14T05:10:00Z",
          actorName: "Doctor",
          snapshotAvailable: true,
          recordId: "amended-history",
          details: { kind: "longitudinal_history" },
        },
      ];
      let failed = false;
      await page.route("**/api/v1/staff/records/amended-history", (route) => {
        if (failed) return route.fallback();
        failed = true;
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Saved item temporarily unavailable",
            },
          },
        });
      });
      await select(page, lang);
      await page
        .getByRole("tab", {
          name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
          exact: true,
        })
        .click();
      const timeline = page.locator(".visit-event-timeline");
      await expect(timeline.locator(".visit-event-item")).toHaveCount(2);
      expect(f.reads.some((path) => /^\/staff\/records\//.test(path))).toBe(
        false,
      );
      for (const [id, expected, other] of [
        ["original", "Original", "Updated"],
        ["amended", "Updated", "Original"],
      ]) {
        const event = timeline.locator(`[data-event-id="${id}"]`);
        await event.locator(":scope > details > summary").click();
        if (id === "amended") {
          await expect(event.getByRole("alert")).toContainText(
            "Saved item temporarily unavailable",
          );
          await event.getByRole("alert").getByRole("button").click();
        }
        await expect(
          event.getByText(`${expected} family history`, { exact: true }),
        ).toBeVisible();
        await expect(
          event.getByText(`${expected} birth history`, { exact: true }),
        ).toBeVisible();
        await expect(event).not.toContainText(`${other} family history`);
        await expect(
          event.getByRole("rowheader", {
            name: lang === "ar" ? "نوع السجل" : "Record Type",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          event.getByRole("button", {
            name: lang === "ar" ? "عرض السجل السريري" : "View clinical record",
            exact: true,
          }),
        ).toHaveCount(0);
      }
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        timeline.locator("input,textarea,select,form,.data-lock-state"),
      ).toHaveCount(0);
      expect(f.reads).toContain("/staff/records/original-history");
      expect(f.reads).toContain("/staff/records/amended-history");
      await timeline.screenshot({
        path: info.outputPath(`inline-event-data-${lang}-${width}.png`),
      });
      expect(f.posts).toEqual([]);
    });

test("selected visit timeline presents booking actors and readable historical changes", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true, permissions: ["*"] });
  await page.route("**/api/v1/staff/data-access?**", (route) =>
    route.fulfill({
      json: {
        data: { closed: false, version: 1, canClose: true, canOpen: true },
      },
    }),
  );
  f.resources["/staff/reception/intake-settings"] = {
    fields: [
      {
        key: "oxygen",
        nameEn: "Oxygen Saturation",
        nameAr: "تشبع الأكسجين",
        type: "number",
        unit: "%",
      },
    ],
  };
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "booking-event",
      action: "appointment.book",
      occurredAt: "2030-01-12T08:15:00Z",
      actorId: "reception",
      actorName: "منى الاستقبال",
      actorNameEn: "Mona Reception",
      snapshotAvailable: true,
      details: {
        bookingDay: "2030-01-14",
        bookingOrder: 3,
        visitType: "consult",
        status: "scheduled",
        priority: "urgent",
        source: "phone",
        createdAt: "2030-01-12T08:15:00Z",
        paymentMode: "cash",
        endAt: "",
        arrivedAt: null,
        chiefComplaint: "Original cough",
        notes: "Parent called\nConfirm on arrival",
        doctorNote: "Original note for the doctor",
      },
    },
    {
      id: "booking-change",
      action: "appointment.update",
      occurredAt: "2030-01-12T09:00:00Z",
      actorId: "second",
      actorName: "Second receptionist",
      snapshotAvailable: true,
      reason: "Parent requested a change",
      changes: [
        {
          field: "chiefComplaint",
          before: "Original cough",
          after: "Persistent cough",
        },
        { field: "bookingOrder", before: 3, after: 0 },
        { field: "notes", before: "Call parent", after: "" },
      ],
    },
    {
      id: "arrival-event",
      action: "visit.arrive",
      occurredAt: "2030-01-14T05:00:00Z",
      actorId: "reception",
      actorName: "Arrival receptionist",
      snapshotAvailable: true,
    },
    {
      id: "intake-event",
      action: "visit.observations",
      occurredAt: "2030-01-14T05:05:00Z",
      actorId: "nurse",
      actorName: "Intake nurse",
      snapshotAvailable: true,
      changes: [
        {
          field: "observations",
          before: { oxygen: { value: 0, unit: "%" } },
          after: { oxygen: { value: 97, unit: "%" } },
        },
        {
          field: "requirements",
          before: { ready: false },
          after: { ready: true },
        },
      ],
    },
    {
      id: "room-entry",
      action: "visit.room_entry",
      occurredAt: "2030-01-14T05:10:00Z",
      actorId: "doctor",
      actorName: "Dr Samir",
      snapshotAvailable: true,
    },
    {
      id: "clinical-event",
      action: "record.create",
      occurredAt: "2030-01-14T05:15:00Z",
      actorId: "doctor",
      actorName: "Dr Samir",
      recordId: "record",
      snapshotAvailable: true,
      details: { kind: "note" },
    },
    {
      id: "finish-event",
      action: "visit.finish",
      occurredAt: "2030-01-14T05:30:00Z",
      actorId: "doctor",
      actorName: "Dr Samir",
      snapshotAvailable: true,
    },
    {
      id: "legacy-event",
      action: "visit.close",
      occurredAt: "2030-01-14T06:00:00Z",
      snapshotAvailable: false,
    },
    {
      id: "system-event",
      action: "workday_rollover",
      occurredAt: "2030-01-14T22:00:00Z",
      actorId: "system",
      snapshotAvailable: true,
    },
  ];
  Object.assign(f.visit, {
    status: "cancelled",
    source: "staff",
    chiefComplaint: "Mutable current complaint",
    notes: "Mutable current notes",
    doctorNote: "Mutable current doctor note",
    paymentMode: "later",
  });
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline.getByRole("listitem")).toHaveCount(9);
  const selectedRecords = page.getByRole("region", {
    name: "Selected Visit Records",
    exact: true,
  });
  await expect(
    selectedRecords.locator(".file-visit-record-list > *"),
  ).toHaveCount(1);
  await expect(
    selectedRecords.getByText("Current visit details", { exact: true }),
  ).toHaveCount(0);
  await expect(
    selectedRecords.getByRole("heading", {
      name: "Clinical records",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    selectedRecords.getByRole("heading", {
      name: "Authorized attachments",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    selectedRecords.locator(
      ".file-visit-current-details, .file-visit-clinical, .file-visit-results",
    ),
  ).toHaveCount(0);
  expect(
    f.reads.some((path) =>
      /^\/staff\/(records|clinical-profiles|test-orders|external-results|attachments)(\?|\/)/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(
    await timeline
      .getByRole("listitem")
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-event-id")),
      ),
  ).toEqual(
    f.resources["/staff/visits/visit/timeline"].map((event: any) => event.id),
  );
  await timeline.screenshot({
    path: test.info().outputPath("visit-timeline-collapsed.png"),
    animations: "disabled",
  });
  const booking = timeline.locator('[data-event-id="booking-event"]');
  const bookingSummary = booking.locator("summary");
  await expect(booking.getByRole("heading")).toBeVisible();
  await expect(booking.locator(".visit-event-meta")).toBeVisible();
  await expect(bookingSummary.locator("time")).toContainText("12/01/2030");
  await expect(bookingSummary.locator("time")).toContainText("10:15");
  await expect(booking.locator(".visit-event-meta")).toHaveText(
    "Added/Updated: 12/01/2030 · 10:15, by: Mona Reception.",
  );
  await expect(booking).toContainText("Mona Reception");
  await expect(
    booking.getByText("Original cough", { exact: true }),
  ).toBeHidden();
  const change = timeline.locator('[data-event-id="booking-change"]');
  await expect(change.locator(".visit-event-meta")).toHaveText(
    "Updated: 12/01/2030 · 11:00, by: Second receptionist.",
  );
  await expect(
    change.getByText("Parent requested a change", { exact: true }),
  ).toBeHidden();
  await bookingSummary.click();
  await expect(
    booking.getByText("Original cough", { exact: true }),
  ).toBeVisible();
  await expect(
    change.getByText("Parent requested a change", { exact: true }),
  ).toBeHidden();
  await bookingSummary.press("Enter");
  await expect(
    booking.getByText("Original cough", { exact: true }),
  ).toBeHidden();
  await bookingSummary.press("Space");
  await expect(
    booking.getByText("Original cough", { exact: true }),
  ).toBeVisible();
  const snapshot = booking.getByRole("table");
  await expect(snapshot).toBeVisible();
  await expect(snapshot.locator("colgroup col")).toHaveCount(4);
  await expect(snapshot.getByRole("rowheader")).toHaveText([
    "Visit Type",
    "Visit Status",
    "Visit Priority",
    "Source",
    "Visit Date",
    "Position",
    "Booking Time",
    "Payment Method",
    "Complaint",
    "Visit Notes",
    "Note to Doctor",
  ]);
  const value = (label: string) =>
    snapshot
      .getByRole("rowheader", { name: label, exact: true })
      .locator("xpath=following-sibling::td[1]");
  await expect(value("Visit Type")).toHaveText("Consultation");
  await expect(value("Visit Status")).toHaveText("Scheduled");
  await expect(value("Visit Priority")).toHaveText("Urgent");
  await expect(value("Source")).toHaveText("Phone");
  await expect(value("Visit Date")).toContainText("14/01/2030");
  await expect(value("Position")).toHaveText("3");
  await expect(value("Booking Time")).toContainText("12/01/2030");
  await expect(value("Booking Time")).toContainText("10:15");
  await expect(value("Payment Method")).toHaveText("Cash");
  await expect(value("Visit Notes")).toHaveText(
    "Parent called\nConfirm on arrival",
  );
  await expect(value("Visit Notes")).toHaveAttribute("colspan", "3");
  await expect(value("Note to Doctor")).toHaveText(
    "Original note for the doctor",
  );
  await expect(
    snapshot.getByRole("rowheader", { name: "Scheduled End", exact: true }),
  ).toHaveCount(0);
  await expect(
    snapshot.getByRole("rowheader", { name: "Arrival Time", exact: true }),
  ).toHaveCount(0);
  await expect(snapshot).not.toContainText("Mutable current");
  await expect(
    snapshot.locator("tbody tr").first().locator("th,td"),
  ).toHaveCount(4);
  expect(
    await snapshot.locator("td[headers]").evaluateAll((cells) =>
      cells.every((cell) => {
        const header = document.getElementById(
          cell.getAttribute("headers") || "",
        );
        return (
          header?.tagName === "TH" &&
          header.getAttribute("scope") === "row" &&
          header.closest("table") === cell.closest("table")
        );
      }),
    ),
  ).toBe(true);
  await snapshot.screenshot({
    path: test.info().outputPath("visit-timeline-booking-snapshot-table.png"),
    animations: "disabled",
  });
  await expect(booking).toContainText("Consultation");
  await expect(booking).toContainText("Original cough");
  await expect(booking).toContainText("Parent called\nConfirm on arrival");
  await change.locator("summary").click();
  await expect(
    change.getByText("Parent requested a change", { exact: true }),
  ).toBeVisible();
  await bookingSummary.press("Enter");
  await expect(
    booking.getByText("Original cough", { exact: true }),
  ).toBeHidden();
  await expect(
    change.getByText("Parent requested a change", { exact: true }),
  ).toBeVisible();
  await bookingSummary.press("Space");
  await expect(change).toContainText("Second receptionist");
  await expect(change).toContainText("Parent requested a change");
  const complaint = change.locator('[data-change-field="chiefComplaint"]');
  await expect(complaint.locator('[data-change-value="before"]')).toHaveText(
    "Original cough",
  );
  await expect(complaint.locator('[data-change-value="after"]')).toHaveText(
    "Persistent cough",
  );
  await expect(
    change.locator(
      '[data-change-field="bookingOrder"] [data-change-value="after"]',
    ),
  ).toHaveText("0");
  await expect(
    change.locator('[data-change-field="notes"] [data-change-value="after"]'),
  ).toHaveAttribute("data-empty-value", "true");
  const intake = timeline.locator('[data-event-id="intake-event"]');
  await intake.locator("summary").click();
  await expect(intake).toContainText("Oxygen Saturation");
  await expect(intake).toContainText("97");
  await expect(intake).not.toContainText("[object Object]");
  await expect(intake).not.toContainText('"oxygen"');
  await expect(
    timeline.locator('[data-event-id="legacy-event"]'),
  ).toContainText("Unknown Actor");
  await timeline.locator('[data-event-id="legacy-event"] summary').click();
  await expect(
    timeline.locator('[data-event-id="legacy-event"]'),
  ).toContainText("Original details were not recorded");
  await expect(
    timeline.locator('[data-event-id="system-event"]'),
  ).toContainText("System");
  await timeline.screenshot({
    path: test.info().outputPath("visit-timeline-events.png"),
    animations: "disabled",
  });
  const clinicalEvent = timeline.locator('[data-event-id="clinical-event"]');
  await expect(
    clinicalEvent.getByRole("button", {
      name: "View clinical record",
      exact: true,
    }),
  ).toHaveCount(0);
  await clinicalEvent.locator("summary").click();
  await expect(clinicalEvent).toContainText("Prior respiratory assessment");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    clinicalEvent.getByRole("button", {
      name: "View clinical record",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    clinicalEvent.locator(".data-lock-state,form,input,textarea,select"),
  ).toHaveCount(0);
  expect(f.reads).toContain("/staff/records/record");
  expect(
    f.reads.some((path) =>
      /^\/staff\/(records|clinical-profiles|test-orders|external-results)\?/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(f.reads).toContain(
    "/staff/visits/visit/timeline?patientId=alias&limit=50",
  );
  expect(f.posts).toEqual([]);
});

test("selected visit timeline paginates and refreshes without mixing older visit events", async ({
  page,
}) => {
  const f = await fixture(page);
  // Direct visits use their own arrival day, without a shared booked slot.
  f.visit.slotAt = "";
  f.resources["/staff/visits/visit/timeline"] = Array.from(
    { length: 51 },
    (_, index) => ({
      id: `event-${index}`,
      action: index ? "appointment.update" : "appointment.book",
      occurredAt: new Date(Date.UTC(2030, 0, 12, 8, index)).toISOString(),
      actorName: "Reception team",
      snapshotAvailable: true,
    }),
  );
  f.resources["/staff/visits/older/timeline"] = [
    {
      id: "older-event",
      action: "visit.registration",
      occurredAt: "2029-12-01T08:00:00Z",
      actorName: "Older visit receptionist",
      snapshotAvailable: true,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline.getByRole("listitem")).toHaveCount(50);
  await timeline
    .getByRole("button", { name: "Load More Events", exact: true })
    .click();
  await expect(timeline.getByRole("listitem")).toHaveCount(51);
  expect(
    f.reads.some(
      (path) =>
        path.startsWith("/staff/visits/visit/timeline?") &&
        path.includes("offset=50"),
    ),
  ).toBe(true);
  f.resources["/staff/visits/visit/timeline"][0].actorName =
    "Updated receptionist name";
  f.emit("appointment.update");
  await expect(timeline.locator('[data-event-id="event-0"]')).toContainText(
    "Updated receptionist name",
  );
  await page.getByRole("button", { name: "Next Page", exact: true }).click();
  await page
    .getByRole("button", {
      name: "View Visit 01/12/2029",
      exact: false,
    })
    .click();
  await expect(timeline.getByRole("listitem")).toHaveCount(1);
  await expect(timeline).toContainText("Older visit receptionist");
  await expect(timeline).not.toContainText("Updated receptionist name");
  expect(f.posts).toEqual([]);
});

test("selected visit timeline recovers from a failed read", async ({
  page,
}) => {
  const f = await fixture(page);
  let failed = false;
  await page.route(
    "**/api/v1/staff/visits/visit/timeline?**",
    async (route) => {
      if (failed) return route.fallback();
      failed = true;
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Visit timeline unavailable" },
        },
      });
    },
  );
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "recovered-event",
      action: "visit.registration",
      occurredAt: "2030-01-14T05:00:00Z",
      actorName: "Recovered receptionist",
      snapshotAvailable: true,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline).toContainText("Visit timeline unavailable");
  await timeline.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(timeline).toContainText("Recovered receptionist");
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const via of ["home", "history"] as const)
    test(`${lang} patient files start without the previous patient after ${via} re-entry`, async ({
      page,
    }) => {
      const f = await fixture(page, { lang });
      const search = page.getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
        exact: true,
      });
      await search.fill("Maya");
      await page
        .getByRole("option")
        .filter({ hasText: f.patient.name })
        .first()
        .click();
      await expect(page.locator(".file-patient-context")).toBeVisible();
      await page
        .locator("header.system-header .system-header-workspace-home")
        .click();
      if (via === "history") await page.goBack();
      else
        await page
          .getByRole("button", {
            name: lang === "ar" ? "ملفات المرضى" : "Patient Files",
            exact: true,
          })
          .click();
      await expect(search).toHaveValue("");
      await expect(page.locator(".file-patient-context")).toHaveCount(0);
      await expect(page.getByRole("tab")).toHaveCount(0);
      await expect(
        page.locator(".file-search-empty").getByRole("heading", {
          name: lang === "ar" ? "ابحث عن ملف مريض" : "Find a Patient File",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(
          lang === "ar"
            ? "اختر مريضًا لعرض أقسام ملفه حسب صلاحيات حسابك"
            : "Select a patient to view the sections authorized for your account",
          { exact: true },
        ),
      ).toHaveCount(0);
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} opening merge from home does not inherit the patient file context`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      permissions: ["patients.read", "patients.merge"],
    });
    await page.getByRole("combobox").fill("Maya");
    await page
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .first()
      .click();
    await expect(page.locator(".file-patient-context")).toBeVisible();
    await page
      .locator("header.system-header .system-header-workspace-home")
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "دمج المرضى" : "Merge Patient Files",
        exact: true,
      })
      .click();
    const fields = page.locator(".merge-file-search").getByRole("combobox");
    await expect(fields).toHaveCount(2);
    await expect(fields.first()).toHaveValue("");
    await expect(fields.nth(1)).toHaveValue("");
    await expect(page.locator(".merge-clear-file")).toHaveCount(0);
    expect(f.posts).toEqual([]);
  });

test("patient files clear the selection after returning from administration", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "settings.manage"],
  });
  await select(page);
  await expect(page.locator(".file-patient-context")).toBeVisible();
  await page
    .getByRole("button", { name: "Open Administration Workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Return to My Workspace", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await expect(
    page.getByRole("combobox", { name: "Find the Patient First", exact: true }),
  ).toHaveValue("");
  await expect(page.locator(".file-patient-context")).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(0);
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} visits tab reveals its filters and cards together at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      let releaseList!: () => void, releaseDefinitions!: () => void;
      const listGate = new Promise<void>((resolve) => {
        releaseList = resolve;
      });
      const definitionsGate = new Promise<void>((resolve) => {
        releaseDefinitions = resolve;
      });
      let listStarted = false,
        definitionsStarted = false;
      await page.route(
        "**/api/v1/staff/patient-visit-history?**",
        async (route) => {
          listStarted = true;
          await listGate;
          await route.fallback();
        },
      );
      await page.route(
        "**/api/v1/staff/reception/intake-settings",
        async (route) => {
          definitionsStarted = true;
          await definitionsGate;
          await route.fallback();
        },
      );
      try {
        await select(page, lang);
        const main = page.locator(".patient-file-tabs");
        const source = main.getByRole("tab", {
          name: lang === "ar" ? "البيانات الأساسية" : "Basic Information",
          exact: true,
        });
        const visits = main.getByRole("tab", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        });
        const heading = page.getByRole("heading", {
          name: lang === "ar" ? "زيارات المريض" : "Patient visits",
          exact: true,
        });
        const filters = page.getByRole("group", {
          name:
            lang === "ar"
              ? "تصفية السجلات المعروضة"
              : "Filter Displayed Records",
          exact: true,
        });
        await visits.click();
        await expect.poll(() => listStarted).toBe(true);
        expect(await source.getAttribute("aria-selected")).toBe("true");
        await expect(heading).toHaveCount(0);
        await expect(filters).toBeHidden();
        releaseList();
        await expect.poll(() => definitionsStarted).toBe(true);
        expect(await source.getAttribute("aria-selected")).toBe("true");
        await expect(heading).toHaveCount(0);
        await expect(filters).toBeHidden();
        releaseDefinitions();
        await expect(visits).toHaveAttribute("aria-selected", "true");
        await expect(heading).toHaveCount(0);
        await expect(filters).toBeVisible();
        const rightGap = await filters.evaluate((group) =>
          Math.abs(
            group.parentElement!.getBoundingClientRect().right -
              group.getBoundingClientRect().right,
          ),
        );
        expect(rightGap).toBeLessThanOrEqual(1);
        await expect(
          page.locator(".file-timeline-entry").first(),
        ).toBeVisible();
        expect(f.posts).toEqual([]);
      } finally {
        releaseList();
        releaseDefinitions();
      }
    });

test("visits tab cancels a delayed entry and retries a failed initial page", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  await page.route(
    "**/api/v1/staff/patient-visit-history?**",
    async (route) => {
      requests++;
      if (requests === 1) await gate;
      else if (requests === 2)
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Visits page unavailable" },
          },
        });
      await route.fallback();
    },
  );
  try {
    await select(page);
    const main = page.locator(".patient-file-tabs");
    const visits = main.getByRole("tab", { name: "Visits", exact: true });
    const details = main.getByRole("tab", {
      name: "Basic Information",
      exact: true,
    });
    await visits.click();
    await expect.poll(() => requests).toBe(1);
    const response = requestSettled(page, "/staff/patient-visit-history?");
    await details.click();
    release();
    await response;
    await expect(details).toHaveAttribute("aria-selected", "true");
    await visits.click();
    await expect(visits).toHaveAttribute("aria-selected", "true");
    const error = page.locator("#patient-file-appointments").getByRole("alert");
    await expect(error).toContainText("Visits page unavailable");
    await error.getByRole("button").click();
    await expect(page.locator(".file-timeline-entry").first()).toBeVisible();
    expect(f.posts).toEqual([]);
  } finally {
    release();
  }
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} medical main tab keeps every source tab visible until its data is ready at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      f.resources["/staff/visits"] = [
        { ...f.visit, observations: { weight: { value: 12, unit: "kg" } } },
      ];
      type Gates = {
        list: Promise<void>;
        detail: Promise<void>;
        releaseList: () => void;
        releaseDetail: () => void;
        listStarted: boolean;
        detailStarted: boolean;
      };
      let gates: Gates | null = null;
      await page.route("**/api/v1/staff/visits?**", async (route) => {
        const gate = gates;
        if (gate) {
          if (new URL(route.request().url()).searchParams.has("id")) {
            gate.detailStarted = true;
            await gate.detail;
          } else {
            gate.listStarted = true;
            await gate.list;
          }
        }
        await route.fallback();
      });
      await select(page, lang);
      const main = page.locator(".patient-file-tabs");
      const medical = main.getByRole("tab", {
        name: lang === "ar" ? "السجلات الطبية" : "Medical Records",
        exact: true,
      });
      try {
        for (const sourceName of lang === "ar"
          ? ["البيانات الأساسية", "الزيارات", "تفاصيل الزيارات"]
          : ["Basic Information", "Visits", "Visit Details"]) {
          const source = main.getByRole("tab", {
            name: sourceName,
            exact: true,
          });
          await source.click();
          await expect(source).toHaveAttribute("aria-selected", "true");
          const sourcePanel = page.getByRole("tabpanel", {
            name: sourceName,
            exact: true,
          });
          await expect(sourcePanel.locator('[aria-busy="true"]')).toHaveCount(
            0,
          );
          const text = await sourcePanel.textContent();
          expect(text?.trim().length).toBeGreaterThan(0);
          let releaseList!: () => void, releaseDetail!: () => void;
          const list = new Promise<void>((resolve) => {
            releaseList = resolve;
          });
          const detail = new Promise<void>((resolve) => {
            releaseDetail = resolve;
          });
          const gate: Gates = {
            list,
            detail,
            releaseList,
            releaseDetail,
            listStarted: false,
            detailStarted: false,
          };
          gates = gate;
          await medical.click();
          await expect.poll(() => gate.listStarted).toBe(true);
          expect(await source.getAttribute("aria-selected")).toBe("true");
          await expect(sourcePanel).toBeVisible();
          expect(await sourcePanel.textContent()).toBe(text);
          releaseList();
          await expect.poll(() => gate.detailStarted).toBe(true);
          expect(await source.getAttribute("aria-selected")).toBe("true");
          expect(await sourcePanel.textContent()).toBe(text);
          releaseDetail();
          await expect(medical).toHaveAttribute("aria-selected", "true");
          await expect(page.locator(".file-medical-panel")).toContainText("12");
          gates = null;
        }
        expect(f.posts).toEqual([]);
      } finally {
        gates?.releaseList();
        gates?.releaseDetail();
      }
    });

test("medical main tab cancels stale entry and exposes retry after a failed load", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  f.resources["/staff/visits"] = [
    { ...f.visit, observations: { weight: { value: 12, unit: "kg" } } },
  ];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let listRequests = 0;
  await page.route("**/api/v1/staff/visits?**", async (route) => {
    if (!new URL(route.request().url()).searchParams.has("id")) {
      listRequests++;
      if (listRequests === 1) await gate;
      else if (listRequests === 2)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Medical data temporarily unavailable",
            },
          },
        });
    }
    await route.fallback();
  });
  try {
    await select(page);
    const main = page.locator(".patient-file-tabs");
    const medical = main.getByRole("tab", {
      name: "Medical Records",
      exact: true,
    });
    const details = main.getByRole("tab", {
      name: "Basic Information",
      exact: true,
    });
    await medical.click();
    await expect.poll(() => listRequests).toBe(1);
    const response = requestSettled(page, "/staff/visits?");
    await details.click();
    release();
    await response;
    await expect(details).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("tabpanel", { name: "Basic Information", exact: true }),
    ).toBeVisible();
    await medical.click();
    await expect(medical).toHaveAttribute("aria-selected", "true");
    const error = page
      .locator(".file-medical-panel")
      .getByRole("alert")
      .first();
    await expect(error).toContainText("Medical data temporarily unavailable");
    await error.getByRole("button").click();
    await expect(page.locator(".file-medical-panel")).toContainText("12");
    expect(f.posts).toEqual([]);
  } finally {
    release();
  }
});

test("medical section navigation keeps the current data visible until the next section is complete", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  f.resources["/staff/records"] = [
    {
      ...f.record,
      id: "diagnosis",
      kind: "diagnosis",
      body: { description: "Visible diagnosis" },
    },
    {
      ...f.record,
      id: "plan",
      kind: "treatment_plan",
      body: { treatment: "Ready treatment plan" },
    },
  ];
  let releaseList!: () => void;
  let releaseDetail!: () => void;
  const listGate = new Promise<void>((resolve) => {
    releaseList = resolve;
  });
  const detailGate = new Promise<void>((resolve) => {
    releaseDetail = resolve;
  });
  let listStarted = false;
  let detailStarted = false;
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") === "treatment_plan") {
      if (query.has("visitId")) {
        detailStarted = true;
        await detailGate;
      } else {
        listStarted = true;
        await listGate;
      }
    }
    await route.fulfill({
      json: {
        data: f.resources["/staff/records"].filter(
          (record: any) =>
            (query.get("kind") || "").split(",").includes(record.kind) &&
            (!query.has("visitId") || record.visitId === query.get("visitId")),
        ),
      },
    });
  });
  try {
    await select(page);
    await openMedicalTab(page, "Diagnosis");
    const panel = page.locator(".file-medical-panel:visible");
    await expect(panel).toContainText("Visible diagnosis");
    await page
      .locator(".patient-file-medical-tabs")
      .getByRole("tab", { name: "Treatment Plan", exact: true })
      .click();
    await expect.poll(() => listStarted).toBe(true);
    expect(await panel.textContent()).toContain("Visible diagnosis");
    releaseList();
    await expect.poll(() => detailStarted).toBe(true);
    expect(await panel.textContent()).toContain("Visible diagnosis");
    releaseDetail();
    await expect(panel).toContainText("Ready treatment plan");
    await expect(panel).not.toContainText("Visible diagnosis");
    await expect(
      page
        .locator(".patient-file-medical-tabs")
        .getByRole("tab", { selected: true }),
    ).toHaveText("Treatment Plan");
  } finally {
    releaseList();
    releaseDetail();
  }
});

test("medical section navigation ignores a superseded delayed section", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  f.resources["/staff/records"] = [
    {
      ...f.record,
      id: "diagnosis",
      kind: "diagnosis",
      body: { description: "Current diagnosis" },
    },
    {
      ...f.record,
      id: "plan",
      kind: "treatment_plan",
      body: { treatment: "Superseded plan" },
    },
    {
      ...f.record,
      id: "history",
      kind: "longitudinal_history",
      body: { profile: { familyHistory: "Latest selected history" } },
    },
  ];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route("**/api/v1/staff/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") === "treatment_plan") {
      started = true;
      await gate;
    }
    await route.fulfill({
      json: {
        data: f.resources["/staff/records"].filter(
          (record: any) =>
            (query.get("kind") || "").split(",").includes(record.kind) &&
            (!query.has("visitId") || record.visitId === query.get("visitId")),
        ),
      },
    });
  });
  try {
    await select(page);
    await openMedicalTab(page, "Diagnosis");
    const panel = page.locator(".file-medical-panel:visible");
    await expect(panel).toContainText("Current diagnosis");
    await page
      .locator(".patient-file-medical-tabs")
      .getByRole("tab", { name: "Treatment Plan", exact: true })
      .click();
    await expect.poll(() => started).toBe(true);
    // Returning to the displayed section cancels the pending selection.
    const response = requestSettled(page, "kind=treatment_plan");
    await openMedicalTab(page, "Diagnosis");
    await expect(page.locator(".file-workspace-layout")).not.toHaveAttribute(
      "aria-busy",
      "true",
    );
    await page
      .locator(".patient-file-medical-tabs")
      .getByRole("tab", { name: "Treatment Plan", exact: true })
      .click();
    await openMedicalTab(page, "Medical History");
    await expect(panel).toContainText("Latest selected history");
    release();
    await response;
    await expect(panel).toContainText("Latest selected history");
    await expect(panel).not.toContainText("Superseded plan");
    await expect(page.locator(".file-medical-panel")).toHaveCount(1);
  } finally {
    release();
  }
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} medical visit timeline keeps dates and details in order at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, {
        lang,
        theme: width === 390 ? "dark" : "light",
      });
      f.resources["/staff/visits"] = [
        {
          ...f.visit,
          id: "older",
          arrivedAt: "2029-12-01T08:00:00Z",
          slotAt: "2029-12-01T08:00:00Z",
        },
        {
          ...f.visit,
          id: "recent",
          arrivedAt: "2030-01-14T08:00:00Z",
          slotAt: "2030-01-14T08:00:00Z",
        },
      ];
      f.resources["/staff/records"] = ["older", "recent"].map((visitId) => ({
        ...f.record,
        id: `diagnosis-${visitId}`,
        visitId,
        kind: "diagnosis",
        body: { description: `Complete diagnosis ${visitId}` },
      }));
      f.resources["/staff/test-orders"] = ["older", "recent"].map(
        (visitId) => ({
          id: `test-${visitId}`,
          patientId: "child",
          visitId,
          name: `Laboratory test ${visitId}`,
          status: "ordered",
          category: "lab",
          instructions: `Sample instructions ${visitId}`,
          createdAt: "2030-01-14T08:00:00Z",
        }),
      );
      await select(page, lang);
      for (const section of [
        {
          name: lang === "ar" ? "التشخيص" : "Diagnosis",
          text: "Complete diagnosis",
        },
        {
          name: lang === "ar" ? "الفحوصات" : "Tests",
          text: "Sample instructions",
        },
      ]) {
        await openMedicalTab(page, section.name, lang);
        const timeline = page.locator(".file-medical-panel").getByRole("list", {
          name: lang === "ar" ? "التسلسل الزمني للزيارات" : "Visit Timeline",
          exact: true,
        });
        await expect(timeline).toBeVisible();
        const items = timeline.locator(":scope > li");
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText(`${section.text} recent`);
        await expect(items.nth(1)).toContainText(`${section.text} older`);
        await expect(items.nth(0).locator("header time")).toHaveAttribute(
          "datetime",
          "2030-01-14T08:00:00Z",
        );
        await expect(items.nth(1).locator("header time")).toHaveAttribute(
          "datetime",
          "2029-12-01T08:00:00Z",
        );
        const layout = await items.evaluateAll((rows) =>
          rows.map((row) => {
            const rtl = getComputedStyle(row).direction === "rtl";
            const box = row.getBoundingClientRect();
            const card = row.querySelector("article")!.getBoundingClientRect();
            const dot = getComputedStyle(row, "::after");
            const rail = getComputedStyle(row, "::before");
            const dotWidth = parseFloat(dot.width);
            const dateElement = row.querySelector("header time")!;
            const date = dateElement.getBoundingClientRect();
            const dotY =
              box.top + parseFloat(dot.top) + parseFloat(dot.height) / 2;
            const x = rtl
              ? box.right - parseFloat(dot.right) - dotWidth / 2
              : box.left + parseFloat(dot.left) + dotWidth / 2;
            return {
              markerVisible: dot.content !== "none" && dotWidth > 0,
              markerBesideCard: rtl ? x > card.right : x < card.left,
              dateOutsideCard:
                date.bottom <= card.top && !dateElement.closest("article"),
              dateAlignedWithMarker:
                Math.abs(dotY - (date.top + date.height / 2)) < 4,
              connectorVisible:
                rail.content !== "none" && parseFloat(rail.width) > 0,
              withinViewport: box.left >= 0 && box.right <= innerWidth,
            };
          }),
        );
        expect(layout).toEqual([
          {
            markerVisible: true,
            markerBesideCard: true,
            dateOutsideCard: true,
            dateAlignedWithMarker: true,
            connectorVisible: true,
            withinViewport: true,
          },
          {
            markerVisible: true,
            markerBesideCard: true,
            dateOutsideCard: true,
            dateAlignedWithMarker: true,
            connectorVisible: false,
            withinViewport: true,
          },
        ]);
      }
      await page.screenshot({
        path: info.outputPath(`visit-timeline-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(f.posts).toEqual([]);
    });

test("horizontal main tabs retain vertical medical sections and all diagnosis visits", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits"] = [
    {
      ...f.visit,
      id: "open",
      lifecycle: "open",
      chiefComplaint: "Open visit complaint",
    },
    {
      ...f.visit,
      id: "closed",
      arrivedAt: "2029-12-01T08:00:00Z",
      lifecycle: "closed",
      chiefComplaint: "Closed visit complaint",
    },
  ];
  f.resources["/staff/records"] = [
    {
      ...f.record,
      id: "open-diagnosis",
      kind: "diagnosis",
      visitId: "open",
      body: { description: "Open visit diagnosis" },
    },
    {
      ...f.record,
      id: "closed-diagnosis",
      kind: "diagnosis",
      visitId: "closed",
      body: { description: "Closed visit diagnosis" },
    },
  ];
  await select(page);
  const tabs = page.locator(".patient-file-tabs");
  await expect(tabs).toHaveAttribute("aria-orientation", "horizontal");
  await expect(tabs.getByRole("tab")).toHaveText([
    "Basic Information",
    "Medical Data",
    "Visits",
    "Visit Details",
    "Medical Records",
  ]);
  expect(
    f.reads.some((path) =>
      /^\/staff\/(visits|records|clinical-profiles)\?/.test(path),
    ),
  ).toBe(false);
  await tabs.getByRole("tab", { name: "Medical Records", exact: true }).click();
  const medical = page.locator(".patient-file-medical-tabs");
  await expect(medical).toHaveAttribute("aria-orientation", "vertical");
  await expect(medical.getByRole("tab")).toHaveText([
    "Measurements and Vital Signs",
    "Medical History",
    "Medical Examination",
    "Diagnosis",
    "Growth",
    "Vaccination",
    "Tests",
    "Prescription",
    "Treatment Plan",
    "Follow-Up",
  ]);
  await openMedicalTab(page, "Diagnosis");
  await expect(page.locator(".clinical-history-visit")).toHaveCount(2);
  await expect(page.locator(".file-medical-panel")).toContainText(
    "Open visit diagnosis",
  );
  await expect(page.locator(".file-medical-panel")).toContainText(
    "Closed visit diagnosis",
  );
  await expect(
    page.getByRole("button", { name: "View Details", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.locator(
      ".clinical-history-visit input,.clinical-history-visit textarea,.clinical-history-visit [type=submit]",
    ),
  ).toHaveCount(0);
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} patient file shows full visit details inline at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, { lang });
      const savedVisits = ["open", "closed"].map((id, index) => ({
        ...f.visit,
        id,
        lifecycle: id,
        observations: {
          height: {
            value: 101 + index,
            unit: "cm",
            posture: "standing",
            measuredAt: "2030-01-14T05:00:00Z",
          },
          customZero: { value: 0, linkedValues: { flag: false } },
        },
      }));
      f.resources["/staff/visits"] = savedVisits;
      f.resources["/staff/reception/intake-settings"] = {
        fields: [
          {
            key: "customZero",
            nameAr: "قياس مخصص",
            nameEn: "Custom measurement",
            linkedFields: [
              {
                key: "flag",
                nameAr: "علامة مرتبطة",
                nameEn: "Linked flag",
                type: "boolean",
              },
            ],
          },
        ],
      };
      await page.getByRole("combobox").fill(f.patient.name);
      await page
        .getByRole("option")
        .filter({ hasText: f.patient.name })
        .first()
        .click();
      await openMedicalTab(
        page,
        ar ? "القياسات" : "Measurements and Vital Signs",
        lang,
      );
      const cards = page.locator(".clinical-history-visit");
      await expect(cards).toHaveCount(2);
      await expect(
        page.getByRole("heading", {
          name: ar ? "بيانات جميع الزيارات" : "Data from All Visits",
          exact: true,
        }),
      ).toHaveCount(0);
      for (const [index, id] of ["open", "closed"].entries()) {
        const card = page.locator(
          `.clinical-history-visit[data-visit-id="${id}"]`,
        );
        await expect(card).toContainText(
          `${101 + index} ${ar ? "سنتيمتر" : "cm"}`,
        );
        await expect(
          card.getByRole("img", {
            name: ar ? "وضع قياس الطول: واقف" : "Height Posture: Standing",
          }),
        ).toHaveCount(1);
        await expect(
          card.locator(".clinical-measurement-detail dd").first(),
        ).toHaveCSS("border-radius", "14px");
        await expect(card).toContainText(
          ar ? "علامة مرتبطة: لا" : "Linked flag: No",
        );
        await expect(
          card.getByRole("definition").filter({ hasText: /^0/ }),
        ).toHaveCount(1);
        await expect(card.locator(".file-history-lifecycle")).toHaveCount(0);
        await expect(card).not.toContainText("Cough");
      }
      await expectClinicalDetailTypography(cards.first());
      await page.screenshot({
        path: testInfo.outputPath(`inline-measurements-${lang}-${width}.png`),
        fullPage: true,
      });
      const sections = [
        {
          label: ar ? "التاريخ المرضى" : "Medical History",
          kind: "longitudinal_history",
          body: { profile: { familyHistory: "Complete family history" } },
          expected: "Complete family history",
        },
        {
          label: ar ? "الفحص الطبى" : "Medical Examination",
          kind: "medical_examination",
          body: {
            fields: [
              {
                id: "finding",
                type: "textarea",
                nameAr: "الفحص",
                nameEn: "Examination",
              },
            ],
            answers: { finding: "Complete examination finding" },
          },
          expected: "Complete examination finding",
        },
        {
          label: ar ? "التشخيص" : "Diagnosis",
          kind: "diagnosis",
          body: { description: "Complete diagnosis description" },
          expected: "Complete diagnosis description",
        },
        {
          label: ar ? "خطة العلاج" : "Treatment Plan",
          kind: "treatment_plan",
          body: { instructions: "Complete treatment instructions" },
          expected: "Complete treatment instructions",
        },
        {
          label: ar ? "الروشتة" : "Prescription",
          kind: "prescription",
          body: {
            medicines: [
              {
                name: "Synthetic medicine",
                amount: "2",
                unit: "ml",
                schedule: "Daily",
                duration: "5 days",
                instructions: "Complete medicine instructions",
              },
            ],
          },
          expected: "Complete medicine instructions",
        },
        {
          label: ar ? "متابعة" : "Follow-Up",
          kind: "followup",
          body: {
            targetDate: "2030-01-20",
            instructions: "Complete follow-up instructions",
          },
          expected: "Complete follow-up instructions",
        },
      ];
      for (const section of sections) {
        f.resources["/staff/records"] = savedVisits.map((visit) => ({
          ...f.record,
          id: `${visit.id}-${section.kind}`,
          visitId: visit.id,
          kind: section.kind,
          body: section.body,
        }));
        await openMedicalTab(page, section.label, lang);
        await expect(cards).toHaveCount(2);
        await expect(
          page.getByText(ar ? "إضافة/ تعديل:" : "Added/edited:", {
            exact: true,
          }),
        ).toHaveCount(0);
        for (const card of await cards.all()) {
          await expect(card).toContainText(section.expected);
          if (section.kind === "diagnosis") {
            await expect(card).toContainText("Cough");
            await expect(
              card.locator(".clinical-summary-diagnosis-details"),
            ).toHaveCount(1);
          }
          if (section.kind === "longitudinal_history")
            await expect(
              card.locator(".medical-history-summary-field > p").first(),
            ).toHaveCSS("border-radius", "14px");
          if (section.kind === "medical_examination")
            await expect(
              card.locator(".examination-saved-fields > div > p").first(),
            ).toHaveCSS("border-radius", "14px");
          if (section.kind === "treatment_plan")
            await expect(card.locator(".clinical-summary-full-text")).toHaveCSS(
              "border-top-width",
              "0px",
            );
        }
        await expectClinicalDetailTypography(cards.first());
        await expect(page.locator(".clinical-history-strip")).toHaveCount(0);
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(
          cards.locator("form,input,textarea,select,[contenteditable=true]"),
        ).toHaveCount(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      }
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} empty clinical values follow the interface direction at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, { lang });
      const sections = [
        {
          label: ar ? "التاريخ المرضى" : "Medical History",
          kind: "longitudinal_history",
          body: { profile: { familyHistory: "Recorded history" } },
        },
        {
          label: ar ? "الفحص الطبى" : "Medical Examination",
          kind: "medical_examination",
          body: {
            fields: [
              {
                id: "empty",
                type: "textarea",
                nameAr: "بند فارغ",
                nameEn: "Empty finding",
              },
              { id: "zero", type: "number", nameAr: "عدد", nameEn: "Count" },
              { id: "flag", type: "checkbox", nameAr: "علامة", nameEn: "Flag" },
              {
                id: "english",
                type: "text",
                nameAr: "نص إنجليزي",
                nameEn: "English text",
              },
              {
                id: "arabic",
                type: "text",
                nameAr: "نص عربي",
                nameEn: "Arabic text",
              },
            ],
            answers: {
              zero: 0,
              flag: false,
              english: "Recorded text",
              arabic: "نص محفوظ",
            },
          },
        },
        {
          label: ar ? "التشخيص" : "Diagnosis",
          kind: "diagnosis",
          body: { diagnosisType: "provisional" },
        },
        {
          label: ar ? "خطة العلاج" : "Treatment Plan",
          kind: "treatment_plan",
          body: { instructions: null },
        },
        {
          label: ar ? "الروشتة" : "Prescription",
          kind: "prescription",
          body: { medicines: [{ name: "Recorded medicine" }] },
        },
        {
          label: ar ? "متابعة" : "Follow-Up",
          kind: "followup",
          body: { targetDate: null, instructions: null },
        },
      ];
      await select(page, lang);
      for (const section of sections) {
        f.resources["/staff/records"] = [
          {
            ...f.record,
            id: section.kind,
            kind: section.kind,
            body: section.body,
          },
        ];
        await openMedicalTab(page, section.label, lang);
        const card = page.locator(".clinical-history-visit");
        await expect(card).toHaveCount(1);
        const empty = card.locator("p,dd,td").filter({ hasText: /^—$/ });
        await expect(empty.first()).toBeVisible();
        const misplaced = await empty.evaluateAll(
          (elements, rtl) =>
            elements.flatMap((element) => {
              const box = element.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(element);
              const text = range.getBoundingClientRect();
              const style = getComputedStyle(element);
              const gap = rtl
                ? box.right -
                  text.right -
                  parseFloat(style.paddingRight) -
                  parseFloat(style.borderRightWidth)
                : text.left -
                  box.left -
                  parseFloat(style.paddingLeft) -
                  parseFloat(style.borderLeftWidth);
              return Math.abs(gap) > 2 ? [{ tag: element.tagName, gap }] : [];
            }),
          ar,
        );
        expect.soft(misplaced, section.kind).toEqual([]);
        if (section.kind === "medical_examination") {
          await expect(card.locator('[data-field-type="number"] p')).toHaveText(
            "0",
          );
          await expect(
            card.locator('[data-field-type="checkbox"] p'),
          ).toHaveText(ar ? "لا" : "No");
          await expect(
            card.getByText("Recorded text", { exact: true }),
          ).toHaveCSS("direction", "ltr");
          await expect(card.getByText("نص محفوظ", { exact: true })).toHaveCSS(
            "direction",
            "rtl",
          );
          await card.screenshot({
            path: info.outputPath(`empty-fields-${lang}-${width}.png`),
          });
        }
      }
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} patient vaccination section shows the schedule without registration at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, {
        lang,
        permissions: ["patients.read", "clinical.read", "clinical.create"],
      });
      const birthDose = {
        id: "birth",
        nameAr: "تطعيم الولادة",
        nameEn: "Birth vaccine",
        doseAr: "الأولى",
        doseEn: "First",
        age: 0,
        ageUnit: "days",
        enabled: true,
      };
      f.resources["/staff/clinical-master-data"] = {
        today: "2030-01-14",
        version: 1,
        value: {
          vaccinationSchedule: {
            rows: [
              birthDose,
              {
                ...birthDose,
                id: "future",
                nameAr: "تطعيم قادم",
                nameEn: "Future vaccine",
                age: 12,
                ageUnit: "years",
                doseAmount: 0.5,
                doseUnit: "ml",
                site: "Left thigh",
              },
              { ...birthDose, id: "disabled", enabled: false },
            ],
          },
        },
      };
      f.resources["/staff/records"] = [
        {
          ...f.record,
          kind: "vaccination_history",
          body: {
            scheduleDoseId: "birth",
            scheduleDose: birthDose,
            administrationLocation: "outside",
            fields: [
              {
                id: "notes",
                nameAr: "ملاحظات",
                nameEn: "Notes",
                type: "textarea",
              },
            ],
            answers: { notes: "Vaccination documented outside the clinic" },
          },
        },
      ];
      await select(page, lang);
      await openMedicalTab(page, ar ? "التطعيم" : "Vaccination", lang);
      const panel = page.locator(".file-medical-panel");
      const table = panel.getByRole("table", {
        name: ar ? "التطعيمات" : "Vaccinations",
        exact: true,
      });
      await expect(table).toBeVisible();
      await expect(
        panel.locator(".clinical-history-section,.clinical-history-visit"),
      ).toHaveCount(0);
      await expect(panel.locator(".file-clinical-section > *")).toHaveCount(1);
      await expect(table.locator("tbody > tr")).toHaveCount(2);
      await expect(
        table.getByRole("columnheader", {
          name: ar ? "الحالة" : "Status",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(table.locator(".vaccination-dose-status")).toHaveCount(0);
      const recorded = table.locator('[data-dose-id="birth"]');
      await expect(recorded).toContainText(
        ar ? "خارج العيادة" : "Outside Clinic",
      );
      await expect(table.locator('[data-dose-id="future"]')).toContainText(
        ar ? "2032/05/12" : "12/05/2032",
      );
      await expect(
        panel.getByRole("button", {
          name: ar ? "تسجيل" : "Register",
          exact: true,
        }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await panel.screenshot({
        path: info.outputPath(`patient-vaccinations-${lang}-${width}.png`),
      });
      await recorded
        .getByRole("button", {
          name: ar ? "عرض" : "View",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(
        "Vaccination documented outside the clinic",
      );
      await expect(dialog.locator("form,input,textarea,select")).toHaveCount(0);
      await page.keyboard.press("Escape");
      const overviewTab = ar ? "البيانات الطبية" : "Medical Data";
      await page.getByRole("tab", { name: overviewTab, exact: true }).click();
      const overview = page.getByRole("tabpanel", { name: overviewTab });
      const latest = overview.getByRole("region", {
        name: ar ? "آخر تطعيم" : "Latest Vaccination",
      });
      await expect(latest).toContainText(ar ? birthDose.nameAr : birthDose.nameEn);
      const next = overview.getByRole("region", {
        name: ar ? "التطعيم القادم" : "Next Vaccination",
      });
      await overview.locator(".file-medical-data-vaccines").screenshot({
        path: info.outputPath(`medical-data-vaccines-${lang}.png`),
      });
      for (const [card, expectedName] of [
        [latest, ar ? birthDose.nameAr : birthDose.nameEn],
        [next, ar ? "تطعيم قادم" : "Future vaccine"],
      ] as const) {
        const vaccineName = card.locator(".file-medical-data-vaccine-name");
        await expect(vaccineName).toHaveText(expectedName);
        expect(
          await vaccineName.evaluate((node) => {
            const style = getComputedStyle(node);
            return {
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              matchesTextColor:
                style.color === getComputedStyle(document.documentElement).color,
            };
          }),
        ).toEqual({
          fontSize: "16px",
          fontWeight: "700",
          matchesTextColor: true,
        });
      }
      // The next vaccination's line shows every filled field: the name bare,
      // the rest labelled and separated by "·".
      const nextLine = next.locator(".clinical-summary-preview");
      await expect(nextLine).toContainText(
        ar ? "تطعيم قادم" : "Future vaccine",
      );
      await expect(nextLine).toContainText(
        ar ? "التاريخ المستهدف: 2032/05/12" : "Target Date: 12/05/2032",
      );
      await expect(nextLine).toContainText(
        ar ? "مقدار الجرعة: 0.5" : "Dose Amount: 0.5",
      );
      await expect(nextLine).toContainText(
        ar ? "مكان الجرعة: Left thigh" : "Dose Site: Left thigh",
      );
      await expect(nextLine).not.toContainText(ar ? "التطعيم:" : "Vaccine:");
      await expect(
        nextLine.locator(".file-medical-data-vaccine-name"),
      ).toHaveText(ar ? "تطعيم قادم" : "Future vaccine");
      await expect(
        nextLine.locator("strong", {
          hasText: ar ? "مقدار الجرعة:" : "Dose Amount:",
        }),
      ).toHaveCount(1);
      await next
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
        .click();
      const nextDialog = page.getByRole("dialog");
      for (const label of ar
        ? ["مقدار الجرعة", "مكان الجرعة"]
        : ["Dose Amount", "Dose Site"])
        await expect(nextDialog.locator("dt", { hasText: label })).toHaveCount(
          1,
        );
      await expect(nextDialog).toContainText("0.5");
      await expect(nextDialog).toContainText("Left thigh");
      await page.keyboard.press("Escape");
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} patient medical tests retain all visit results in clinical detail groups`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    f.resources["/staff/visits"] = ["open", "closed"].map((id) => ({
      ...f.visit,
      id,
      lifecycle: id,
    }));
    f.resources["/staff/test-orders"] = [
      ...["open", "closed"].map((visitId) => ({
        id: `order-${visitId}`,
        patientId: "child",
        visitId,
        name: `Test ${visitId}`,
        category: "lab",
        status: "resulted",
        instructions: `Sample instructions ${visitId}`,
        result: { text: `Complete result ${visitId}` },
        createdAt: f.visit.createdAt,
      })),
      {
        id: "order-captured",
        patientId: "child",
        visitId: "closed",
        resultVisitId: "open",
        name: "Prior requested test",
        category: "lab",
        status: "resulted",
        instructions: "Prior request instructions",
        result: { text: "Captured in open visit" },
        createdAt: f.visit.createdAt,
        visitDate: "2026-09-02",
      },
    ];
    f.resources["/staff/external-results"] = ["open", "closed", undefined].map(
      (visitId) => ({
        id: `external-${visitId || "unlinked"}`,
        patientId: "child",
        visitId,
        name: `External ${visitId || "unlinked"}`,
        category: "lab",
        status: "captured",
        result: { text: `External findings ${visitId || "unlinked"}` },
        createdAt: f.visit.createdAt,
        attachmentIds: [],
        version: 1,
      }),
    );
    for (const result of f.resources["/staff/external-results"])
      f.resources[`/staff/external-results/${result.id}`] = result;
    f.resources["/staff/visits/open/booking-test-results"] = {
      testResults: [{ name: "Guardian test result" }],
    };
    f.resources["/staff/attachments"] = [
      {
        id: "report",
        patientId: "child",
        testOrderId: "order-captured",
        name: "Complete-report.pdf",
        createdAt: f.visit.createdAt,
      },
    ];
    await select(page, lang);
    await openMedicalTab(page, ar ? "الفحوصات" : "Tests", lang);
    const panel = page.locator(".file-medical-panel");
    await expect(panel.locator(".clinical-history-visit")).toHaveCount(3);
    await expectClinicalDetailTypography(
      panel.locator(".clinical-history-visit").first(),
    );
    for (const visitId of ["open", "closed"]) {
      const card = panel.locator(
        `.clinical-history-visit[data-visit-id="${visitId}"]`,
      );
      const requested = card.getByRole("region", {
        name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
        exact: true,
      });
      await expect(
        requested.getByRole("heading", {
          name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        requested.getByRole("heading", {
          name: `Test ${visitId}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        requested.locator(".clinical-history-test-request").first().locator("dt"),
      ).toHaveText(ar ? ["الفئة:", "ملاحظات:"] : ["Category:", "Notes:"]);
      await expect(requested).not.toContainText(ar ? "الفحص:" : "Test:");
      await expect(
        card.getByRole("heading", {
          name: ar ? "نتائج الفحوصات الخارجية" : "External Test Results",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        card.locator(
          ".team-recorded-results-heading .booking-test-results-count",
        ),
      ).toHaveText("1");
      await expect(card.locator(".team-recorded-results-heading")).toHaveCSS(
        "font-size",
        "14px",
      );
      if (visitId === "open") {
        await expect(card.locator(".booking-test-results > h3")).toHaveCSS(
          "font-size",
          "14px",
        );
      }
      await expect(card).toContainText(`Sample instructions ${visitId}`);
      await card
        .locator(".visit-result-details > summary")
        .filter({ hasText: `External ${visitId}` })
        .click();
      await expect(
        card.getByText(`External findings ${visitId}`, { exact: true }),
      ).toBeVisible();
      await expect(card).not.toContainText(`Complete result ${visitId}`);
    }
    const capturedResults = panel
      .locator('.clinical-history-visit[data-visit-id="open"]')
      .getByRole("region", {
        name: ar ? "نتائج الفحوصات المطلوبة" : "Requested Test Results",
        exact: true,
      });
    await expect(capturedResults).toBeVisible();
    await expect(capturedResults).toContainText("Prior requested test");
    await expect(capturedResults).toContainText(
      ar ? "زيارة 2026/09/02" : "Visit 02/09/2026",
    );
    const capturedDetails = capturedResults.locator(".visit-result-details");
    await expect(capturedDetails).toHaveCount(1);
    await capturedDetails.locator("summary").click();
    await expect(
      capturedDetails.getByText("Complete-report.pdf", { exact: true }),
    ).toBeVisible();
    await expect(
      capturedDetails.getByRole("button", {
        name: ar ? "تنزيل" : "Download",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(
      capturedResults.locator("form, input, textarea, select"),
    ).toHaveCount(0);
    await expect(
      panel
        .locator('.clinical-history-visit[data-visit-id="closed"]')
        .getByRole("region", {
          name: ar ? "نتائج الفحوصات المطلوبة" : "Requested Test Results",
          exact: true,
        }),
    ).toContainText(
      ar
        ? "لا توجد نتائج لفحوصات مطلوبة من زيارات سابقة مسجلة في هذه الزيارة."
        : "No results from tests requested in previous visits were recorded in this visit.",
    );
    await expect(
      panel.locator(".clinical-history-test-saved-result"),
    ).toHaveCount(0);
    await expect(panel).toContainText(
      ar ? "سجل غير مرتبط بزيارة" : "Record Without a Linked Visit",
    );
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await panel.screenshot({
        path: info.outputPath(`medical-tests-${lang}-${width}.png`),
      });
    }
    await expect(
      panel.locator("form,input,textarea,select,[contenteditable=true]"),
    ).toHaveCount(0);
    expect(f.posts).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} medical history automatically shows every page and each visit's complete records`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang, nativeTimers: true });
    const ar = lang === "ar";
    const olderVisit = {
      ...f.visit,
      id: "older-history",
      arrivedAt: "2029-12-01T08:00:00Z",
    };
    f.resources["/staff/visits"] = [f.visit, olderVisit];
    const history = (id: string, text: string, visitId?: string) => ({
      ...f.record,
      id,
      visitId,
      kind: "longitudinal_history",
      body: { profile: { familyHistory: text } },
    });
    const current = history(
      "current-history",
      "First page history",
      f.visit.id,
    );
    const additional = history(
      "additional-history",
      "Additional visit history",
      f.visit.id,
    );
    const older = history(
      "older-history-record",
      "Older visit history",
      olderVisit.id,
    );
    const unlinked = history("unlinked-history", "Unlinked older history");
    await page.route("**/api/v1/staff/records?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("kind") !== "longitudinal_history") return route.fallback();
      const visitId = query.get("visitId");
      const rows =
        visitId === f.visit.id
          ? [current, additional]
          : visitId === olderVisit.id
            ? [older]
            : [current, older, unlinked];
      const offset = Number(query.get("offset") || 0);
      return route.fulfill({
        json: { data: rows.slice(offset, offset + 1) },
        headers: {
          "X-Has-More": String(offset + 1 < rows.length),
          "X-Page-Limit": "1",
        },
      });
    });
    await select(page, lang);
    await openMedicalTab(page, ar ? "التاريخ المرضى" : "Medical History", lang);
    const panel = page.locator("#patient-medical-file-clinicalProfile");
    for (const text of [
      "First page history",
      "Additional visit history",
      "Older visit history",
      "Unlinked older history",
    ])
      await expect(panel.getByText(text, { exact: true })).toBeVisible({
        timeout: 15000,
      });
    await expect(panel.locator(".clinical-history-visit")).toHaveCount(3);
    await expect(
      panel.getByRole("button", {
        name: ar ? "تحميل بيانات أقدم" : "Load Older Data",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("button", {
        name: ar ? "تحميل بقية السجلات" : "Load Remaining Records",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      panel.locator("form,input,textarea,select,[contenteditable=true]"),
    ).toHaveCount(0);
    expect(f.posts).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} medical data keeps its sections readable on narrow screens`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 320, height: 900 });
    const f = await fixture(page, { lang, nativeTimers: true });
    f.resources["/staff/records"] = [
      {
        ...f.record,
        id: "diagnosis",
        visitId: "older-complaint",
        kind: "diagnosis",
        body: { description: "Recorded diagnosis" },
      },
      {
        ...f.record,
        id: "older-prescription",
        kind: "prescription",
        createdAt: "2029-12-01T08:00:00Z",
        body: { medicines: [{ name: "Older syrup" }], instructions: "" },
      },
      {
        ...f.record,
        id: "plan",
        kind: "treatment_plan",
        body: {
          instructions:
            "First plan line\nSecond plan line\n" +
            "Follow up and keep a long written plan. ".repeat(40),
        },
      },
      {
        ...f.record,
        id: "prescription",
        kind: "prescription",
        createdAt: "2030-01-05T08:00:00Z",
        body: {
          medicines: [{ name: "Amoxicillin syrup" }],
          instructions: "After meals",
        },
      },
    ];
    f.resources["/staff/test-orders"] = [
      {
        id: "older-test",
        patientId: "p",
        visitId: "older-complaint",
        visitDate: "2029-12-01T08:00:00Z",
        name: "Older test",
        status: "resulted",
        result: { text: "Older value" },
        createdAt: "2029-12-01T08:00:00Z",
      },
      {
        id: "pending-xray",
        patientId: "p",
        visitId: "older-complaint",
        visitDate: "2029-11-01T08:00:00Z",
        name: "Pending X-ray",
        category: "lab",
        status: "ordered",
        createdAt: "2029-11-01T08:00:00Z",
      },
      {
        id: "cbc",
        patientId: "p",
        visitId: "latest-tests",
        visitDate: "2030-01-05T08:00:00Z",
        name: "CBC",
        category: "lab",
        status: "resulted",
        result: { text: "Hemoglobin 12.1" },
        createdAt: "2030-01-05T08:00:00Z",
      },
      {
        id: "urine",
        patientId: "p",
        visitId: "latest-tests",
        visitDate: "2030-01-05T08:00:00Z",
        name: "Urine test",
        category: "lab",
        status: "ordered",
        guardianReportedResult: "Clear sample reported from home",
        createdAt: "2030-01-05T08:01:00Z",
      },
    ];
    f.resources["/staff/external-results"] = [
      {
        id: "outside",
        patientId: "p",
        visitId: "older-complaint",
        name: "Outside report",
        category: "lab",
        status: "captured",
        testDate: "2029-12-02",
        result: { text: "Outside value" },
        attachmentIds: [],
        createdAt: "2029-12-01T09:00:00Z",
      },
    ];
    f.resources["/staff/visits"] = [
      {
        ...f.visit,
        id: "older-complaint",
        slotAt: "2029-12-01T08:00:00Z",
        arrivedAt: "2029-12-01T08:00:00Z",
        chiefComplaint: "Earlier complaint",
        observations: { weight: { value: 20, unit: "kg" } },
      },
      {
        ...f.visit,
        observations: {
          weight: { value: 21, unit: "kg" },
          height: { value: 119, unit: "cm" },
        },
      },
    ];

    await select(page, lang);
    const tab = ar ? "البيانات الطبية" : "Medical Data";
    await page.getByRole("tab", { name: tab, exact: true }).click();
    const panel = page.getByRole("tabpanel", { name: tab });
    await expect(
      panel.locator(".measurement-comparison-grid table"),
    ).toContainText("119");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const summary = panel.getByRole("heading", {
      name: ar ? "الملخص السريري" : "Clinical Summary",
    });
    const vaccines = panel.getByRole("heading", {
      name: ar ? "التطعيمات" : "Vaccinations",
    });
    await expect(summary).toBeVisible();
    await expect(vaccines).toBeVisible();
    expect((await vaccines.boundingBox())!.y).toBeGreaterThan(
      (await summary.boundingBox())!.y,
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect
      .poll(async () =>
        Math.abs(
          (await vaccines.boundingBox())!.y - (await summary.boundingBox())!.y,
        ),
      )
      .toBeLessThanOrEqual(2);
    // Complaints are part of the diagnosis: no separate card, and the
    // diagnosis dialog shows its visit's chief complaint.
    await expect(
      panel.getByRole("region", {
        name: ar ? "شكاوى المريض" : "Patient Complaints",
      }),
    ).toHaveCount(0);
    await panel
      .getByRole("region", { name: ar ? "التشخيص" : "Diagnosis", exact: true })
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const complaint = dialog
      .locator(".clinical-summary-diagnosis-details > div")
      .first();
    await expect(complaint.locator("dt")).toHaveText(
      ar ? "الشكوى الرئيسية" : "Chief Complaint",
    );
    await expect(complaint.locator("dd")).toHaveText("Earlier complaint");
    await expect(dialog).toContainText("Recorded diagnosis");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Tests come before measurements; growth stays the last section.
    await expect(panel.locator(".file-section > .card-title h2")).toHaveText([
      ar ? "الملخص السريري" : "Clinical Summary",
      ar ? "التطعيمات" : "Vaccinations",
      ar ? "الفحوصات" : "Tests",
      ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs",
      ar ? "النمو" : "Growth",
    ]);
    await expect(
      panel.locator(".file-medical-data-growth .growth-panel"),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", {
        name: ar ? "عرض كل الفحوصات" : "View All Tests",
      }),
    ).toHaveCount(0);
    // The latest prescription and the latest requested tests' results.
    const prescription = panel.getByRole("region", {
      name: ar ? "الروشتة" : "Prescription",
      exact: true,
    });
    await expect(prescription).toContainText("Amoxicillin syrup");
    // The treatment plan beside diagnosis and prescription spans both rows;
    // its text keeps its lines and ends in "…" where the card ends.
    const diagnosisCard = panel.getByRole("region", {
      name: ar ? "التشخيص" : "Diagnosis",
      exact: true,
    });
    const plan = panel.getByRole("region", {
      name: ar ? "خطة العلاج" : "Treatment Plan",
      exact: true,
    });
    await expect(plan).toContainText("Second plan line");
    const [diagnosisBox, planBox, prescriptionBox] = await Promise.all(
      [diagnosisCard, plan, prescription].map(
        async (card) => (await card.boundingBox())!,
      ),
    );
    expect(Math.abs(planBox.y - diagnosisBox.y)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        planBox.y +
          planBox.height -
          (prescriptionBox.y + prescriptionBox.height),
      ),
    ).toBeLessThanOrEqual(1);
    const planText = await plan
      .locator(".clinical-summary-preview")
      .evaluate((node) => ({
        lines: Math.round(
          node.clientHeight / parseFloat(getComputedStyle(node).lineHeight),
        ),
        clamped: node.scrollHeight > node.clientHeight + 1,
        fits:
          node.getBoundingClientRect().bottom <=
          node.closest("section")!.getBoundingClientRect().bottom,
      }));
    expect(planText.lines).toBeGreaterThanOrEqual(2);
    expect(planText).toMatchObject({ clamped: true, fits: true });
    await expect(prescription).not.toContainText("Older syrup");
    await prescription
      .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText("After meals");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      panel.getByRole("region", {
        name: ar ? "نتائج الفحوصات المطلوبة" : "Requested Test Results",
      }),
    ).toHaveCount(0);
    // Every test, requested or external, in one table, newest first.
    const testsSection = panel.locator(".file-medical-data-tests");
    const testRows = testsSection.locator("tbody tr");
    await expect(testRows).toHaveCount(5);
    await expect(testRows.first()).toContainText("Urine test");
    await expect(testRows.nth(1)).toContainText("CBC");
    // A Latin name starts on the table's own side, as an Arabic one would.
    const nameGap = await testRows
      .nth(1)
      .locator("td strong")
      .evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect(),
          box = node.getBoundingClientRect();
        return getComputedStyle(node.closest("table")!).direction === "rtl"
          ? box.right - text.right
          : text.left - box.left;
      });
    expect(nameGap).toBeLessThanOrEqual(1);
    // Results stay in each test's details: the table has no result column.
    await expect(
      testsSection.locator("thead th", { hasText: ar ? "النتيجة" : "Result" }),
    ).toHaveCount(0);
    await expect(testsSection.locator("tbody")).not.toContainText(
      "Hemoglobin 12.1",
    );
    await expect(
      testsSection.locator('tr[data-status="guardian"]'),
    ).not.toContainText("Clear sample reported from home");
    // A test still awaiting its result has nothing to open.
    const pending = testsSection.locator('tr[data-status="awaiting"]');
    await expect(pending).toContainText("Pending X-ray");
    await expect(pending.getByRole("button")).toHaveCount(0);
    await expect(
      testsSection.locator("tbody .patient-tests-action > button"),
    ).toHaveCount(4);
    await testsSection
      .getByRole("button", { name: ar ? "خارجية" : "External" })
      .click();
    await expect(testRows).toHaveCount(1);
    await expect(testRows).toContainText("Outside report");
    await testsSection
      .getByRole("button", { name: ar ? "الكل" : "All" })
      .click();
    await testsSection.getByRole("searchbox").fill("hemoglobin");
    await expect(testRows).toHaveCount(1);
    await testRows
      .getByRole("button", {
        name: ar ? "عرض تفاصيل CBC" : "View details of CBC",
      })
      .click();
    const testDialog = page.getByRole("dialog");
    await expect(testDialog).toContainText("Hemoglobin 12.1");
    await expect(testDialog).toContainText(ar ? "مطلوب" : "Requested");
    await page.keyboard.press("Escape");
    await expect(testDialog).toHaveCount(0);
    await testsSection.getByRole("searchbox").fill("");
    await expect(testRows).toHaveCount(5);
    // A guardian's result reads like the result screen: its label above it
    // and the text in its own box at the dialog's full width.
    await testRows
      .first()
      .getByRole("button", {
        name: ar ? "عرض تفاصيل Urine test" : "View details of Urine test",
      })
      .click();
    const guardianResult = testDialog.locator(".clinical-ordered-test-preview");
    await expect(guardianResult).toContainText(
      "Clear sample reported from home",
    );
    await expect(guardianResult.locator("> strong")).toHaveText(
      ar ? "النتيجة" : "Result",
    );
    await testDialog.screenshot({});
    const [labelBox, textBox] = await Promise.all(
      ["strong", "p"].map(
        async (tag) =>
          (await guardianResult.locator(`> ${tag}`).boundingBox())!,
      ),
    );
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(textBox.y);
    expect(textBox.width).toBeGreaterThan(
      (await guardianResult.boundingBox())!.width - 2,
    );
    await page.keyboard.press("Escape");
    await expect(testDialog).toHaveCount(0);
    // Date, category and status menus sit beside the search box and narrow
    // the table together.
    const menu = (name: string) =>
      testsSection.getByRole("combobox", { name, exact: true });
    const period = menu(ar ? "التاريخ" : "Date");
    const category = menu(ar ? "الفئة" : "Category");
    const status = menu(ar ? "الحالة" : "Status");
    const search = (await testsSection.getByRole("searchbox").boundingBox())!;
    for (const control of [period, category, status])
      expect(
        Math.abs((await control.boundingBox())!.y - search.y),
      ).toBeLessThanOrEqual(4);
    // The search box comes first in reading order, then the menus.
    const periodBox = (await period.boundingBox())!;
    expect(ar ? search.x > periodBox.x : search.x < periodBox.x).toBe(true);
    await testsSection.locator(".patient-tests-toolbar");
    await page.setViewportSize({ width: 380, height: 1000 });
    await testsSection.locator(".patient-tests-toolbar");
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Today is 2030-01-14: the last month starts on 2029-12-14.
    await period.selectOption("1");
    await expect(testRows).toHaveCount(2);
    await expect(testRows.first()).toContainText("Urine test");
    await expect(testRows.nth(1)).toContainText("CBC");
    await status.selectOption("guardian");
    await expect(testRows).toHaveCount(1);
    await expect(testRows).toContainText("Urine test");
    await status.selectOption("all");
    await period.selectOption("all");
    // Only categories this patient's tests use are offered.
    await expect(category.locator("option")).toHaveCount(3);
    await category.selectOption("other");
    await expect(testRows).toHaveCount(1);
    await expect(testRows).toContainText("Older test");
    await status.selectOption("awaiting");
    await expect(
      testsSection.getByText(
        ar ? "لا توجد فحوصات مطابقة." : "No matching tests.",
      ),
    ).toBeVisible();
    await status.selectOption("all");
    await category.selectOption("all");
    await expect(testRows).toHaveCount(5);
  });

test("medical data pages the patient's tests and restarts on a new filter", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/test-orders"] = Array.from(
    { length: 12 },
    (_, index) => ({
      id: `order-${index}`,
      patientId: "p",
      visitId: `visit-${index}`,
      visitDate: `2030-01-${String(index + 1).padStart(2, "0")}T08:00:00Z`,
      name: `Test ${index + 1}`,
      category: "laboratory",
      status: "resulted",
      result: { text: `Value ${index + 1}` },
      createdAt: `2030-01-${String(index + 1).padStart(2, "0")}T08:00:00Z`,
    }),
  );
  f.resources["/staff/external-results"] = [
    {
      id: "outside",
      patientId: "p",
      name: "Outside report",
      category: "laboratory",
      status: "captured",
      testDate: "2029-06-01",
      result: { text: "Outside value" },
      attachmentIds: [],
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Medical Data", exact: true }).click();
  const section = page.locator(".file-medical-data-tests");
  const rows = section.locator("tbody tr");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("Test 12");
  const pagination = section.getByRole("navigation", { name: "Pagination" });
  await pagination.getByRole("button", { name: /next/i }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.last()).toContainText("Outside report");
  await section.getByRole("button", { name: "External" }).click();
  await expect(rows).toHaveCount(1);
  await expect(pagination).toHaveCount(0);
  await section.getByRole("button", { name: "All" }).click();
  await expect(rows.first()).toContainText("Test 12");
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} medical data lists every measurement visit beside the chart at ${width}px`, async ({
      page,
    }, info) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      f.resources["/staff/reception/intake-settings"] = {
        fields: [
          { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
          {
            key: "height",
            nameAr: "الطول / القامة",
            nameEn: "Length / Height",
            unit: "cm",
          },
          {
            key: "headCircumference",
            nameAr: "محيط الرأس",
            nameEn: "Head Circumference",
            unit: "cm",
          },
        ],
      };
      // More visits than the old 20-row page, newest first.
      f.resources["/staff/visits"] = Array.from({ length: 26 }, (_, index) => {
        const day = new Date(Date.UTC(2029, 11, 20) - index * 14 * 86400000)
          .toISOString()
          .slice(0, 10);
        return {
          ...f.visit,
          id: `measured-${index}`,
          slotAt: `${day}T08:00:00Z`,
          arrivedAt: `${day}T08:00:00Z`,
          observations: {
            weight: { value: 22 - index * 0.25, unit: "kg" },
            height: { value: 118 - index * 0.5, unit: "cm" },
            headCircumference: { value: 51 - index * 0.1, unit: "cm" },
          },
        };
      });
      await select(page, lang);
      const tab = ar ? "البيانات الطبية" : "Medical Data";
      await page.getByRole("tab", { name: tab, exact: true }).click();
      const panel = page.getByRole("tabpanel", { name: tab });
      await expect(
        panel.getByRole("heading", {
          name: ar
            ? "القياسات والعلامات الحيوية"
            : "Measurements and Vital Signs",
          exact: true,
        }),
      ).toBeVisible();
      // Every Medical Data section keeps its content close to its heading.
      const headingGaps = await panel.evaluate((root) =>
        Array.from(root.querySelectorAll(".file-section > .card-title")).map(
          (title) =>
            title.nextElementSibling!.getBoundingClientRect().top -
            title.querySelector("h2")!.getBoundingClientRect().bottom,
        ),
      );
      expect(headingGaps).toHaveLength(5);
      for (const gap of headingGaps) expect(gap).toBeLessThanOrEqual(13);
      const section = panel.locator(".file-medical-data-comparison");
      await expect(
        section.locator(".measurement-comparison-content"),
      ).toHaveAttribute("aria-busy", "false");
      const grid = section.locator(".measurement-comparison-grid");
      await expect(grid.locator("tbody tr[data-visit-id]")).toHaveCount(26);
      await expect(
        section.locator(".measurement-comparison-pagination"),
      ).toHaveCount(0);
      const chart = section.locator(".measurement-comparison-chart");
      await expect(chart.locator("circle")).toHaveCount(26);
      const gridBox = (await grid.boundingBox())!,
        chartArea = (await section
          .locator(".measurement-comparison-chart-area")
          .boundingBox())!;
      // The whole table shows at its full height: no scroll box inside it.
      expect(
        await grid.evaluate((node) => node.scrollHeight - node.clientHeight),
      ).toBeLessThanOrEqual(1);
      const lastRow = (await grid
        .locator("tbody tr[data-visit-id]")
        .last()
        .boundingBox())!;
      expect(lastRow.y + lastRow.height).toBeLessThanOrEqual(
        gridBox.y + gridBox.height + 1,
      );
      if (width === 1440) {
        // Side by side: the table on the reading-start side, tops aligned.
        expect(Math.abs(gridBox.y - chartArea.y)).toBeLessThanOrEqual(2);
        if (ar)
          expect(gridBox.x).toBeGreaterThanOrEqual(
            chartArea.x + chartArea.width,
          );
        else
          expect(chartArea.x).toBeGreaterThanOrEqual(gridBox.x + gridBox.width);
        expect(gridBox.height).toBeGreaterThan(chartArea.height);
        expect(
          await grid.evaluate(
            (node) =>
              node.querySelector("table")!.getBoundingClientRect().width -
              node.clientWidth,
          ),
        ).toBeGreaterThanOrEqual(-1);
      } else {
        expect(chartArea.y).toBeGreaterThanOrEqual(gridBox.y + gridBox.height);
      }
      await section.screenshot({
        path: info.outputPath(`medical-data-measurements-${lang}-${width}.png`),
        animations: "disabled",
      });
      if (width === 1440)
        await panel.screenshot({
          path: info.outputPath(`medical-data-tab-${lang}.png`),
          animations: "disabled",
        });
      if (width === 1440) {
        // Reading further down the table keeps the chart in view beside it.
        await grid
          .locator('tr[data-visit-id="measured-12"]')
          .evaluate((row) => row.scrollIntoView({ block: "start" }));
        const viewport = page.viewportSize()!;
        await expect
          .poll(async () => {
            const box = (await section
              .locator(".measurement-comparison-chart-area")
              .boundingBox())!;
            return box.y >= 0 && box.y + box.height <= viewport.height;
          })
          .toBe(true);
        expect((await grid.boundingBox())!.y).toBeLessThan(0);
        await page.screenshot({
          path: info.outputPath(
            `medical-data-measurements-${lang}-scrolled.png`,
          ),
          animations: "disabled",
        });
      }
      // Points crowd together on a phone, so choose by keyboard focus.
      await chart.locator("circle").first().focus();
      await expect(
        grid.locator('tr[data-visit-id="measured-25"]'),
      ).toHaveAttribute("data-highlighted", "true");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      expect(f.posts).toEqual([]);
    });

test("medical data retains older measurement visits and independent test result pages", async ({
  page,
}) => {
  const f = await fixture(page);
  const visits = ["open", "closed"].map((id, index) => ({
    ...f.visit,
    id,
    lifecycle: id,
    observations: { weight: { value: 20 + index, unit: "kg" } },
  }));
  for (const resource of ["visits", "test-orders", "external-results"]) {
    await page.route(`**/api/v1/staff/${resource}?**`, (route) => {
      const query = new URL(route.request().url()).searchParams;
      const index = query.has("offset") ? 1 : 0;
      const visit = visits[index];
      const data =
        resource === "visits"
          ? query.has("id")
            ? visits.filter((item) => item.id === query.get("id"))
            : [visit]
          : resource === "test-orders"
            ? [
                {
                  id: `order-${visit.id}`,
                  patientId: "child",
                  visitId: visit.id,
                  name: `Requested ${visit.id}`,
                  status: "resulted",
                  result: { text: `Saved ${visit.id}` },
                },
              ]
            : [
                {
                  id: `external-${visit.id}`,
                  patientId: "child",
                  visitId: visit.id,
                  name: `External ${visit.id}`,
                },
              ];
      return route.fulfill({
        json: { data },
        headers: {
          "X-Has-More": String(index === 0 && !query.has("id")),
          "X-Page-Limit": "1",
        },
      });
    });
  }
  for (const visit of visits)
    f.resources[`/staff/external-results/external-${visit.id}`] = {
      id: `external-${visit.id}`,
      patientId: "child",
      visitId: visit.id,
      name: `External ${visit.id}`,
      category: "lab",
      status: "captured",
      result: { text: `Outside ${visit.id}` },
      attachmentIds: [],
      version: 1,
    };
  await select(page);
  await openMedicalTab(page, "Measurements and Vital Signs");
  const cards = page.locator(".clinical-history-visit");
  await expect(cards).toHaveCount(1);
  await page
    .getByRole("button", { name: "Load Older Data", exact: true })
    .click();
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "21 kg" })).toHaveCount(1);
  await openMedicalTab(page, "Tests");
  await expect(cards).toHaveCount(1);
  await page
    .getByRole("button", { name: "Load Older Tests", exact: true })
    .click();
  await expect(cards).toHaveCount(2);
  const closed = page.locator(
    '.clinical-history-visit[data-visit-id="closed"]',
  );
  await expect(closed).toContainText("Requested closed");
  await expect(closed).not.toContainText("Saved closed");
  await page
    .getByRole("button", { name: "Load Older External Results", exact: true })
    .click();
  await closed.locator(".visit-result-details > summary").click();
  await expect(
    closed.getByText("Outside closed", { exact: true }),
  ).toBeVisible();
  expect(f.posts).toEqual([]);
});

test("inline visit details retain independent retries pagination and unlinked records", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits"] = ["open", "closed"].map((id) => ({
    ...f.visit,
    id,
    lifecycle: id,
  }));
  const record = (
    id: string,
    visitId: string | undefined,
    description: string,
  ) => ({ ...f.record, id, visitId, kind: "diagnosis", body: { description } });
  let failures = 1;
  const exactReads: string[] = [];
  await page.route("**/api/v1/staff/records?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const visitId = query.get("visitId");
    if (!visitId)
      return route.fulfill({
        json: {
          data: [
            record("open-summary", "open", "Summary only"),
            record("closed-summary", "closed", "Summary only"),
            record("unlinked", undefined, "Preserved unlinked diagnosis"),
          ],
        },
      });
    exactReads.push(visitId);
    if (visitId === "closed" && failures-- > 0)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Saved visit temporarily unavailable",
          },
        },
      });
    const more = visitId === "open" && !query.has("offset");
    return route.fulfill({
      headers: { "X-Has-More": String(more), "X-Page-Limit": "25" },
      json: {
        data: [
          record(
            query.has("offset") ? "remaining" : `${visitId}-detail`,
            visitId,
            query.has("offset")
              ? "Remaining visit diagnosis"
              : `Complete ${visitId} diagnosis`,
          ),
        ],
      },
    });
  });
  await select(page);
  await openMedicalTab(page, "Diagnosis");
  const cards = page.locator(".clinical-history-visit");
  await expect(cards).toHaveCount(3);
  const open = page.locator('.clinical-history-visit[data-visit-id="open"]');
  const closed = page.locator(
    '.clinical-history-visit[data-visit-id="closed"]',
  );
  await expect(open).toContainText("Complete open diagnosis");
  await expect(closed.getByRole("alert")).toContainText(
    "Saved visit temporarily unavailable",
  );
  await expect(
    page
      .locator(".clinical-history-timeline-entry")
      .filter({ hasText: "Preserved unlinked diagnosis" }),
  ).toContainText("Record Without a Linked Visit");
  await closed.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(closed).toContainText("Complete closed diagnosis");
  await expect(closed).not.toContainText("Complete open diagnosis");
  await open
    .getByRole("button", { name: "Load Remaining Records", exact: true })
    .click();
  await expect(open).toContainText("Remaining visit diagnosis");
  await expect(open).toContainText("Complete open diagnosis");
  await expect(closed).not.toContainText("Remaining visit diagnosis");
  expect(exactReads).toEqual(expect.arrayContaining(["open", "closed"]));
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} main file tabs use horizontal keyboard navigation and retain the medical selection`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await fixture(page, { lang });
    await page.getByRole("combobox").fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    const main = page.locator(".patient-file-tabs");
    await expect(
      main.getByRole("tab", {
        name: lang === "ar" ? "الرسوم" : "Fees",
        exact: true,
      }),
    ).toHaveCount(0);
    await main.getByRole("tab").first().focus();
    await main
      .getByRole("tab")
      .first()
      .press(lang === "ar" ? "ArrowLeft" : "ArrowRight");
    await expect(main.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "البيانات الطبية" : "Medical Data",
    );
    await expect(main.getByRole("tab", { selected: true })).toBeFocused();
    await main.getByRole("tab", { selected: true }).press("End");
    await expect(main.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "السجلات الطبية" : "Medical Records",
    );
    await page.setViewportSize({ width: 320, height: 1000 });
    for (const tab of await main.getByRole("tab").all())
      await expect(tab).toBeInViewport({ ratio: 1 });
    await main
      .getByRole("tab", { selected: true })
      .press(lang === "ar" ? "ArrowRight" : "ArrowLeft");
    await expect(main.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
    );
    await main
      .getByRole("tab", { selected: true })
      .press(lang === "ar" ? "ArrowLeft" : "ArrowRight");
    await expect(main.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "السجلات الطبية" : "Medical Records",
    );
    const medical = page.locator(".patient-file-medical-tabs");
    await medical.getByRole("tab").first().focus();
    await medical.getByRole("tab").first().press("ArrowDown");
    await expect(medical.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "التاريخ المرضى" : "Medical History",
    );
    await expect(medical.getByRole("tab", { selected: true })).toBeFocused();
    await main
      .getByRole("tab", {
        name: lang === "ar" ? "البيانات الأساسية" : "Basic Information",
        exact: true,
      })
      .click();
    await main
      .getByRole("tab", {
        name: lang === "ar" ? "السجلات الطبية" : "Medical Records",
        exact: true,
      })
      .click();
    await expect(medical.getByRole("tab", { selected: true })).toHaveText(
      lang === "ar" ? "التاريخ المرضى" : "Medical History",
    );
    expect(f.posts).toEqual([]);
  });

test("results-only file readers see only the authorized medical subsection", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "results.read"],
    tabDesign: true,
  });
  const result = {
    id: "standalone-lab",
    patientId: f.patient.id,
    name: "Complete blood count",
    category: "lab",
    status: "captured",
    result: { text: "Recorded laboratory result" },
    attachmentIds: [],
    createdAt: f.visit.createdAt,
    version: 1,
  };
  f.resources["/staff/test-orders"] = [];
  f.resources["/staff/external-results"] = [result];
  f.resources["/staff/external-results/standalone-lab"] = result;
  await select(page);
  await expect(page.locator(".patient-file-tabs").getByRole("tab")).toHaveText([
    "Basic Information",
    "Medical Records",
  ]);
  await page.getByRole("tab", { name: "Medical Records", exact: true }).click();
  await expect(
    page.locator(".patient-file-medical-tabs").getByRole("tab"),
  ).toHaveText(["Tests"]);
  await expect(
    page
      .locator(".patient-file-medical-tabs")
      .getByRole("tab", { name: "Tests", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page
    .locator(".file-medical-panel .visit-result-details > summary")
    .filter({ hasText: "Complete blood count" })
    .click();
  await expect(
    page
      .locator(".file-medical-panel")
      .getByText("Recorded laboratory result", { exact: true }),
  ).toBeVisible();
  expect(
    f.reads.some((path) =>
      /^\/staff\/(visits|records|clinical-profiles|charges|payments|financial-summary)\?/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} visit cards show full previous-visit data at ${width}px`, async ({
      page,
    }, info) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      const booked = {
        ...f.visit,
        registrationOrigin: "booking",
        appointmentId: "linked",
        bookingCreatedAt: "2030-01-10T06:00:00Z",
        arrivedAt: "2030-01-14T05:00:00Z",
        source: "staff",
        paymentMode: "cash",
        queueOrder: 2,
        status: "in_room",
        lifecycle: "closed",
        closedAt: "2030-01-14T06:00:00Z",
        roomSessions: [{ enteredAt: "2030-01-14T05:10:00Z", exitedAt: null }],
        chiefComplaint: "A",
        notes: "B",
        doctorNote: "C",
        observations: { weight: { value: 0, unit: "kg" } },
      };
      f.resources["/staff/visits"] = [
        booked,
        {
          ...booked,
          id: "direct-full",
          registrationOrigin: "direct",
          appointmentId: null,
          queueOrder: 3,
          slotAt: "2030-01-14T04:45:00Z",
          roomSessions: [
            {
              enteredAt: "2030-01-14T05:10:00Z",
              exitedAt: "2030-01-14T05:30:00Z",
            },
            {
              enteredAt: "2030-01-14T05:40:00Z",
              exitedAt: "2030-01-14T06:00:00Z",
            },
          ],
          chiefComplaint: "Long complaint ".repeat(16),
          notes: "First line\nSecond line",
          doctorNote: "Review follow-up instructions",
          observations: {},
        },
      ];
      f.resources["/staff/appointments"] = [
        {
          id: "linked",
          visitType: "consult",
          status: "arrived",
          bookingDay: "2030-01-14",
          bookingOrder: 1,
        },
        {
          id: "future",
          visitType: "consult",
          status: "scheduled",
          bookingDay: "2030-01-20",
          bookingOrder: 4,
          priority: "urgent",
          source: "staff",
          paymentMode: "transfer",
          transferType: "wallet",
          priceMinor: 0,
          createdAt: "2030-01-10T06:00:00Z",
          startAt: "2030-01-20T07:00:00Z",
          endAt: "2030-01-20T07:20:00Z",
          chiefComplaint: "Saved booking complaint",
          notes: "Booking note first line\nBooking note second line",
          doctorNote: "Saved booking doctor note",
        },
      ];
      f.resources["/staff/reception/intake-settings"] = {
        fields: [
          { key: "weight", nameAr: "الوزن", nameEn: "Weight", enabled: true },
        ],
      };
      await select(page, lang);
      await page
        .getByRole("tab", { name: ar ? "الزيارات" : "Visits", exact: true })
        .click();
      const card = page.locator('[data-visit-id="visit"]');
      const table = card.locator("table.patient-visit-details");
      const value = (label: string, target = table) =>
        target
          .getByRole("rowheader", { name: label, exact: true })
          .locator("xpath=following-sibling::td[1]");
      await expect(table).toBeVisible();
      await expect(
        page.locator(".file-timeline-main,.file-timeline-icon"),
      ).toHaveCount(0);
      await expect(
        table.locator("tbody").first().getByRole("rowheader"),
      ).toHaveText(
        ar
          ? [
              "نوع الزيارة",
              "أولوية الزيارة",
              "حالة الزيارة",
              "الدور",
              "المصدر",
              "طريقة الدفع",
              "وقت الحجز",
              "وقت الحضور",
              "وقت الانتظار",
              "دخول الغرفة",
              "الخروج من الغرفة",
              "وقت الكشف",
              "ملاحظات الزيارة",
              "ملاحظة للطبيب",
              "الشكوى",
            ]
          : [
              "Visit Type",
              "Visit Priority",
              "Visit Status",
              "Position",
              "Source",
              "Payment Method",
              "Booking Time",
              "Arrival Time",
              "Waiting Time",
              "Room Entry",
              "Room Exit",
              "Examination Time",
              "Visit Notes",
              "Note to Doctor",
              "Complaint",
            ],
      );
      if (width > 600)
        // Related details share a row; each room entry sits beside its exit.
        expect(
          await table
            .locator("tbody")
            .first()
            .locator("tr")
            .evaluateAll((rows) =>
              rows.map((row) =>
                Array.from(row.querySelectorAll("th")).map(
                  (header) => header.textContent,
                ),
              ),
            ),
        ).toEqual(
          ar
            ? [
                ["نوع الزيارة", "أولوية الزيارة"],
                ["حالة الزيارة", "الدور"],
                ["المصدر", "طريقة الدفع"],
                ["وقت الحجز", "وقت الحضور"],
                ["وقت الانتظار"],
                ["دخول الغرفة", "الخروج من الغرفة"],
                ["وقت الكشف"],
                ["ملاحظات الزيارة", "ملاحظة للطبيب"],
                ["الشكوى"],
              ]
            : [
                ["Visit Type", "Visit Priority"],
                ["Visit Status", "Position"],
                ["Source", "Payment Method"],
                ["Booking Time", "Arrival Time"],
                ["Waiting Time"],
                ["Room Entry", "Room Exit"],
                ["Examination Time"],
                ["Visit Notes", "Note to Doctor"],
                ["Complaint"],
              ],
        );
      await expect(value(ar ? "حالة الزيارة" : "Visit Status")).toHaveText(
        ar ? "مغلقة" : "Closed",
      );
      // The queue position wins over the booking position once arrived.
      await expect(value(ar ? "الدور" : "Position")).toHaveText("2");
      await expect(
        value(ar ? "وقت الحجز" : "Booking Time").locator("time"),
      ).toHaveAttribute("datetime", booked.bookingCreatedAt);
      await expect(
        value(ar ? "وقت الحضور" : "Arrival Time").locator("time"),
      ).toHaveAttribute("datetime", booked.arrivedAt);
      await expect(
        value(ar ? "الخروج من الغرفة" : "Room Exit").locator("time"),
      ).toHaveAttribute("datetime", booked.closedAt);
      await expect(value(ar ? "وقت الانتظار" : "Waiting Time")).toHaveText(
        "00:10:00",
      );
      await expect(value(ar ? "وقت الكشف" : "Examination Time")).toHaveText(
        "00:50:00",
      );
      await expect(value(ar ? "الوزن" : "Weight")).toHaveText(
        ar ? "0 كيلوجرام" : "0 kg",
      );
      await expect(value(ar ? "الشكوى" : "Complaint")).toHaveText("A");
      await expect(value(ar ? "ملاحظات الزيارة" : "Visit Notes")).toHaveText(
        "B",
      );
      await expect(value(ar ? "ملاحظة للطبيب" : "Note to Doctor")).toHaveText(
        "C",
      );
      const direct = page.locator(
        '[data-visit-id="direct-full"] table.patient-visit-details',
      );
      await expect(
        direct.getByRole("rowheader", {
          name: ar ? "وقت الحجز" : "Booking Time",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        value(ar ? "وقت التسجيل" : "Registration Time", direct).locator("time"),
      ).toHaveAttribute("datetime", "2030-01-14T04:45:00Z");
      await expect(value(ar ? "الدور" : "Position", direct)).toHaveText("3");
      await expect(
        value(ar ? "وقت الكشف" : "Examination Time", direct),
      ).toHaveText("00:40:00");
      await expect(
        value(ar ? "ملاحظات الزيارة" : "Visit Notes", direct),
      ).toHaveAttribute("colspan", "3");
      await expect(value(ar ? "الشكوى" : "Complaint", direct)).toHaveAttribute(
        "colspan",
        "3",
      );
      await expect(
        direct.getByText(
          ar ? "القياسات والعلامات الحيوية" : "Measurements and Vital Signs",
          { exact: true },
        ),
      ).toHaveCount(0);
      await expect(
        page.locator('.file-timeline-entry[data-kind="appointment"]'),
      ).toHaveCount(1);
      await expect(
        page.locator('.file-timeline-entry[data-kind="appointment"] table'),
      ).toHaveCount(1);
      const appointment = page.locator(
        '.file-timeline-entry[data-kind="appointment"]',
      );
      const appointmentTable = appointment.locator(
        "table.patient-visit-details",
      );
      const bookingValue = (label: string) => value(label, appointmentTable);
      await expect(appointmentTable.getByRole("rowheader")).toHaveText(
        ar
          ? [
              "نوع الزيارة",
              "أولوية الزيارة",
              "حالة الزيارة",
              "الدور",
              "المصدر",
              "طريقة الدفع",
              "تاريخ الزيارة",
              "وقت الحجز",
              "ملاحظات الزيارة",
              "ملاحظة للطبيب",
              "الشكوى",
            ]
          : [
              "Visit Type",
              "Visit Priority",
              "Visit Status",
              "Position",
              "Source",
              "Payment Method",
              "Visit Date",
              "Booking Time",
              "Visit Notes",
              "Note to Doctor",
              "Complaint",
            ],
      );
      if (width > 600)
        // Bookings share the visit card's rows.
        expect(
          await appointmentTable
            .locator("tr")
            .evaluateAll((rows) =>
              rows.map((row) =>
                Array.from(row.querySelectorAll("th")).map(
                  (header) => header.textContent,
                ),
              ),
            ),
        ).toEqual(
          ar
            ? [
                ["نوع الزيارة", "أولوية الزيارة"],
                ["حالة الزيارة", "الدور"],
                ["المصدر", "طريقة الدفع"],
                ["تاريخ الزيارة", "وقت الحجز"],
                ["ملاحظات الزيارة"],
                ["ملاحظة للطبيب", "الشكوى"],
              ]
            : [
                ["Visit Type", "Visit Priority"],
                ["Visit Status", "Position"],
                ["Source", "Payment Method"],
                ["Visit Date", "Booking Time"],
                ["Visit Notes"],
                ["Note to Doctor", "Complaint"],
              ],
        );
      await expect(
        bookingValue(ar ? "حالة الزيارة" : "Visit Status"),
      ).toHaveText(ar ? "حجز" : "Scheduled");
      await expect(
        bookingValue(ar ? "أولوية الزيارة" : "Visit Priority"),
      ).toHaveText(ar ? "عاجلة" : "Urgent");
      await expect(bookingValue(ar ? "المصدر" : "Source")).toHaveText(
        ar ? "الاستقبال" : "Reception",
      );
      await expect(
        bookingValue(ar ? "طريقة الدفع" : "Payment Method"),
      ).toHaveText(ar ? "محفظة الكترونية" : "Electronic Wallet");
      await expect(
        appointmentTable.getByRole("rowheader", {
          name: ar ? "رسوم الزيارة" : "Visit Fee",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        bookingValue(ar ? "وقت الحجز" : "Booking Time").locator("time"),
      ).toHaveAttribute("datetime", "2030-01-10T06:00:00Z");
      await expect(
        bookingValue(ar ? "تاريخ الزيارة" : "Visit Date").locator("time"),
      ).toHaveAttribute("datetime", "2030-01-20");
      await expect(bookingValue(ar ? "الدور" : "Position")).toHaveText("4");
      await expect(bookingValue(ar ? "الشكوى" : "Complaint")).toHaveText(
        "Saved booking complaint",
      );
      await expect(
        bookingValue(ar ? "ملاحظات الزيارة" : "Visit Notes"),
      ).toHaveText("Booking note first line\nBooking note second line");
      await expect(
        bookingValue(ar ? "ملاحظات الزيارة" : "Visit Notes"),
      ).toHaveAttribute("colspan", "3");
      await expect(
        bookingValue(ar ? "ملاحظة للطبيب" : "Note to Doctor"),
      ).toHaveText("Saved booking doctor note");
      await expect(
        appointmentTable.getByRole("rowheader", {
          name: ar ? "نهاية الموعد" : "Scheduled End",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        appointmentTable.getByRole("rowheader", {
          name: ar ? "وقت الحضور" : "Arrival Time",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        appointmentTable.getByRole("rowheader", {
          name: ar ? "وقت الكشف" : "Examination Time",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        appointment.locator("input,textarea,select,form"),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await card.screenshot({
        path: info.outputPath(`visit-card-${lang}-${width}.png`),
      });
      await appointment.screenshot({
        path: info.outputPath(`booked-visit-card-${lang}-${width}.png`),
      });
      await page
        .getByRole("group", {
          name: ar ? "تصفية السجلات المعروضة" : "Filter Displayed Records",
        })
        .getByRole("button", {
          name: ar ? "الزيارات المحجوزة" : "Booked Visits",
          exact: true,
        })
        .click();
      await expect(page.locator(".file-timeline-entry")).toHaveCount(1);
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit cards pair short fields within groups and expand updated notes`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang, nativeTimers: true });
    const visit = {
      ...f.visit,
      registrationOrigin: "direct",
      slotAt: null,
      lifecycle: "closed",
      status: "completed",
      source: "staff",
      paymentMode: "cash",
      roomSessions: [],
      chiefComplaint: "A",
      notes: "B",
      doctorNote: "C",
      observations: { weight: { value: 20, unit: "kg" } },
    };
    const booking = {
      id: "paired-booking",
      visitType: "consult",
      status: "scheduled",
      priority: "normal",
      source: "staff",
      paymentMode: "cash",
      bookingDay: "2030-01-20",
      bookingOrder: 4,
      createdAt: "2030-01-10T06:00:00Z",
      notes: "D",
      doctorNote: "E",
    };
    f.resources["/staff/visits"] = [visit];
    f.resources["/staff/appointments"] = [booking];
    await select(page, lang);
    await page
      .getByRole("tab", { name: ar ? "الزيارات" : "Visits", exact: true })
      .click();
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    const registered = page.locator('[data-visit-id="visit"] table');
    const booked = page.locator('[data-kind="appointment"] table');
    // Each field group starts its own row; short fields pair inside a group
    // and a lone short field keeps an empty filler cell instead of a wide one.
    for (const [table, layout] of [
      [registered, [2, 1, 2, 2, 1]],
      [booked, [2, 2, 2, 2, 2]],
    ] as const) {
      const body = table.locator("tbody").first();
      await expect(body.getByRole("row")).toHaveCount(layout.length);
      const rows = await body.getByRole("row").all();
      for (const [index, row] of rows.entries()) {
        await expect(row.getByRole("rowheader")).toHaveCount(layout[index]);
        await expect(row.locator("td[colspan='3']")).toHaveCount(0);
        await expect(row.locator("td[aria-hidden]")).toHaveCount(
          layout[index] === 1 ? 1 : 0,
        );
      }
    }
    await expect(
      registered.locator("tbody").last().getByRole("rowheader"),
    ).toHaveText(ar ? ["الوزن"] : ["Weight"]);
    await page.screenshot({
      path: info.outputPath(`paired-fields-${lang}.png`),
      fullPage: true,
    });
    visit.notes = "First line\nSecond line";
    booking.doctorNote = "Long follow-up instructions ".repeat(25);
    await f.emit("visit.update");
    await f.emit("appointment.update");
    for (const [table, label, text] of [
      [registered, ar ? "ملاحظات الزيارة" : "Visit Notes", visit.notes],
      [booked, ar ? "ملاحظة للطبيب" : "Note to Doctor", booking.doctorNote],
    ] as const) {
      const value = table
        .getByRole("rowheader", { name: label, exact: true })
        .locator("xpath=following-sibling::td[1]");
      await expect(value).toHaveText(text);
      await expect(value).toHaveAttribute("colspan", "3");
      await expect(value.locator("..").getByRole("rowheader")).toHaveCount(1);
    }
    expect(f.posts).toEqual([]);
  });

test("visit cards hide unauthorized measurements and omit missing details", async ({
  page,
}) => {
  const f = await fixture(page, {
    nativeTimers: true,
    permissions: ["patients.read", "visits.read"],
  });
  f.resources["/staff/visits"] = [
    {
      ...f.visit,
      registrationOrigin: "direct",
      source: "",
      notes: "",
      doctorNote: null,
      roomSessions: [],
      observations: { weight: { value: 20, unit: "kg" } },
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  const card = page.locator('[data-visit-id="visit"]');
  await expect(card.getByRole("table")).toBeVisible();
  await expect(
    card.getByRole("rowheader", { name: "Registration Time", exact: true }),
  ).toBeVisible();
  for (const name of [
    "Source",
    "Visit Notes",
    "Note to Doctor",
    "Room Entry",
    "Room Exit",
    "Waiting Time",
    "Examination Time",
  ])
    await expect(
      card.getByRole("rowheader", { name, exact: true }),
    ).toHaveCount(0);
  await expect(card).not.toContainText("Measurements and Vital Signs");
  await expect(card).not.toContainText("20 kg");
  await expect(
    card.getByRole("button", { name: "Visit Details", exact: true }),
  ).toHaveCount(0);
  expect(f.reads.some((path) => path.includes("/intake-settings"))).toBe(false);
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} visit navigation stays within the browser layout budget at ${width}px`, async ({
      page,
      browserName,
    }, info) => {
      test.skip(
        browserName !== "chromium",
        "Browser performance metrics use Chromium's CDP interface.",
      );
      test.setTimeout(90_000);
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 900 });
      const f = await fixture(page, { lang, nativeTimers: true });
      f.resources["/staff/visits"] = Array.from({ length: 8 }, (_, index) => ({
        ...f.visit,
        id: `performance-visit-${index}`,
        registrationOrigin: "direct",
        arrivedAt: `2030-01-${String(14 - index).padStart(2, "0")}T05:00:00Z`,
        slotAt: "2030-01-14T05:00:00Z",
        status: index === 0 ? "in_room" : "completed",
        lifecycle: index === 0 ? "open" : "closed",
        closedAt: index === 0 ? null : "2030-01-14T05:50:00Z",
        roomSessions: [
          {
            enteredAt: "2030-01-14T05:10:00Z",
            exitedAt: index === 0 ? null : "2030-01-14T05:50:00Z",
          },
        ],
        priority: "normal",
        source: "staff",
        paymentMode: "cash",
        chiefComplaint: "Follow-up symptoms",
        notes: "Saved visit notes",
        doctorNote: "Review prior results",
        observations: {
          weight: { value: 12.5, unit: "kg" },
          height: { value: 80, unit: "cm" },
          pulse: { value: 100, unit: "bpm" },
          temperature: { value: 37, unit: "°C" },
        },
      }));
      f.resources["/staff/appointments"] = Array.from(
        { length: 3 },
        (_, index) => ({
          id: `performance-booking-${index}`,
          patientId: f.patient.id,
          visitType: "consult",
          status: "scheduled",
          bookingDay: `2030-01-${17 - index}`,
          bookingOrder: 1,
          priority: "normal",
          source: "staff",
          paymentMode: "cash",
          createdAt: "2030-01-10T06:00:00Z",
          notes: "Saved booking notes",
          doctorNote: "Review booking details",
        }),
      );
      await select(page, lang);
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const session = await page.context().newCDPSession(page);
      await session.send("Performance.enable");
      const metrics = async () =>
        Object.fromEntries(
          (await session.send("Performance.getMetrics")).metrics.map(
            (item: { name: string; value: number }) => [item.name, item.value],
          ),
        ) as Record<string, number>;
      const stages: {
        name: string;
        elapsedMs: number;
        layouts: number;
        layoutMs: number;
        scriptMs: number;
      }[] = [];
      const run = async (
        name: string,
        action: () => Promise<unknown>,
        ready: () => Promise<unknown>,
      ) => {
        const before = await metrics();
        const start = await page.evaluate(() => performance.now());
        await action();
        await ready();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const elapsedMs = await page.evaluate(
          (start) => performance.now() - start,
          start,
        );
        const after = await metrics();
        stages.push({
          name,
          elapsedMs,
          layouts: after.LayoutCount - before.LayoutCount,
          layoutMs: (after.LayoutDuration - before.LayoutDuration) * 1000,
          scriptMs: (after.ScriptDuration - before.ScriptDuration) * 1000,
        });
      };
      const visits = page.getByRole("tab", {
        name: ar ? "الزيارات" : "Visits",
        exact: true,
      });
      const details = page.getByRole("tab", {
        name: ar ? "البيانات الأساسية" : "Basic Information",
        exact: true,
      });
      const cards = page.locator(".file-timeline-entry");
      const ready = async (count: number) => {
        await expect(cards).toHaveCount(count);
        await expect(page.locator(".file-timeline-content")).toHaveAttribute(
          "aria-busy",
          "false",
        );
      };
      await run(
        "open-visits",
        () => visits.click(),
        () => ready(10),
      );
      await run(
        "room-clock-tick",
        () => page.clock.setFixedTime(new Date("2030-01-14T06:00:01Z")),
        async () => {
          await expect(
            page
              .locator('[data-visit-id="performance-visit-0"]')
              .getByRole("rowheader", {
                name: ar ? "وقت الكشف" : "Examination Time",
                exact: true,
              })
              .locator("xpath=following-sibling::td[1]"),
          ).toHaveText("00:50:01");
        },
      );
      await run(
        "open-details",
        () => details.click(),
        () => expect(page.locator(".file-details-layout")).toBeVisible(),
      );
      await run(
        "return-visits",
        () => visits.click(),
        () => ready(10),
      );
      for (const [id, label, count] of [
        ["registered", ar ? "الزيارات المسجلة" : "Registered Visits", 8],
        ["booked", ar ? "الزيارات المحجوزة" : "Booked Visits", 3],
        ["all", ar ? "الكل" : "All", 10],
      ] as const)
        await run(
          id,
          () => page.getByRole("button", { name: label, exact: true }).click(),
          () => ready(count),
        );
      await info.attach("navigation-performance", {
        body: JSON.stringify(stages, null, 2),
        contentType: "application/json",
      });
      for (const stage of stages) {
        const budget = ["room-clock-tick", "return-visits"].includes(stage.name)
          ? 20
          : 90;
        expect
          .soft(
            stage.layouts,
            `${stage.name}: ${stage.elapsedMs.toFixed(0)}ms, ${stage.layouts} layout passes`,
          )
          .toBeLessThanOrEqual(budget);
      }
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} patient file filters and tabs stay still during delayed visits at ${width}px`, async ({
      page,
    }, info) => {
      test.setTimeout(90_000);
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 720 });
      const f = await fixture(page, {
        lang,
        tabDesign: true,
        nativeTimers: true,
      });
      f.resources["/staff/visits"] = Array.from({ length: 12 }, (_, index) => ({
        ...f.visit,
        id: `stable-visit-${index}`,
        arrivedAt: `2030-01-${String(30 - index).padStart(2, "0")}T10:00:00Z`,
        notes: "Saved visit notes\nSecond line\nThird line",
      }));
      const bookings = Array.from({ length: 3 }, (_, index) => ({
        id: `stable-booking-${index}`,
        patientId: f.patient.id,
        visitType: "consult",
        status: "scheduled",
        bookingDay: `2030-02-${String(3 - index).padStart(2, "0")}`,
        bookingOrder: 1,
      }));
      f.resources["/staff/appointments"] = bookings;
      let held = true,
        requests = 0;
      let release = () => {};
      let releaseDefinitions = () => {};
      let definitionsPending = false;
      await page.route(
        "**/api/v1/staff/reception/intake-settings",
        async (route) => {
          definitionsPending = true;
          await new Promise<void>((resolve) => {
            releaseDefinitions = resolve;
          });
          await route.fallback();
        },
      );
      await page.route(
        "**/api/v1/staff/patient-visit-history?**",
        async (route) => {
          requests++;
          if (held)
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          await route.fallback();
        },
      );
      await select(page, lang);
      await expect(page.locator(".file-details-layout")).toBeVisible();
      await page.evaluate(() => {
        const tabs = document.querySelector(".patient-file-tabs")!;
        scrollTo(0, scrollY + tabs.getBoundingClientRect().top - 100);
      });
      const visitsTab = page.getByRole("tab", {
        name: ar ? "الزيارات" : "Visits",
        exact: true,
      });
      const detailsTab = page.getByRole("tab", {
        name: ar ? "البيانات الأساسية" : "Basic Information",
        exact: true,
      });
      const pager = page.locator(".file-timeline-panel .reception-pagination");
      const cards = page.locator(".file-timeline-entry");
      const samples = {
        tabs: ".patient-file-tabs",
        filters: ".file-timeline-filters",
        pager: ".file-timeline-panel .reception-pagination",
      };
      await startLayoutSampling(page, samples);
      await visitsTab.click();
      await expect.poll(() => requests).toBe(1);
      await page.waitForTimeout(350);
      await expect.soft(pager).toHaveCount(0);
      held = false;
      release();
      await expect.poll(() => definitionsPending).toBe(true);
      await page.waitForTimeout(350);
      await expect(cards).toHaveCount(0);
      await expect(pager).toHaveCount(0);
      releaseDefinitions();
      await expect(cards).toHaveCount(10);
      const initial = await finishLayoutSampling(page);
      await attachLayoutFrames(info, "initial-visits", initial);
      expect
        .soft(
          Math.max(...initial.map((frame) => Math.abs(frame.y - initial[0].y))),
        )
        .toBeLessThanOrEqual(1);
      await page.evaluate(() => {
        const filters = document.querySelector(".file-timeline-filters")!;
        scrollTo(0, scrollY + filters.getBoundingClientRect().top - 140);
      });
      held = true;
      await startLayoutSampling(page, samples);
      const footerBefore = (await pager.boundingBox())!;
      await page
        .getByRole("button", {
          name: ar ? "الزيارات المحجوزة" : "Booked Visits",
          exact: true,
        })
        .click();
      await expect.poll(() => requests).toBe(2);
      await page.waitForTimeout(350);
      await expect.soft(cards).toHaveCount(10);
      expect
        .soft((await pager.boundingBox())!.y)
        .toBeCloseTo(footerBefore.y, 0);
      held = false;
      release();
      await expect(cards).toHaveCount(3);
      const filtered = await finishLayoutSampling(page);
      await attachLayoutFrames(info, "filtered-visits", filtered);
      expect(
        Math.max(...filtered.map((frame) => Math.abs(frame.y - filtered[0].y))),
      ).toBeLessThanOrEqual(1);
      const readsBefore = requests;
      // Keep both rows of the mobile tabs visible before sampling navigation.
      // Otherwise Playwright scrolls the off-screen details tab into view.
      await page.evaluate(() => {
        const tabs = document.querySelector(".patient-file-tabs")!;
        scrollTo(0, scrollY + tabs.getBoundingClientRect().top - 100);
      });
      await startLayoutSampling(page, samples);
      await detailsTab.click();
      await expect(page.locator(".file-details-layout")).toBeVisible();
      f.resources["/staff/appointments"] = [
        ...bookings,
        { ...bookings[0], id: "new-hidden-booking", bookingDay: "2030-02-04" },
      ];
      f.emit("appointment.update");
      await expect(
        page.locator('[data-appointment-id="new-hidden-booking"]'),
      ).toHaveCount(1);
      const readsAfterLive = requests;
      expect(readsAfterLive).toBe(readsBefore + 1);
      await visitsTab.click();
      await expect(
        page.getByRole("button", {
          name: ar ? "الزيارات المحجوزة" : "Booked Visits",
          exact: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(cards).toHaveCount(4);
      expect(requests).toBe(readsAfterLive);
      const tabs = await finishLayoutSampling(page);
      await attachLayoutFrames(info, "patient-tabs", tabs);
      expect(
        Math.max(...tabs.map((frame) => Math.abs(frame.y - tabs[0].y))),
      ).toBeLessThanOrEqual(1);
      expect(f.posts).toEqual([]);
    });

test("failed visit reads cannot reappear as cached rows during another filter", async ({
  page,
}) => {
  const f = await fixture(page, { tabDesign: true, nativeTimers: true });
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect(page.locator(".file-timeline-entry")).toHaveCount(2);
  let failed = false,
    pending = false;
  let release = () => {};
  await page.route(
    "**/api/v1/staff/patient-visit-history?**",
    async (route) => {
      const kind = new URL(route.request().url()).searchParams.get("kind");
      if (kind === "all" && !failed) {
        failed = true;
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "History unavailable" },
          },
        });
      }
      if (kind === "appointment") {
        pending = true;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      await route.fallback();
    },
  );
  f.emit("appointment.update");
  await expect(page.getByRole("alert")).toContainText("History unavailable");
  await page
    .getByRole("button", { name: "Booked Visits", exact: true })
    .click();
  await expect.poll(() => pending).toBe(true);
  await page.waitForTimeout(350);
  await expect(page.locator(".file-timeline-entry")).toHaveCount(0);
  await expect(
    page.locator(".file-timeline-panel .reception-pagination"),
  ).toHaveCount(0);
  release();
  await expect(page.locator('[data-appointment-id="appointment"]')).toHaveCount(
    1,
  );
  expect(f.posts).toEqual([]);
});

test("retained visits reset when a different patient is selected", async ({
  page,
}) => {
  const f = await fixture(page, { tabDesign: true, nativeTimers: true });
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await page
    .getByRole("button", { name: "Booked Visits", exact: true })
    .click();
  await expect(page.locator('[data-appointment-id="appointment"]')).toHaveCount(
    1,
  );
  const second = {
    ...f.patient,
    id: "second-patient",
    name: "Second patient",
    patientNumber: "9999",
  };
  await page.route("**/api/v1/staff/patients?**", (route) =>
    route.fulfill({ json: { data: [second] } }),
  );
  await page.route("**/api/v1/staff/patients/second-patient", (route) =>
    route.fulfill({ json: { data: second } }),
  );
  await page.route("**/api/v1/staff/patient-visit-history?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("patientId") !== second.id) return route.fallback();
    return route.fulfill({
      json: {
        data: {
          items: [
            {
              id: "second-booking",
              kind: "appointment",
              patientId: second.id,
              status: "scheduled",
              bookingDay: "2030-02-10",
              bookingOrder: 2,
            },
          ],
          counts: { all: 1, visit: 0, appointment: 1 },
        },
      },
      headers: { "X-Has-More": "false", "X-Page-Limit": "10" },
    });
  });
  await page
    .getByRole("combobox", { name: "Find the Patient First", exact: true })
    .fill(second.name);
  await page.getByRole("option").filter({ hasText: second.name }).click();
  await expect(
    page.getByRole("tab", { name: "Basic Information", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".file-timeline-panel")).toHaveCount(0);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect(
    page.locator('[data-appointment-id="second-booking"]'),
  ).toHaveCount(1);
  await expect(page.locator('[data-appointment-id="appointment"]')).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} visits tab paginates the combined filtered history at ${width}px`, async ({
      page,
    }, info) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { lang, nativeTimers: true });
      const visits = Array.from({ length: 15 }, (_, index) => ({
        ...f.visit,
        id: `registered-${index}`,
        arrivedAt: `2030-01-${String(30 - index).padStart(2, "0")}T10:00:00Z`,
        appointmentId: index === 14 ? "linked-history" : undefined,
      }));
      const bookings = Array.from({ length: 14 }, (_, index) => ({
        id: `booked-${index}`,
        patientId: f.patient.id,
        visitType: "consult",
        priority: "normal",
        status: "scheduled",
        bookingDay: `2030-01-${String(30 - index).padStart(2, "0")}`,
        bookingOrder: 1,
      }));
      f.resources["/staff/visits"] = visits;
      f.resources["/staff/appointments"] = [
        ...bookings,
        {
          ...bookings[0],
          id: "linked-history",
          visitId: visits[14].id,
          bookingDay: "2030-02-20",
        },
      ];
      await select(page, lang);
      await page
        .getByRole("tab", { name: ar ? "الزيارات" : "Visits", exact: true })
        .click();
      const pager = page.locator(".file-timeline-panel .reception-pagination");
      const next = pager.getByRole("button", {
        name: ar ? "الصفحة التالية" : "Next Page",
        exact: true,
      });
      const previous = pager.getByRole("button", {
        name: ar ? "الصفحة السابقة" : "Previous Page",
        exact: true,
      });
      const cards = page.locator(".file-timeline-entry");
      const ids = () =>
        cards.evaluateAll((nodes) =>
          nodes.map(
            (node) =>
              node.getAttribute("data-visit-id") ||
              node.getAttribute("data-appointment-id"),
          ),
        );
      const expected = visits.flatMap((visit, index) =>
        index < 14 ? [visit.id, bookings[index].id] : [visit.id],
      );
      await expect(cards).toHaveCount(10);
      await expect(pager.locator(".reception-page-number")).toHaveText("1");
      await expect(previous).toBeDisabled();
      expect(await ids()).toEqual(expected.slice(0, 10));
      await next.click();
      await expect(pager.locator(".reception-page-number")).toHaveText("2");
      await expect.poll(ids).toEqual(expected.slice(10, 20));
      await previous.click();
      await expect.poll(ids).toEqual(expected.slice(0, 10));
      await next.click();
      await expect.poll(ids).toEqual(expected.slice(10, 20));
      await next.click();
      await expect(cards).toHaveCount(9);
      await expect.poll(ids).toEqual(expected.slice(20));
      await expect(next).toBeDisabled();
      const filters = page.locator(".file-timeline-filters");
      await filters
        .getByRole("button", {
          name: ar ? "الزيارات المسجلة" : "Registered Visits",
          exact: true,
        })
        .click();
      await expect(pager.locator(".reception-page-number")).toHaveText("1");
      await expect
        .poll(ids)
        .toEqual(visits.slice(0, 10).map((visit) => visit.id));
      await next.click();
      await expect(cards).toHaveCount(5);
      await expect(next).toBeDisabled();
      await filters
        .getByRole("button", {
          name: ar ? "الزيارات المحجوزة" : "Booked Visits",
          exact: true,
        })
        .click();
      await expect(pager.locator(".reception-page-number")).toHaveText("1");
      await expect
        .poll(ids)
        .toEqual(bookings.slice(0, 10).map((booking) => booking.id));
      await next.click();
      await expect(cards).toHaveCount(4);
      await expect(next).toBeDisabled();
      await expect(
        page.getByRole("button", {
          name: ar ? "تحميل المزيد" : "Load More",
          exact: true,
        }),
      ).toHaveCount(0);
      const reads = f.reads.filter((path) =>
        path.startsWith("/staff/patient-visit-history?"),
      );
      expect(reads.some((path) => path.includes("offset=10"))).toBe(true);
      expect(reads.some((path) => path.includes("offset=20"))).toBe(true);
      expect(reads.every((path) => path.includes("limit=10"))).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(f.posts).toEqual([]);
      await pager.screenshot({
        path: info.outputPath(`pagination-${lang}-${width}.png`),
      });
    });

test("visit pagination retries a failed page and recovers after live history shrinks", async ({
  page,
}) => {
  const f = await fixture(page, { nativeTimers: true });
  const visits = Array.from({ length: 25 }, (_, index) => ({
    ...f.visit,
    id: `paged-${index}`,
    arrivedAt: `2030-01-${String(30 - index).padStart(2, "0")}T10:00:00Z`,
  }));
  f.resources["/staff/visits"] = visits;
  let failures = 1;
  await page.route("**/api/v1/staff/patient-visit-history?**", (route) => {
    if (
      new URL(route.request().url()).searchParams.get("offset") === "10" &&
      failures-- > 0
    )
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "History page unavailable" },
        },
      });
    return route.fallback();
  });
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  const pager = page.locator(".file-timeline-panel .reception-pagination");
  const cards = page.locator(".file-timeline-entry");
  await expect(cards).toHaveCount(10);
  await pager.getByRole("button", { name: "Next Page", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "History page unavailable",
  );
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(cards).toHaveCount(10);
  await expect(pager.locator(".reception-page-number")).toHaveText("2");
  await expect(cards.first()).toHaveAttribute("data-visit-id", "paged-10");
  await pager.getByRole("button", { name: "Next Page", exact: true }).click();
  await expect(cards).toHaveCount(5);
  await expect(pager.locator(".reception-page-number")).toHaveText("3");
  f.resources["/staff/visits"] = visits.slice(0, 2);
  f.emit("visit.update");
  await expect(pager.locator(".reception-page-number")).toHaveText("1");
  await expect(cards).toHaveCount(2);
  await expect(
    pager.getByRole("button", { name: "Previous Page", exact: true }),
  ).toBeDisabled();
  await expect(
    pager.getByRole("button", { name: "Next Page", exact: true }),
  ).toBeDisabled();
  await page
    .locator(".file-timeline-filters")
    .getByRole("button", { name: "Booked Visits", exact: true })
    .click();
  await expect(cards).toHaveCount(0);
  await expect(page.getByRole("tabpanel")).toContainText(
    "No booked visits for this patient",
  );
  await expect(pager.locator(".reception-page-number")).toHaveText("1");
  await expect(
    pager.getByRole("button", { name: "Next Page", exact: true }),
  ).toBeDisabled();
  expect(f.posts).toEqual([]);
});

test("visits list combines bookings and direct visits and opens the selected details", async ({
  page,
}) => {
  const f = await fixture(page, { tabDesign: true });
  f.resources["/staff/visits"] = [
    { ...f.visit, appointmentId: "linked", lifecycle: "closed" },
    {
      ...f.visit,
      id: "direct",
      chiefComplaint: "Direct Registration",
      lifecycle: "open",
    },
  ];
  f.resources["/staff/appointments"] = [
    {
      id: "linked",
      visitType: "consult",
      status: "arrived",
      bookingDay: "2030-01-14",
      bookingOrder: 1,
    },
    {
      id: "future",
      visitType: "consult",
      status: "scheduled",
      bookingDay: "2030-01-20",
      bookingOrder: 4,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect(page.locator(".file-timeline-entry")).toHaveCount(3);
  const filters = page.getByRole("group", { name: "Filter Displayed Records" });
  await filters
    .getByRole("button", { name: "Booked Visits", exact: true })
    .click();
  await expect(page.locator(".file-loaded-count")).toHaveCount(0);
  await expect(page.locator(".file-timeline-entry")).toHaveCount(1);
  await expect(page.locator(".file-timeline [data-booking-order]")).toHaveText(
    "4",
  );
  await filters
    .getByRole("button", { name: "Registered Visits", exact: true })
    .click();
  await expect(page.locator(".file-timeline-entry")).toHaveCount(2);
  await expect(
    page.locator('.file-timeline-entry[data-kind="appointment"]'),
  ).toHaveCount(0);
  await filters.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.locator(".file-timeline-entry")).toHaveCount(3);
  await expect(page.locator(".file-timeline")).toContainText(
    "Direct Registration",
  );
  await expect(
    page
      .locator('[data-visit-id="visit"] table')
      .getByRole("rowheader", { name: "Visit Status", exact: true })
      .locator("xpath=following-sibling::td[1]"),
  ).toHaveText("Closed");
  const booking = page.locator(
    '.file-timeline-entry[data-kind="appointment"][data-appointment-id="future"]',
  );
  await expect(booking).toHaveCount(1);
  await expect(booking).toContainText("Scheduled");
  await page
    .locator('[data-visit-id="direct"]')
    .getByRole("button", { name: "Visit Details", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Visit Details", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: /^View Visit /, pressed: true }),
  ).toHaveAttribute("data-history-id", "direct");
  expect(f.posts).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} booked visit cards preserve timed dates cancellations and booking-only access`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await fixture(page, {
      lang,
      nativeTimers: true,
      permissions: ["patients.read", "appointments.manage"],
    });
    f.resources["/staff/appointments"] = [
      {
        id: "timed",
        visitType: "consult",
        status: "confirmed",
        priority: "normal",
        source: "phone",
        paymentMode: "cash",
        priceMinor: 15000,
        createdAt: "2030-01-10T06:00:00Z",
        startAt: "2030-01-21T08:00:00Z",
        endAt: "2030-01-21T08:20:00Z",
        notes: "Saved timed booking notes",
      },
      {
        id: "cancelled",
        visitType: "consult",
        status: "cancelled",
        bookingDay: "2030-01-20",
        createdAt: "2030-01-10T06:00:00Z",
        cancelledReason: "Cancelled at the family's request",
      },
    ];
    await select(page, lang);
    await page
      .getByRole("tab", { name: ar ? "الزيارات" : "Visits", exact: true })
      .click();
    const timed = page.locator(
      '[data-appointment-id="timed"] table.patient-visit-details',
    );
    const cancelled = page.locator(
      '[data-appointment-id="cancelled"] table.patient-visit-details',
    );
    const value = (table: typeof timed, label: string) =>
      table
        .getByRole("rowheader", { name: label, exact: true })
        .locator("xpath=following-sibling::td[1]");
    await expect(
      value(timed, ar ? "تاريخ الزيارة" : "Visit Date").locator("time"),
    ).toHaveAttribute("datetime", "2030-01-21T08:00:00Z");
    await expect(
      value(timed, ar ? "نهاية الموعد" : "Scheduled End").locator("time"),
    ).toHaveAttribute("datetime", "2030-01-21T08:20:00Z");
    await expect(
      value(timed, ar ? "طريقة الدفع" : "Payment Method"),
    ).toHaveText(ar ? "كاش" : "Cash");
    await expect(value(timed, ar ? "المصدر" : "Source")).toHaveText(
      ar ? "الهاتف" : "Phone",
    );
    await expect(
      timed.getByRole("rowheader", {
        name: ar ? "رسوم الزيارة" : "Visit Fee",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      value(cancelled, ar ? "حالة الزيارة" : "Visit Status"),
    ).toHaveText(ar ? "ملغي" : "Cancelled");
    await expect(
      value(cancelled, ar ? "سبب الإلغاء" : "Cancellation Reason"),
    ).toHaveText("Cancelled at the family's request");
    for (const label of ar
      ? [
          "المصدر",
          "طريقة الدفع",
          "رسوم الزيارة",
          "الدور",
          "ملاحظة للطبيب",
          "وقت الحضور",
        ]
      : [
          "Source",
          "Payment Method",
          "Visit Fee",
          "Position",
          "Note to Doctor",
          "Arrival Time",
        ])
      await expect(
        cancelled.getByRole("rowheader", { name: label, exact: true }),
      ).toHaveCount(0);
    const cards = page.locator('.file-timeline-entry[data-kind="appointment"]');
    await expect(cards).toHaveCount(2);
    await expect(cards.locator("form,input,textarea,select")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      f.reads.some((path) =>
        /^\/staff\/(visits|records|reception\/intake-settings)\??/.test(path),
      ),
    ).toBe(false);
    expect(f.posts).toEqual([]);
    await page
      .locator(".file-timeline")
      .screenshot({ path: info.outputPath(`booking-only-${lang}.png`) });
  });

test("scheduling-only file readers can see bookings without querying visits", async ({
  page,
}) => {
  const f = await fixture(page, {
    tabDesign: true,
    permissions: ["patients.read", "appointments.manage"],
  });
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect(page.locator("[data-booking-order]")).toHaveText("3");
  expect(f.reads.some((path) => path.startsWith("/staff/visits?"))).toBe(false);
});

test("test history resolves visit metadata outside the first visit page", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/test-orders"] = [
    {
      id: "older-test",
      patientId: f.patient.id,
      visitId: "old-test-visit",
      name: "Older visit test",
      status: "ordered",
      createdAt: "2029-12-01T08:00:00Z",
    },
  ];
  await page.route("**/api/v1/staff/visits?**", (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("id") !== "old-test-visit")
      return route.fallback();
    f.reads.push(url.pathname.replace("/api/v1", "") + url.search);
    // The old visit has its own schedule; borrowing the current visit's slot
    // would deliberately label it as a January visit despite December attendance.
    return route.fulfill({
      json: {
        data: [
          {
            ...f.visit,
            id: "old-test-visit",
            slotAt: "2029-12-01T08:00:00Z",
            arrivedAt: "2029-12-01T08:00:00Z",
            createdAt: "2029-12-01T08:00:00Z",
          },
        ],
      },
    });
  });
  await select(page);
  await openMedicalTab(page, "Tests");
  await expect(page.locator(".file-medical-panel")).toContainText(
    "Older visit test",
  );
  const caption = page.locator(
    '.clinical-history-timeline-entry[data-visit-id="old-test-visit"] .clinical-history-date',
  );
  await expect(caption).toContainText("01/12/2029");
  await expect(caption).not.toContainText("old-test-visit");
  expect(f.reads.some((path) => path.includes("id=old-test-visit"))).toBe(true);
});

test("registered visit details omit linked booking", async ({ page }) => {
  const f = await fixture(page);
  f.resources["/staff/visits"] = [
    {
      ...f.visit,
      appointmentId: "linked-booking",
      bookingDay: "2030-01-14",
      bookingOrder: 7,
    },
  ];
  f.resources["/staff/appointments"] = [
    {
      id: "linked-booking",
      visitId: f.visit.id,
      visitType: "consult",
      bookingDay: "2030-01-14",
      bookingOrder: 7,
      status: "arrived",
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect(page.locator(".file-timeline-entry")).toHaveCount(1);
  await expect(
    page.locator(".file-timeline-entry").getByRole("rowheader", {
      name: "Linked booking",
      exact: true,
    }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} clinical-only growth uses visit demographics and matches clinical cards at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, { permissions: ["clinical.read"], lang });
      f.resources["/staff/visits"] = [
        {
          ...f.visit,
          patientDob: "2020-05-12",
          patientGender: "female",
          observations: {
            weight: {
              value: 18,
              unit: "kg",
              measuredAt: "2030-01-14T05:00:00Z",
            },
          },
        },
        {
          ...f.visit,
          id: "previous-growth",
          arrivedAt: "2029-12-14T05:00:00Z",
          observations: {
            weight: {
              value: 16,
              unit: "kg",
              measuredAt: "2029-12-14T05:00:00Z",
            },
          },
        },
      ];
      await page
        .getByRole("textbox", {
          name: ar ? "معرّف المريض المعروف" : "Known Patient Identifier",
          exact: true,
        })
        .fill("child");
      await page
        .getByRole("button", {
          name: ar ? "فتح الأقسام المخوّلة" : "Open Authorized Sections",
          exact: true,
        })
        .click();
      await openMedicalTab(page, ar ? "النمو" : "Growth", lang);
      await expect(page.locator(".growth-panel")).toBeVisible();
      await expect(page.locator(".clinical-history-section")).toHaveCount(0);
      await expect(page.locator(".growth-panel")).not.toContainText(
        "Date of birth and sex are needed",
      );
      await expect(page.locator(".growth-editor")).toHaveCount(0);
      const overview = page.locator(".growth-overview");
      await expect(overview).toBeVisible();
      await expect(
        overview.locator('[data-growth-metric="weight"] .growth-saved-value'),
      ).toHaveText("18");
      await expect(
        overview.locator(
          '[data-growth-metric="weight"] .growth-overview-comparison',
        ),
      ).toContainText("+2");
      const differences = await overview.evaluate((root) => {
        // The shared overview outside the patient file uses the clinical card styles.
        const reference = document.createElement("section");
        reference.className = "growth-panel";
        reference.style.cssText =
          "position:fixed;visibility:hidden;pointer-events:none;inset:0 auto auto 0";
        reference.style.width = `${root.getBoundingClientRect().width}px`;
        const copy = root.cloneNode(true) as HTMLElement;
        reference.append(copy);
        document.body.append(reference);
        const selector = ".growth-overview-card,.growth-overview-card *";
        const originals = Array.from(root.querySelectorAll(selector));
        const copies = Array.from(copy.querySelectorAll(selector));
        const properties = [
          "display",
          "grid-template-areas",
          "align-items",
          "justify-content",
          "column-gap",
          "row-gap",
          "padding-top",
          "padding-right",
          "padding-bottom",
          "padding-left",
          "border-radius",
          "border-width",
          "border-color",
          "background-color",
          "color",
          "font-family",
          "font-size",
          "font-weight",
          "line-height",
          "text-align",
        ];
        const styles = (element: Element) => {
          const style = getComputedStyle(element);
          return Object.fromEntries(
            properties.map((property) => [
              property,
              style.getPropertyValue(property),
            ]),
          );
        };
        const differences = originals.flatMap((element, index) => {
          const patientFile = styles(element);
          const clinical = styles(copies[index]);
          const changes = Object.fromEntries(
            properties
              .filter(
                (property) => patientFile[property] !== clinical[property],
              )
              .map((property) => [
                property,
                {
                  patientFile: patientFile[property],
                  clinical: clinical[property],
                },
              ]),
          );
          return Object.keys(changes).length
            ? [{ element: element.className, changes }]
            : [];
        });
        reference.remove();
        return differences;
      });
      expect(differences).toEqual([]);
      await overview.screenshot({
        path: info.outputPath(`patient-growth-cards-${lang}-${width}.png`),
      });
      expect(f.reads.some((path) => path.startsWith("/staff/patients/"))).toBe(
        false,
      );
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`patient file uses desk search by identity and address at ${width}px ${lang}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, { registryOnly: true, lang });
      const searchLabel =
        lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First";
      const search = page.getByRole("combobox", {
        name: searchLabel,
        exact: true,
      });
      const guidance = page.locator(".file-search-empty");
      await expect(
        guidance.getByRole("heading", {
          name: lang === "ar" ? "ابحث عن ملف مريض" : "Find a Patient File",
          exact: true,
        }),
      ).toBeVisible({ timeout: 15000 });
      await expect(guidance).toContainText(
        lang === "ar"
          ? "اكتب اسم المريض أو رقمه أو هاتفه أو عنوانه في البحث بالأعلى، ثم اختره لعرض ملفه."
          : "Enter the patient's name, file number, phone or address in the search above, then select a result to open their file.",
      );
      await page.screenshot({
        path: testInfo.outputPath(`file-search-initial-${width}-${lang}.png`),
        fullPage: true,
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
          : "Patient name, file number, phone or address",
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
        .locator("header.system-header .system-header-application")
        .click();
      await expect(field.getByRole("listbox")).toHaveCount(0);
      await expect(search).toHaveValue(f.patient.address);
      await search.focus();
      await search.press("ArrowDown");
      await search.press("Enter");
      await expect(page.getByRole("tabpanel")).toContainText(f.patient.name);
      await expect(search).toHaveValue(f.patient.name);
      await expect(field.getByRole("listbox")).toHaveCount(0);
      await expect(guidance).toHaveCount(0);
      expect(f.forbidden).toEqual([]);
      expect(f.posts).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} selecting a patient reveals the complete file together without layout jumps at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, {
        lang,
        tabDesign: true,
        nativeTimers: true,
      });
      let requested = 0;
      let release = () => {};
      const response = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        `**/api/v1/staff/patients/${f.patient.id}`,
        async (route) => {
          requested++;
          await response;
          await route.fulfill({
            json: {
              data: { ...f.patient, history: [], historyHasMore: false },
            },
          });
        },
      );
      const search = page.getByRole("combobox");
      await search.fill(f.patient.name);
      const option = page
        .getByRole("option")
        .filter({ hasText: f.patient.name })
        .first();
      await expect(option).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await option.scrollIntoViewIfNeeded();
      await startLayoutSampling(page, {
        search: ".file-page-header",
        context: ".file-patient-context",
        tabs: ".patient-file-tabs",
        details: ".file-details-layout",
      });
      try {
        await option.click();
        await expect.poll(() => requested).toBe(1);
        await page.waitForTimeout(200);
        await expect
          .soft(page.locator(".file-patient-context"))
          .toHaveCount(0, { timeout: 200 });
        await expect
          .soft(page.locator(".patient-file-tabs"))
          .toHaveCount(0, { timeout: 200 });
        release();
        await expect(page.locator(".file-details-layout")).toBeVisible();
        await expect(page.locator(".file-patient-context")).toContainText(
          "Contact parent",
        );
        await expect(page.locator(".file-details-layout")).toContainText(
          f.patient.phone,
        );
        await page.waitForTimeout(150);
        const frames = await finishLayoutSampling(page);
        await attachLayoutFrames(info, "patient-selection", frames);
        expect(
          frames.filter(
            ({ anchors }) =>
              anchors.context && (!anchors.tabs || !anchors.details),
          ),
        ).toEqual([]);
        const displayed = frames.filter(
          ({ anchors }) => anchors.context && anchors.tabs && anchors.details,
        );
        expect(displayed.length).toBeGreaterThan(0);
        for (const name of ["context", "tabs"])
          expect(
            Math.max(...displayed.map(({ anchors }) => anchors[name]!.top)) -
              Math.min(...displayed.map(({ anchors }) => anchors[name]!.top)),
          ).toBeLessThanOrEqual(1);
        expect(
          Math.max(...frames.map((frame) => Math.abs(frame.y - frames[0].y))),
        ).toBeLessThanOrEqual(1);
        expect(requested).toBe(1);
        expect(f.posts).toEqual([]);
        await page.screenshot({
          path: info.outputPath(`patient-selected-${lang}-${width}.png`),
          fullPage: true,
        });
      } finally {
        release();
      }
    });

test("patient identity load failures allow retry and ignore superseded selections", async ({
  page,
}) => {
  const f = await fixture(page, { tabDesign: true, nativeTimers: true });
  const second = {
    ...f.patient,
    id: "other-child",
    name: "Second synthetic patient",
    phone: "01099999999",
  };
  f.resources["/staff/patients"] = [f.patient, second];
  let originalRequests = 0;
  let retrySettled = false;
  let release = () => {};
  const retryResponse = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/staff/patients/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    if (id === second.id) return route.fulfill({ json: { data: second } });
    originalRequests++;
    if (originalRequests === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "unavailable",
            message: "Patient temporarily unavailable",
          },
        },
      });
    await retryResponse;
    await route.fulfill({ json: { data: f.patient } });
    retrySettled = true;
  });
  try {
    await select(page);
    await expect(page.getByRole("alert")).toContainText(
      "Patient temporarily unavailable",
    );
    await expect(page.locator(".file-patient-context")).toHaveCount(0);
    await expect(page.locator(".patient-file-tabs")).toHaveCount(0);
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect.poll(() => originalRequests).toBe(2);
    await page.getByRole("combobox").fill(second.name);
    await page.getByRole("option").filter({ hasText: second.name }).click();
    await expect(page.locator(".file-details-layout")).toContainText(
      second.phone,
    );
    release();
    await expect.poll(() => retrySettled).toBe(true);
    await page.waitForTimeout(150);
    await expect(page.locator(".file-patient-context")).toContainText(
      second.name,
    );
    await expect(page.locator(".file-details-layout")).not.toContainText(
      f.patient.phone,
    );
    expect(f.posts).toEqual([]);
  } finally {
    release();
  }
});

test("selecting a patient defaults to details and loads clinical visits only when opened", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "saved-note",
      action: "record.create",
      occurredAt: f.record.createdAt,
      recordId: f.record.id,
      snapshotAvailable: true,
      details: { kind: f.record.kind },
    },
  ];
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Basic Information", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.phone);
  expect(
    f.reads.some((path) =>
      /^\/staff\/(visits|records|clinical-profiles)[?]/.test(path),
    ),
  ).toBe(false);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Visit Details", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page
    .locator('[data-event-id="saved-note"] > details > summary')
    .click();
  await expect(
    page.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Selected Visit Records", exact: true }),
  ).toBeVisible();
  await select(page);
  await expect(
    page.getByRole("tab", { name: "Basic Information", exact: true }),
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
    page.getByRole("tab", { name: "Basic Information", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tab", { name: "Visit Details", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("tab", { name: "Fees", exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("tabpanel", { name: "Basic Information", exact: true })
      .getByText("Synthetic Garden Street", { exact: true }),
  ).toBeVisible();
  expect(f.forbidden).toEqual([]);
  expect(f.posts).toEqual([]);
});
test("clinical reader sees paged visits and historical record details without implicit editing", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "saved-note",
      action: "record.create",
      occurredAt: f.record.createdAt,
      recordId: f.record.id,
      snapshotAvailable: true,
      details: { kind: f.record.kind },
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page.getByRole("button", { name: "Next Page", exact: true }).click();
  await expect
    .poll(() =>
      f.reads.some(
        (p) =>
          p.startsWith("/staff/patient-visit-history?") &&
          p.includes("context=clinical") &&
          p.includes("offset=10"),
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Previous Page", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^View Visit / })
    .first()
    .click();
  await page
    .locator('[data-event-id="saved-note"] > details > summary')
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
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page
    .getByRole("button", { name: /^View Visit / })
    .first()
    .click();
  await expect
    .poll(() =>
      f.reads.some(
        (p) =>
          p.startsWith("/staff/visits/visit/timeline?") &&
          p.includes("patientId=alias"),
      ),
    )
    .toBe(true);
  expect(f.posts).toEqual([]);
});
test("nonclinical tabs stay lazy while the selected visits tab loads its timeline", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "lazy-event",
      action: "visit.arrive",
      occurredAt: f.visit.arrivedAt,
      actorName: "Lazy timeline receptionist",
      snapshotAvailable: true,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Visit Timeline", exact: true }),
  ).toContainText("Lazy timeline receptionist");
  const timelineReads = () =>
    f.reads.filter((p) => p.startsWith("/staff/visits/visit/timeline?")).length;
  const before = timelineReads();
  expect(f.reads.some((p) => /\/(charges|payments|chat)/.test(p))).toBe(false);
  expect(f.reads.some((path) => path.startsWith("/staff/tasks?"))).toBe(false);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await expect
    .poll(() =>
      f.reads.some((p) => p.startsWith("/staff/patient-visit-history?")),
    )
    .toBe(true);
  expect(timelineReads()).toBe(before);
});
// The visit details pane is the visit timeline; its clinical-record event
// loads the saved record by identifier when the event is expanded.
function seedRecordEvent(f: { resources: Record<string, any>; visit: any }) {
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "record-event",
      action: "record.create",
      occurredAt: f.visit.arrivedAt,
      actorName: "Record doctor",
      recordId: "record",
      details: { kind: "note" },
      snapshotAvailable: true,
    },
  ];
}
async function openRecordEvent(page: Page) {
  const event = page.locator('[data-event-id="record-event"]');
  await event.locator("> details > summary").click();
  return event;
}
test("clinical-only file reader uses known child context without registry lookups", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["clinical.read"] });
  seedRecordEvent(f);
  await page
    .getByLabel("Known Patient Identifier", { exact: true })
    .fill("child");
  await page
    .getByRole("button", { name: "Open Authorized Sections", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Basic Information", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page
    .getByRole("button", { name: /^View Visit / })
    .first()
    .click();
  const event = await openRecordEvent(page);
  await expect(
    event.getByText("Prior respiratory assessment", { exact: true }),
  ).toBeVisible();
  expect(f.reads.some((p) => p.startsWith("/staff/patients"))).toBe(false);
  expect(f.posts).toEqual([]);
});
test("retired payment verifier grant exposes no fees or finance fetches", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["patients.read", "payments.verify"],
  });
  await select(page);
  await expect(page.locator(".patient-file-tabs").getByRole("tab")).toHaveText([
    "Basic Information",
  ]);
  await expect(
    page.getByRole("tab", { name: "Fees", exact: true }),
  ).toHaveCount(0);
  expect(
    f.reads.some((p) => /^\/staff\/(charges|payments|account-summary)/.test(p)),
  ).toBe(false);
  expect(f.reads.some((p) => p.startsWith("/staff/records"))).toBe(false);
  expect(f.posts).toEqual([]);
});
test("merge event refreshes the opened visit timeline without changing original selection", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  seedRecordEvent(f);
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page
    .getByRole("button", { name: /^View Visit / })
    .first()
    .click();
  await expect(
    page.getByRole("region", { name: "Visit Timeline", exact: true }),
  ).toContainText("Record doctor");
  const count = () =>
      f.reads.filter(
        (p) =>
          p.startsWith("/staff/visits/visit/timeline?") &&
          p.includes("patientId=alias"),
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
  seedRecordEvent(f);
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page
    .getByRole("button", { name: /^View Visit / })
    .first()
    .click();
  await openRecordEvent(page);
  await expect.poll(() => f.reads.includes("/staff/records/record")).toBe(true);
  expect(f.posts).toEqual([]);
});

test("selecting an older visit replaces the previous visit timeline", async ({
  page,
}) => {
  const f = await fixture(page);
  for (const [id, text] of [
    ["visit", "Current visit receptionist"],
    ["older", "Older visit receptionist"],
  ])
    f.resources[`/staff/visits/${id}/timeline`] = [
      {
        id: `${id}-event`,
        action: "visit.arrive",
        occurredAt: f.visit.arrivedAt,
        actorName: text,
        snapshotAvailable: true,
      },
    ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline).toContainText("Current visit receptionist");
  await page.getByRole("button", { name: "Next Page", exact: true }).click();
  await page
    .getByRole("button", {
      name: "View Visit 01/12/2029",
      exact: false,
    })
    .click();
  await expect(timeline).toContainText("Older visit receptionist");
  await expect(timeline).not.toContainText("Current visit receptionist");
  expect(
    f.reads.some((p) => p.startsWith("/staff/visits/older/timeline?")),
  ).toBe(true);
  expect(f.posts).toEqual([]);
});

test("timeline read failure stays retryable for the selected visit", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "retry-event",
      action: "visit.arrive",
      occurredAt: f.visit.arrivedAt,
      actorName: "Recovered timeline receptionist",
      snapshotAvailable: true,
    },
  ];
  let failures = 1;
  await page.route("**/api/v1/staff/visits/visit/timeline?**", (route) =>
    failures-- > 0
      ? route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Visit timeline unavailable",
            },
          },
        })
      : route.fallback(),
  );
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline.getByRole("alert")).toContainText(
    "Visit timeline unavailable",
  );
  await timeline.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(timeline).toContainText("Recovered timeline receptionist");
  expect(f.posts).toEqual([]);
});

test("an older selected visit keeps its timeline and selected row after tabs and live changes", async ({
  page,
}) => {
  const f = await fixture(page);
  f.resources["/staff/visits/visit/timeline"] = [
    {
      id: "current-timeline-event",
      action: "visit.arrive",
      occurredAt: "2030-01-14T05:00:00Z",
      actorName: "Current timeline receptionist",
      snapshotAvailable: true,
    },
  ];
  f.resources["/staff/visits/older/timeline"] = [
    {
      id: "older-timeline-event",
      action: "visit.arrive",
      occurredAt: "2029-12-01T08:00:00Z",
      actorName: "Older timeline receptionist",
      snapshotAvailable: true,
    },
  ];
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await page.getByRole("button", { name: "Next Page", exact: true }).click();
  await page
    .getByRole("button", {
      name: "View Visit 01/12/2029",
      exact: false,
    })
    .click();
  const timeline = page.getByRole("region", {
    name: "Visit Timeline",
    exact: true,
  });
  await expect(timeline).toContainText("Older timeline receptionist");
  await expect(timeline).not.toContainText("Current timeline receptionist");
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^View Visit /, pressed: true }),
  ).toContainText("01/12/2029");
  await expect(timeline).toContainText("Older timeline receptionist");
  expect(f.reads).toContain(
    "/staff/visits/older/timeline?patientId=child&limit=50",
  );
  const before = f.reads.filter(
    (path) =>
      path.startsWith("/staff/patient-visit-history?") &&
      path.includes("context=clinical"),
  ).length;
  f.emit("visit.update");
  await expect
    .poll(
      () =>
        f.reads.filter(
          (path) =>
            path.startsWith("/staff/patient-visit-history?") &&
            path.includes("context=clinical"),
        ).length,
    )
    .toBeGreaterThan(before);
  await expect(
    page.getByRole("button", { name: /^View Visit /, pressed: true }),
  ).toContainText("01/12/2029");
  await expect(timeline).toContainText("Older timeline receptionist");
  expect(f.posts).toEqual([]);
});

test("patient file updates identity and the open record live while retaining original anchors", async ({
  page,
}) => {
  const f = await fixture(page, { merged: true });
  seedRecordEvent(f);
  await select(page);
  await page.getByRole("tab", { name: "Visit Details", exact: true }).click();
  const dialog = await openRecordEvent(page);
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
    page.getByRole("button", { name: /^View Visit /, pressed: true }),
  ).toContainText("14/01/2030");
  const timelineReads = () =>
    f.reads.filter((path) => path.startsWith("/staff/visits/visit/timeline?"));
  expect(timelineReads().length).toBeGreaterThan(0);
  expect(
    timelineReads().every((path) => path.includes("patientId=alias")),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Refresh file", exact: true }),
  ).toHaveCount(0);
  const before = timelineReads().length;
  f.emit("profile.create");
  await expect.poll(() => timelineReads().length).toBeGreaterThan(before);
  await page
    .getByRole("tab", { name: "Basic Information", exact: true })
    .click();
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.phone);
  await expect(page.getByRole("tabpanel")).toContainText(f.patient.address);
  expect(f.posts).toEqual([]);
});

test("opened patient file sections receive live appointment result and attachment changes", async ({
  page,
}) => {
  const f = await fixture(page, {
    tabDesign: true,
    permissions: [
      "patients.read",
      "clinical.read",
      "appointments.read",
      "payments.read",
      "guardians.read",
    ],
  });
  await select(page);
  await page.getByRole("tab", { name: "Visits", exact: true }).click();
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
  await openMedicalTab(page, "Tests");
  await page.locator(".external-result-card .visit-result-heading").click();
  await expect(
    page.getByText("External result detail", { exact: true }),
  ).toBeVisible();
  f.resources["/staff/external-results/external"] = {
    id: "external",
    patientId: "child",
    name: "Corrected laboratory report",
    status: "captured",
    result: { text: "Corrected external result" },
    attachmentIds: ["new-attachment"],
  };
  f.resources["/staff/attachments"] = [
    {
      id: "new-attachment",
      patientId: "child",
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
    page
      .locator(".external-result-attachments")
      .getByText("New-report.pdf", { exact: true }),
  ).toBeVisible();
  expect(
    f.reads.some((p) => /^\/staff\/(charges|payments|account-summary)/.test(p)),
  ).toBe(false);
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
  await openMedicalTab(page, "Tests");
  await page.locator(".external-result-card .visit-result-heading").click();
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
    page.getByRole("tab", { name: "Tests", exact: true }),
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
  { width: 320, lang: "en", theme: "light" },
  { width: 390, lang: "en", theme: "light" },
  { width: 1487, lang: "en", theme: "dark" },
  { width: 390, lang: "ar", theme: "dark" },
] as const)
  test(`selected file visits layout fits ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 720 });
    const f = await fixture(page, {
      realistic: true,
      // Fix the display date while keeping asynchronous reads/rendering live.
      // These are layout checks, rather than virtual-timer behavior checks.
      nativeTimers: true,
      tabDesign: true,
      lang,
      theme,
      permissions: [
        "patients.read",
        "patients.register",
        "clinical.read",
        "appointments.manage",
        "queue.read",
        "payments.record",
        "guardians.manage",
      ],
    });
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
        exact: true,
      })
      .fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    const context = page.locator(".file-patient-context");
    for (const field of [
      "file",
      "nationalId",
      "age",
      "dob",
      "gender",
      "phone",
      "address",
    ])
      await expect(context.locator(`[data-field="${field}"]`)).toBeVisible();
    const mainTabs = page.locator(".patient-file-tabs");
    await mainTabs.scrollIntoViewIfNeeded();
    const strip = (await mainTabs.boundingBox())!;
    const tabPositions = await mainTabs.getByRole("tab").evaluateAll((tabs) =>
      tabs.map((tab) => {
        const rect = tab.getBoundingClientRect();
        return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom };
      }),
    );
    for (const tab of tabPositions) {
      expect(tab.x).toBeGreaterThanOrEqual(strip.x);
      expect(tab.y).toBeGreaterThanOrEqual(strip.y);
      expect(tab.right).toBeLessThanOrEqual(strip.x + strip.width);
      expect(tab.bottom).toBeLessThanOrEqual(strip.y + strip.height);
    }
    await mainTabs.screenshot({
      path: testInfo.outputPath(`tabs-${width}-${lang}-${theme}.png`),
    });
    await testInfo.attach("patient-context-geometry", {
      body: JSON.stringify(await context.boundingBox()),
      contentType: "application/json",
    });
    f.resources["/staff/visits/visit/timeline"] = [
      {
        id: "responsive-booking",
        action: "appointment.book",
        occurredAt: "2026-10-17T07:00:00Z",
        actorName: "موظف استقبال العيادة Clinic receptionist",
        snapshotAvailable: true,
        details: {
          bookingDay: "2026-10-18",
          bookingOrder: 0,
          visitType: "consult",
          status: "scheduled",
          priority: "normal",
          source: "phone",
          createdAt: "2026-10-17T07:00:00Z",
          paymentMode: "cash",
          notes:
            "ملاحظات الحجز Booking notes\n" +
            "تفاصيل طويلة Mixed text 1234 ".repeat(12),
        },
      },
      {
        id: "responsive-edit",
        action: "appointment.update",
        occurredAt: "2026-10-17T08:00:00Z",
        actorName: "موظف آخر Another receptionist",
        snapshotAvailable: true,
        changes: [
          {
            field: "chiefComplaint",
            before: "سعال قديم Original cough",
            after:
              "تحديث الشكوى Updated complaint\n" + "تفاصيل Detail ".repeat(12),
          },
        ],
      },
    ];
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: /^(عرض زيارة|View Visit) / })
      .first()
      .click();
    const eventTimeline = page.getByRole("region", {
      name: lang === "ar" ? "السجل الزمني للزيارة" : "Visit Timeline",
      exact: true,
    });
    await expect(eventTimeline.locator(".visit-event-item")).toHaveCount(2, {
      timeout: 20_000,
    });
    await expect(
      eventTimeline.locator('[data-event-id="responsive-booking"]'),
    ).toContainText("موظف استقبال العيادة Clinic receptionist");
    await expect(
      eventTimeline.locator(".visit-event-content").first(),
    ).toBeHidden();
    await eventTimeline
      .locator('[data-event-id="responsive-booking"] summary')
      .click();
    await eventTimeline
      .locator('[data-event-id="responsive-edit"] summary')
      .click();
    await expect(
      eventTimeline.locator(".visit-event-content").first(),
    ).toBeVisible();
    const snapshot = eventTimeline
      .locator('[data-event-id="responsive-booking"]')
      .getByRole("table");
    await expect(snapshot).toBeVisible();
    await expect(snapshot.locator("colgroup col")).toHaveCount(4);
    const notes = snapshot
      .getByRole("rowheader", {
        name: lang === "ar" ? "ملاحظات الزيارة" : "Visit Notes",
        exact: true,
      })
      .locator("xpath=following-sibling::td[1]");
    await expect(notes).toHaveAttribute("colspan", "3");
    await expect(notes).toContainText("ملاحظات الحجز Booking notes");
    const bookingTime = snapshot
      .getByRole("rowheader", {
        name: lang === "ar" ? "وقت الحجز" : "Booking Time",
        exact: true,
      })
      .locator("xpath=following-sibling::td[1]");
    if (width <= 390) {
      await expect(bookingTime).toHaveAttribute("colspan", "3");
      expect(
        await bookingTime
          .locator("time bdi")
          .first()
          .evaluate(
            (date) =>
              date.getBoundingClientRect().height <=
              parseFloat(getComputedStyle(date).lineHeight) + 1,
          ),
      ).toBe(true);
    }
    if (width > 1100)
      await expect(
        snapshot.locator("tbody tr").first().locator("th,td"),
      ).toHaveCount(4);
    await snapshot.screenshot({
      path: testInfo.outputPath(
        `timeline-snapshot-table-${width}-${lang}-${theme}.png`,
      ),
      animations: "disabled",
    });
    const snapshotGeometry = await snapshot.evaluate((table) => {
      const box = table.getBoundingClientRect();
      return {
        clientWidth: table.clientWidth,
        scrollWidth: table.scrollWidth,
        left: box.left,
        right: box.right,
        cells: Array.from(table.querySelectorAll("td[headers]")).map(
          (cell) => ({
            text: cell.textContent?.slice(0, 70),
            clientWidth: cell.clientWidth,
            scrollWidth: cell.scrollWidth,
            left: cell.getBoundingClientRect().left,
            right: cell.getBoundingClientRect().right,
            children: Array.from(cell.querySelectorAll("time, bdi, span")).map(
              (child) => ({
                tag: child.tagName,
                display: getComputedStyle(child).display,
                whiteSpace: getComputedStyle(child).whiteSpace,
                left: child.getBoundingClientRect().left,
                right: child.getBoundingClientRect().right,
              }),
            ),
          }),
        ),
      };
    });
    await testInfo.attach("timeline-snapshot-table-geometry", {
      body: JSON.stringify(snapshotGeometry),
      contentType: "application/json",
    });
    if (snapshotGeometry.scrollWidth > snapshotGeometry.clientWidth + 1)
      console.log(
        "Timeline snapshot table overflow:",
        JSON.stringify(snapshotGeometry),
      );
    expect(
      snapshotGeometry.scrollWidth <= snapshotGeometry.clientWidth + 1,
    ).toBe(true);
    await expect(
      eventTimeline.locator('[data-change-value="before"]'),
    ).toContainText("سعال قديم Original cough");
    await expect(
      eventTimeline.locator('[data-change-value="after"]'),
    ).toContainText("تحديث الشكوى Updated complaint");
    await expect(
      page.getByRole("button", {
        name: /^(عرض زيارة|View Visit) /,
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
      nativeTimers: true,
      lang,
      theme,
      tabDesign: true,
      contacts: [
        {
          name: "Contact parent",
          relationship: "Mother",
          phone: "01022222222",
          address: "Family address",
        },
        {
          name: "Second contact",
          relationship: "Father",
          phone: "01033333333",
          address: "Second family address",
        },
      ],
      guardians: [
        {
          name: "Guardian one",
          relationship: "Mother",
          phone: "01044444444",
          address: "Guardian address",
        },
        {
          name: "Guardian two",
          relationship: "Father",
          phone: "01055555555",
          address: "Second guardian address",
        },
      ],
      permissions: [
        "patients.read",
        "patients.register",
        "clinical.read",
        "appointments.manage",
        "queue.read",
        "payments.record",
        "guardians.manage",
        "guardians.create",
      ],
    });
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
        exact: true,
      })
      .fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    await expect(
      page.getByRole("tab", {
        name: lang === "ar" ? "البيانات الأساسية" : "Basic Information",
        exact: true,
      }),
    ).toHaveAttribute("aria-selected", "true");
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: /^(عرض زيارة|View Visit) / })
      .first()
      .click();
    await expect(
      page.getByRole("region", {
        name: lang === "ar" ? "السجل الزمني للزيارة" : "Visit Timeline",
        exact: true,
      }),
    ).toBeVisible();
    for (const name of [
      lang === "ar" ? "نظرة عامة" : "Overview",
      lang === "ar" ? "روابط الأسرة" : "Family Links",
      lang === "ar" ? "مراسلات الأسرة" : "Family messages",
      lang === "ar" ? "الرسوم" : "Fees",
    ])
      await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
    await expect(
      page.locator(".patient-file-tabs").getByRole("tab"),
    ).toHaveCount(5);
    const tabs = [
      ["details", "البيانات الأساسية", "Basic Information"],
      ["appointments", "الزيارات", "Visits"],
      ["results", "الفحوصات", "Tests"],
    ];
    for (const [id, ar, en] of tabs) {
      if (id === "results")
        await openMedicalTab(page, lang === "ar" ? ar : en, lang);
      else
        await page
          .getByRole("tab", { name: lang === "ar" ? ar : en, exact: true })
          .click();
      const panel = page.getByRole("tabpanel").last();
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
                "File Number",
                "National ID",
                "Age",
                "Date of Birth",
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
          lang === "ar" ? "2020/05/14" : "14/05/2020",
          lang === "ar" ? "ذكر" : "Male",
          f.patient.phone,
          f.patient.address,
        ]);
        for (const key of ["fileNumber", "nationalId", "phone"])
          await expect(
            identity.locator(`[data-field="${key}"] bdi`),
          ).toHaveAttribute("dir", "ltr");
        await expect(
          identity.locator('[data-field="dob"] bdi'),
        ).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        const contactsPanel = panel.locator(".file-contacts-section");
        await expect(contactsPanel.locator(".file-contact-count")).toHaveText(
          "2",
        );
        const contactHeaders =
          lang === "ar"
            ? ["الاسم", "صلة القرابة", "الهاتف", "العنوان"]
            : ["Name", "Relationship", "Phone", "Address"];
        if (width <= 640) {
          const contacts = contactsPanel.locator(".file-ledger-card");
          await expect(contacts).toHaveCount(2);
          const contact = contacts.first();
          await expect(contact.locator("dt")).toHaveText(contactHeaders);
          await expect(contact.locator("dd")).toHaveText([
            "Contact parent",
            "Mother",
            "01022222222",
            "Family address",
          ]);
          await expect(contacts.nth(1)).toContainText("Second contact");
          await expect(
            contactsPanel.getByText("Family address", { exact: true }),
          ).toBeVisible();
          await expect(
            contactsPanel.getByText("Contact parent", { exact: true }).first(),
          ).toBeVisible();
        } else {
          const contactsTable = contactsPanel.locator("table");
          await expect(contactsTable.locator("thead th")).toHaveText(
            contactHeaders,
          );
          const contacts = contactsTable.locator("tbody tr");
          await expect(contacts).toHaveCount(2);
          await expect(contacts.first().locator("td")).toHaveText([
            "Contact parent",
            "Mother",
            "01022222222",
            "Family address",
          ]);
          await expect(contacts.nth(1)).toContainText("Second contact");
          await expect(
            contactsPanel.getByText("Family address", { exact: true }),
          ).toBeVisible();
          await expect(
            contactsPanel.getByText("Contact parent", { exact: true }).first(),
          ).toBeVisible();
        }
        const guardiansPanel = panel.locator(".file-guardians-section");
        await expect(
          guardiansPanel.getByRole("heading", {
            name: lang === "ar" ? "أولياء الأمور" : "Guardian Details",
            exact: true,
          }),
        ).toBeVisible();
        await expect(guardiansPanel.locator(".file-contact-count")).toHaveText(
          "2",
        );
        if (width <= 640) {
          const guardians = guardiansPanel.locator(".file-ledger-card");
          await expect(guardians).toHaveCount(2);
          await expect(guardians.first().locator("dd")).toHaveText([
            "Guardian one",
            "Mother",
            "01044444444",
            "Guardian address",
          ]);
          await expect(guardians.nth(1)).toContainText(
            "Second guardian address",
          );
        } else {
          const guardiansTable = guardiansPanel.locator("table");
          await expect(guardiansTable.locator("thead th")).toHaveText(
            contactHeaders,
          );
          const guardians = guardiansTable.locator("tbody tr");
          await expect(guardians).toHaveCount(2);
          await expect(guardians.first().locator("td")).toHaveText([
            "Guardian one",
            "Mother",
            "01044444444",
            "Guardian address",
          ]);
          await expect(guardians.nth(1)).toContainText(
            "Second guardian address",
          );
        }
        const contactsPanelBox = (await contactsPanel.boundingBox())!;
        const guardiansPanelBox = (await guardiansPanel.boundingBox())!;
        expect(guardiansPanelBox.y).toBeGreaterThanOrEqual(
          contactsPanelBox.y + contactsPanelBox.height,
        );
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
            name: lang === "ar" ? "زيارات المريض" : "Patient visits",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(panel.locator("[data-booking-order]")).toHaveText("3");
      }
      if (id === "results") {
        await expect(
          panel.getByText("Complete blood count", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText("Morning sample", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText("Recorded laboratory result", { exact: true }),
        ).toHaveCount(0);
        await panel
          .locator(".external-result-card .visit-result-heading")
          .click();
        await expect(
          panel.getByText("External result detail", { exact: true }),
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

for (const lang of ["ar", "en"] as const)
  test(`${lang} patient identity shows the estimated marker only before birth date`, async ({
    page,
  }, testInfo) => {
    const f = await fixture(page, {
      lang,
      tabDesign: true,
      nativeTimers: true,
      estimatedDob: true,
    });
    await select(page, lang);
    const identity = page
      .getByRole("tabpanel")
      .last()
      .locator(".file-details-facts");
    await expect(identity.locator('[data-field="age"] dd')).toHaveText(
      lang === "ar" ? "9 سنوات و8 أشهر" : "9 years 8 months",
    );
    await expect(identity.locator('[data-field="dob"] dd')).toHaveText(
      lang === "ar" ? "≈ 2020/05/12" : "≈ 12/05/2020",
    );
    await expect(identity).not.toContainText(
      lang === "ar" ? "تقريبي" : "estimated",
    );
    await page.screenshot({
      path: testInfo.outputPath(`estimated-identity-${lang}.png`),
      fullPage: true,
      animations: "disabled",
    });
    expect(f.posts).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} clinical allergies card keeps page direction and truncates before details when starting with Latin text`, async ({
    page,
  }, info) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang, nativeTimers: true });
    f.resources["/staff/records"] = [
      {
        ...f.record,
        id: "allergy-history",
        kind: "longitudinal_history",
        status: "saved",
        body: {
          profile: {
            allergyAssessment: "recorded",
            allergies: [
              "fdbdfb",
              "rfgberbg",
              "rgbergb",
              "regsrdgv",
              "بطه بطاطا",
              "قعتهنت",
              "قفتا",
              "حساسية إضافية",
            ].map((name) => ({
              name,
              reaction: "Rash",
              severity: "moderate",
            })),
          },
        },
      },
    ];
    await select(page, lang);
    const overviewTab = ar ? "البيانات الطبية" : "Medical Data";
    await page.getByRole("tab", { name: overviewTab, exact: true }).click();
    const overview = page.getByRole("tabpanel", { name: overviewTab });
    const allergy = overview.locator(".clinical-allergies");
    const preview = allergy.locator(".clinical-summary-preview");
    const detailsButton = allergy.getByRole("button", {
      name: ar ? "التفاصيل" : "Details",
      exact: true,
    });
    await expect(preview).toBeVisible();
    await expect(detailsButton).toBeVisible();
    const layout = await allergy.evaluate((card) => {
      const p = card.querySelector<HTMLElement>(".clinical-summary-preview")!;
      const first = p.querySelector<HTMLElement>("bdi")!;
      const btn = card.querySelector<HTMLElement>(".clinical-summary-view")!;
      const style = getComputedStyle(p);
      const pRect = p.getBoundingClientRect();
      const firstRect = first.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      return {
        direction: style.direction,
        overflowX: style.overflowX,
        textOverflow: style.textOverflow,
        overflows: p.scrollWidth > p.clientWidth + 1,
        pLeft: pRect.left,
        pRight: pRect.right,
        firstLeft: firstRect.left,
        firstRight: firstRect.right,
        btnLeft: btnRect.left,
        btnRight: btnRect.right,
      };
    });
    expect(layout.direction).toBe(ar ? "rtl" : "ltr");
    expect(layout.overflowX).toBe("hidden");
    expect(layout.textOverflow).toBe("ellipsis");
    expect(layout.overflows).toBe(true);
    if (ar) {
      expect(Math.abs(layout.pRight - layout.firstRight)).toBeLessThanOrEqual(
        4,
      );
      expect(layout.btnRight).toBeLessThanOrEqual(layout.pLeft + 1);
    } else {
      expect(Math.abs(layout.firstLeft - layout.pLeft)).toBeLessThanOrEqual(4);
      expect(layout.btnLeft).toBeGreaterThanOrEqual(layout.pRight - 1);
    }
    await allergy.screenshot({
      path: info.outputPath(`medical-data-allergies-${lang}.png`),
    });
    expect(f.posts).toEqual([]);
  });
