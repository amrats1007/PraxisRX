import { test, expect, type APIRequestContext } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
const password = "Synthetic-E2E-Password-2026!";
const username = "e2e.physician";
const tomorrow = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + 86400000));
async function command(
  request: APIRequestContext,
  path: string,
  body: unknown,
  csrf = "",
  method = "POST",
) {
  const response = await request.fetch("/api/v1" + path, {
    method,
    data: body,
    headers: { "Idempotency-Key": crypto.randomUUID(), "X-CSRF-Token": csrf },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).data;
}
test.beforeAll(async ({ request }) => {
  await mkdir("test-results/screenshots", { recursive: true });
  const status = await request.get("/api/v1/setup");
  const data = (await status.json()).data;
  if (!data.development)
    throw new Error(
      "Browser fixtures are permitted only in explicit isolated development mode.",
    );
  if (data.required)
    await command(request, "/setup", {
      username,
      password,
      doctorName: "طبيب الاختبار الاصطناعي",
      clinic: {
        nameAr: "عيادة اختبار اصطناعية",
        nameEn: "Synthetic test clinic",
        specialtyAr: "طب الأطفال للاختبار",
        specialtyEn: "Pediatrics test",
        address: "Synthetic isolated development address",
        addressEn: "Synthetic isolated development address in English",
        phone: "01000000000",
      },
      schedule: {
        opens: "00:00",
        closes: "23:55",
        days: [0, 1, 2, 3, 4, 5, 6],
        visitTypes: [
          {
            id: "e2e-examination",
            nameAr: "كشف اختباري",
            nameEn: "Test examination",
            durationMinutes: 15,
            urgentDurationMinutes: 10,
            priceMinor: 10000,
            urgentPriceMinor: 15000,
            enabled: true,
          },
        ],
      },
    });
  const fixtureAuth = await command(request, "/staff/auth/login", {
    username,
    password,
  });
  const occupiedRoom = (
    await (await request.get("/api/v1/staff/dashboard")).json()
  ).data.room;
  if (occupiedRoom) {
    const occupiedVisits = (
      await (
        await request.get("/api/v1/staff/visits?id=" + occupiedRoom.visitId)
      ).json()
    ).data;
    const occupied = occupiedVisits.find(
      (visit: any) => visit.id === occupiedRoom.visitId,
    );
    if (!occupied?.patientName?.startsWith("طفل رحلة العيادة "))
      throw Error(
        "The isolated fixture room is occupied by a non-test patient; no cleanup is permitted.",
      );
    await command(
      request,
      "/staff/visits/" + occupied.id + "/room-exit",
      {
        version: occupied.version,
      },
      fixtureAuth.csrf,
    );
  }
  const publishedResponse = await request.get("/api/v1/public/policies");
  const published = (await publishedResponse.json()).data;
  for (const kind of ["terms", "privacy", "refund"])
    if (
      !published.some(
        (policy: any) => policy.kind === kind && policy.language === "ar",
      )
    )
      await command(
        request,
        "/staff/policies",
        {
          kind,
          language: "ar",
          title: "سياسة اختبار " + kind,
          content: "Synthetic isolated development policy.",
          published: true,
        },
        fixtureAuth.csrf,
      );
  const settingsResponse = await request.get("/api/v1/staff/settings");
  const settings = (await settingsResponse.json()).data;
  const requiredTypes = [
    {
      id: "e2e-examination",
      nameAr: "كشف اختباري",
      nameEn: "Test examination",
      durationMinutes: 15,
      priceMinor: 10000,
      urgentPriceMinor: 15000,
      enabled: true,
    },
    {
      id: "e2e-journey",
      nameAr: "كشف المسار الاختباري",
      nameEn: "Clinical journey test",
      durationMinutes: 5,
      priceMinor: 20000,
      urgentPriceMinor: 20000,
      enabled: true,
    },
  ];
  const missingTypes = requiredTypes.filter(
    (type) =>
      !settings.schedule.visitTypes.some(
        (existing: any) => existing.id === type.id,
      ),
  );
  if (missingTypes.length)
    await command(
      request,
      "/staff/settings/schedule",
      {
        version: settings._versions.schedule,
        value: {
          ...settings.schedule,
          visitTypes: [...settings.schedule.visitTypes, ...missingTypes],
        },
      },
      fixtureAuth.csrf,
      "PUT",
    );
  const fixtureVisitsResponse = await request.get("/api/v1/staff/visits");
  for (const visit of (await fixtureVisitsResponse.json()).data || []) {
    if (
      visit.status === "waiting" &&
      ((visit.patientName?.startsWith("طفل الخصوصية ") &&
        visit.chiefComplaint === "Synthetic attended fixture") ||
        (visit.patientName?.startsWith("طفل رحلة العيادة ") &&
          visit.visitType === "e2e-journey"))
    )
      await command(
        request,
        "/staff/visits/" + visit.id + "/cancel",
        {
          version: visit.version,
          reason: "Release a prior isolated browser-test fixture reservation",
        },
        fixtureAuth.csrf,
      );
  }
});
test("guardian registration wizard and mobile keyboard access", async ({
  page,
}) => {
  const nonce = Date.now();
  await page.goto("/guardian");
  await page
    .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
    .click();
  await page
    .getByLabel("الاسم", { exact: true })
    .fill("ولي أمر المسار " + nonce);
  await page
    .getByLabel("الهاتف", { exact: true })
    .fill("010" + String(nonce).slice(-8));
  await page
    .getByLabel("رقم الهوية", { exact: true })
    .fill("E2E-WIZARD-" + nonce);
  await page
    .getByLabel("العنوان", { exact: true })
    .fill("Synthetic wizard address");
  await page.getByRole("button", { name: "متابعة", exact: true }).click();
  const guardianUsername = "e2e.wizard." + nonce;
  await page.getByLabel("اسم المستخدم", { exact: true }).fill(guardianUsername);
  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByLabel("تأكيد كلمة المرور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "متابعة", exact: true }).click();
  await expect(
    page.locator(".register-page").getByRole("checkbox"),
  ).toHaveCount(3);
  for (const checkbox of await page.getByRole("checkbox").all())
    await checkbox.check();
  await page
    .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "الرئيسية", level: 1 }),
  ).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "الأطفال", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "الأطفال", level: 1 }),
  ).toBeVisible();
  const childForm = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "طلب إضافة طفل", exact: true }),
  });
  await childForm
    .getByLabel("الاسم", { exact: true })
    .fill("طفل المسار " + nonce);
  await childForm
    .getByLabel("تاريخ الميلاد", { exact: true })
    .fill("2023-05-02");
  await childForm.getByLabel("النوع", { exact: true }).selectOption("male");
  await childForm.getByLabel("صلة القرابة", { exact: true }).fill("parent");
  await childForm.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.locator("tbody").getByText("طفل المسار " + nonce, { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "القائمة", exact: true }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "حسابي", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "حسابي", level: 1 }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe(
    "BODY",
  );
  await page.screenshot({
    path: "test-results/screenshots/guardian-mobile.png",
    fullPage: true,
  });
});

test("appointment, attendance, clinical finalization, separate room exit, assistant task and cash refund through two real staff sessions", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  const nonce = Date.now();
  const physician = await command(page.request, "/staff/auth/login", {
    username,
    password,
  });
  const patient = await command(
    page.request,
    "/staff/patients",
    {
      name: "طفل رحلة العيادة " + nonce,
      dob: "2023-05-01",
      gender: "male",
      phone: "011" + String(nonce).slice(-8),
      address: "Synthetic clinical journey",
      guardians: [],
      contacts: [],
      temporary: false,
      identityReason: "",
    },
    physician.csrf,
  );
  const secretaryUsername = "e2e.journey.secretary." + nonce;
  await command(
    page.request,
    "/staff/users",
    {
      portal: "staff",
      username: secretaryUsername,
      name: "سكرتير رحلة العيادة",
      password,
      temporary: false,
      permissions: [
        "patients.read",
        "patients.register",
        "guardians.manage",
        "appointments.manage",
        "visits.manage",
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
    physician.csrf,
  );
  const context = await browser.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const secretary = await context.newPage();
  await secretary.goto("/staff");
  await secretary
    .getByLabel("اسم المستخدم", { exact: true })
    .fill(secretaryUsername);
  await secretary.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await secretary
    .getByRole("button", { name: "تسجيل الدخول", exact: true })
    .click();
  await expect(
    secretary.getByRole("heading", { name: "مكتب الاستقبال", level: 1 }),
  ).toBeVisible();
  await expect(secretary.locator(".sidebar")).toHaveCount(0);
  const todayResponse = await page.request.get("/api/v1/staff/reception/day");
  const today = (await todayResponse.json()).data.day;
  await secretary
    .getByRole("button", { name: "حجز موعد", exact: true })
    .click();
  const booking = secretary.getByRole("dialog", {
    name: "تسجيل الطفل والحضور والحجز",
  });
  await booking
    .getByRole("combobox", { name: "البحث عن الطفل", exact: true })
    .fill(patient.name);
  await booking.getByRole("option").filter({ hasText: patient.name }).click();
  await booking
    .getByLabel("نوع الزيارة", { exact: true })
    .selectOption("e2e-journey");
  await booking.locator("input[type=date]").fill(today);
  await booking.locator(".slots button").first().click();
  await booking.getByRole("button", { name: "حفظ الحجز", exact: true }).click();
  await expect(booking).toHaveCount(0);
  const expectedRow = secretary
    .locator(".reception-queue-panel .reception-queue-table tbody tr")
    .filter({ hasText: patient.name });
  await expectedRow
    .getByRole("button", { name: patient.name, exact: true })
    .click();
  const attendance = secretary.getByRole("dialog", {
    name: "تسجيل الطفل والحضور والحجز",
  });
  const [arrivalResponse] = await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/staff/visits") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    attendance.getByRole("button", { name: "حفظ الحضور", exact: true }).click(),
  ]);
  const visit = (await arrivalResponse.json()).data;
  expect(visit.patientId).toBe(patient.id);
  await expect(attendance).toHaveCount(0);
  await page.goto("/staff/clinical");
  await expect(page.locator(".live-indicator")).toBeVisible();
  const selectQueuedChild = secretary
    .locator(".reception-queue-panel .reception-queue-table tbody")
    .getByRole("button", { name: patient.name, exact: true });
  await selectQueuedChild.focus();
  await secretary.keyboard.press("Enter");
  const intake = secretary.getByRole("dialog", { name: "استكمال قبل الكشف" });
  await intake
    .getByLabel("الشكوى الرئيسية", { exact: true })
    .fill("Synthetic journey complaint");
  await intake.getByRole("spinbutton", { name: /الوزن/ }).fill("17.5");
  await intake.getByRole("spinbutton", { name: /الحرارة/ }).fill("37.2");
  await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/observations") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    intake.getByRole("button", { name: "حفظ التجهيز", exact: true }).click(),
  ]);
  const registerBeforeEntry = await page.request.get("/api/v1/staff/register");
  if (!(await registerBeforeEntry.json()).data) {
    await intake.getByLabel("رصيد الافتتاح", { exact: true }).fill("0");
    await intake
      .getByRole("button", { name: "فتح الخزنة", exact: true })
      .click();
    await expect(
      intake.getByText("الخزنة مفتوحة", { exact: false }),
    ).toBeVisible();
  }
  const receiptForm = intake.locator("form").filter({
    has: secretary.getByRole("button", {
      name: "تسجيل إيصال نقدي",
      exact: true,
    }),
  });
  await receiptForm.getByLabel("المبلغ بالجنيه", { exact: true }).fill("200");
  await receiptForm
    .getByLabel("مرجع الإيصال", { exact: true })
    .fill("E2E-cash-" + nonce);
  await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/payments/cash") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    receiptForm
      .getByRole("button", { name: "تسجيل إيصال نقدي", exact: true })
      .click(),
  ]);
  await Promise.all([
    secretary.waitForResponse(
      (response) => response.url().endsWith("/room-entry") && response.ok(),
    ),
    intake.getByRole("button", { name: "دخول الغرفة", exact: true }).click(),
  ]);
  await expect(intake.getByRole("spinbutton", { name: /الوزن/ })).toHaveValue(
    "17.5",
  );
  await expect(page.getByLabel("المريض", { exact: true })).toHaveValue(
    patient.id,
    { timeout: 2000 },
  );
  await expect(page.getByLabel("العيادة والسجل", { exact: true })).toHaveValue(
    visit.id,
    { timeout: 2000 },
  );
  await page.screenshot({
    path: "test-results/screenshots/doctor-current-visit.png",
    fullPage: true,
  });
  await secretary.screenshot({
    path: "test-results/screenshots/secretary-queue.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "الإشعارات", exact: true }).click();
  const noticeData = (
    await (await page.request.get("/api/v1/staff/notifications")).json()
  ).data;
  const roomNoticeIndex = noticeData
    .slice()
    .reverse()
    .filter((event: any) => event.action === "visit.room_entry")
    .findIndex((event: any) => event.resource === visit.id);
  expect(roomNoticeIndex).toBeGreaterThanOrEqual(0);
  const notice = page
    .locator(".notification-panel article")
    .filter({ hasText: "دخول طفل إلى الغرفة" })
    .nth(roomNoticeIndex);
  await expect(notice).toBeVisible();
  await notice
    .getByRole("button", { name: "تمت القراءة", exact: true })
    .click();
  await expect(notice).toHaveClass("read");
  await page
    .getByRole("button", { name: "إغلاق الإشعارات", exact: true })
    .click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "النمو", exact: true })
    .click();
  const growthCard = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "قياسات النمو", exact: true }),
  });
  const growthResponse = await page.request.get(
    "/api/v1/staff/patients/" + patient.id + "/growth",
  );
  expect(growthResponse.ok()).toBeTruthy();
  const growthData = (await growthResponse.json()).data;
  await expect(growthCard).toBeVisible();
  if (!(growthData.references || []).length)
    await expect(growthCard.locator('svg[role="img"]')).toHaveCount(0);
  await page
    .locator(".tabs")
    .getByRole("button", { name: "الحساسية والتاريخ المستمر", exact: true })
    .click();
  const profile = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "الحساسية والتاريخ المرضي المستمر",
      exact: true,
    }),
  });
  await expect(
    profile.getByLabel("تقييم الحساسية", { exact: true }),
  ).toHaveValue("unknown");
  await profile
    .getByLabel("تقييم الحساسية", { exact: true })
    .selectOption("recorded");
  await profile
    .getByRole("button", { name: "إضافة حساسية", exact: true })
    .click();
  await profile
    .getByLabel("الاسم", { exact: true })
    .fill("Synthetic documented allergen");
  await profile
    .getByLabel("التفاعل", { exact: true })
    .fill("Synthetic physician-entered reaction");
  await profile
    .getByLabel("تقييم الأمراض المزمنة", { exact: true })
    .selectOption("none");
  await profile
    .getByLabel("تاريخ الولادة", { exact: true })
    .fill("Synthetic physician-entered birth history");
  await profile.getByRole("button", { name: "حفظ", exact: true }).click();
  await profile
    .getByRole("button", { name: "توقيع السجل", exact: true })
    .click();
  await expect(
    profile.getByText("آخر ملف مستمر موقع", { exact: true }),
  ).toBeVisible();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "تطعيم", exact: true })
    .click();
  const vaccinationHistory = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "توثيق تطعيم سابق أو توصية",
      exact: true,
    }),
  });
  await vaccinationHistory
    .getByLabel("اسم التطعيم", { exact: true })
    .fill("Synthetic historical vaccine");
  await vaccinationHistory
    .getByLabel("تاريخ التطعيم السابق", { exact: true })
    .fill("2024-06-15");
  await vaccinationHistory
    .getByLabel("معرفة الجرعة", { exact: true })
    .selectOption("unknown");
  await vaccinationHistory
    .getByLabel("مصدر المعلومة", { exact: true })
    .selectOption("guardian_report");
  await vaccinationHistory
    .getByLabel("تفاصيل المصدر والتحقق", { exact: true })
    .fill(
      "Synthetic guardian report, unknown historical dose explicitly recorded",
    );
  await vaccinationHistory
    .getByRole("button", { name: "حفظ", exact: true })
    .click();
  await vaccinationHistory
    .getByRole("button", { name: "توقيع السجل", exact: true })
    .click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "التوثيق السريري", exact: true })
    .click();
  const note = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "التوثيق السريري", exact: true }),
  });
  await note
    .getByLabel("الفحص السريري", { exact: true })
    .fill("Synthetic examination, directly entered by the physician");
  await page.getByLabel("المريض", { exact: true }).selectOption("");
  await expect(page.getByLabel("الفحص السريري", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  await page
    .getByLabel("العيادة والسجل", { exact: true })
    .selectOption(visit.id);
  await expect(note.getByLabel("الفحص السريري", { exact: true })).toHaveValue(
    "Synthetic examination, directly entered by the physician",
  );
  await note
    .getByLabel("التشخيص", { exact: true })
    .fill("Synthetic clinical diagnosis");
  await note
    .getByLabel("الخطة العلاجية", { exact: true })
    .fill("Synthetic follow-up instruction");
  await note.getByRole("checkbox", { name: "طلب مهمة من المساعد" }).check();
  await note.getByLabel("نوع المهمة", { exact: true }).selectOption("check");
  const taskTitle = "متابعة رحلة " + nonce;
  await note.getByLabel("العنوان", { exact: true }).fill(taskTitle);
  await note
    .getByLabel("ملاحظات", { exact: true })
    .fill("Synthetic assistant follow-up");
  await note.getByRole("button", { name: "حفظ", exact: true }).click();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "الوصفة الطبية", exact: true })
    .click();
  const prescription = page.locator(".card").filter({
    has: page.getByRole("heading", { name: "الوصفة الطبية", exact: true }),
  });
  await prescription
    .getByLabel("التشخيص", { exact: true })
    .fill("Synthetic diagnosis");
  await prescription
    .getByLabel("الاسم", { exact: true })
    .fill("Synthetic manually prescribed medicine");
  await prescription.getByLabel("الجرعة اليدوية", { exact: true }).fill("5");
  await prescription.getByLabel("وحدة الجرعة", { exact: true }).fill("ml");
  await prescription
    .getByLabel("التكرار والجدول", { exact: true })
    .fill("Physician-entered twice daily");
  await prescription
    .getByLabel("المدة", { exact: true })
    .fill("Physician-entered 3 days");
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/staff/records") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    prescription.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "احفظ التوثيق والوصفة والمتابعة قبل الإنهاء" }),
  ).toHaveCount(0);
  const finalizedRefresh = secretary.waitForResponse(
    async (response) => {
      if (
        !response
          .url()
          .endsWith(`/staff/reception/visits/${visit.id}/preparation`) ||
        response.request().method() !== "GET" ||
        !response.ok()
      )
        return false;
      const currentResponse = await page.request.get(
        "/api/v1/staff/visits?id=" + visit.id,
      );
      const current = (await currentResponse.json()).data.find(
        (row: any) => row.id === visit.id,
      );
      return (
        !!current?.clinicalFinalizedAt &&
        (await response.json()).data.visit.version === current.version
      );
    },
    { timeout: 10000 },
  );
  await page
    .getByRole("button", { name: "إنهاء الزيارة سريرياً", exact: true })
    .click();
  await finalizedRefresh;
  await secretary.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const roomResponse = await page.request.get("/api/v1/staff/dashboard");
  expect((await roomResponse.json()).data.room?.visitId).toBe(visit.id);
  const assistant = await context.newPage();
  await assistant.addInitScript(() => {
    const state: any[] = [];
    (window as any).__liveTiming = state;
    const record = (kind: string, action?: string) =>
      state.push({
        at: Date.now(),
        kind,
        action,
        visibility: document.visibilityState,
      });
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener("message", (event) => {
          try {
            record("socket", JSON.parse(event.data).action);
          } catch {}
        });
      }
    };
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (...args) => {
      const url =
        typeof args[0] === "string"
          ? args[0]
          : args[0] instanceof URL
            ? args[0].href
            : args[0].url;
      if (url.includes("/api/v1/staff/tasks")) record("task-fetch");
      return nativeFetch(...args);
    };
  });
  await assistant.goto("/staff/tasks");
  await expect(assistant.locator(".live-indicator")).toBeVisible();
  await expect(
    assistant.locator(".card").filter({
      has: assistant.getByRole("heading", { name: taskTitle, exact: true }),
    }),
  ).toHaveCount(0);
  await expect
    .poll(async () => {
      const r = await secretary.request.get("/api/v1/staff/dashboard");
      return (await r.json()).data.queue.find((v: any) => v.id === visit.id)
        ?.clinicalFinalizedAt;
    })
    .toBeTruthy();
  await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/room-exit") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    intake.getByRole("button", { name: "خروج من الغرفة", exact: true }).click(),
  ]);
  try {
    await expect(
      assistant.getByRole("heading", { name: taskTitle, exact: true }),
    ).toBeVisible({ timeout: 2000 });
  } finally {
    await test.info().attach("actual-live-refresh-timing", {
      body: Buffer.from(
        JSON.stringify(
          await assistant.evaluate(() => (window as any).__liveTiming),
        ),
      ),
      contentType: "application/json",
    });
  }
  await assistant.close();
  await secretary
    .locator(".reception-app-strip")
    .getByRole("button", { name: "مهام المساعد", exact: true })
    .click();
  const task = secretary.locator(".card").filter({
    has: secretary.getByRole("heading", { name: taskTitle, exact: true }),
  });
  await task
    .getByRole("button", { name: "استكمال المهمة", exact: true })
    .click();
  const taskCompletion = secretary.getByRole("dialog", {
    name: "استكمال المهمة",
    exact: true,
  });
  await taskCompletion
    .getByLabel("توثيق التنفيذ", { exact: true })
    .fill("Synthetic follow-up completed separately after room exit");
  const [completionResponse] = await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().includes("/staff/tasks/") &&
        response.url().endsWith("/complete") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    taskCompletion.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  const completedTask = (await completionResponse.json()).data;
  expect(completedTask).toMatchObject({
    patientId: patient.id,
    visitId: visit.id,
    status: "completed",
    version: 2,
    result: {
      text: "Synthetic follow-up completed separately after room exit",
    },
  });
  expect(completedTask.completedAt).toBeTruthy();
  expect(completedTask.completedBy).toBeTruthy();
  await expect(task).toHaveCount(0);
  const completedTasksResponse = await secretary.request.get(
    "/api/v1/staff/tasks?patientId=" +
      patient.id +
      "&visitId=" +
      visit.id +
      "&status=completed",
  );
  expect(completedTasksResponse.ok()).toBeTruthy();
  expect(
    (await completedTasksResponse.json()).data.find(
      (item: any) => item.id === completedTask.id,
    ),
  ).toMatchObject({ status: "completed", version: 2 });
  await secretary.getByLabel("حالة المهمة", { exact: true }).selectOption("");
  await expect(task.getByText("تم التنفيذ", { exact: true })).toBeVisible();
  await secretary.goto("/staff/reception?section=payments");
  await secretary
    .getByLabel("المريض", { exact: true })
    .selectOption(patient.id);
  const paymentsResponse = await page.request.get(
    "/api/v1/staff/payments?patientId=" + patient.id,
  );
  const payment = (await paymentsResponse.json()).data.find(
    (p: any) => p.reference === "E2E-cash-" + nonce,
  );
  expect(payment.amountMinor).toBe(20000);
  await secretary
    .locator(".tabs")
    .getByRole("button", { name: "الاسترداد", exact: true })
    .click();
  const refundForm = secretary.locator(".card").filter({
    has: secretary.getByRole("heading", { name: "طلب استرداد", exact: true }),
  });
  await refundForm
    .getByLabel("الإيصال الأصلي", { exact: true })
    .selectOption(payment.id);
  await refundForm.getByLabel("المبلغ بالجنيه", { exact: true }).fill("50");
  const refundReason = "استرداد رحلة " + nonce;
  await refundForm.getByLabel("السبب", { exact: true }).fill(refundReason);
  await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/staff/refunds") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    refundForm.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  await page.goto("/staff/admin/refunds");
  await expect(
    page.getByRole("heading", { name: "اعتماد وتنفيذ الاسترداد", exact: true }),
  ).toBeVisible();
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  const refund = page
    .locator(".transfer-row")
    .filter({ hasText: refundReason });
  await refund.getByRole("button", { name: "اعتماد", exact: true }).click();
  await expect(refund.getByText("معتمد", { exact: true })).toBeVisible();
  await refund.getByText("إجراءات", { exact: true }).click();
  await refund.getByLabel("إجراءات", { exact: true }).selectOption("execute");
  await refund
    .getByLabel("السبب", { exact: true })
    .fill("Synthetic cash refund executed");
  await refund
    .getByLabel("مرجع التنفيذ", { exact: true })
    .fill("E2E-refund-" + nonce);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/execute") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    refund.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  const refundsResponse = await page.request.get(
    "/api/v1/staff/refunds?patientId=" + patient.id,
  );
  expect(
    (await refundsResponse.json()).data.some(
      (r: any) => r.status === "executed" && r.amountMinor === 5000,
    ),
  ).toBeTruthy();
  await context.close();
});
test("Arabic, language and dark preferences are independent and only preferences persist", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const currentClinic = (
    await (await page.request.get("/api/v1/public/clinic")).json()
  ).data.clinic;
  await expect(
    page.getByRole("heading", { name: currentClinic.nameAr, exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/public.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "اللغة", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Appearance" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({
    path: "test-results/screenshots/english-dark.png",
    fullPage: true,
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual([
    "praxisrx-language",
    "praxisrx-theme",
  ]);
});
test("staff register actual patient and offline form does not submit", async ({
  page,
}) => {
  await page.goto("/staff");
  await page.getByLabel("اسم المستخدم", { exact: true }).fill(username);
  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "يوم العمل", exact: true }),
  ).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "المرضى", exact: true })
    .click();
  await page.getByRole("button", { name: "إضافة المريض", exact: true }).click();
  const name = "طفل اختبار " + Date.now();
  const form = page
    .locator(".card")
    .filter({ has: page.getByRole("heading", { name: "إضافة", exact: true }) });
  await form.getByLabel("الاسم", { exact: true }).fill(name);
  await form.getByLabel("تاريخ الميلاد", { exact: true }).fill("2023-01-20");
  await form.getByLabel("النوع", { exact: true }).selectOption("male");
  await form
    .getByLabel("الهاتف", { exact: true })
    .fill("010" + String(Date.now()).slice(-8));
  await form.getByRole("button", { name: "حفظ الطفل", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const response = await page.request.get(
    "/api/v1/staff/patients?search=" + encodeURIComponent(name),
  );
  expect(
    (await response.json()).data.some((p: any) => p.name === name),
  ).toBeTruthy();
  await page.context().setOffline(true);
  await expect(
    page.locator(".offline-banner").filter({ hasText: "الحفظ معطل" }),
  ).toBeVisible();
  const saveButtons = page.getByRole("button", { name: /^حفظ(?: الطفل)?$/ });
  expect(await saveButtons.count()).toBeGreaterThan(0);
  for (const save of await saveButtons.all()) await expect(save).toBeDisabled();
  await page.context().setOffline(false);
});
test("actual signed record appears to verified guardian and restricted record stays hidden", async ({
  page,
}) => {
  await page.goto("/staff");
  const login = await command(page.request, "/staff/auth/login", {
    username,
    password,
  });
  const csrf = login.csrf;
  const nonce = Date.now();
  const patient = await command(
    page.request,
    "/staff/patients",
    {
      name: "طفل الخصوصية " + nonce,
      dob: "2022-06-01",
      gender: "female",
      phone: "01055556666",
      address: "Test",
      guardians: [],
      contacts: [],
      temporary: false,
      identityReason: "",
      duplicateReason: "Isolated fixture",
    },
    csrf,
  );
  const policyIds: string[] = [];
  for (const kind of ["privacy", "terms", "refund"]) {
    const policy = await command(
      page.request,
      "/staff/policies",
      {
        kind,
        language: "ar",
        title: "سياسة اختبار " + kind,
        content: "Synthetic isolated development policy.",
        published: true,
      },
      csrf,
    );
    policyIds.push(policy.id);
  }
  const guardian = await command(
    page.request,
    "/guardian/auth/register",
    {
      username: "e2e.guardian." + nonce,
      name: "ولي أمر اختبار",
      phone: "01099998888",
      password,
      identity: "E2E-IDENTITY-" + nonce,
      address: "Synthetic development fixture address",
      policyIds,
    },
    csrf,
  );
  const civilDay = (
    await (await page.request.get("/api/v1/staff/reception/day")).json()
  ).data.day;
  const slotsResponse = await page.request.get(
    "/api/v1/staff/appointments/slots?day=" +
      civilDay +
      "&visitType=e2e-examination&priority=normal",
  );
  const slots = (await slotsResponse.json()).data;
  expect(slots.length).toBeGreaterThan(0);
  const privacyAppointment = await command(
    page.request,
    "/staff/appointments",
    {
      patientId: patient.id,
      startAt: slots[0].startAt,
      visitType: "e2e-examination",
      priority: "normal",
      source: "staff",
      notes: "Synthetic same-day attended privacy fixture",
    },
    csrf,
  );
  const visit = await command(
    page.request,
    "/staff/visits",
    {
      patientId: patient.id,
      appointmentId: privacyAppointment.id,
      visitType: "e2e-examination",
      priority: "normal",
      slotAt: slots[0].startAt,
      chiefComplaint: "Synthetic attended fixture",
    },
    csrf,
  );
  await command(
    page.request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      patientId: patient.id,
      visitId: visit.id,
      inPerson: true,
      relationship: "parent",
      evidenceNote: "Synthetic fixture identity and relationship verified",
    },
    csrf,
  );
  const record = await command(
    page.request,
    "/staff/records",
    {
      patientId: patient.id,
      kind: "note",
      body: {
        examination: "نتيجة اختبار خصوصية واضحة",
        diagnosis: "Synthetic test",
      },
    },
    csrf,
  );
  await command(
    page.request,
    "/staff/records/" + record.id + "/sign",
    { version: record.version },
    csrf,
  );
  await page.goto("/staff/clinical");
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  await expect(
    page.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/doctor-workspace.png",
    fullPage: true,
  });
  await command(page.request, "/guardian/auth/login", {
    username: "e2e.guardian." + nonce,
    password,
  });
  await page.goto("/guardian/records");
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  await expect(
    page.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/guardian-portal.png",
    fullPage: true,
  });
  await page.goto("/guardian/finance");
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  await page
    .locator(".tabs")
    .getByRole("button", { name: "التحويلات", exact: true })
    .click();
  const proof = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "تسجيل تحويل للتحقق",
      exact: true,
    }),
  });
  await proof.getByText("إرفاق ملف", { exact: true }).first().click();
  const imageBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#087f80";
    context.fillRect(0, 0, 1, 1);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const imageBytes = Buffer.from(imageBase64, "base64");
  const proofName = "e2e-proof-" + nonce + ".png";
  await proof.getByLabel("ملف المرفق", { exact: true }).setInputFiles({
    name: proofName,
    mimeType: "image/png",
    buffer: imageBytes,
  });
  await proof.getByRole("button", { name: "إرفاق ملف", exact: true }).click();
  const proofRow = proof.locator("tbody tr").filter({ hasText: proofName });
  await expect(proofRow.getByText(proofName, { exact: true })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    proofRow.getByRole("button", { name: "تنزيل", exact: true }).click(),
  ]);
  const downloaded = await readFile((await download.path())!);
  expect(downloaded.subarray(0, 8)).toEqual(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  expect(downloaded.readUInt32BE(16)).toBe(1);
  expect(downloaded.readUInt32BE(20)).toBe(1);
  const pixel = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  }, downloaded.toString("base64"));
  expect(pixel).toEqual([8, 127, 128, 255]);
  await page.goto("/guardian/records");
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  await expect(
    page.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toBeVisible();
  await command(
    page.request,
    "/staff/records/" + record.id + "/restrict",
    {
      version: record.version + 1,
      restricted: true,
      reason: "Synthetic privacy check",
    },
    csrf,
  );
  await expect(
    page.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toHaveCount(0, { timeout: 2000 });
  const secretaryUsername = "e2e.secretary." + nonce;
  await command(
    page.request,
    "/staff/users",
    {
      portal: "staff",
      username: secretaryUsername,
      name: "سكرتير الاختبار",
      password,
      permissions: [
        "patients.read",
        "visits.manage",
        "visits.intake",
        "appointments.manage",
      ],
    },
    csrf,
  );
  await command(page.request, "/staff/auth/login", {
    username: secretaryUsername,
    password,
  });
  await page.goto("/staff/queue");
  await expect(
    page.getByRole("heading", {
      name: "مكتب الاستقبال",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  await page
    .locator(".reception-queue-panel tbody")
    .getByText(patient.name, { exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "الشكوى الرئيسية", exact: true }),
  ).toHaveValue("Synthetic attended fixture");
  await page.screenshot({
    path: "test-results/screenshots/secretary-queue.png",
    fullPage: true,
  });
});

test("schedule settings generate distinct visit type IDs and preserve them when names change", async ({
  page,
}) => {
  const auth = await command(page.request, "/staff/auth/login", {
    username,
    password,
  });
  const original = (
    await (await page.request.get("/api/v1/staff/settings")).json()
  ).data;
  const nonce = Date.now();
  const newNames = [
    "نوع زيارة تلقائي أول " + nonce,
    "نوع زيارة تلقائي ثان " + nonce,
  ];
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const schedule = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "أنواع الزيارات والأسعار",
      exact: true,
      level: 2,
    }),
  });
  const rows = schedule.locator(".edit-row");
  const readSettings = async () =>
    (await (await page.request.get("/api/v1/staff/settings")).json()).data;
  const saveSchedule = async () => {
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/staff/settings/schedule") &&
        r.request().method() === "PUT",
    );
    await schedule.getByRole("button", { name: "حفظ", exact: true }).click();
    const saved = await response;
    expect(saved.ok(), await saved.text()).toBeTruthy();
    await expect(
      schedule.getByRole("button", { name: "حفظ", exact: true }),
    ).toBeEnabled();
  };
  try {
    await page.goto("/staff/admin/visit-types");
    await expect(rows).toHaveCount(original.schedule.visitTypes.length);
    expect(original.schedule.visitTypes.map((type: any) => type.id)).toEqual(
      expect.arrayContaining(["e2e-examination", "e2e-journey"]),
    );
    await rows
      .first()
      .getByLabel("اسم نوع الزيارة بالإنجليزية", { exact: true })
      .fill("Renamed existing type " + nonce);
    for (const [index, name] of newNames.entries()) {
      await schedule
        .getByRole("button", { name: "إضافة نوع الزيارة", exact: true })
        .click();
      const row = rows.nth(original.schedule.visitTypes.length + index);
      await row
        .getByLabel("اسم نوع الزيارة بالعربية", { exact: true })
        .fill(name);
      await row
        .getByLabel("اسم نوع الزيارة بالإنجليزية", { exact: true })
        .fill("Automatic visit type " + index + " " + nonce);
      await row
        .getByLabel("مدة الزيارة العادية والعاجلة (بالدقائق)", { exact: true })
        .fill("15");
      await row
        .getByLabel("أجر الزيارة (بالجنيه)", { exact: true })
        .fill("100");
      await row
        .getByLabel("أجر الزيارة العاجلة (بالجنيه)", { exact: true })
        .fill("150");
    }
    // Staff can save complete visit types without entering or editing an internal code.
    await expect(schedule.getByLabel("الرمز", { exact: true })).toHaveCount(0);
    await saveSchedule();
    const saved = await readSettings();
    const savedTypes = saved.schedule.visitTypes;
    expect(
      savedTypes
        .slice(0, original.schedule.visitTypes.length)
        .map((type: any) => type.id),
    ).toEqual(original.schedule.visitTypes.map((type: any) => type.id));
    expect(savedTypes[0].nameEn).toBe("Renamed existing type " + nonce);
    const added = newNames.map((name) =>
      savedTypes.find((type: any) => type.nameAr === name),
    );
    for (const type of added) {
      expect(type).toBeTruthy();
      expect(type.id).toMatch(uuid);
    }
    const addedIds = added.map((type) => type.id);
    expect(new Set(savedTypes.map((type: any) => type.id)).size).toBe(
      savedTypes.length,
    );
    await page.reload();
    await expect(rows).toHaveCount(savedTypes.length);
    const renamed = "نوع زيارة تلقائي معدل " + nonce;
    await rows
      .nth(original.schedule.visitTypes.length)
      .getByLabel("اسم نوع الزيارة بالعربية", { exact: true })
      .fill(renamed);
    await rows
      .nth(original.schedule.visitTypes.length)
      .getByLabel("اسم نوع الزيارة بالإنجليزية", { exact: true })
      .fill("Renamed automatic visit type " + nonce);
    await saveSchedule();
    const updatedTypes = (await readSettings()).schedule.visitTypes;
    expect(updatedTypes.map((type: any) => type.id)).toEqual(
      savedTypes.map((type: any) => type.id),
    );
    expect(updatedTypes.find((type: any) => type.nameAr === renamed)?.id).toBe(
      addedIds[0],
    );
    expect(
      updatedTypes.find((type: any) => type.nameAr === newNames[1])?.id,
    ).toBe(addedIds[1]);
  } finally {
    const current = await readSettings();
    await command(
      page.request,
      "/staff/settings/schedule",
      { version: current._versions.schedule, value: original.schedule },
      auth.csrf,
      "PUT",
    );
  }
});

test("clinic settings preserve multiline details, typed phones and different weekday hours through reload", async ({
  page,
}) => {
  const auth = await command(page.request, "/staff/auth/login", {
    username,
    password,
  });
  const readSettings = async () =>
    (await (await page.request.get("/api/v1/staff/settings")).json()).data;
  const original = await readSettings();
  const legacyClinic = { ...original.clinic, phone: "0212345678" };
  delete legacyClinic.phones;
  delete legacyClinic.mapsUrl;
  const legacySchedule = {
    ...original.schedule,
    days: [0, 2],
    opens: "09:00",
    closes: "15:30",
  };
  delete legacySchedule.weeklyHours;
  const specialtyAr = "استشاري طب الأطفال\nماجستير طب الأطفال\nجامعة الاختبار";
  const specialtyEn =
    "Consultant pediatrician\nMSc Pediatrics\nSynthetic university";
  const address = "12 شارع الاختبار\nالطابق الثاني، عيادة 3\nالقاهرة";
  const addressEn = "12 Synthetic Street\nSecond floor, Clinic 3\nCairo";
  const mapsUrl = "https://maps.google.com/?q=synthetic-clinic-test";
  const phones = [
    { number: "+201000001234", kind: "mobile" },
    { number: "02 3333 4444", kind: "landline" },
    { number: "+201011223344", kind: "whatsapp" },
    {
      number: "+201022334455",
      kind: "other",
      labelAr: "حجز المواعيد",
      labelEn: "Appointment booking",
    },
  ];
  const weeklyHours = [
    { day: 0, label: "الأحد", opens: "09:30", closes: "13:30" },
    { day: 2, label: "الثلاثاء", opens: "15:00", closes: "20:15" },
    { day: 4, label: "الخميس", opens: "11:00", closes: "17:45" },
  ];
  const identity = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "البيانات والهوية",
      exact: true,
      level: 2,
    }),
  });
  const clinic = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "التواصل والموقع",
      exact: true,
      level: 2,
    }),
  });
  const schedule = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "ساعات العمل",
      exact: true,
      level: 2,
    }),
  });
  const openSchedule = async () => page.goto("/staff/admin/hours");
  const save = async (key: string, card: typeof clinic) => {
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/staff/settings/" + key) &&
        r.request().method() === "PUT",
    );
    await card.getByRole("button", { name: "حفظ", exact: true }).click();
    const saved = await response;
    expect(saved.ok(), await saved.text()).toBeTruthy();
    await expect(
      card.getByRole("button", { name: "حفظ", exact: true }),
    ).toBeEnabled();
  };
  try {
    await command(
      page.request,
      "/staff/settings/clinic",
      {
        version: original._versions.clinic,
        value: legacyClinic,
      },
      auth.csrf,
      "PUT",
    );
    await command(
      page.request,
      "/staff/settings/schedule",
      {
        version: original._versions.schedule,
        value: legacySchedule,
      },
      auth.csrf,
      "PUT",
    );
    await page.goto("/staff/admin/clinic?section=identity");
    await expect(
      identity.getByLabel("التخصص والمؤهلات بالعربية", { exact: true }),
    ).toHaveValue(legacyClinic.specialtyAr);
    await page.goto("/staff/admin/clinic?section=contact");
    await expect(
      clinic.getByRole("textbox", { name: "رقم الهاتف", exact: true }),
    ).toHaveValue("0212345678");
    await expect(
      clinic.getByRole("combobox", { name: "نوع وسيلة الإتصال", exact: true }),
    ).toHaveValue("mobile");
    await expect(
      clinic.getByLabel("عنوان العيادة بالعربية", { exact: true }),
    ).toHaveValue(legacyClinic.address);
    await openSchedule();
    for (const label of ["الأحد", "الثلاثاء"]) {
      await expect(
        schedule.getByRole("checkbox", { name: label, exact: true }),
      ).toBeChecked();
      await expect(
        schedule.getByLabel("وقت فتح العيادة يوم " + label, { exact: true }),
      ).toHaveValue("09:00");
      await expect(
        schedule.getByLabel("وقت إغلاق العيادة يوم " + label, { exact: true }),
      ).toHaveValue("15:30");
    }
    await expect(
      schedule.getByRole("checkbox", { name: "الاثنين", exact: true }),
    ).not.toBeChecked();
    await page.goto("/staff/admin/clinic?section=identity");
    await identity
      .getByLabel("التخصص والمؤهلات بالعربية", { exact: true })
      .fill(specialtyAr);
    await identity
      .getByLabel("التخصص والمؤهلات بالإنجليزية", { exact: true })
      .fill(specialtyEn);
    await save("clinic", identity);
    await page.goto("/staff/admin/clinic?section=contact");
    await clinic
      .getByLabel("عنوان العيادة بالعربية", { exact: true })
      .fill(address);
    await clinic
      .getByLabel("عنوان العيادة بالإنجليزية", { exact: true })
      .fill(addressEn);
    await clinic
      .getByLabel("رابط موقع العيادة على الخرائط (اختياري)", { exact: true })
      .fill(mapsUrl);
    for (const [index, phone] of phones.entries()) {
      if (index)
        await clinic
          .getByRole("button", { name: "إضافة وسيلة إتصال", exact: true })
          .click();
      const contact = clinic.locator(".clinic-phone-row").nth(index);
      await contact
        .getByRole("textbox", {
          name: "رقم الهاتف",
          exact: true,
        })
        .fill(phone.number);
      await contact
        .getByRole("combobox", {
          name: "نوع وسيلة الإتصال",
          exact: true,
        })
        .selectOption(phone.kind);
      if (phone.labelAr)
        await contact
          .getByLabel("الوصف بالعربية", {
            exact: true,
          })
          .fill(phone.labelAr);
      if (phone.labelEn)
        await contact
          .getByLabel("الوصف بالإنجليزية", {
            exact: true,
          })
          .fill(phone.labelEn);
    }
    await save("clinic", clinic);
    const savedClinic = (await readSettings()).clinic;
    expect(savedClinic).toMatchObject({
      specialtyAr,
      specialtyEn,
      address,
      addressEn,
      mapsUrl,
      phones,
      phone: phones[0].number,
    });
    await page.reload();
    await page.goto("/staff/admin/clinic?section=identity");
    await expect(
      identity.getByLabel("التخصص والمؤهلات بالعربية", { exact: true }),
    ).toHaveValue(specialtyAr);
    await expect(
      identity.getByLabel("التخصص والمؤهلات بالإنجليزية", { exact: true }),
    ).toHaveValue(specialtyEn);
    await page.goto("/staff/admin/clinic?section=contact");
    await expect(
      clinic.getByLabel("عنوان العيادة بالعربية", { exact: true }),
    ).toHaveValue(address);
    await expect(
      clinic.getByLabel("عنوان العيادة بالإنجليزية", { exact: true }),
    ).toHaveValue(addressEn);
    await expect(
      clinic.getByLabel("رابط موقع العيادة على الخرائط (اختياري)", {
        exact: true,
      }),
    ).toHaveValue(mapsUrl);
    for (const [index, phone] of phones.entries()) {
      const contact = clinic.locator(".clinic-phone-row").nth(index);
      await expect(
        contact.getByRole("textbox", {
          name: "رقم الهاتف",
          exact: true,
        }),
      ).toHaveValue(phone.number);
      await expect(
        contact.getByRole("combobox", {
          name: "نوع وسيلة الإتصال",
          exact: true,
        }),
      ).toHaveValue(phone.kind);
      if (phone.labelAr)
        await expect(
          contact.getByLabel("الوصف بالعربية", {
            exact: true,
          }),
        ).toHaveValue(phone.labelAr);
      if (phone.labelEn)
        await expect(
          contact.getByLabel("الوصف بالإنجليزية", {
            exact: true,
          }),
        ).toHaveValue(phone.labelEn);
    }
    if (test.info().project.name === "chromium")
      await page.screenshot({
        path: "test-results/screenshots/clinic-details.png",
        fullPage: true,
      });
    await openSchedule();
    for (const hours of weeklyHours) {
      await schedule
        .getByRole("checkbox", { name: hours.label, exact: true })
        .check();
      await schedule
        .getByLabel("وقت فتح العيادة يوم " + hours.label, { exact: true })
        .fill(hours.opens);
      await schedule
        .getByLabel("وقت إغلاق العيادة يوم " + hours.label, { exact: true })
        .fill(hours.closes);
    }
    await save("schedule", schedule);
    const savedSchedule = (await readSettings()).schedule;
    expect(savedSchedule.weeklyHours).toEqual([
      { day: 0, opens: "09:30", closes: "13:30" },
      { day: 2, opens: "15:00", closes: "20:15" },
      { day: 4, opens: "11:00", closes: "17:45" },
    ]);
    expect(savedSchedule.days).toEqual([0, 2, 4]);
    expect(savedSchedule.visitTypes.map((type: any) => type.id)).toEqual(
      original.schedule.visitTypes.map((type: any) => type.id),
    );
    await page.reload();
    for (const hours of weeklyHours) {
      await expect(
        schedule.getByRole("checkbox", { name: hours.label, exact: true }),
      ).toBeChecked();
      await expect(
        schedule.getByLabel("وقت فتح العيادة يوم " + hours.label, {
          exact: true,
        }),
      ).toHaveValue(hours.opens);
      await expect(
        schedule.getByLabel("وقت إغلاق العيادة يوم " + hours.label, {
          exact: true,
        }),
      ).toHaveValue(hours.closes);
    }
    await expect(
      schedule.getByRole("checkbox", { name: "الاثنين", exact: true }),
    ).not.toBeChecked();
    await expect(
      schedule.getByLabel("وقت فتح العيادة يوم الاثنين", { exact: true }),
    ).toBeDisabled();
    if (test.info().project.name === "chromium")
      await page.screenshot({
        path: "test-results/screenshots/clinic-weekly-hours.png",
        fullPage: true,
      });
  } finally {
    const current = await readSettings();
    await command(
      page.request,
      "/staff/settings/clinic",
      { version: current._versions.clinic, value: original.clinic },
      auth.csrf,
      "PUT",
    );
    await command(
      page.request,
      "/staff/settings/schedule",
      { version: current._versions.schedule, value: original.schedule },
      auth.csrf,
      "PUT",
    );
  }
});

test("actual Go print-engine SVG renders under the embedded server CSP", async ({
  page,
  request,
}) => {
  const auth = await command(request, "/staff/auth/login", {
    username,
    password,
  });
  const name = "Synthetic print preview " + Date.now();
  await command(
    request,
    "/staff/print-templates",
    {
      name,
      body: {
        widthMm: 148,
        heightMm: 210,
        orientation: "portrait",
        margins: { top: 8, right: 8, bottom: 8, left: 8 },
        fields: [
          {
            id: "patient",
            key: "patientName",
            text: "",
            x: 10,
            y: 12,
            width: 125,
            height: 18,
            font: "Amiri",
            fontSize: 16,
            alignment: "right",
            rtl: true,
            visible: true,
          },
        ],
      },
    },
    auth.csrf,
  );
  await page.goto("/staff/admin/print-templates");
  await page.getByLabel("اسم المستخدم", { exact: true }).fill(username);
  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(page.locator(".live-indicator")).toBeVisible();
  const layouts = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "قوالب الطباعة",
      exact: true,
      level: 2,
    }),
  });
  await layouts.locator("tbody").getByText(name, { exact: true }).click();
  const preview = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "معاينة فعلية من محرّك الطباعة",
      exact: true,
      level: 2,
    }),
  });
  await preview.locator("textarea").first().fill("طفل معاينة اصطناعي أحمد");
  await preview
    .getByRole("button", { name: "إنشاء المعاينة", exact: true })
    .click();
  const image = page.getByRole("img", {
    name: "معاينة قالب الطباعة",
    exact: true,
  });
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
      ),
    )
    .toBeTruthy();
  await page.screenshot({
    path: "test-results/screenshots/print-preview.png",
    fullPage: true,
  });
  const notices = await page.request.get("/THIRD-PARTY-NOTICES.txt");
  expect(notices.ok()).toBeTruthy();
  expect(await notices.text()).toContain("Noto");
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const keys = await Promise.all(
      names.map(async (name) =>
        (await (await caches.open(name)).keys()).map((request) => ({
          url: request.url,
          method: request.method,
        })),
      ),
    );
    return keys.flat();
  });
  expect(
    cached.every(
      (request) =>
        request.method === "GET" &&
        !new URL(request.url).pathname.startsWith("/api/"),
    ),
  ).toBeTruthy();
  expect(await page.evaluate(async () => await indexedDB.databases())).toEqual(
    [],
  );
});

test("temporary guardian password and current-policy acknowledgements gate the real portal after reconnect", async ({
  page,
  playwright,
}) => {
  const nonce = Date.now();
  const staff = await playwright.request.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const auth = await command(staff, "/staff/auth/login", {
    username,
    password,
  });
  const account = await command(
    staff,
    "/staff/guardian-accounts",
    {
      name: "ولي أمر مؤقت " + nonce,
      phone: "010" + String(nonce).slice(-8),
      identity: "Synthetic verified ID " + nonce,
      address: "Synthetic temporary guardian address",
    },
    auth.csrf,
  );
  expect(account.temporaryPassword).toBeTruthy();
  await page.goto("/guardian");
  await page
    .getByLabel("اسم المستخدم", { exact: true })
    .fill(account.user.username);
  await page
    .getByLabel("كلمة المرور", { exact: true })
    .fill(account.temporaryPassword);
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "تغيير كلمة المرور", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "مراجعة سياسات العيادة الحالية",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByLabel("كلمة المرور الجديدة", { exact: true }).fill(password);
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  const gate = page.locator(".card").filter({
    has: page.getByRole("heading", {
      name: "مراجعة سياسات العيادة الحالية",
      exact: true,
    }),
  });
  await expect(gate).toBeVisible();
  await expect(gate.locator(".policy-text")).toHaveCount(3);
  for (const checkbox of await gate.getByRole("checkbox").all())
    await checkbox.check();
  await gate
    .getByRole("button", { name: "الموافقة والمتابعة", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "الرئيسية", level: 1 }),
  ).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "الأطفال", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "طلب إضافة طفل", exact: true }),
  ).toBeVisible();
  await page.context().setOffline(true);
  await expect(
    page.locator(".offline-banner").filter({ hasText: "الحفظ معطل" }),
  ).toBeVisible();
  await command(
    staff,
    "/staff/policies",
    {
      kind: "privacy",
      language: "ar",
      title: "سياسة خصوصية محدثة " + nonce,
      content:
        "Synthetic new current-policy version requiring explicit guardian acknowledgement.",
      published: true,
    },
    auth.csrf,
  );
  await page.context().setOffline(false);
  await expect(
    page.getByRole("heading", {
      name: "مراجعة سياسات العيادة الحالية",
      exact: true,
    }),
  ).toBeVisible({ timeout: 5000 });
  await expect(gate.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(
    gate.getByText("سياسة خصوصية محدثة " + nonce, { exact: false }),
  ).toBeVisible();
  for (const checkbox of await gate.getByRole("checkbox").all())
    await checkbox.check();
  await gate
    .getByRole("button", { name: "الموافقة والمتابعة", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "طلب إضافة طفل", exact: true }),
  ).toBeVisible();
  await staff.dispose();
});

test("clinical timeline loads older actual records without reversing the newest-first order", async ({
  page,
}) => {
  test.setTimeout(90000);
  const nonce = Date.now();
  const auth = await command(page.request, "/staff/auth/login", {
    username,
    password,
  });
  const patient = await command(
    page.request,
    "/staff/patients",
    {
      name: "طفل ترقيم السجل " + nonce,
      dob: "2022-04-01",
      gender: "female",
      phone: "010" + String(nonce).slice(-8),
      address: "Synthetic pagination fixture",
      temporary: false,
      contacts: [],
      guardians: [],
    },
    auth.csrf,
  );
  for (let index = 0; index < 26; index++)
    await command(
      page.request,
      "/staff/records",
      {
        patientId: patient.id,
        kind: "note",
        body: {
          examination: "Pagination " + nonce + " record " + index,
          diagnosis: "Synthetic bounded history test",
        },
      },
      auth.csrf,
    );
  await page.goto("/staff/clinical");
  await page.getByLabel("بحث عن طفل", { exact: true }).fill(patient.name);
  await expect(
    page
      .getByLabel("المريض", { exact: true })
      .locator("option")
      .filter({ hasText: patient.name }),
  ).toHaveCount(1);
  await page.getByLabel("المريض", { exact: true }).selectOption(patient.id);
  const timeline = page.locator(".timeline");
  await expect(timeline.locator(".card")).toHaveCount(25);
  await expect(timeline.locator(".card").first()).toContainText(
    "Pagination " + nonce + " record 25",
  );
  await expect(
    timeline.getByText("Pagination " + nonce + " record 0", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "تحميل سجلات أقدم", exact: true })
    .click();
  await expect(timeline.locator(".card")).toHaveCount(26);
  await expect(
    timeline.getByText("Pagination " + nonce + " record 0", { exact: true }),
  ).toBeVisible();
  await expect(timeline.locator(".card").first()).toContainText(
    "Pagination " + nonce + " record 25",
  );
  await expect(
    page.getByRole("button", { name: "تحميل سجلات أقدم", exact: true }),
  ).toHaveCount(0);
});
