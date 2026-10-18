import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const password = "Synthetic-E2E-Password-2026!";
const username = "e2e.physician";
const type = "e2e-reception";
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
async function get(request: APIRequestContext, path: string) {
  const response = await request.get("/api/v1" + path);
  expect(response.ok(), path + " " + (await response.text())).toBeTruthy();
  return (await response.json()).data;
}
async function command(
  request: APIRequestContext,
  path: string,
  body: unknown,
  csrf = "",
  key = crypto.randomUUID(),
  method = "POST",
) {
  const response = await request.fetch("/api/v1" + path, {
    method,
    data: body,
    headers: { "Idempotency-Key": key, "X-CSRF-Token": csrf },
  });
  expect(response.ok(), path + " " + (await response.text())).toBeTruthy();
  return (await response.json()).data;
}
async function denied(
  request: APIRequestContext,
  path: string,
  body: unknown,
  csrf: string,
  expected: number,
) {
  const response = await request.post("/api/v1" + path, {
    data: body,
    headers: { "Idempotency-Key": crypto.randomUUID(), "X-CSRF-Token": csrf },
  });
  expect(response.status(), await response.text()).toBe(expected);
  return (await response.json()).error.code;
}
async function slots(request: APIRequestContext, day: string) {
  return get(
    request,
    `/staff/appointments/slots?day=${day}&visitType=${type}&priority=normal`,
  );
}
test("reception journey covers request approval arrival preparation room and followup", async ({
  request,
  browser,
}, info) => {
  test.setTimeout(300000);
  const manifestPath = process.env.PRAXISRX_RECEPTION_MANIFEST;
  expect(
    manifestPath,
    "A fresh owned engine manifest is required before fixture writes",
  ).toBeTruthy();
  const manifest = JSON.parse(await readFile(manifestPath!, "utf8"));
  expect(manifest.engine).toBe(info.project.name);
  expect(info.project.use.baseURL).toBe("http://127.0.0.1:8080");
  expect(manifest.origin).toBe(info.project.use.baseURL);
  expect(sha(await readFile(manifest.executable))).toBe(
    manifest.executableSHA256,
  );
  for (const asset of Object.keys(manifest.dist).filter(
    (p) => p === "index.html" || /assets\/index-.*\.(js|css)$/.test(p),
  )) {
    const response = await request.get(
      "/" + (asset === "index.html" ? "" : asset),
    );
    expect(response.ok()).toBeTruthy();
    expect(sha(await response.body()), "Actual embedded asset " + asset).toBe(
      manifest.dist[asset],
    );
  }
  const setup = await get(request, "/setup");
  expect(setup.development).toBe(true);
  if (setup.required)
    await command(request, "/setup", {
      username,
      password,
      doctorName: "طبيب قبول الاستقبال المصطنع",
      clinic: {
        nameAr: "عيادة قبول مصطنعة",
        nameEn: "Synthetic test clinic",
        specialtyAr: "طب الأطفال",
        specialtyEn: "Pediatrics",
        address: "عنوان اختبار مصطنع",
        addressEn: "Synthetic isolated development address",
        phone: "01000000000",
      },
      schedule: {
        opens: "00:00",
        closes: "23:55",
        days: [0, 1, 2, 3, 4, 5, 6],
        visitTypes: [],
      },
    });
  const owner = await command(request, "/staff/auth/login", {
    username,
    password,
  });
  const settings = await get(request, "/staff/settings");
  expect(settings.clinic.nameEn).toBe("Synthetic test clinic");
  if (!settings.schedule.visitTypes.some((v: any) => v.id === type))
    await command(
      request,
      "/staff/settings/schedule",
      {
        version: settings._versions.schedule,
        value: {
          ...settings.schedule,
          visitTypes: [
            ...settings.schedule.visitTypes,
            {
              id: type,
              nameAr: "كشف أطفال",
              nameEn: "Pediatric examination",
              durationMinutes: 5,
              priceMinor: 25000,
              urgentPriceMinor: 35000,
              enabled: true,
            },
          ],
        },
      },
      owner.csrf,
      crypto.randomUUID(),
      "PUT",
    );
  const initialDay = await get(request, "/staff/reception/day");
  expect(initialDay.room).toBeNull();
  const today = initialDay.day;
  const tomorrow = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.parse(initialDay.nextDayAt) + 12 * 3600000));
  const nonce = `${info.project.name}.${Date.now()}`;
  const patient = await command(
    request,
    "/staff/patients",
    {
      name: "مريم أحمد عبد الرحمن " + nonce,
      dob: "2023-05-01",
      gender: "female",
      phone: "010" + String(Date.now()).slice(-8),
      address: "عنوان مصطنع طويل لاختبار عرض البيانات",
      guardians: [],
      contacts: [],
      temporary: false,
      identityReason: "",
    },
    owner.csrf,
  );
  const policies = await get(request, "/public/policies");
  const guardianContext = await browser.newContext({
    baseURL: String(info.project.use.baseURL),
    serviceWorkers: "block",
  });
  const guardian = await command(
    guardianContext.request,
    "/guardian/auth/register",
    {
      username: "e2e.reception.guardian." + nonce,
      password,
      name: "والدة مريم للاختبار",
      phone: patient.phone,
      identity: "SYNTHETIC-" + nonce,
      address: "عنوان ولي أمر مصطنع",
      policyIds: policies
        .filter((p: any) => p.language === "ar")
        .map((p: any) => p.id),
    },
  );
  const available = await slots(request, today);
  expect(available.length).toBeGreaterThan(3);
  const proof = await command(
    request,
    "/staff/visits",
    {
      patientId: patient.id,
      slotAt: available[0].startAt,
      visitType: type,
      priority: "normal",
      chiefComplaint: "إثبات حضور مصطنع للتحقق من العلاقة",
      observations: {},
    },
    owner.csrf,
  );
  await command(
    request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      patientId: patient.id,
      visitId: proof.id,
      inPerson: true,
      relationship: "parent",
      evidenceNote: "Actual attended synthetic proof reviewed in person",
    },
    owner.csrf,
  );
  await command(
    request,
    `/staff/visits/${proof.id}/cancel`,
    {
      version: proof.version,
      reason: "End owned synthetic relationship-proof attendance",
    },
    owner.csrf,
  );
  const oldCharge = (
    await get(request, `/staff/charges?patientId=${patient.id}`)
  ).find((c: any) => c.visitId === proof.id);
  expect(oldCharge.outstandingMinor).toBe(25000);
  const users = [
    {
      label: "desk",
      permissions: [
        "patients.read",
        "patients.register",
        "guardians.manage",
        "appointments.manage",
        "appointments.review",
        "queue.read",
        "queue.manage",
        "visits.intake",
        "tasks.manage",
        "payments.record",
        "payments.verify",
        "refunds.request",
        "chat.use",
        "attachments.upload",
        "results.capture",
      ],
    },
    { label: "queue", permissions: ["queue.read", "queue.manage"] },
    { label: "booking", permissions: ["patients.read", "appointments.manage"] },
    { label: "review", permissions: ["patients.read", "appointments.review"] },
  ];
  const sessions: Record<string, any> = {};
  for (const user of users) {
    const login = "e2e.reception." + user.label + "." + nonce;
    await command(
      request,
      "/staff/users",
      {
        portal: "staff",
        workspaceRole: "assistant",
        username: login,
        name: "موظف اختبار " + user.label,
        password,
        temporary: false,
        permissions: user.permissions,
      },
      owner.csrf,
    );
    const context = await browser.newContext({
      baseURL: String(info.project.use.baseURL),
      serviceWorkers: "block",
    });
    await context.addInitScript(() => {
      localStorage.setItem("praxisrx-language", "en");
      localStorage.setItem("praxisrx-theme", "light");
    });
    const auth = await command(context.request, "/staff/auth/login", {
      username: login,
      password,
    });
    sessions[user.label] = { context, auth, page: await context.newPage() };
  }
  const { page: desk, context: deskContext, auth: secretary } = sessions.desk;
  async function captureActualViews() {
    const captures: any[] = [];
    const context = await browser.newContext({
      baseURL: String(info.project.use.baseURL),
      serviceWorkers: "block",
      storageState: await deskContext.storageState(),
    });
    const view = await context.newPage();
    await view.goto("/staff/reception");
    for (const language of ["ar", "en"])
      for (const theme of ["light", "dark"]) {
        await view.evaluate(
          ({ language, theme }) => {
            localStorage.setItem("praxisrx-language", language);
            localStorage.setItem("praxisrx-theme", theme);
          },
          { language, theme },
        );
        for (const width of [320, 390, 736, 1024]) {
          await view.setViewportSize({ width, height: 900 });
          await view.reload();
          await expect(view.locator("html")).toHaveAttribute(
            "dir",
            language === "ar" ? "rtl" : "ltr",
          );
          await expect(view.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await expect(view.locator(".reception-app-cards")).toHaveCount(0);
          await expect(view.locator(".sidebar")).toHaveCount(0);
          await expect(
            view
              .locator(".reception-queue-panel")
              .getByText(patient.name, { exact: true }),
          ).toBeVisible();
          expect(
            await view.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
          const file = `actual-reception-${language}-${theme}-${width}.png`;
          await view.screenshot({
            path: resolve(manifest.evidence, file),
            fullPage: true,
          });
          captures.push({
            language,
            theme,
            width,
            file,
            patientId: patient.id,
            visitId: arrival.id,
            actualHTTPOrigin: manifest.origin,
          });
        }
      }
    await context.close();
    await writeFile(
      resolve(manifest.evidence, "actual-views.json"),
      JSON.stringify(captures, null, 2),
    );
  }
  const observer = sessions.queue.page;
  const frames: { at: number; payload: string }[] = [];
  observer.on("websocket", (socket: any) =>
    socket.on("framereceived", (event: any) =>
      frames.push({ at: Date.now(), payload: String(event.payload) }),
    ),
  );
  await Promise.all([
    desk.goto("/staff/reception"),
    observer.goto("/staff/reception"),
    sessions.booking.page.goto("/staff/reception"),
    sessions.review.page.goto("/staff/booking-review"),
  ]);
  await expect(desk.locator(".reception-app-cards")).toHaveCount(0);
  await expect(desk.locator(".sidebar")).toHaveCount(0);
  await expect(
    observer.getByRole("button", { name: "Register booking", exact: true }),
  ).toHaveCount(0);
  await expect(
    sessions.booking.page.getByRole("button", {
      name: "Register arrival",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(
    (
      await sessions.queue.context.request.get("/api/v1/staff/appointments")
    ).status(),
  ).toBe(403);
  expect(
    (
      await sessions.booking.context.request.get("/api/v1/staff/reception/day")
    ).status(),
  ).toBe(403);
  const candidate = (await slots(request, today)).find(
    (s: any) => Date.parse(s.startAt) > Date.now() + 15 * 60000,
  );
  expect(candidate).toBeTruthy();
  const requestedBody = {
    patientId: patient.id,
    startAt: candidate.startAt,
    visitType: type,
    priority: "normal",
    chiefComplaint: "كحة خفيفة منذ يومين",
    notes: "طلب مصطنع من البوابة",
  };
  const requestKey = crypto.randomUUID();
  const requested = await command(
    guardianContext.request,
    "/guardian/booking-requests",
    requestedBody,
    guardian.csrf,
    requestKey,
  );
  expect(requested.status).toBe("pending");
  const repeatedRequest = await command(
    guardianContext.request,
    "/guardian/booking-requests",
    requestedBody,
    guardian.csrf,
    requestKey,
  );
  expect(repeatedRequest.id).toBe(requested.id);
  expect(
    (await slots(request, today)).some(
      (s: any) => s.startAt === candidate.startAt,
    ),
  ).toBeTruthy();
  expect(
    (
      await get(
        request,
        `/staff/appointments?patientId=${patient.id}&status=all`,
      )
    ).filter((a: any) => a.status === "scheduled"),
  ).toHaveLength(0);
  await expect(sessions.review.page).toHaveURL(/\/staff\/patient-file$/);
  await expect(sessions.review.page.locator(".booking-review")).toHaveCount(0);
  expect(
    (
      await get(sessions.review.context.request, "/staff/booking-requests")
    ).some(
      (item: any) => item.id === requested.id && item.status === "pending",
    ),
  ).toBe(true);
  await denied(
    sessions.review.context.request,
    `/staff/booking-requests/${requested.id}/approve`,
    { version: requested.version, reason: "Review-only authority" },
    sessions.review.auth.csrf,
    403,
  );
  expect(
    (
      await sessions.review.context.request.get(
        `/api/v1/staff/charges?patientId=${patient.id}`,
      )
    ).status(),
  ).toBe(403);
  const approvalKey = crypto.randomUUID();
  const decisionBody = {
    version: requested.version,
    reason: "Reception confirmed available time",
  };
  const approved = await command(
    deskContext.request,
    `/staff/booking-requests/${requested.id}/approve`,
    decisionBody,
    secretary.csrf,
    approvalKey,
  );
  expect(
    (
      await command(
        deskContext.request,
        `/staff/booking-requests/${requested.id}/approve`,
        decisionBody,
        secretary.csrf,
        approvalKey,
      )
    ).id,
  ).toBe(approved.id);
  const actualRequest = await get(
    request,
    `/staff/booking-requests/${requested.id}`,
  );
  expect(actualRequest.status).toBe("approved");
  const appointmentId = actualRequest.appointmentId;
  expect(appointmentId).toBeTruthy();
  await expect(
    observer.getByRole("button", { name: patient.name, exact: true }),
  ).toBeVisible();
  const beforeArrivalAt = Date.now();
  const arrivedBody = {
    patientId: patient.id,
    appointmentId,
    appointmentVersion: 1,
    chiefComplaint: "",
    observations: {},
  };
  const arrivalKey = crypto.randomUUID();
  const arrival = await command(
    deskContext.request,
    "/staff/visits",
    arrivedBody,
    secretary.csrf,
    arrivalKey,
  );
  expect(
    (
      await command(
        deskContext.request,
        "/staff/visits",
        arrivedBody,
        secretary.csrf,
        arrivalKey,
      )
    ).id,
  ).toBe(arrival.id);
  expect(arrival.patientId).toBe(patient.id);
  expect(arrival.appointmentId).toBe(appointmentId);
  const actualVisits = await get(
    request,
    `/staff/visits?patientId=${patient.id}`,
  );
  expect(
    actualVisits.filter((v: any) => v.appointmentId === appointmentId),
  ).toHaveLength(1);
  const prepPath = `/staff/reception/visits/${arrival.id}/preparation`;
  let prep = await get(deskContext.request, prepPath);
  expect(prep.intake.chiefComplaint).toBe(requestedBody.chiefComplaint);
  expect(prep.payment.outstandingMinor).toBe(25000);
  await expect(
    observer
      .locator(".reception-queue-table tbody tr")
      .filter({ hasText: patient.name }),
  ).toContainText("Waiting");
  await expect
    .poll(() =>
      frames.some(
        (f) =>
          f.at >= beforeArrivalAt &&
          /visit|reception|appointments/.test(f.payload),
      ),
    )
    .toBeTruthy();
  expect(
    await denied(
      deskContext.request,
      `/staff/visits/${arrival.id}/room-entry`,
      { version: prep.visit.version },
      secretary.csrf,
      409,
    ),
  ).toBeTruthy();
  const measuredAt = new Date().toISOString();
  await command(
    deskContext.request,
    `/staff/visits/${arrival.id}/observations`,
    {
      version: prep.visit.version,
      chiefComplaint: requestedBody.chiefComplaint,
      observations: { weight: { value: 14, unit: "kg", measuredAt } },
      reason: "Reviewed guardian complaint; partial measurements",
    },
    secretary.csrf,
  );
  prep = await get(deskContext.request, prepPath);
  expect(prep.visit.readiness.preparationStatus).toBe("incomplete");
  await command(
    deskContext.request,
    "/staff/register/open",
    { openingMinor: 0 },
    secretary.csrf,
  );
  const cashKey = crypto.randomUUID();
  const cashBody = {
    patientId: patient.id,
    visitId: arrival.id,
    amountMinor: 25000,
    reference: "Synthetic visit-specific receipt " + nonce,
  };
  const cash = await command(
    deskContext.request,
    "/staff/payments/cash",
    cashBody,
    secretary.csrf,
    cashKey,
  );
  expect(
    (
      await command(
        deskContext.request,
        "/staff/payments/cash",
        cashBody,
        secretary.csrf,
        cashKey,
      )
    ).id,
  ).toBe(cash.id);
  prep = await get(deskContext.request, prepPath);
  expect(prep.payment.settled).toBe(true);
  const charges = await get(
    deskContext.request,
    `/staff/charges?patientId=${patient.id}`,
  );
  expect(charges.find((c: any) => c.id === oldCharge.id).outstandingMinor).toBe(
    25000,
  );
  expect(charges.filter((c: any) => c.visitId === arrival.id)).toHaveLength(1);
  expect(
    (
      await get(deskContext.request, `/staff/payments?patientId=${patient.id}`)
    ).filter((p: any) => p.id === cash.id),
  ).toHaveLength(1);
  await captureActualViews();
  await desk
    .getByRole("button", { name: patient.name, exact: true })
    .first()
    .click();
  const dialog = desk.getByRole("dialog", { name: "Visit preparation" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Temperature · °C", { exact: true }).fill("37");
  await dialog
    .getByLabel("Correction reason", { exact: true })
    .fill("Completed remaining required measurement");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await get(deskContext.request, prepPath)).visit.readiness
          .preparationStatus,
    )
    .toBe("complete");
  await dialog.getByRole("button", { name: "Enter room", exact: true }).click();
  await expect
    .poll(
      async () => (await get(request, "/staff/reception/day")).room?.visitId,
    )
    .toBe(arrival.id);
  const note = await command(
    request,
    "/staff/records",
    {
      patientId: patient.id,
      visitId: arrival.id,
      kind: "note",
      body: { examination: "فحص مصطنع مكتمل", diagnosis: "متابعة مصطنعة" },
    },
    owner.csrf,
  );
  const followup = await command(
    request,
    "/staff/records",
    {
      patientId: patient.id,
      visitId: arrival.id,
      kind: "followup",
      body: {
        type: "review",
        targetDate: tomorrow,
        instructions: "حجز إعادة لمراجعة تحسن الحالة",
      },
    },
    owner.csrf,
  );
  await command(
    request,
    `/staff/records/${note.id}/sign`,
    { version: note.version },
    owner.csrf,
  );
  await command(
    request,
    `/staff/records/${followup.id}/sign`,
    { version: followup.version },
    owner.csrf,
  );
  let current = (await get(request, `/staff/visits?id=${arrival.id}`)).find(
    (v: any) => v.id === arrival.id,
  );
  await command(
    request,
    `/staff/visits/${arrival.id}/finalize`,
    { version: current.version },
    owner.csrf,
  );
  expect((await get(request, "/staff/reception/day")).room.visitId).toBe(
    arrival.id,
  );
  expect(
    (await get(request, `/staff/tasks?patientId=${patient.id}`)).filter(
      (t: any) => t.recordId === followup.id,
    ),
  ).toHaveLength(0);
  await expect(
    dialog.getByRole("button", { name: "Exit room", exact: true }),
  ).toBeVisible();
  const exitResponse = desk.waitForResponse(
    (response: any) =>
      response.url().endsWith(`/visits/${arrival.id}/room-exit`) &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Exit room", exact: true }).click();
  const exited = await exitResponse;
  if (exited.status() === 409) {
    expect((await exited.json()).error.code).toBe("conflict");
    await dialog
      .getByRole("button", {
        name: "Use reviewed current version",
        exact: true,
      })
      .click();
    await dialog
      .getByRole("button", { name: "Exit room", exact: true })
      .click();
  } else expect(exited.ok(), await exited.text()).toBeTruthy();
  await expect
    .poll(async () => (await get(request, "/staff/reception/day")).room)
    .toBeNull();
  const task = (
    await get(deskContext.request, `/staff/tasks?patientId=${patient.id}`)
  ).find((t: any) => t.recordId === followup.id && t.kind === "followup");
  expect(task.source.recordId).toBe(followup.id);
  expect(task.source.patientId).toBe(patient.id);
  expect(task.bookingEligible).toBe(true);
  const futureSlot = (await slots(request, tomorrow))[0];
  const taskKey = crypto.randomUUID();
  const taskBody = {
    version: task.version,
    startAt: futureSlot.startAt,
    visitType: type,
    priority: "normal",
    source: "staff",
    notes: "Doctor follow-up reviewed",
  };
  const booked = await command(
    deskContext.request,
    `/staff/tasks/${task.id}/book`,
    taskBody,
    secretary.csrf,
    taskKey,
  );
  expect(
    (
      await command(
        deskContext.request,
        `/staff/tasks/${task.id}/book`,
        taskBody,
        secretary.csrf,
        taskKey,
      )
    ).appointment.id,
  ).toBe(booked.appointment.id);
  const actualTask = await get(deskContext.request, `/staff/tasks/${task.id}`);
  expect(actualTask.status).toBe("completed");
  expect(actualTask.activeAppointment.id).toBe(booked.appointment.id);
  const history = await get(
    deskContext.request,
    `/staff/tasks/${task.id}/history`,
  );
  expect(history.filter((h: any) => h.event === "booked")).toHaveLength(1);
  const evidence = resolve(manifest.evidence);
  await mkdir(evidence, { recursive: true });
  await writeFile(
    resolve(evidence, "journey.json"),
    JSON.stringify(
      {
        patientId: patient.id,
        guardianId: guardian.actor.id,
        originalRequestId: requested.id,
        appointmentId,
        visitId: arrival.id,
        oldChargeId: oldCharge.id,
        chargeId: prep.payment.chargeId,
        paymentId: cash.id,
        noteId: note.id,
        followupRecordId: followup.id,
        taskId: task.id,
        futureAppointmentId: booked.appointment.id,
        beforeArrivalAt,
        realtimeFrames: frames,
        observedAt: Date.now(),
        day: today,
        nextDayAt: initialDay.nextDayAt,
      },
      null,
      2,
    ),
  );
  await desk.setViewportSize({ width: 1024, height: 900 });
  await desk.screenshot({
    path: resolve(evidence, "reception-en-light-1024.png"),
    fullPage: true,
  });
  for (const session of Object.values(sessions) as any[])
    await session.context.close();
  await guardianContext.close();
});

test("real original bindings govern uploaded results merge messages and cached authority", async ({
  request,
  browser,
}, info) => {
  test.setTimeout(120000);
  const manifest = JSON.parse(
    await readFile(process.env.PRAXISRX_RECEPTION_MANIFEST!, "utf8"),
  );
  expect(manifest.engine).toBe(info.project.name);
  expect((await get(request, "/setup")).development).toBe(true);
  expect(sha(await readFile(manifest.executable))).toBe(
    manifest.executableSHA256,
  );
  const evidence = resolve(manifest.evidence);
  const original = JSON.parse(
    await readFile(resolve(evidence, "journey.json"), "utf8"),
  );
  const owner = await command(request, "/staff/auth/login", {
    username,
    password,
  });
  const source = await get(request, `/staff/patients/${original.patientId}`);
  expect(source.canonicalId || "").toBe("");
  const nonce = `${info.project.name}.${Date.now()}`;
  const sessions: Record<string, any> = {};
  for (const role of [
    {
      label: "capture",
      permissions: ["results.capture", "attachments.upload"],
    },
    { label: "sign", permissions: ["clinical.sign"] },
    { label: "message", permissions: ["chat.use", "patients.read"] },
  ]) {
    const login = "e2e.authority." + role.label + "." + nonce;
    await command(
      request,
      "/staff/users",
      {
        portal: "staff",
        workspaceRole: "assistant",
        username: login,
        name: "موظف قبول " + role.label,
        password,
        temporary: false,
        permissions: role.permissions,
      },
      owner.csrf,
    );
    const context = await browser.newContext({
      baseURL: String(info.project.use.baseURL),
      serviceWorkers: "block",
    });
    sessions[role.label] = {
      context,
      login,
      auth: await command(context.request, "/staff/auth/login", {
        username: login,
        password,
      }),
    };
  }
  const policies = await get(request, "/public/policies");
  const guardianContext = await browser.newContext({
    baseURL: String(info.project.use.baseURL),
    serviceWorkers: "block",
  });
  const guardian = await command(
    guardianContext.request,
    "/guardian/auth/register",
    {
      username: "e2e.authority.guardian." + nonce,
      password,
      name: "ولي أمر مصدر الدمج المصطنع",
      phone: source.phone,
      identity: "SYNTHETIC-AUTHORITY-" + nonce,
      address: "عنوان مصطنع",
      policyIds: policies
        .filter((p: any) => p.language === "ar")
        .map((p: any) => p.id),
    },
  );
  const binding = await command(
    request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      patientId: source.id,
      visitId: original.visitId,
      inPerson: true,
      relationship: "parent",
      evidenceNote: "Actual completed original visit identity proof",
    },
    owner.csrf,
  );
  const capture = sessions.capture,
    signer = sessions.sign,
    sender = sessions.message;
  expect(
    (
      await capture.context.request.get(`/api/v1/staff/patients/${source.id}`)
    ).status(),
  ).toBe(403);
  const resultBody = {
    patientId: source.id,
    visitId: original.visitId,
    name: "تحليل دم مصطنع",
    category: "laboratory",
    testDate: original.day,
    source: "patient",
    provider: "معمل مصطنع",
    result: { summary: "نتيجة مصطنعة للمراجعة" },
  };
  const captured = await command(
    capture.context.request,
    "/staff/external-results",
    resultBody,
    capture.auth.csrf,
  );
  await denied(
    capture.context.request,
    `/staff/external-results/${captured.id}/review`,
    { version: captured.version, restricted: false },
    capture.auth.csrf,
    403,
  );
  await denied(
    capture.context.request,
    "/staff/records",
    {
      patientId: source.id,
      kind: "note",
      body: { examination: "Explicit denied write", diagnosis: "Synthetic" },
    },
    capture.auth.csrf,
    403,
  );
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${captured.id}`,
      )
    ).status(),
  ).toBe(404);
  const file = await readFile(
    resolve("public/brand/praxisrx-app-icon-192.png"),
  );
  const uploadPage = await capture.context.newPage();
  await uploadPage.goto("/");
  await uploadPage.evaluate(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "synthetic-result-file";
    input.setAttribute("aria-label", "Synthetic result file");
    document.body.append(input);
  });
  await uploadPage
    .getByLabel("Synthetic result file", { exact: true })
    .setInputFiles({
      name: "synthetic-laboratory.png",
      mimeType: "image/png",
      buffer: file,
    });
  const uploadResult = await uploadPage.evaluate(
    async ({ patientId, externalResultId, csrf, key }) => {
      const selected = (
        document.getElementById("synthetic-result-file") as HTMLInputElement
      ).files![0];
      const form = new FormData();
      form.append("file", selected);
      form.append("patientId", patientId);
      form.append("externalResultId", externalResultId);
      const response = await fetch("/api/v1/staff/attachments", {
        method: "POST",
        body: form,
        headers: { "Idempotency-Key": key, "X-CSRF-Token": csrf },
      });
      return { status: response.status, body: await response.json() };
    },
    {
      patientId: source.id,
      externalResultId: captured.id,
      csrf: capture.auth.csrf,
      key: crypto.randomUUID(),
    },
  );
  expect(uploadResult.status, JSON.stringify(uploadResult.body)).toBe(200);
  const uploaded = uploadResult.body.data;
  await uploadPage.close();
  const signedFile = await signer.context.request.get(
    `/api/v1/staff/attachments/${uploaded.id}`,
  );
  expect(signedFile.ok()).toBeTruthy();
  const normalizedFile = await signedFile.body();
  expect(signedFile.headers()["content-type"]).toBe("image/png");
  expect(normalizedFile.subarray(0, 8).toString("hex")).toBe(
    "89504e470d0a1a0a",
  );
  expect(normalizedFile.readUInt32BE(16)).toBe(192);
  expect(normalizedFile.readUInt32BE(20)).toBe(192);
  expect(normalizedFile.length).toBe(uploaded.size);
  const captureFile = await capture.context.request.get(
    `/api/v1/staff/attachments/${uploaded.id}`,
  );
  expect(captureFile.ok()).toBeTruthy();
  expect(sha(normalizedFile)).toBe(sha(await captureFile.body()));
  await writeFile(
    resolve(evidence, "uploaded-synthetic-evidence.png"),
    normalizedFile,
  );
  expect(
    (
      await signer.context.request.get(
        `/api/v1/staff/attachments?patientId=${source.id}`,
      )
    ).status(),
  ).toBe(403);
  const currentCapture = await get(
    signer.context.request,
    `/staff/external-results/${captured.id}`,
  );
  const reviewed = await command(
    signer.context.request,
    `/staff/external-results/${captured.id}/review`,
    {
      version: currentCapture.version,
      restricted: false,
      reason: "Actual uploaded evidence reviewed",
    },
    signer.auth.csrf,
  );
  expect(reviewed.status).toBe("reviewed_signed");
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${captured.id}`,
      )
    ).ok(),
  ).toBeTruthy();
  const corrected = await command(
    capture.context.request,
    `/staff/external-results/${captured.id}/correct`,
    {
      ...resultBody,
      version: reviewed.version,
      reason: "Corrected supplied result",
      result: { summary: "نتيجة مصطنعة مصححة" },
    },
    capture.auth.csrf,
  );
  expect(corrected.id).not.toBe(captured.id);
  expect(corrected.sourceId).toBe(captured.id);
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${corrected.id}`,
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${captured.id}`,
      )
    ).status(),
  ).toBe(404);
  const reviewedCorrection = await command(
    signer.context.request,
    `/staff/external-results/${corrected.id}/review`,
    {
      version: corrected.version,
      restricted: false,
      reason: "Corrected evidence clinically reviewed",
    },
    signer.auth.csrf,
  );
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${reviewedCorrection.id}`,
      )
    ).ok(),
  ).toBeTruthy();
  const target = await command(
    request,
    "/staff/patients",
    {
      name: "ملف مرجعي مصطنع " + nonce,
      dob: "2021-02-01",
      gender: "male",
      phone: "011" + String(Date.now()).slice(-8),
      address: "عنوان ملف مرجعي مصطنع",
      guardians: [],
      contacts: [],
      temporary: false,
      identityReason: "",
    },
    owner.csrf,
  );
  const targetNote = await command(
    request,
    "/staff/records",
    {
      patientId: target.id,
      kind: "note",
      body: {
        examination: "بيانات مرجع خاص مصطنع",
        diagnosis: "Synthetic reference only",
      },
    },
    owner.csrf,
  );
  await command(
    request,
    `/staff/records/${targetNote.id}/sign`,
    { version: targetNote.version },
    owner.csrf,
  );
  const preview = await get(
    request,
    `/staff/patients/${source.id}/merge-preview?targetId=${target.id}`,
  );
  expect(
    preview.activeAppointments.some(
      (a: any) =>
        a.id === original.futureAppointmentId && a.patientId === source.id,
    ),
  ).toBeTruthy();
  const mergeBody = {
    targetId: target.id,
    version: preview.source.version,
    reason: "Reviewed synthetic duplicate operational history",
    bindingResolutions: preview.bindingDecisions.map((b: any) => ({
      bindingId: b.bindingId,
      action: "retain-source",
      reason: "Keep exact original guardian access only",
    })),
  };
  const mergedResponse = await request.post(
    `/api/v1/staff/patients/${source.id}/merge`,
    {
      data: mergeBody,
      headers: {
        "Idempotency-Key": crypto.randomUUID(),
        "X-CSRF-Token": owner.csrf,
        "X-Merge-Review": preview.reviewToken,
      },
    },
  );
  expect(mergedResponse.ok(), await mergedResponse.text()).toBeTruthy();
  const originalFuture = (
    await get(request, `/staff/appointments?patientId=${target.id}&status=all`)
  ).find((a: any) => a.id === original.futureAppointmentId);
  expect(originalFuture.patientId).toBe(source.id);
  expect(originalFuture.status).toBe("scheduled");
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/records/${targetNote.id}`,
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await guardianContext.request.get(
        `/api/v1/guardian/external-results/${reviewedCorrection.id}`,
      )
    ).ok(),
  ).toBeTruthy();
  expect(
    await get(
      sender.context.request,
      `/staff/chat/recipients?patientId=${target.id}`,
    ),
  ).toEqual([]);
  const recipients = await get(
    sender.context.request,
    `/staff/chat/recipients?patientId=${source.id}`,
  );
  expect(recipients.some((g: any) => g.id === guardian.actor.id)).toBeTruthy();
  const thread = await command(
    sender.context.request,
    "/staff/chat",
    {
      title: "تواصل مصطنع عن المصدر الأصلي",
      patientId: source.id,
      guardianId: guardian.actor.id,
    },
    sender.auth.csrf,
  );
  const recordCount = (
    await get(request, `/staff/records?patientId=${target.id}`)
  ).length;
  const messageKey = crypto.randomUUID(),
    messageBody = { body: "رسالة مصطنعة داخل البوابة فقط" };
  const message = await command(
    sender.context.request,
    `/staff/chat/${thread.id}/messages`,
    messageBody,
    sender.auth.csrf,
    messageKey,
  );
  expect(
    (
      await command(
        sender.context.request,
        `/staff/chat/${thread.id}/messages`,
        messageBody,
        sender.auth.csrf,
        messageKey,
      )
    ).id,
  ).toBe(message.id);
  expect(
    (await get(request, `/staff/records?patientId=${target.id}`)).length,
  ).toBe(recordCount);
  expect(
    await get(
      sender.context.request,
      `/staff/chat/${thread.id}/messages?messageId=${message.id}`,
    ),
  ).toHaveLength(1);
  await denied(
    sender.context.request,
    `/staff/chat/${thread.id}/save-clinical`,
    {},
    sender.auth.csrf,
    403,
  );
  await command(
    request,
    `/staff/bindings/${binding.id}/revoke`,
    { reason: "Synthetic source guardian binding revoked" },
    owner.csrf,
  );
  const staleSend = await sender.context.request.post(
    `/api/v1/staff/chat/${thread.id}/messages`,
    {
      data: messageBody,
      headers: {
        "Idempotency-Key": messageKey,
        "X-CSRF-Token": sender.auth.csrf,
      },
    },
  );
  expect(staleSend.status()).toBe(404);
  await command(
    request,
    `/staff/users/${sender.auth.actor.id}/access`,
    { permissions: [], active: true, workspaceRole: "assistant" },
    owner.csrf,
  );
  const revokedSend = await sender.context.request.post(
    `/api/v1/staff/chat/${thread.id}/messages`,
    {
      data: messageBody,
      headers: {
        "Idempotency-Key": messageKey,
        "X-CSRF-Token": sender.auth.csrf,
      },
    },
  );
  expect(revokedSend.status()).toBe(401);
  const reauthenticated = await command(
    sender.context.request,
    "/staff/auth/login",
    { username: sender.login, password },
  );
  const revokedGrantSend = await sender.context.request.post(
    `/api/v1/staff/chat/${thread.id}/messages`,
    {
      data: messageBody,
      headers: {
        "Idempotency-Key": messageKey,
        "X-CSRF-Token": reauthenticated.csrf,
      },
    },
  );
  expect(revokedGrantSend.status()).toBe(403);
  await writeFile(
    resolve(evidence, "authority-results-merge.json"),
    JSON.stringify(
      {
        sourcePatientId: source.id,
        targetPatientId: target.id,
        originalFutureAppointmentId: originalFuture.id,
        capturedResultId: captured.id,
        attachmentId: uploaded.id,
        correctedResultId: corrected.id,
        targetRecordId: targetNote.id,
        originalThreadId: thread.id,
        messageId: message.id,
        revokedBindingId: binding.id,
        replayAfterBindingRevoke: staleSend.status(),
        replayAfterSessionRevocation: revokedSend.status(),
        replayAfterStoredGrantLoss: revokedGrantSend.status(),
      },
      null,
      2,
    ),
  );
  for (const session of Object.values(sessions) as any[])
    await session.context.close();
  await guardianContext.close();
});

test("real pending transfer manual queue and policy revocation preserve one current effect", async ({
  request,
  browser,
}, info) => {
  test.setTimeout(90000);
  const manifest = JSON.parse(
    await readFile(process.env.PRAXISRX_RECEPTION_MANIFEST!, "utf8"),
  );
  expect(manifest.engine).toBe(info.project.name);
  expect((await get(request, "/setup")).development).toBe(true);
  const owner = await command(request, "/staff/auth/login", {
    username,
    password,
  });
  const original = JSON.parse(
    await readFile(resolve(manifest.evidence, "journey.json"), "utf8"),
  );
  const nonce = `${info.project.name}.${Date.now()}`;
  const settings = await get(request, "/staff/settings");
  const channelId = "synthetic-bank";
  if (
    !settings.paymentChannels.some((channel: any) => channel.id === channelId)
  )
    await command(
      request,
      "/staff/settings/paymentChannels",
      {
        version: settings._versions.paymentChannels,
        value: [
          ...settings.paymentChannels,
          {
            id: channelId,
            type: "bank",
            label: "Synthetic bank",
            beneficiary: "Synthetic clinic",
            account: "SYNTHETIC-NO-REAL-ACCOUNT",
            instructions: "Synthetic validation only",
            enabled: true,
          },
        ],
      },
      owner.csrf,
      crypto.randomUUID(),
      "PUT",
    );
  const day = await get(request, "/staff/reception/day");
  expect(day.room).toBeNull();
  const slot = (await slots(request, day.day)).find(
    (slot: any) => Date.parse(slot.startAt) > Date.now() + 15 * 60000,
  );
  expect(slot).toBeTruthy();
  async function arrive(label: string) {
    const patient = await command(
      request,
      "/staff/patients",
      {
        name: "طفل تحويل ودور مصطنع " + label + nonce,
        dob: "2022-04-01",
        gender: "female",
        phone: "01000000000",
        address: "Synthetic isolated validation",
        guardians: [],
        contacts: [],
        temporary: false,
        identityReason: "",
        duplicateReason:
          "Distinct synthetic child reviewed against the shared synthetic phone",
      },
      owner.csrf,
    );
    const available = (await slots(request, day.day)).find(
      (slot: any) => Date.parse(slot.startAt) > Date.now() + 15 * 60000,
    );
    const visit = await command(
      request,
      "/staff/visits",
      {
        patientId: patient.id,
        slotAt: available.startAt,
        visitType: type,
        priority: "normal",
        chiefComplaint: "Synthetic transfer validation",
        observations: {
          weight: {
            value: 14,
            unit: "kg",
            measuredAt: new Date().toISOString(),
          },
          temperature: {
            value: 37,
            unit: "°C",
            measuredAt: new Date().toISOString(),
          },
        },
      },
      owner.csrf,
    );
    return { patient, visit };
  }
  const first = await arrive("A"),
    second = await arrive("B");
  const queueKey = crypto.randomUUID();
  const queueBody = {
    version: second.visit.version,
    queueOrder: 1,
    reason: "Reviewed manual queue order",
  };
  await command(
    request,
    `/staff/visits/${second.visit.id}/queue`,
    queueBody,
    owner.csrf,
    queueKey,
  );
  await command(
    request,
    `/staff/visits/${second.visit.id}/queue`,
    queueBody,
    owner.csrf,
    queueKey,
  );
  const third = await arrive("C");
  const currentDay = await get(request, "/staff/reception/day");
  const ordered = currentDay.rows
    .filter((row: any) =>
      [first.visit.id, second.visit.id, third.visit.id].includes(row.visitId),
    )
    .sort((a: any, b: any) => a.queueOrder - b.queueOrder);
  expect(ordered.map((row: any) => row.visitId)).toEqual([
    second.visit.id,
    first.visit.id,
    third.visit.id,
  ]);
  const transferKey = crypto.randomUUID();
  const transferBody = {
    patientId: first.patient.id,
    visitId: first.visit.id,
    amountMinor: 25000,
    channelId,
    reference: "SYNTHETIC-TRANSFER-" + nonce,
    transferredAt: new Date().toISOString(),
  };
  const transfer = await command(
    request,
    "/staff/transfer-reports",
    transferBody,
    owner.csrf,
    transferKey,
  );
  expect(
    (
      await command(
        request,
        "/staff/transfer-reports",
        transferBody,
        owner.csrf,
        transferKey,
      )
    ).id,
  ).toBe(transfer.id);
  const prepPath = `/staff/reception/visits/${first.visit.id}/preparation`;
  let prep = await get(request, prepPath);
  expect(prep.visit.readiness.hasPendingTransfer).toBe(true);
  expect(prep.payment.outstandingMinor).toBe(25000);
  await denied(
    request,
    `/staff/visits/${first.visit.id}/room-entry`,
    { version: prep.visit.version },
    owner.csrf,
    409,
  );
  const verifyKey = crypto.randomUUID(),
    verification = { reason: "Synthetic bank evidence independently verified" };
  const verified = await command(
    request,
    `/staff/transfer-reports/${transfer.id}/verify`,
    verification,
    owner.csrf,
    verifyKey,
  );
  expect(
    (
      await command(
        request,
        `/staff/transfer-reports/${transfer.id}/verify`,
        verification,
        owner.csrf,
        verifyKey,
      )
    ).paymentId,
  ).toBe(verified.paymentId);
  prep = await get(request, prepPath);
  expect(prep.visit.readiness.hasPendingTransfer).toBe(false);
  expect(prep.payment.settled).toBe(true);
  expect(
    (
      await get(request, `/staff/payments?patientId=${first.patient.id}`)
    ).filter((payment: any) => payment.reportId === transfer.id),
  ).toHaveLength(1);
  for (const item of [first, second, third]) {
    const current = await get(
      request,
      `/staff/reception/visits/${item.visit.id}/preparation`,
    );
    await command(
      request,
      `/staff/visits/${item.visit.id}/cancel`,
      {
        version: current.visit.version,
        reason: "End owned synthetic transfer/order validation",
      },
      owner.csrf,
    );
  }
  const policyChild = await arrive("Policy");
  const guardianContext = await browser.newContext({
    baseURL: manifest.origin,
    serviceWorkers: "block",
  });
  const policies = await get(request, "/public/policies");
  const guardian = await command(
    guardianContext.request,
    "/guardian/auth/register",
    {
      username: "e2e.policy." + nonce,
      password,
      name: "ولي أمر تحقق سياسة مصطنع",
      phone: "01000000000",
      identity: "SYNTHETIC-POLICY-" + nonce,
      address: "Synthetic",
      policyIds: policies
        .filter((policy: any) => policy.language === "ar")
        .map((policy: any) => policy.id),
    },
  );
  await command(
    request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      patientId: policyChild.patient.id,
      visitId: policyChild.visit.id,
      inPerson: true,
      relationship: "parent",
      evidenceNote:
        "Original completed visit identity checked for policy validation",
    },
    owner.csrf,
  );
  await command(
    request,
    `/staff/visits/${policyChild.visit.id}/cancel`,
    {
      version: policyChild.visit.version,
      reason: "End owned policy identity-proof attendance after verification",
    },
    owner.csrf,
  );
  const tomorrow = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + 86400000));
  const future = (await slots(request, tomorrow))[0];
  const requested = await command(
    guardianContext.request,
    "/guardian/booking-requests",
    {
      patientId: policyChild.patient.id,
      startAt: future.startAt,
      visitType: type,
      priority: "normal",
      chiefComplaint: "Synthetic policy validation",
    },
    guardian.csrf,
  );
  const approveKey = crypto.randomUUID(),
    approveBody = {
      version: requested.version,
      reason: "Current original policy and binding reviewed",
    };
  const approved = await command(
    request,
    `/staff/booking-requests/${requested.id}/approve`,
    approveBody,
    owner.csrf,
    approveKey,
  );
  const policy = await command(
    request,
    "/staff/policies",
    {
      kind: "privacy",
      language: "ar",
      title: "سياسة مصطنعة جديدة " + nonce,
      content: "Synthetic newer current policy requires a new acknowledgement.",
      published: true,
    },
    owner.csrf,
  );
  const replay = await request.post(
    `/api/v1/staff/booking-requests/${requested.id}/approve`,
    {
      data: approveBody,
      headers: { "X-CSRF-Token": owner.csrf, "Idempotency-Key": approveKey },
    },
  );
  expect(replay.status(), await replay.text()).toBe(403);
  const currentRequest = await get(
    request,
    `/staff/booking-requests/${requested.id}`,
  );
  expect(currentRequest.appointmentId).toBe(approved.appointment.id);
  await writeFile(
    resolve(manifest.evidence, "transfer-order-policy.json"),
    JSON.stringify(
      {
        transferId: transfer.id,
        paymentId: verified.paymentId,
        orderedVisitIds: ordered.map((row: any) => row.visitId),
        requestId: requested.id,
        appointmentId: approved.appointment.id,
        policyId: policy.id,
        cachedApprovalAfterPolicyChange: replay.status(),
      },
      null,
      2,
    ),
  );
  await guardianContext.close();
});
