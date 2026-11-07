import { expect, test, type Locator, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(page: Page, lang: "ar" | "en", theme: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRegistrationBuild(page);
  await page.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem("praxisrx-language", lang);
      localStorage.setItem("praxisrx-theme", theme);
    },
    { lang, theme },
  );
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  const writes: string[] = [];
  let role = "admin";
  let bookingCreate = false;
  const permissions = () =>
    role === "admin"
      ? ["*"]
      : [
          "patients.read",
          "appointments.manage",
          "queue.read",
          "clinical.read",
          ...(bookingCreate ? ["appointments.create"] : []),
        ];
  const patient = {
    id: "empty-child",
    patientNumber: "10",
    name: "Synthetic patient",
    dob: "2020-05-14",
    gender: "male",
    contacts: [],
    phone: "01012345678",
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (request.method() !== "GET") writes.push(path);
    let data: unknown = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/staff/auth/me")
      data = {
        actor: {
          id: "empty-reader",
          name: "Synthetic reader",
          portal: "staff",
          workspaceRole: role,
          permissions: permissions(),
        },
        csrf: "fixture",
        policiesAcknowledged: true,
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Synthetic clinic" },
        policies: [],
        visitTypes: [],
      };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions());
    else if (path.endsWith("/data-access"))
      data = { closed: false, version: 0 };
    else if (path === "/staff/holidays/availability")
      data = {
        today: "2026-10-25",
        operatingDay: "2026-10-25",
        workdayConfigured: true,
        days: [],
      };
    else if (path === "/staff/settings")
      data = {
        schedule: {
          days: [],
          opens: "09:00",
          closes: "17:00",
          weeklyHours: [],
          visitTypes: [],
          dailyLimits: [],
          holidayCalendar: { entries: [], defaults: {}, dayBasis: "workday" },
        },
        _versions: { schedule: 1 },
      };
    else if (path === "/staff/reception/day")
      data = {
        day: "2026-10-25",
        serverNow: "2026-10-25T09:00:00Z",
        nextDayAt: "2026-10-25T21:00:00Z",
        rows: [],
        counts: {
          expected: 0,
          waiting: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        room: null,
      };
    else if (path.endsWith("/reception/intake-settings"))
      data = { fields: [], visitTypes: [] };
    else if (path.endsWith("/reception/preferences"))
      data = {
        version: 0,
        layout: "split",
        queueShare: 55,
        density: "comfortable",
        columns: [
          "name",
          "status",
          "slot",
          "arrival",
          "visitType",
          "priority",
          "source",
        ],
        views: [],
      };
    else if (path === "/staff/patients") data = [patient];
    else if (path === "/staff/patients/empty-child")
      data = { ...patient, history: [] };
    await route.fulfill({ json: { data }, headers: { "X-Has-More": "false" } });
  });
  return {
    errors,
    writes,
    patient,
    operational: (canCreate = false) => {
      role = "assistant";
      bookingCreate = canCreate;
    },
  };
}

for (const lang of ["ar", "en"] as const) {
  for (const canCreate of [false, true]) {
    test(`${lang} empty bookings show only the message with creation permission (${canCreate})`, async ({
      page,
    }) => {
      const f = await fixture(page, lang, "light");
      f.operational(canCreate);
      await page.goto("/staff/reception");
      const empty = page.locator(".reception-booking-panel [data-empty-state]");
      await expect(empty).toBeVisible();
      await expect(empty).toHaveText(
        lang === "ar"
          ? "لا توجد حجوزات في اليوم المحدد."
          : "No bookings are scheduled for the selected day.",
      );
      await expect(empty.getByRole("button")).toHaveCount(0);
      await expect(empty.locator("svg")).toHaveCount(0);
      expect(f.writes).toEqual([]);
      expect(f.errors).toEqual([]);
    });
  }
}

async function centered(message: Locator) {
  await expect(message).toBeVisible();
  const geometry = await message.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return {
      dx: Math.abs(text.x + text.width / 2 - box.x - box.width / 2),
      dy: Math.abs(text.y + text.height / 2 - box.y - box.height / 2),
    };
  });
  expect(geometry.dx).toBeLessThan(2);
  expect(geometry.dy).toBeLessThan(2);
}

for (const { lang, width, theme } of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 390, theme: "light" },
] as const) {
  test(`system empty messages center in settings reception and patient files at ${width}px ${lang} ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const f = await fixture(page, lang, theme);
    const settingsText =
      lang === "ar"
        ? "لم تُضف أجازات إلى التقويم."
        : "No holidays have been added to the calendar.";
    const queueText =
      lang === "ar" ? "لا يوجد مرضى في الانتظار." : "No patients are waiting.";
    await page.goto("/staff/admin/hours?section=holidays");
    await centered(page.getByText(settingsText, { exact: true }).first());
    await page.screenshot({
      path: testInfo.outputPath("settings-empty.png"),
      fullPage: true,
    });
    f.operational();
    await page.goto("/staff/reception");
    await centered(
      page
        .locator(".reception-queue-panel")
        .getByText(queueText, { exact: true }),
    );
    await page.goto("/staff/patient-file");
    await page.getByRole("combobox").fill(f.patient.name);
    await page.getByRole("option").filter({ hasText: f.patient.name }).click();
    const emptyContact = page.locator(".file-empty").first();
    await expect(emptyContact).toHaveText(
      lang === "ar"
        ? "لم تُسجل جهات اتصال لهذا المريض بعد."
        : "No contacts have been recorded for this patient yet.",
    );
    await emptyContact
      .locator("xpath=ancestor::section[1]")
      .evaluate((card) => {
        (card as HTMLElement).style.minHeight = "320px";
      });
    await centered(emptyContact);
    expect((await emptyContact.boundingBox())!.height).toBeGreaterThan(150);
    await page.screenshot({
      path: testInfo.outputPath("patient-empty.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(f.writes).toEqual([]);
    expect(f.errors).toEqual([]);
  });
}
