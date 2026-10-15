import { test, expect, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

test.use({ serviceWorkers: "block" });

const apps = [
  ["مكتب حجز وتسجيل", "reception", ".reception-desk"],
  ["طلبات أولياء الأمور", "booking-review", ".booking-review"],
  ["مهام المساعدة", "assistant-tasks", ".assistant-tasks"],
  ["ملفات المرضى", "patient-file", ".patient-file"],
  ["دمج المرضى", "patient-merge", ".patient-merge"],
  ["رسائل العائلات", "family-messages", ".family-messages"],
] as const;

async function conceptFixture(
  page: Page,
  { theme = "light", permissions = ["*"] } = {},
) {
  await page.clock.install({ time: new Date("2026-10-13T06:00:00Z") });
  const fixture = await receptionFixture(page, {
    permissions,
    lang: "ar",
    theme,
  });
  const patients = [
    {
      id: "p1",
      name: "سليم أحمد",
      dob: "2022-08-01",
      gender: "male",
      phone: "01000000001",
      address: "القاهرة · مدينة نصر",
      version: 1,
      contacts: [],
      guardians: [
        { name: "أحمد سليم", relationship: "parent", phone: "01000000001" },
      ],
    },
    {
      id: "p2",
      name: "ليلى عمر",
      dob: "2020-05-01",
      phone: "01000000002",
      address: "التجمع",
      version: 1,
    },
    {
      id: "p3",
      name: "آدم محمود",
      dob: "2026-01-01",
      phone: "01000000003",
      address: "الدقي",
      version: 1,
    },
  ];
  const types = [
    {
      id: "exam",
      nameAr: "كشف جديد",
      nameEn: "Examination",
      enabled: true,
      durationMinutes: 20,
      priceMinor: 30000,
      urgentPriceMinor: 40000,
    },
    {
      id: "review",
      nameAr: "متابعة / إعادة",
      nameEn: "Follow-up",
      enabled: true,
      durationMinutes: 20,
      priceMinor: 15000,
      urgentPriceMinor: 20000,
    },
  ];
  const vitals = [
    {
      key: "weight",
      nameAr: "الوزن",
      nameEn: "Weight",
      unit: "kg",
      required: true,
    },
    {
      key: "height",
      nameAr: "الطول",
      nameEn: "Height",
      unit: "cm",
      required: false,
    },
    {
      key: "temperature",
      nameAr: "درجة الحرارة",
      nameEn: "Temperature",
      unit: "°C",
      required: false,
    },
  ];
  let appointments: any[] = [
    {
      id: "a2",
      patientId: "p2",
      patientName: "ليلى عمر",
      startAt: "2026-10-14T09:00:00Z",
      endAt: "2026-10-14T09:20:00Z",
      status: "scheduled",
      visitType: "exam",
      priority: "normal",
      source: "phone",
      priceMinor: 30000,
      version: 3,
    },
    {
      id: "a3",
      patientId: "p3",
      patientName: "آدم محمود",
      startAt: "2026-10-14T10:00:00Z",
      endAt: "2026-10-14T10:20:00Z",
      status: "scheduled",
      visitType: "exam",
      priority: "normal",
      source: "guardian",
      priceMinor: 30000,
      version: 2,
    },
  ];
  let requests: any[] = [
    {
      id: "r1",
      patientId: "p2",
      patientName: "ليلى عمر",
      guardianId: "g2",
      guardianName: "عمر ليلى",
      startAt: "2026-10-14T09:00:00Z",
      visitType: "exam",
      priority: "normal",
      chiefComplaint: "مراجعة الحرارة",
      notes: "يرجى التواصل لتأكيد الحجز",
      status: "pending",
      effectiveStatus: "pending",
      version: 3,
    },
    {
      id: "r2",
      patientId: "p3",
      patientName: "آدم محمود",
      guardianId: "g3",
      guardianName: "محمود آدم",
      startAt: "2026-10-14T10:00:00Z",
      visitType: "review",
      priority: "normal",
      chiefComplaint: "مراجعة النمو",
      notes: "",
      status: "pending",
      effectiveStatus: "pending",
      version: 2,
    },
  ];
  let tasks: any[] = [
    {
      id: "followup",
      patientId: "p1",
      patientName: "سليم أحمد",
      visitId: "v1",
      recordId: "record1",
      title: "حجز إعادة",
      kind: "followup",
      status: "pending",
      version: 2,
      bookingEligible: true,
      body: {
        instructions: "مراجعة التنفس",
        targetDate: "2026-10-14",
        type: "review",
      },
      source: {
        patientId: "p1",
        visitId: "v1",
        recordId: "record1",
        type: "review",
        instructions: "مراجعة التنفس",
        targetDate: "2026-10-14",
        signedBy: "doctor1",
        signedAt: "2026-10-12T09:00:00Z",
        doctorName: "الطبيب المصطنع",
      },
    },
    {
      id: "call",
      patientId: "p1",
      patientName: "سليم أحمد",
      title: "التواصل مع ولي الأمر",
      kind: "call",
      status: "pending",
      version: 1,
      body: { instructions: "استكمال مستند طلب الحجز" },
    },
    {
      id: "result",
      patientId: "p1",
      patientName: "سليم أحمد",
      title: "استلام نتيجة الفحص",
      kind: "test_result",
      status: "pending",
      version: 1,
      body: { instructions: "النتيجة مرتبطة بطلب الطبيب" },
    },
  ];
  const readiness = {
    paymentStatus: "outstanding",
    settled: false,
    hasPendingTransfer: false,
    preparationStatus: "incomplete",
    payment: {
      chargeId: "charge1",
      adjustedMinor: 30000,
      allocatedMinor: 0,
      outstandingMinor: 30000,
      settled: false,
    },
  };
  let visit: any = {
    id: "v1",
    kind: "visit",
    visitId: "v1",
    patientId: "p1",
    canonicalPatientId: "p1",
    patientName: "سليم أحمد",
    dob: patients[0].dob,
    version: 4,
    status: "waiting",
    slotAt: "2026-10-13T09:00:00Z",
    arrivedAt: "2026-10-13T08:55:00Z",
    operatingDay: "2026-10-13",
    queueOrder: 1,
    visitType: "exam",
    priority: "normal",
    source: "staff",
    readiness,
  };
  const expected = {
    id: "appointment:a2",
    kind: "expected",
    patientId: "p2",
    canonicalPatientId: "p2",
    patientName: "ليلى عمر",
    dob: patients[1].dob,
    appointmentId: "a2",
    version: 3,
    status: "scheduled",
    slotAt: "2026-10-13T10:00:00Z",
    operatingDay: "2026-10-13",
    visitType: "exam",
    priority: "normal",
    source: "phone",
    notes: "",
  };
  const thread = {
    id: "thread1",
    patientId: "p1",
    guardianId: "g1",
    title: "محادثة أسرة سليم أحمد",
    members: [
      { id: "reception-1", name: "Reception colleague", portal: "staff" },
      { id: "g1", name: "أحمد سليم", portal: "guardian" },
    ],
  };
  const messages: any[] = [];
  const calls: {
    path: string;
    method: string;
    body: any;
    key: string | undefined;
  }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() : undefined;
    let data: any;
    if (path === "/public/clinic")
      data = {
        clinic: {
          nameAr: "عيادة اختبار التصور",
          nameEn: "Concept test clinic",
        },
        policies: [],
        visitTypes: types,
        vitalFields: vitals,
        intakeRequirements: ["chiefComplaint", "weight"],
      };
    else if (path === "/staff/workflow-settings")
      data = {
        schedule: { visitTypes: types },
        vitals: { fields: vitals },
        intake: { requirements: ["chiefComplaint", "weight"] },
      };
    else if (path === "/staff/reception/preferences") {
      if (method !== "GET") return route.fallback();
      data = {
        version: 1,
        layout: "split",
        queueShare: 54,
        density: "comfortable",
        columns: ["name", "status", "slot", "visitType", "source"],
        views: [],
      };
    } else if (path === "/staff/reception/day")
      data = {
        day: "2026-10-13",
        serverNow: "2026-10-13T06:00:00Z",
        nextDayAt: "2026-10-13T21:00:00Z",
        rows: [visit, expected],
        room: null,
        counts: { waiting: 1, expected: 1, inRoom: 0, previous: 0 },
        hasMore: false,
      };
    else if (path === "/staff/patients" && method === "GET")
      data = patients.filter((patient) =>
        Object.values(patient)
          .join(" ")
          .includes(url.searchParams.get("search") || ""),
      );
    else if (/^\/staff\/patients\/[^/]+$/.test(path))
      data = patients.find((patient) => patient.id === path.split("/")[3]);
    else if (
      path === "/staff/appointments/slots" ||
      path === "/staff/reception/slots"
    )
      data = [
        {
          startAt: "2026-10-14T09:00:00Z",
          endAt: "2026-10-14T09:20:00Z",
          priceMinor:
            url.searchParams.get("visitType") === "review" ? 15000 : 30000,
        },
      ];
    else if (path === "/staff/appointments/a2/cancel") {
      appointments = appointments.map((appointment) =>
        appointment.id === "a2"
          ? {
              ...appointment,
              status: "cancelled",
              version: 4,
              cancellationReason: body.reason,
            }
          : appointment,
      );
      data = appointments.find((appointment) => appointment.id === "a2");
    } else if (path === "/staff/appointments" && method === "GET")
      data = appointments.filter(
        (appointment) =>
          (!url.searchParams.get("source") ||
            appointment.source === url.searchParams.get("source")) &&
          (!url.searchParams.get("patientId") ||
            appointment.patientId === url.searchParams.get("patientId")),
      );
    else if (path === "/staff/booking-requests")
      data = requests.filter(
        (item) =>
          !url.searchParams.get("status") ||
          url.searchParams.get("status") === "all" ||
          item.effectiveStatus === url.searchParams.get("status"),
      );
    else if (/^\/staff\/booking-requests\/[^/]+$/.test(path))
      data = requests.find((item) => item.id === path.split("/")[3]);
    else if (path === "/staff/booking-requests/r1/approve") {
      requests = requests.map((item) =>
        item.id === "r1"
          ? {
              ...item,
              status: "approved",
              effectiveStatus: "approved",
              version: 4,
              appointmentId: "approved1",
              appointmentStatus: "scheduled",
              appointmentStartAt: "2026-10-14T09:00:00Z",
            }
          : item,
      );
      data = {
        outcome: "approved",
        appointment: {
          id: "approved1",
          patientId: "p2",
          startAt: "2026-10-14T09:00:00Z",
          status: "scheduled",
        },
      };
    } else if (path === "/staff/tasks")
      data = tasks.filter(
        (item) =>
          !url.searchParams.get("status") ||
          item.status === url.searchParams.get("status"),
      );
    else if (path === "/staff/tasks/followup")
      data = tasks.find((item) => item.id === "followup");
    else if (path === "/staff/tasks/followup/book") {
      tasks = tasks.map((item) =>
        item.id === "followup"
          ? {
              ...item,
              status: "completed",
              version: 3,
              activeAppointment: {
                id: "followup1",
                startAt: body.startAt,
                status: "scheduled",
              },
            }
          : item,
      );
      data = {
        task: tasks.find((item) => item.id === "followup"),
        appointment: {
          id: "followup1",
          patientId: "p1",
          startAt: body.startAt,
          status: "scheduled",
        },
      };
    } else if (path === "/staff/visits/v1/observations") {
      visit = {
        ...visit,
        version: visit.version + 1,
        readiness: { ...readiness, preparationStatus: "complete" },
      };
      data = visit;
    } else if (path === "/staff/reception/visits/v1/preparation")
      data = {
        visit,
        intake: {
          version: visit.version,
          chiefComplaint: "",
          observations: {},
          requirements: ["chiefComplaint", "weight"],
          fields: vitals,
          observationHistory: [],
        },
        payment: readiness.payment,
      };
    else if (path === "/staff/chat") data = [thread];
    else if (path === "/staff/chat/thread1") data = thread;
    else if (path === "/staff/chat/thread1/messages") {
      if (method === "POST") {
        messages.push({
          id: "message1",
          actorId: "reception-1",
          body: body.body,
          createdAt: "2026-10-13T06:00:00Z",
        });
        data = { id: "message1", patientId: "p1", guardianId: "g1" };
      } else data = messages;
    } else if (path === "/staff/register")
      data = { id: "register1", status: "open" };
    else if (path === "/staff/financial-summary")
      data = {
        chargedMinor: 30000,
        paidMinor: 0,
        outstandingMinor: 30000,
        creditMinor: 0,
      };
    else if (path === "/staff/vaccine-options")
      data = { vaccines: [], lots: [] };
    else return route.fallback();
    calls.push({
      path,
      method,
      body,
      key: request.headers()["idempotency-key"],
    });
    await route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": "false",
        "X-Page-Limit": "200",
        "X-Page-Offset": "0",
      },
    });
  });
  await page.goto("/staff/reception");
  await expect(page.locator(".reception-desk")).toBeVisible();
  return {
    ...fixture,
    calls,
    appointments: () => appointments,
    pendingRequests: () => requests,
    tasks: () => tasks,
  };
}

function app(page: Page, name: string) {
  return page
    .locator(".reception-app-cards")
    .getByRole("button", { name, exact: true });
}

test("all six approved applications are reachable with real pending badges", async ({
  page,
}) => {
  await conceptFixture(page);
  await expect(page.locator(".reception-app-cards > button")).toHaveCount(6);
  await expect(
    app(page, "طلبات أولياء الأمور").locator(".reception-app-count"),
  ).toHaveText("2");
  await expect(
    app(page, "مهام المساعدة").locator(".reception-app-count"),
  ).toHaveText("3");
  for (const [name, route, panel] of apps) {
    await app(page, name).click();
    await expect(page).toHaveURL(new RegExp(`/staff/${route}$`));
    await expect(app(page, name)).toHaveAttribute("aria-current", "page");
    await expect(page.locator(panel)).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`concept-${route}.png`),
      fullPage: true,
    });
  }
});

for (const theme of ["light", "dark"])
  test(`the approved split shows both stacked panels on mobile in ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await conceptFixture(page, { theme });
    const queue = page.locator(".reception-queue-panel"),
      bookings = page.locator(".reception-booking-panel");
    await expect(queue).toBeVisible();
    await expect(bookings).toBeVisible();
    const first = (await queue.boundingBox())!,
      second = (await bookings.boundingBox())!;
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`concept-mobile-${theme}.png`),
      fullPage: true,
    });
    await page
      .locator(".reception-view-buttons")
      .getByRole("button", { name: "الحجوزات فقط", exact: true })
      .click();
    await expect(bookings).toBeVisible();
    await expect(queue).toBeHidden();
  });

test("booking count follows the actual list and each row exposes review and cancellation", async ({
  page,
}) => {
  await conceptFixture(page);
  const bookings = page.locator(".reception-booking-panel");
  await expect(bookings.locator(".reception-panel-count")).toHaveText("2");
  const rows = bookings.locator(".reception-appointments-table tbody tr");
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    await expect(
      row.getByRole("button", { name: /مراجعة.*الحجز|مراجعة.*تعديل/ }),
    ).toBeVisible();
    await expect(
      row.getByRole("button", { name: /إلغاء.*(موعد|حجز)/ }),
    ).toBeVisible();
  }
  await bookings
    .getByRole("button", { name: /مراجعة.*الحجز|مراجعة.*تعديل/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("ليلى عمر");
  await expect(
    dialog.getByRole("button", { name: /حفظ.*(موعد|حجز)|تأكيد الحجز/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "حفظ الحضور", exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("concept-edit-booking.png"),
    fullPage: true,
  });
});

test("patient search opens one dialog with identity visit fee and preparation groups", async ({
  page,
}) => {
  await conceptFixture(page);
  await page
    .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
    .fill("سليم");
  await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
  const dialog = page.locator("#reception-registration-dialog");
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText("سليم أحمد");
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText("01000000001");
  await expect(dialog.locator(".registration-mode-choice")).toBeVisible();
  await expect(dialog.locator(".registration-visit-fields")).toBeVisible();
  await expect(dialog.getByLabel(/مصدر التسجيل.*الحجز/)).toBeVisible();
  await expect(dialog.getByLabel("ملاحظات", { exact: true })).toBeVisible();
  await expect(dialog.locator(".registration-price")).toBeVisible();
  const payment = dialog.getByRole("combobox", {
    name: "تسجيل الدفع",
    exact: true,
  });
  await expect(payment).toBeVisible();
  await expect(payment.locator("option")).toHaveText([
    "غير مدفوع",
    "كاش",
    "تحويل",
  ]);
  await expect(dialog.locator(".registration-intake-details")).toBeVisible();
  await expect(dialog.locator(".registration-results-details")).toBeVisible();
  await dialog.locator(".registration-intake-details > summary").click();
  await expect(dialog.getByLabel(/الشكوى الرئيسية/)).toBeVisible();
  await expect(dialog.getByLabel(/الوزن/)).toBeVisible();
  await dialog.locator(".registration-results-details > summary").click();
  await expect(
    dialog.locator('.registration-results-details input[type="file"]'),
  ).toHaveAttribute("multiple", "");
  await page.screenshot({
    path: test.info().outputPath("concept-registration-today.png"),
    fullPage: true,
  });
});

for (const width of [390, 1024])
  for (const theme of ["light", "dark"])
    test(`transfer choices remain usable at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await conceptFixture(page, { theme });
      await page
        .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
        .fill("سليم");
      await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
      const dialog = page.locator("#reception-registration-dialog");
      await dialog
        .getByRole("combobox", { name: "تسجيل الدفع", exact: true })
        .selectOption("transfer");
      const transfer = dialog.getByRole("combobox", {
        name: "نوع التحويل",
        exact: true,
      });
      await expect(transfer).toBeVisible();
      await expect(transfer.locator("option")).toHaveText([
        "انستاباى",
        "محفظة الكترونية",
      ]);
      await transfer.selectOption("wallet");
      await expect(transfer).toHaveValue("wallet");
      await expect(
        dialog.getByLabel("سبب التأخر عن الموعد", { exact: true }),
      ).toHaveCount(0);
      await transfer.scrollIntoViewIfNeeded();
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await dialog.screenshot({
        path: `../.local/reception-fee-options-20261015/transfer-${width}-${theme}.png`,
      });
    });

test("new patient opens demographics without a visit or identity-status selector", async ({
  page,
}) => {
  await conceptFixture(page);
  await page.getByRole("button", { name: "مريض جديد", exact: true }).click();
  const dialog = page.locator("#reception-registration-dialog");
  await expect(dialog.getByLabel("الاسم", { exact: true })).toBeVisible();
  await expect(
    dialog.getByLabel("تاريخ الميلاد", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByLabel("النوع", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("الهاتف", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("العنوان", { exact: true })).toBeVisible();
  await expect(dialog.locator(".registration-new-fields")).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "تسجيل مريض", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.locator('[name="temporary"], [name="identityReason"]'),
  ).toHaveCount(0);
  await expect(
    dialog.locator(
      ".registration-mode-choice, .registration-visit-fields, .registration-price",
    ),
  ).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("concept-new-patient.png"),
    fullPage: true,
  });
});

test("guardian review approves the original request and updates its pending badge", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  await app(page, "طلبات أولياء الأمور").click();
  await page
    .locator(".booking-review")
    .getByRole("button", { name: /مراجعة.*(طلب|حجز)/ })
    .first()
    .click();
  const dialog = page.locator("#reception-booking-request-dialog");
  await expect(dialog).toContainText("ليلى عمر");
  await expect(dialog).toContainText("عمر ليلى");
  await expect(dialog).toContainText("مراجعة الحرارة");
  await expect(dialog.locator(".booking-request-summary")).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-guardian-review.png"),
    fullPage: true,
  });
  await dialog
    .getByRole("button", { name: /اعتماد.*الحجز|تأكيد.*الحجز|موافقة.*الطلب/ })
    .click();
  await expect
    .poll(
      () =>
        fixture.calls.filter(
          (call) =>
            call.path === "/staff/booking-requests/r1/approve" &&
            call.method === "POST",
        ).length,
    )
    .toBe(1);
  const approval = fixture.calls.find(
    (call) => call.path === "/staff/booking-requests/r1/approve",
  )!;
  expect(approval.body.version).toBe(3);
  expect(approval.key).toBeTruthy();
  await expect(dialog).toHaveCount(0);
  await expect(
    app(page, "طلبات أولياء الأمور").locator(".reception-app-count"),
  ).toHaveText("1");
});

test("doctor followup books through the task command and refreshes task count", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  await app(page, "مهام المساعدة").click();
  await page
    .locator(".assistant-tasks")
    .getByRole("button", { name: /حجز.*(متابعة|إعادة)/ })
    .first()
    .click();
  const dialog = page.locator("#reception-followup-dialog");
  await expect(dialog).toContainText("سليم أحمد");
  await expect(dialog).toContainText("مراجعة التنفس");
  await expect(
    dialog.getByRole("combobox", { name: "نوع الزيارة", exact: true }),
  ).toHaveValue("review");
  await dialog
    .getByRole("combobox", { name: "نوع الزيارة", exact: true })
    .selectOption("review");
  await dialog
    .getByRole("combobox", { name: "الوقت المتاح", exact: true })
    .selectOption("2026-10-14T09:00:00Z");
  await page.screenshot({
    path: test.info().outputPath("concept-doctor-followup.png"),
    fullPage: true,
  });
  await dialog
    .getByRole("button", { name: "تأكيد حجز المتابعة", exact: true })
    .click();
  await expect
    .poll(
      () =>
        fixture.calls.filter(
          (call) =>
            call.path === "/staff/tasks/followup/book" &&
            call.method === "POST",
        ).length,
    )
    .toBe(1);
  const booked = fixture.calls.find(
    (call) => call.path === "/staff/tasks/followup/book",
  )!;
  expect(booked.body.version).toBe(2);
  expect(booked.key).toBeTruthy();
  expect(
    fixture.mutations.filter(
      (call) =>
        call.path.endsWith("/staff/appointments") && call.method === "POST",
    ),
  ).toHaveLength(0);
  await expect(
    app(page, "مهام المساعدة").locator(".reception-app-count"),
  ).toHaveText("2");
});

test("patient file overview contains all four approved information groups", async ({
  page,
}) => {
  await conceptFixture(page);
  await app(page, "ملفات المرضى").click();
  await page
    .locator(".patient-file")
    .getByRole("combobox", { name: "ابحث عن ملف المريض", exact: true })
    .fill("سليم");
  await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
  for (const group of [
    "البيانات الأساسية والأسرة",
    "الزيارات والمواعيد",
    "ملف سريري حسب صلاحية الحساب",
    "الحساب المالي",
  ])
    await expect(
      page
        .locator(".reception-file-overview")
        .getByText(group, { exact: true }),
    ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-patient-overview.png"),
    fullPage: true,
  });
});

test("family composer sends into the selected linked thread", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  await app(page, "رسائل العائلات").click();
  await page
    .locator(".family-messages")
    .getByRole("button", { name: /محادثة أسرة سليم أحمد/ })
    .click();
  const composer = page.locator(".family-message-composer");
  await expect(composer).toBeVisible();
  await composer.locator("textarea").fill("تأكيد موعد الإعادة للأسرة المصطنعة");
  await composer.getByRole("button", { name: /إرسال/ }).click();
  await expect
    .poll(
      () =>
        fixture.calls.filter(
          (call) =>
            call.path === "/staff/chat/thread1/messages" &&
            call.method === "POST",
        ).length,
    )
    .toBe(1);
  const sent = fixture.calls.find(
    (call) =>
      call.path === "/staff/chat/thread1/messages" && call.method === "POST",
  )!;
  expect(sent.body.body).toBe("تأكيد موعد الإعادة للأسرة المصطنعة");
  expect(sent.key).toBeTruthy();
  await expect(
    page
      .locator(".family-messages")
      .getByText("تأكيد موعد الإعادة للأسرة المصطنعة", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-family-message.png"),
    fullPage: true,
  });
});

test("merge exposes source reference and documented reason without submitting a merge", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  await app(page, "دمج المرضى").click();
  const panel = page.locator(".patient-merge");
  await expect(panel.locator(".reception-merge-files")).toBeVisible();
  await expect(
    panel.getByRole("group", { name: "الملف المصدر", exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByRole("group", { name: "الملف المرجعي", exact: true }),
  ).toBeVisible();
  await expect(panel.getByLabel(/سبب الدمج/)).toBeVisible();
  expect(
    fixture.mutations.filter((call) => call.path.includes("merge")),
  ).toHaveLength(0);
});

test("pending badges never issue protected list reads for a queue-only account", async ({
  page,
}) => {
  const fixture = await conceptFixture(page, { permissions: ["queue.read"] });
  await expect(page.locator(".reception-app-cards > button")).toHaveCount(1);
  await expect(page.locator(".reception-app-count")).toHaveCount(0);
  expect(
    fixture.calls.filter((call) => /booking-requests|\/tasks/.test(call.path)),
  ).toHaveLength(0);
  expect(
    fixture.requests.filter((path) => /booking-requests|\/tasks/.test(path)),
  ).toHaveLength(0);
});

test("future booking exposes date slots and notes while hiding today's intake", async ({
  page,
}) => {
  await conceptFixture(page);
  await page
    .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
    .fill("سليم");
  await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
  const dialog = page.locator("#reception-registration-dialog");
  await dialog
    .locator(".registration-mode-choice")
    .getByRole("button", { name: "حجز موعد", exact: true })
    .click();
  await dialog
    .getByRole("combobox", { name: "نوع الزيارة", exact: true })
    .selectOption("exam");
  await expect(
    dialog.locator('.registration-visit-fields input[type="date"]'),
  ).toBeVisible();
  const slot = dialog.getByRole("combobox", { name: "الميعاد", exact: true });
  await expect(slot).toBeVisible();
  await expect(
    slot.locator('option[value="2026-10-14T09:00:00Z"]'),
  ).toHaveCount(1);
  await expect(dialog.getByLabel("ملاحظات", { exact: true })).toBeVisible();
  await expect(dialog.locator(".registration-intake-details")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "تأكيد الحجز", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-future-booking.png"),
    fullPage: true,
  });
});

test("expected arrival stays pinned to the original appointment and child", async ({
  page,
}) => {
  await conceptFixture(page);
  const row = page
    .locator(".reception-queue-table tbody tr")
    .filter({ hasText: "ليلى عمر" });
  await row
    .getByRole("button", { name: "إثبات حضور ومراجعة", exact: true })
    .click();
  const dialog = page.locator("#reception-registration-dialog");
  await expect(
    dialog.locator(".reception-registration-identity"),
  ).toContainText("ليلى عمر");
  await expect(
    dialog
      .locator(".registration-mode-choice")
      .getByRole("button", { name: "زيارة اليوم", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    dialog
      .locator(".registration-mode-choice")
      .getByRole("button", { name: "حجز موعد", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("combobox", { name: "نوع الزيارة", exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByLabel("الدور", { exact: true })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-expected-arrival.png"),
    fullPage: true,
  });
});

test("preparation opens intake payment and results groups and saves the original visit", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  const row = page
    .locator(".reception-queue-table tbody tr")
    .filter({ hasText: "سليم أحمد" });
  await row
    .getByRole("button", { name: "استكمال قبل الكشف", exact: true })
    .click();
  const dialog = page.locator("#reception-preparation-dialog");
  await expect(dialog).toContainText("سليم أحمد");
  await expect(
    dialog.locator(".reception-preparation-registration"),
  ).toHaveAttribute("open", "");
  await expect(dialog.locator(".reception-preparation-queue")).toHaveAttribute(
    "open",
    "",
  );
  for (const label of ["نوع الزيارة", "الأولوية", "المصدر", "الموضع في الدور"])
    await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
  const registrationSource = dialog.getByRole("combobox", {
    name: "المصدر",
    exact: true,
  });
  await expect(registrationSource).toHaveValue("staff");
  await expect(registrationSource.locator("option:checked")).toHaveText(
    "الاستقبال",
  );
  await expect(
    dialog.getByLabel("المبلغ المعدود", { exact: true }),
  ).toBeHidden();
  const primarySave = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "حفظ التجهيز", exact: true });
  await expect(primarySave).toHaveAttribute("form", "reception-intake-v1");
  const intake = dialog.locator("details").filter({
    has: page.locator("summary", { hasText: "الشكوى والبيانات قبل الكشف" }),
  });
  await expect(intake).toHaveAttribute("open", "");
  await expect(
    dialog.getByLabel("الشكوى الرئيسية", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByLabel("الشكوى الرئيسية", { exact: true })
    .fill("شكوى مصطنعة قبل الكشف");
  await dialog.locator('input[name="weight"]').fill("17.2");
  await expect(
    dialog.getByRole("combobox", { name: "تسجيل الدفع", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "التحصيل والتسوية", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.locator("summary").filter({ hasText: "نتائج الفحوصات والمرفقات" }),
  ).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("concept-preparation.png"),
    fullPage: true,
  });
  await primarySave.click();
  await expect
    .poll(
      () =>
        fixture.calls.filter(
          (call) =>
            call.path === "/staff/visits/v1/observations" &&
            call.method === "POST",
        ).length,
    )
    .toBe(1);
  const saved = fixture.calls.find(
    (call) => call.path === "/staff/visits/v1/observations",
  )!;
  expect(saved.body).toMatchObject({
    version: 4,
    chiefComplaint: "شكوى مصطنعة قبل الكشف",
    observations: { weight: { value: 17.2, unit: "kg" } },
  });
  expect(saved.key).toBeTruthy();
});

test("booking cancellation documents reason and preserves appointment version", async ({
  page,
}) => {
  const fixture = await conceptFixture(page);
  const row = page
    .locator(".reception-appointments-table tbody tr")
    .filter({ hasText: "ليلى عمر" });
  await row.getByRole("button", { name: "إلغاء الموعد", exact: true }).click();
  const dialog = page.locator("#reception-cancel-booking-dialog");
  await expect(dialog).toContainText("ليلى عمر");
  const save = dialog.getByRole("button", {
    name: "تأكيد إلغاء الموعد",
    exact: true,
  });
  await expect(save).toBeDisabled();
  await dialog
    .getByLabel("سبب إلغاء الموعد", { exact: true })
    .fill("طلب ولي الأمر تغيير يوم الزيارة");
  await page.screenshot({
    path: test.info().outputPath("concept-cancel-booking.png"),
    fullPage: true,
  });
  await save.click();
  await expect
    .poll(
      () =>
        fixture.calls.filter(
          (call) =>
            call.path === "/staff/appointments/a2/cancel" &&
            call.method === "POST",
        ).length,
    )
    .toBe(1);
  const cancelled = fixture.calls.find(
    (call) => call.path === "/staff/appointments/a2/cancel",
  )!;
  expect(cancelled.body).toEqual({
    version: 3,
    reason: "طلب ولي الأمر تغيير يوم الزيارة",
  });
  expect(cancelled.key).toBeTruthy();
  await expect(dialog).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "إلغاء الموعد", exact: true }),
  ).toHaveCount(0);
});

const captureStates = [
  "desk",
  "requests",
  "tasks",
  "patients",
  "merge",
  "messages",
  "new-patient",
  "today",
  "future",
  "prepare",
  "arrive",
  "review",
  "followup",
  "edit",
] as const;

async function openCaptureState(
  page: Page,
  state: (typeof captureStates)[number],
) {
  const tab = {
    desk: "مكتب حجز وتسجيل",
    requests: "طلبات أولياء الأمور",
    tasks: "مهام المساعدة",
    patients: "ملفات المرضى",
    merge: "دمج المرضى",
    messages: "رسائل العائلات",
  };
  if (state in tab) await app(page, tab[state as keyof typeof tab]).click();
  if (state === "patients") {
    await page
      .locator(".patient-file")
      .getByRole("combobox", { name: "ابحث عن ملف المريض", exact: true })
      .fill("سليم");
    await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
    await expect(page.locator(".reception-file-overview")).toBeVisible();
  }
  if (state === "merge") {
    const source = page.getByRole("group", {
      name: "الملف المصدر",
      exact: true,
    });
    await source.getByRole("combobox").fill("سليم");
    await source.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
  }
  if (state === "messages")
    await page
      .locator(".family-messages")
      .getByRole("button", { name: /محادثة أسرة سليم أحمد/ })
      .click();
  if (state === "new-patient")
    await page.getByRole("button", { name: "مريض جديد", exact: true }).click();
  if (state === "today" || state === "future") {
    await page
      .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
      .fill("سليم");
    await page.getByRole("option").filter({ hasText: "سليم أحمد" }).click();
    await expect(page.locator("#reception-registration-dialog")).toBeVisible();
    if (state === "future") {
      await page
        .locator(".registration-mode-choice")
        .getByRole("button", { name: "حجز موعد", exact: true })
        .click();
      await page
        .locator('.registration-visit-fields input[type="date"]')
        .fill("2026-10-14");
      await page
        .getByRole("dialog")
        .getByRole("combobox", { name: "الميعاد", exact: true })
        .selectOption("2026-10-14T09:00:00Z");
      await expect(
        page.getByRole("dialog").getByRole("button", {
          name: "تأكيد الحجز",
          exact: true,
        }),
      ).toBeEnabled();
    }
  }
  if (state === "prepare")
    await page
      .locator(".reception-queue-table tbody tr")
      .filter({ hasText: "سليم أحمد" })
      .getByRole("button", { name: "استكمال قبل الكشف", exact: true })
      .click();
  if (state === "arrive")
    await page
      .locator(".reception-queue-table tbody tr")
      .filter({ hasText: "ليلى عمر" })
      .getByRole("button", { name: "إثبات حضور ومراجعة", exact: true })
      .click();
  if (state === "review") {
    await app(page, "طلبات أولياء الأمور").click();
    await page
      .locator(".booking-review")
      .getByRole("button", { name: /مراجعة.*(طلب|حجز)/ })
      .first()
      .click();
  }
  if (state === "followup") {
    await app(page, "مهام المساعدة").click();
    await page
      .locator(".assistant-tasks")
      .getByRole("button", { name: /حجز.*(متابعة|إعادة)/ })
      .first()
      .click();
  }
  if (state === "edit")
    await page
      .locator(".reception-booking-panel")
      .getByRole("button", { name: /مراجعة.*الحجز|مراجعة.*تعديل/ })
      .first()
      .click();
}

test.describe("complete reference captures", () => {
  for (const width of [1024, 390])
    for (const theme of ["light", "dark"])
      for (const state of captureStates)
        test(`${state} at ${width}px ${theme}`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          const pageErrors: string[] = [];
          page.on("pageerror", (error) => pageErrors.push(error.message));
          await conceptFixture(page, { theme });
          await expect(
            app(page, "طلبات أولياء الأمور").locator(".reception-app-count"),
          ).toHaveText("2");
          await expect(
            app(page, "مهام المساعدة").locator(".reception-app-count"),
          ).toHaveText("3");
          await openCaptureState(page, state);
          const application = (
            Object.keys({
              desk: 1,
              requests: 1,
              tasks: 1,
              patients: 1,
              merge: 1,
              messages: 1,
            }) as string[]
          ).includes(state);
          const surface = application
            ? state === "desk"
              ? page.locator(".reception-desk")
              : page.locator(".reception-app-page")
            : page.getByRole("dialog");
          await expect(surface).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          const output = resolve(
            process.cwd(),
            "../.local/reception-complete-implementation",
          );
          await mkdir(output, { recursive: true });
          const name = `implementation-${state}-${width}-${theme}`;
          const file = join(output, `${name}.png`),
            contentFile = join(output, `${name}-content.png`);
          const surfaceBounds = await surface.boundingBox();
          const visibleText = await surface.innerText();
          await page.screenshot({ path: file, fullPage: true });
          const headerVisibility = await page.addStyleTag({
            content: ".system-header{visibility:hidden!important}",
          });
          await surface.screenshot({ path: contentFile });
          const scrolling = await surface.evaluate((surface) => {
            const areas = [
              surface,
              ...surface.querySelectorAll<HTMLElement>("*"),
            ].filter((element) => {
              const overflow = getComputedStyle(element).overflowY;
              return (
                ["auto", "scroll"].includes(overflow) &&
                element.scrollHeight > element.clientHeight + 2
              );
            });
            for (const area of areas) area.scrollTop = area.scrollHeight;
            return areas.length;
          });
          const bottomFile = scrolling
            ? join(output, `${name}-bottom.png`)
            : null;
          if (bottomFile) {
            await surface.screenshot({ path: bottomFile });
            await surface.evaluate((surface) => {
              for (const area of [
                surface,
                ...surface.querySelectorAll<HTMLElement>("*"),
              ])
                area.scrollTop = 0;
            });
          }
          await headerVisibility.evaluate((style) => style.remove());
          const geometry = await page.evaluate(() => ({
            viewport: { width: innerWidth, height: innerHeight },
            scrollWidth: document.documentElement.scrollWidth,
            pageHeight: document.documentElement.scrollHeight,
          }));
          const map = {
            state,
            width,
            theme,
            file,
            contentFile,
            bottomFile,
            regionCaptureHidesSharedHeaderOnly: true,
            sourceFile: resolve(
              process.cwd(),
              `../.local/reception-complete-reference/reference-${state}-${width}-${theme}.png`,
            ),
            surfaceBounds,
            retainedFullPage: false,
            visibleText,
            dialogCount: await page.getByRole("dialog").count(),
            pageErrors,
            ...geometry,
          };
          await writeFile(
            join(output, `${name}.json`),
            JSON.stringify(map, null, 2),
            "utf8",
          );
          expect(pageErrors).toEqual([]);
          expect(geometry.scrollWidth).toBeLessThanOrEqual(width);
        });
});
