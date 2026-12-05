import {
  test,
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { mkdir } from "node:fs/promises";
const password = "Synthetic-E2E-Password-2026!";
const username = "e2e.physician";
// The setup account administers the clinic. It switches to the doctor or
// reception workspace and opens one of that workspace's applications.
async function openWorkspaceApp(
  page: Page,
  workspace: "الطبيب" | "الاستقبال",
  application: string,
) {
  await page.goto("/staff/admin");
  await page
    .getByRole("button", { name: "تبديل المساحة", exact: true })
    .press("Enter");
  await page
    .getByRole("group", { name: "المساحات المتاحة" })
    .getByRole("button", { name: "فتح مساحة " + workspace, exact: true })
    .click();
  await page
    .getByRole("main")
    .getByRole("navigation")
    .getByRole("button", { name: new RegExp("^" + application) })
    .click();
}
async function openGuardianTreatmentPlans(page: Page, patientName: string) {
  await page.goto("/guardian/children");
  await page
    .getByRole("button", {
      name: "السجلات الطبية للمريض " + patientName,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "خطة العلاج", exact: true })
    .click();
}
async function openReceptionAction(page: Page, row: Locator, name: string) {
  const menu = row.locator(".reception-action-menu > summary");
  const action = page
    .getByRole("group", { name: "مزيد من الإجراءات", exact: true })
    .getByRole("button", { name, exact: true });
  // The row can remount when the reception application's permissions finish loading.
  await until(
    () => menu.press("ArrowDown", { timeout: 3000 }),
    () => expect(action).toBeEnabled({ timeout: 1500 }),
    15000,
  );
  await action.click({ timeout: 5000 });
}
// The dev server allows 20 sign-ins per minute per address, and CI runs this
// spec in two browsers back to back, so a sign-in waits out the limiter.
async function signIn(
  request: APIRequestContext,
  portal: "staff" | "guardian",
  user: string,
  secret: string,
) {
  for (let attempt = 0; ; attempt++) {
    const response = await request.fetch("/api/v1/" + portal + "/auth/login", {
      method: "POST",
      data: { username: user, password: secret },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    if (response.status() === 429 && attempt < 15) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      continue;
    }
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).data as { csrf: string; actor: any };
  }
}
const physicianSession = (context: BrowserContext) =>
  signIn(context.request, "staff", username, password);
// Right after a save the app re-renders its lists, and a click landing in that
// moment is occasionally lost (more often in WebKit). Repeat an action until
// its visible result appears instead of assuming the first click took effect.
async function until(
  action: () => Promise<unknown>,
  done: () => Promise<unknown>,
  timeout = 30000,
) {
  await expect(async () => {
    try {
      await done();
      return;
    } catch {}
    await action();
    await done();
  }).toPass({ timeout, intervals: [500, 1000, 2000] });
}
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
        // Align booking dates and attendance workdays for the same-day journey.
        workday: { closesAt: "00:00", closesNextDay: true },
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
  const fixtureAuth = await signIn(request, "staff", username, password);
  // This isolated integration fixture explicitly enables guardian journeys.
  const fixtureSettings = (
    await (await request.get("/api/v1/staff/settings")).json()
  ).data;
  if (fixtureSettings.security?.guardianPortalEnabled !== true)
    await command(
      request,
      "/staff/settings/security",
      {
        version: fixtureSettings._versions?.security || 0,
        value: { ...fixtureSettings.security, guardianPortalEnabled: true },
      },
      fixtureAuth.csrf,
      "PUT",
    );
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
    .getByLabel("الاسم الكامل", { exact: true })
    .fill("ولي أمر المسار " + nonce);
  await page
    .getByLabel("رقم الهاتف المحمول", { exact: true })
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
    page.locator(".guardian-signup").getByRole("checkbox"),
  ).toHaveCount(3);
  for (const checkbox of await page.getByRole("checkbox").all())
    await checkbox.check();
  const [registration] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/guardian/auth/register") &&
        response.request().method() === "POST",
    ),
    page
      .getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true })
      .click(),
  ]);
  expect(
    registration.ok(),
    `Guardian registration returned HTTP ${registration.status()}`,
  ).toBeTruthy();
  await expect(
    page.getByRole("heading", { name: "تم إنشاء حسابك", level: 2 }),
  ).toBeVisible();
  await page
    .locator(".guardian-signup-welcome")
    .getByRole("button", { name: "الدخول إلى حسابي", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "الرئيسية", level: 1 }),
  ).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "المرضى", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "المرضى", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText(/يربط فريق العيادة أطفالك بحسابك/),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  // Phones get a bottom tab bar; pages beyond the first four live in "More".
  await page
    .getByRole("navigation", { name: "مساحة ولي الأمر" })
    .getByRole("button", { name: "المزيد", exact: true })
    .press("Enter");
  await page
    .getByRole("dialog", { name: "المزيد" })
    .getByRole("button", { name: /الملف الشخصي/ })
    .press("Enter");
  await expect(
    page.getByRole("main").getByRole("heading", {
      name: "الملف الشخصي",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  const settings = page.getByRole("tablist", { name: "إعدادات الحساب" });
  await settings.getByRole("tab", { name: "البيانات الشخصية" }).press("End");
  const security = settings.getByRole("tab", { name: "الأمان وكلمة المرور" });
  await expect(security).toBeFocused();
  await expect(security).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "إنشاء رمز الربط", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByLabel("كلمة المرور الحالية", { exact: true }),
  ).toBeFocused();
  await page.screenshot({
    path: "test-results/screenshots/guardian-mobile.png",
    fullPage: true,
  });
});

test("appointment, attendance, consultation finish and cash refund through two real staff sessions", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  const nonce = Date.now();
  const physician = await physicianSession(page.context());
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
      // Staff accounts inherit their system role; the built-in reception
      // role covers registration, booking, attendance, payments and refunds.
      workspaceRole: "assistant",
    },
    physician.csrf,
  );
  const context = await browser.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const secretary = await context.newPage();
  await signIn(context.request, "staff", secretaryUsername, password);
  await secretary.goto("/staff");
  await expect(
    secretary.getByRole("heading", { name: "مساحة الاستقبال", level: 1 }),
  ).toBeVisible();
  await secretary
    .getByRole("navigation", { name: "تطبيقات الاستقبال" })
    .getByRole("button", { name: /^مكتب حجز وتسجيل/ })
    .click();
  await expect(secretary.locator(".sidebar")).toHaveCount(0);
  const workdayResponse = await page.request.get("/api/v1/staff/reception/day");
  await expect(workdayResponse).toBeOK();
  const workdayDate = (await workdayResponse.json()).data.day;
  // The desk starts from a patient search; one dialog books or registers.
  await secretary
    .getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true })
    .fill(patient.name);
  await secretary.getByRole("option").filter({ hasText: patient.name }).click();
  const booking = secretary.locator("#reception-registration-dialog");
  await booking
    .locator(".registration-mode-choice")
    .getByRole("button", { name: "حجز زيارة", exact: true })
    .click();
  await booking
    .getByRole("combobox", { name: "نوع الزيارة", exact: true })
    .selectOption("e2e-journey");
  await booking
    .getByRole("combobox", { name: "طريقة الدفع", exact: true })
    .selectOption("cash");
  await expect(booking.getByLabel("التاريخ", { exact: true })).toHaveValue(
    workdayDate.replaceAll("-", "/"),
  );
  await booking.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(booking).toHaveCount(0);
  const expectedRow = secretary
    .locator(".reception-appointments-table tbody tr")
    .filter({ hasText: patient.name });
  const attendance = secretary
    .getByRole("dialog")
    .filter({ hasText: "تأكيد تسجيل الحضور" });
  await until(
    () =>
      expectedRow.getByRole("button", { name: "الحضور", exact: true }).click(),
    () => expect(attendance).toBeVisible({ timeout: 3000 }),
  );
  const [arrivalResponse] = await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/staff/visits") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    attendance
      .getByRole("button", { name: "تسجيل الحضور", exact: true })
      .click(),
  ]);
  const visit = (await arrivalResponse.json()).data;
  expect(visit.patientId).toBe(patient.id);
  await expect(attendance).toHaveCount(0);
  await openWorkspaceApp(page, "الطبيب", "الكشف على المرضى");
  await expect(page).toHaveURL(/\/staff\/clinical(\?|$)/);
  await secretary.bringToFront();
  const queuedRow = secretary
    .locator(".reception-queue-table tbody tr")
    .filter({ hasText: patient.name });
  await openReceptionAction(secretary, queuedRow, "الشكوى والقياسات");
  const intake = secretary.getByRole("dialog", { name: "الشكوى والقياسات" });
  await intake
    .getByLabel("الشكوى الرئيسية", { exact: true })
    .fill("Synthetic journey complaint");
  await intake.getByRole("spinbutton", { name: /الوزن/ }).fill("17.5");
  await Promise.all([
    secretary.waitForResponse(
      (response) =>
        response.url().endsWith("/observations") &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    intake.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  await expect(intake).toHaveCount(0);
  await queuedRow
    .getByRole("button", { name: "دخول الغرفة", exact: true })
    .click();
  await Promise.all([
    secretary.waitForResponse(
      (response) => response.url().endsWith("/room-entry") && response.ok(),
    ),
    secretary
      .getByRole("dialog", { name: "دخول الغرفة" })
      .getByRole("button", { name: "دخول الغرفة", exact: true })
      .click(),
  ]);
  // The doctor workspace opens the patient who just entered the room.
  await page.bringToFront();
  await expect(
    page
      .getByRole("region", { name: "قائمة المرضى بالغرفة" })
      .getByRole("button", { name: new RegExp("^" + patient.name) }),
  ).toHaveAttribute("aria-pressed", "true");
  const summary = page.getByRole("region", { name: "ملخص المريض والزيارة" });
  await expect(summary).toContainText("Synthetic journey complaint");
  await expect(summary).toContainText("17.5 كيلوجرام");
  await page.screenshot({
    path: "test-results/screenshots/doctor-current-visit.png",
    fullPage: true,
  });
  await secretary.screenshot({
    path: "test-results/screenshots/secretary-queue.png",
    fullPage: true,
  });
  const sections = page.getByRole("navigation", {
    name: "أقسام رعاية المريض",
  });
  const main = page.getByRole("main");
  await sections.getByRole("button", { name: "النمو", exact: true }).click();
  await expect(
    main
      .getByRole("table", { name: "القياسات المسجلة" })
      .getByRole("row")
      .filter({ hasText: "17.5 كيلوجرام" }),
  ).toHaveCount(1);
  await sections
    .getByRole("button", { name: "التاريخ المرضى", exact: true })
    .click();
  const allergies = main.getByRole("form", { name: "الحساسية" });
  await allergies
    .getByLabel("المسبب", { exact: true })
    .fill("Synthetic documented allergen");
  await allergies
    .getByLabel("التفاعل", { exact: true })
    .fill("Synthetic physician-entered reaction");
  await until(
    () => allergies.getByRole("button", { name: "حفظ", exact: true }).click(),
    () =>
      expect(
        summary.getByRole("region", { name: "الحساسية المسجلة" }),
      ).toContainText("Synthetic documented allergen", { timeout: 3000 }),
  );
  const history = main.getByRole("form", { name: "التاريخ المرضي" });
  await history
    .getByLabel("تاريخ الولادة", { exact: true })
    .fill("Synthetic physician-entered birth history");
  await history.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    history.getByLabel("تاريخ الولادة", { exact: true }),
  ).toHaveValue("Synthetic physician-entered birth history");
  await sections.getByRole("button", { name: "التشخيص", exact: true }).click();
  // A diagnosis comes from the clinic catalog; the doctor can add one inline.
  await main.getByRole("button", { name: "إضافة تشخيص", exact: true }).click();
  const addDiagnosis = page.getByRole("dialog", { name: "إضافة تشخيص جديد" });
  await addDiagnosis
    .getByLabel("اسم التشخيص", { exact: true })
    .fill("تشخيص رحلة العيادة");
  await addDiagnosis
    .getByRole("button", { name: "إضافة واختيار", exact: true })
    .click();
  await expect(addDiagnosis).toHaveCount(0);
  await main
    .getByLabel("الوصف التفصيلي", { exact: true })
    .fill("Synthetic clinical diagnosis");
  await until(
    () => main.getByRole("button", { name: "حفظ", exact: true }).click(),
    () =>
      expect(summary.getByRole("region", { name: "التشخيص" })).toContainText(
        "Synthetic clinical diagnosis",
        { timeout: 3000 },
      ),
  );
  await sections
    .getByRole("button", { name: "خطة العلاج", exact: true })
    .click();
  const plan = main.getByRole("textbox", { name: "خطة العلاج", exact: true });
  await until(
    async () => {
      if ((await plan.inputValue()) !== "Synthetic follow-up instruction")
        await plan.fill("Synthetic follow-up instruction");
      await main.getByRole("button", { name: "حفظ", exact: true }).click();
    },
    () =>
      expect(summary.getByRole("region", { name: "خطة العلاج" })).toContainText(
        "Synthetic follow-up instruction",
        { timeout: 3000 },
      ),
  );
  // Finishing the consultation also records the room exit.
  await page
    .getByRole("button", { name: "إنهاء الكشف: " + patient.name, exact: true })
    .click();
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith(`/staff/visits/${visit.id}/finish`) &&
        response.ok(),
    ),
    page
      .getByRole("dialog", { name: "إنهاء الكشف" })
      .getByRole("button", { name: "إنهاء الكشف", exact: true })
      .click(),
  ]);
  await expect(
    page.getByRole("region", { name: "قائمة المرضى بالغرفة" }),
  ).not.toContainText(patient.name);
  const finishedResponse = await page.request.get(
    "/api/v1/staff/visits?id=" + visit.id,
  );
  const finished = (await finishedResponse.json()).data.find(
    (row: any) => row.id === visit.id,
  );
  expect(finished.status).toBe("post_consultation");
  // Executing refunds is an administrator right; the administrator records
  // part of the cash fee back from the reception desk.
  await openWorkspaceApp(page, "الاستقبال", "مكتب حجز وتسجيل");
  await page
    .getByRole("group", { name: "حالة الانتظار" })
    .getByRole("button", { name: /تم الكشف/ })
    .click();
  const attendedRow = page
    .locator(".reception-queue-table tbody tr")
    .filter({ hasText: patient.name });
  await openReceptionAction(page, attendedRow, "استرداد");
  const refundDialog = page.getByRole("dialog", { name: "استرداد" });
  await refundDialog
    .getByLabel("نوع الاسترداد", { exact: true })
    .selectOption("partial");
  await refundDialog
    .getByLabel("مبلغ الاسترداد بالجنيه", { exact: true })
    .fill("50");
  const refundReason = "استرداد رحلة " + nonce;
  await refundDialog.getByLabel("السبب", { exact: true }).fill(refundReason);
  const [refundResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(`/staff/reception/visits/${visit.id}/refunds`) &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    refundDialog
      .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
      .click(),
  ]);
  expect((await refundResponse.json()).data).toMatchObject({
    amountMinor: 5000,
  });
  await expect(refundDialog.getByText("تم تسجيل الاسترداد.")).toBeVisible();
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
  await physicianSession(page.context());
  await openWorkspaceApp(page, "الاستقبال", "المرضى");
  const addPatient = page.getByRole("button", {
    name: "إضافة مريض",
    exact: true,
  });
  await addPatient.click();
  const name = "طفل اختبار " + Date.now();
  const form = page.getByRole("dialog", { name: "تسجيل مريض" });
  await form.getByLabel("الاسم", { exact: true }).fill(name);
  await form.getByRole("radio", { name: "استخدام تاريخ الميلاد" }).check();
  await form.getByLabel("تاريخ الميلاد", { exact: true }).fill("2023/01/20");
  await form.getByRole("radio", { name: "ذكر" }).check();
  await form
    .getByLabel("الهاتف", { exact: true })
    .fill("010" + String(Date.now()).slice(-8));
  await form.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(
    page.getByRole("table").getByRole("button", { name, exact: true }),
  ).toBeVisible();
  const response = await page.request.get(
    "/api/v1/staff/patients?search=" + encodeURIComponent(name),
  );
  const saved = (await response.json()).data.find((p: any) => p.name === name);
  expect(saved).toMatchObject({ dob: "2023-01-20", gender: "male" });
  // An offline save reports the failure and keeps the draft; nothing submits.
  await addPatient.click();
  const offlineName = name + " offline";
  await form.getByLabel("الاسم", { exact: true }).fill(offlineName);
  await form.getByRole("radio", { name: "استخدام تاريخ الميلاد" }).check();
  await form.getByLabel("تاريخ الميلاد", { exact: true }).fill("2023/01/21");
  await form.getByRole("radio", { name: "ذكر" }).check();
  await form
    .getByLabel("الهاتف", { exact: true })
    .fill("011" + String(Date.now()).slice(-8));
  await page.context().setOffline(true);
  await form.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "تعذر الوصول إلى خادم العيادة" }),
  ).toBeVisible();
  await expect(form.getByLabel("الاسم", { exact: true })).toHaveValue(
    offlineName,
  );
  await page.context().setOffline(false);
  const offlineSearch = await page.request.get(
    "/api/v1/staff/patients?search=" + encodeURIComponent(offlineName),
  );
  expect(
    (await offlineSearch.json()).data.some((p: any) => p.name === offlineName),
  ).toBeFalsy();
});
test("saved record appears to the verified guardian and reception sees the attended complaint", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await page.goto("/staff");
  const login = await physicianSession(page.context());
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
  const { code: linkCode } = await command(
    page.request,
    "/guardian/auth/link-code",
    {},
    guardian.csrf,
  );
  const visit = await command(
    page.request,
    "/staff/visits",
    {
      patientId: patient.id,
      visitType: "e2e-examination",
      priority: "normal",
      chiefComplaint: "Synthetic attended fixture",
    },
    csrf,
  );
  await command(
    page.request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      linkCode,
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
      visitId: visit.id,
      kind: "treatment_plan",
      body: { instructions: "نتيجة اختبار خصوصية واضحة" },
    },
    csrf,
  );
  expect(record.status).toBe("saved");
  await openWorkspaceApp(page, "الاستقبال", "ملفات المرضى");
  await page
    .getByRole("combobox", {
      name: "ابحث عن المريض أولًا",
      exact: true,
    })
    .fill(patient.name);
  await page.getByRole("option").filter({ hasText: patient.name }).click();
  await page.getByRole("tab", { name: "السجلات الطبية", exact: true }).click();
  await page
    .getByRole("tablist", { name: "أقسام السجلات الطبية" })
    .getByRole("tab", { name: "خطة العلاج", exact: true })
    .click();
  await expect(
    page.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/screenshots/doctor-workspace.png",
    fullPage: true,
  });
  const guardianContext = await browser.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const guardianPage = await guardianContext.newPage();
  await signIn(
    guardianContext.request,
    "guardian",
    "e2e.guardian." + nonce,
    password,
  );
  await openGuardianTreatmentPlans(guardianPage, patient.name);
  await expect(
    guardianPage.getByText("نتيجة اختبار خصوصية واضحة", { exact: true }),
  ).toBeVisible();
  await guardianPage.screenshot({
    path: "test-results/screenshots/guardian-portal.png",
    fullPage: true,
  });
  await guardianContext.close();
  const secretaryUsername = "e2e.secretary." + nonce;
  await command(
    page.request,
    "/staff/users",
    {
      portal: "staff",
      username: secretaryUsername,
      name: "سكرتير الاختبار",
      password,
      workspaceRole: "assistant",
    },
    csrf,
  );
  await signIn(page.request, "staff", secretaryUsername, password);
  await page.goto("/staff");
  await page
    .getByRole("navigation", { name: "تطبيقات الاستقبال" })
    .getByRole("button", { name: /^مكتب حجز وتسجيل/ })
    .click();
  const queuedRow = page
    .locator(".reception-queue-table tbody tr")
    .filter({ hasText: patient.name });
  await openReceptionAction(page, queuedRow, "الشكوى والقياسات");
  const intake = page.getByRole("dialog", {
    name: "الشكوى والقياسات",
    exact: true,
  });
  await expect(
    intake.getByRole("textbox", { name: "الشكوى الرئيسية", exact: true }),
  ).toHaveValue("Synthetic attended fixture");
  await page.screenshot({
    path: "test-results/screenshots/secretary-queue.png",
    fullPage: true,
  });
});

test("schedule settings generate distinct visit type IDs and preserve them when names change", async ({
  page,
}) => {
  const auth = await physicianSession(page.context());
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
  const schedule = page.locator(".visit-type-settings");
  const rows = schedule.locator(".visit-type-select");
  const details = schedule.locator(".visit-type-details");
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
      schedule.getByRole("button", { name: "تعديل", exact: true }),
    ).toBeVisible();
  };
  try {
    await page.goto("/staff/admin/visit-types");
    await expect(rows).toHaveCount(
      Math.min(original.schedule.visitTypes.length, 10),
    );
    expect(original.schedule.visitTypes.map((type: any) => type.id)).toEqual(
      expect.arrayContaining(["e2e-examination", "e2e-journey"]),
    );
    await rows.first().click();
    await schedule.getByRole("button", { name: "تعديل", exact: true }).click();
    await details
      .getByLabel("اسم نوع الزيارة بالإنجليزية", { exact: true })
      .fill("Renamed existing type " + nonce);
    await saveSchedule();
    for (const [index, name] of newNames.entries()) {
      const arabicName = details.getByLabel("اسم نوع الزيارة بالعربية", {
        exact: true,
      });
      await until(
        () =>
          schedule
            .getByRole("button", { name: "إضافة نوع زيارة", exact: true })
            .click(),
        async () => {
          await expect(arabicName).toBeEditable({ timeout: 2000 });
          await expect(arabicName).toHaveValue("", { timeout: 1000 });
        },
      );
      // A value typed right after the previous save is occasionally dropped
      // in Chromium (see the hand-over note); confirm each value is kept.
      for (const [label, value] of [
        ["اسم نوع الزيارة بالعربية", name],
        [
          "اسم نوع الزيارة بالإنجليزية",
          "Automatic visit type " + index + " " + nonce,
        ],
        ["مدة الزيارة العادية والعاجلة (بالدقائق)", "15"],
        ["أجر الزيارة (بالجنيه)", "100"],
        ["أجر الزيارة العاجلة (بالجنيه)", "150"],
      ]) {
        const input = details.getByLabel(label, { exact: true });
        await expect(async () => {
          if ((await input.inputValue()) !== value) await input.fill(value);
          expect(await input.inputValue()).toBe(value);
        }).toPass({ timeout: 5000 });
      }
      for (const [label, value] of [
        ["اسم نوع الزيارة بالعربية", name],
        ["أجر الزيارة (بالجنيه)", "100"],
        ["أجر الزيارة العاجلة (بالجنيه)", "150"],
      ])
        await expect(details.getByLabel(label, { exact: true })).toHaveValue(
          value,
        );
      await saveSchedule();
    }
    // Staff can save complete visit types without entering or editing an internal code.
    await expect(schedule.getByLabel("الرمز", { exact: true })).toHaveCount(0);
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
    const renamed = "نوع زيارة تلقائي معدل " + nonce;
    await schedule.getByRole("searchbox").fill(newNames[0]);
    await schedule
      .getByRole("button", { name: newNames[0], exact: true })
      .click();
    await schedule.getByRole("button", { name: "تعديل", exact: true }).click();
    await details
      .getByLabel("اسم نوع الزيارة بالعربية", { exact: true })
      .fill(renamed);
    await details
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
      {
        version: current._versions.schedule,
        value: {
          ...original.schedule,
          weeklyHours: original.schedule.weeklyHours ?? [],
        },
      },
      auth.csrf,
      "PUT",
    );
  }
});

test("clinic settings preserve multiline details, typed phones and different weekday hours through reload", async ({
  page,
}) => {
  test.setTimeout(90000);
  const auth = await physicianSession(page.context());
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
  // Schedule writes merge field by field; an empty list clears weekly hours.
  legacySchedule.weeklyHours = [];
  const specialtyAr = "استشاري طب الأطفال\nماجستير طب الأطفال\nجامعة الاختبار";
  const specialtyEn =
    "Consultant pediatrician\nMSc Pediatrics\nSynthetic university";
  const address = "12 شارع الاختبار\nالطابق الثاني، عيادة 3\nالقاهرة";
  const addressEn = "12 Synthetic Street\nSecond floor, Clinic 3\nCairo";
  const mapsUrl = "https://maps.google.com/?q=synthetic-clinic-test";
  const phones = [
    { number: "+20 1000001234", kind: "mobile" },
    { number: "+20 233334444", kind: "landline" },
    { number: "+20 1011223344", kind: "whatsapp" },
    {
      number: "+20 1022334455",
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
  // Each settings section shows one form, read-only until "تعديل".
  const identity = page.getByRole("main");
  const clinic = identity;
  const schedule = identity;
  const openContact = async () => {
    await page.goto("/staff/admin/clinic?section=contact");
    await expect(
      clinic.getByRole("group", { name: "أرقام اتصال العيادة" }),
    ).toBeVisible({ timeout: 15000 });
  };
  const edit = (card: typeof clinic) =>
    card.getByRole("button", { name: "تعديل", exact: true }).click();
  const openSchedule = async () =>
    page.goto("/staff/admin/hours?section=booking-hours");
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
      card.getByRole("button", { name: "تعديل", exact: true }),
    ).toBeVisible();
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
    await openContact();
    await expect(
      clinic.getByRole("textbox", { name: "رقم الهاتف 1", exact: true }),
    ).toHaveValue("212345678");
    await expect(
      clinic.getByRole("combobox", { name: "رمز الدولة لـ«رقم الهاتف 1»" }),
    ).toHaveValue("EG");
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
    await edit(identity);
    await identity
      .getByLabel("التخصص والمؤهلات بالعربية", { exact: true })
      .fill(specialtyAr);
    await identity
      .getByLabel("التخصص والمؤهلات بالإنجليزية", { exact: true })
      .fill(specialtyEn);
    await save("clinic", identity);
    await openContact();
    await edit(clinic);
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
      const contact = clinic.getByRole("group", {
        name: "وسيلة الاتصال " + (index + 1),
        exact: true,
      });
      await contact
        .getByRole("textbox", {
          name: "رقم الهاتف " + (index + 1),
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
    await openContact();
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
      const contact = clinic.getByRole("group", {
        name: "وسيلة الاتصال " + (index + 1),
        exact: true,
      });
      await expect(
        contact.getByRole("textbox", {
          name: "رقم الهاتف " + (index + 1),
          exact: true,
        }),
      ).toHaveValue(phone.number.split(" ")[1]);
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
    await edit(schedule);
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
      {
        version: current._versions.schedule,
        value: {
          ...original.schedule,
          weeklyHours: original.schedule.weeklyHours ?? [],
        },
      },
      auth.csrf,
      "PUT",
    );
  }
});

test("print-template administration shows the simplified editor without advanced controls", async ({
  page,
}) => {
  const auth = await physicianSession(page.context());
  const name = "Synthetic print template " + Date.now();
  await command(
    page.request,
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
  await expect(page.locator(".live-indicator")).toBeVisible();
  const layouts = page.getByRole("region", { name: "قائمة قوالب الطباعة" });
  await layouts.getByRole("button", { name, exact: true }).click();
  await expect(page.getByLabel("الاسم", { exact: true })).toHaveValue(name);
  await expect(
    page.getByRole("heading", { name: "معاينة فعلية من محرّك الطباعة" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("عرض الورق مم")).toHaveCount(0);
  await expect(
    page.getByText("توثيق اختبار طباعة فعلي", { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: "test-results/screenshots/print-template-settings.png",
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
  // The only browser database is the encrypted draft store; it holds
  // ciphertext envelopes, never readable clinical values.
  const stored = await page.evaluate(async () => {
    const databases = (await indexedDB.databases()).map((db) => db.name);
    const envelopes = databases.includes("praxisrx-protected-drafts-v1")
      ? await new Promise<any[]>((resolve, reject) => {
          const open = indexedDB.open("praxisrx-protected-drafts-v1");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains("snapshots")) {
              db.close();
              return resolve([]);
            }
            const all = db
              .transaction("snapshots")
              .objectStore("snapshots")
              .getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
              db.close();
              resolve(
                all.result.map((row) => ({
                  keys: Object.keys(row).sort(),
                  encrypted: row.ciphertext instanceof ArrayBuffer,
                })),
              );
            };
          };
        })
      : [];
    return { databases, envelopes };
  });
  expect(
    stored.databases.every((name) => name === "praxisrx-protected-drafts-v1"),
  ).toBeTruthy();
  for (const envelope of stored.envelopes)
    expect(envelope).toEqual({
      keys: [
        "ciphertext",
        "id",
        "iv",
        "keyId",
        "ownerId",
        "updatedAt",
        "version",
      ],
      encrypted: true,
    });
});

test("temporary guardian password and current-policy acknowledgements gate the real portal after reconnect", async ({
  page,
  playwright,
}) => {
  test.setTimeout(90000);
  const nonce = Date.now();
  const staff = await playwright.request.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const auth = await signIn(staff, "staff", username, password);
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
  await signIn(
    page.request,
    "guardian",
    account.user.username,
    account.temporaryPassword,
  );
  await page.clock.install();
  await page.goto("/guardian");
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
  await page.getByLabel("تأكيد كلمة المرور", { exact: true }).fill(password);
  const [passwordChange] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/guardian/auth/change-password") &&
        response.request().method() === "POST",
    ),
    page.getByRole("button", { name: "حفظ", exact: true }).click(),
  ]);
  expect(
    passwordChange.ok(),
    `Guardian password change returned HTTP ${passwordChange.status()}`,
  ).toBeTruthy();
  const gate = page.getByRole("main", {
    name: "مراجعة سياسات العيادة الحالية",
  });
  await expect(gate).toBeVisible();
  await expect(gate.getByRole("heading", { level: 3 })).toHaveCount(3);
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
    .getByRole("button", { name: "المرضى", exact: true })
    .click();
  const linkedPatients = page.getByRole("heading", {
    name: "المرضى",
    exact: true,
    level: 1,
  });
  await expect(linkedPatients).toBeVisible();
  await page.context().setOffline(true);
  // Let the clinic probe observe the outage before the browser reconnects.
  await page.clock.fastForward(15_000);
  await expect(page.locator(".system-connection-banner")).toBeVisible();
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
  await expect(linkedPatients).toBeVisible();
  await staff.dispose();
});

test("clinical timeline loads older actual records without reversing the newest-first order", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  const nonce = Date.now();
  const auth = await physicianSession(page.context());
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
  // The paged clinical timeline is the verified guardian's records view.
  const policies = (
    await (await page.request.get("/api/v1/public/policies")).json()
  ).data;
  const guardianUsername = "e2e.timeline." + nonce;
  const guardian = await command(page.request, "/guardian/auth/register", {
    username: guardianUsername,
    name: "ولي أمر ترقيم السجل",
    phone: "011" + String(nonce).slice(-8),
    password,
    identity: "E2E-TIMELINE-" + nonce,
    address: "Synthetic pagination fixture",
    policyIds: policies.map((policy: any) => policy.id),
  });
  const { code: linkCode } = await command(
    page.request,
    "/guardian/auth/link-code",
    {},
    guardian.csrf,
  );
  // A walk-in visit anchors the in-person guardian verification.
  const visit = await command(
    page.request,
    "/staff/visits",
    {
      patientId: patient.id,
      visitType: "e2e-examination",
      priority: "normal",
    },
    auth.csrf,
  );
  await command(
    page.request,
    "/staff/bindings",
    {
      guardianId: guardian.actor.id,
      linkCode,
      patientId: patient.id,
      visitId: visit.id,
      inPerson: true,
      relationship: "parent",
      evidenceNote: "Synthetic fixture identity and relationship verified",
    },
    auth.csrf,
  );
  for (let index = 0; index < 26; index++)
    await command(
      page.request,
      "/staff/records",
      {
        patientId: patient.id,
        visitId: visit.id,
        kind: "treatment_plan",
        body: { instructions: "Pagination " + nonce + " record " + index },
      },
      auth.csrf,
    );
  // Release the fixture's waiting-list place; its records stay saved.
  await command(
    page.request,
    "/staff/visits/" + visit.id + "/cancel",
    {
      version: (
        await (
          await page.request.get("/api/v1/staff/visits?id=" + visit.id)
        ).json()
      ).data.find((row: any) => row.id === visit.id).version,
      reason: "Release a prior isolated browser-test fixture reservation",
    },
    auth.csrf,
  );
  const guardianContext = await browser.newContext({
    baseURL: String(test.info().project.use.baseURL),
  });
  const guardianPage = await guardianContext.newPage();
  await signIn(guardianContext.request, "guardian", guardianUsername, password);
  await openGuardianTreatmentPlans(guardianPage, patient.name);
  const timeline = guardianPage.getByRole("list", {
    name: "التسلسل الزمني للزيارات",
  });
  const plans = timeline.locator('[data-record-kind="treatment_plan"]');
  await expect(plans).toHaveCount(25);
  await expect(plans.first()).toContainText(
    "Pagination " + nonce + " record 25",
  );
  await expect(
    timeline.getByText("Pagination " + nonce + " record 0", { exact: true }),
  ).toHaveCount(0);
  const loadRemaining = timeline.getByRole("button", {
    name: "تحميل بقية السجلات",
    exact: true,
  });
  await loadRemaining.click();
  await expect(plans).toHaveCount(26);
  await expect(
    timeline.getByText("Pagination " + nonce + " record 0", { exact: true }),
  ).toBeVisible();
  await expect(plans.first()).toContainText(
    "Pagination " + nonce + " record 25",
  );
  await expect(loadRemaining).toHaveCount(0);
  await guardianContext.close();
});
