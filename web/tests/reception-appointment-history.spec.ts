import { expect, test, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    clientTime?: string;
    permissions?: string[];
    attendance?: Record<string, string>;
  } = {},
) {
  await serveRegistrationBuild(page);
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.clock.install({
    time: new Date(options.clientTime || "2026-10-13T09:00:00Z"),
  });
  const f = await receptionFixture(page, {
    permissions: options.permissions || ["*"],
    lang: options.lang,
  });
  const reads: string[] = [];
  await page.route("**/api/v1/staff/appointments?**", async (route) => {
    const url = new URL(route.request().url());
    const selectedDay = url.searchParams.get("day") || "";
    reads.push(selectedDay);
    await route.fulfill({
      json: {
        data: ["Nour", "Maya"].map((name, index) => ({
          id: `booking-${selectedDay}-${index}`,
          patientId: `patient-${index}`,
          canonicalPatientId: `patient-${index}`,
          patientNumber: String(1001 + index),
          patientName: `${name} ${selectedDay}`,
          startAt: `${selectedDay}T${index === 0 ? "09" : "10"}:00:00Z`,
          endAt: `${selectedDay}T${index === 0 ? "09" : "10"}:20:00Z`,
          status: "scheduled",
          visitType: "exam",
          priority: "normal",
          source: "phone",
          notes: "Synthetic booking details",
          version: 3,
          ...(index === 0 ? options.attendance : {}),
        })),
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const panel = page.locator(".reception-booking-panel");
  await expect(panel).toBeVisible();
  await openReceptionFilters(page, "appointments", options.lang);
  return {
    ...f,
    panel,
    reads,
    date: page.getByLabel(
      options.lang === "ar" ? "تاريخ الحجز" : "Booking date",
      { exact: true },
    ),
  };
}

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 390])
    test(`${lang} booking patient names stay passive while explicit edit remains available at ${width}px`, async ({
      page,
    }) => {
      const f = await fixture(page, { lang });
      await page.setViewportSize({ width, height: 1200 });
      const row = f.panel.locator("tbody tr").first();
      const name = row.locator(".reception-child");
      await expect(name).toBeVisible();
      await name.click();
      await expect(page.locator("#reception-registration-dialog")).toHaveCount(
        0,
      );
      await expect(row.locator("button.reception-child")).toHaveCount(0);
      expect(f.mutations).toHaveLength(0);
      await row.locator(".reception-action-menu > summary").click();
      await page
        .locator(".reception-action-menu-items")
        .getByRole("button", {
          name: lang === "ar" ? "تعديل الزيارة" : "Edit visit",
          exact: true,
        })
        .click();
      await expect(
        page.locator("#reception-registration-dialog"),
      ).toBeVisible();
      expect(f.mutations).toHaveLength(0);
    });

for (const lang of ["ar", "en"] as const)
  for (const [context, attendance] of [
    ["linked visit", { visitId: "attended-visit" }],
    ["booking arrival", { arrivedAt: "2026-10-13T08:55:00Z" }],
    ["reception arrival", { receptionArrivedAt: "2026-10-13T08:55:00Z" }],
  ] as const)
    test(`${lang} ${context} shows an attendance toast when edit is requested`, async ({
      page,
    }) => {
      const f = await fixture(page, { lang, attendance });
      const message =
        lang === "ar"
          ? "تم تسجيل حضور المريض لهذا الحجز. راجع الزيارة المرتبطة من قائمة الانتظار."
          : "Attendance has already been recorded for this booking. Review the linked visit in the waiting list.";
      await expect(f.panel).not.toContainText(message);
      await expect(page.locator(".toast")).toHaveCount(0);
      await f.panel.locator(".reception-action-menu > summary").first().click();
      await page
        .locator(".reception-action-menu-items")
        .getByRole("button", {
          name: lang === "ar" ? "تعديل الزيارة" : "Edit visit",
          exact: true,
        })
        .click();
      await expect(page.locator(".toast")).toContainText(message);
      await expect(page.locator("#reception-registration-dialog")).toHaveCount(
        0,
      );
      await expect(
        f.panel.getByRole("button", {
          name: lang === "ar" ? "الحضور" : "Record attendance",
          exact: true,
        }),
      ).toHaveCount(1);
      expect(f.mutations).toHaveLength(0);
      await page.clock.runFor(7200);
      await expect(page.locator(".toast")).toHaveCount(0);
    });

for (const lang of ["ar", "en"] as const)
  for (const code of ["attendance_exists", "patient_already_arrived"])
    test(`${lang} ${code} attendance rejection appears only as a toast`, async ({
      page,
    }) => {
      const f = await fixture(page, { lang });
      const oldMessage =
        "راجع الحضور المسجّل والزيارة المرتبطة قبل تعديل الموعد";
      const message =
        code === "attendance_exists"
          ? lang === "ar"
            ? "تم تسجيل حضور المريض لهذا الحجز. راجع الزيارة المرتبطة من قائمة الانتظار."
            : "Attendance has already been recorded for this booking. Review the linked visit in the waiting list."
          : lang === "ar"
            ? "للمريض زيارة مسجّلة بالفعل. راجع الزيارة الحالية في قائمة الانتظار قبل تسجيل حضور جديد."
            : "This patient already has an active visit. Review it in the waiting list before recording another attendance.";
      const writes: { body: unknown; key?: string }[] = [];
      await page.route("**/api/v1/staff/visits", (route) => {
        const request = route.request();
        if (request.method() !== "POST") return route.fallback();
        writes.push({
          body: request.postDataJSON(),
          key: request.headers()["idempotency-key"],
        });
        return route.fulfill({
          status: 409,
          json: { error: { code, message: oldMessage } },
        });
      });
      await f.panel
        .getByRole("button", {
          name: lang === "ar" ? "الحضور" : "Record attendance",
          exact: true,
        })
        .first()
        .click();
      await page
        .getByRole("dialog", {
          name: lang === "ar" ? "تأكيد تسجيل الحضور" : "Confirm attendance",
          exact: true,
        })
        .getByRole("button", {
          name: lang === "ar" ? "تسجيل الحضور" : "Confirm attendance",
          exact: true,
        })
        .click();
      await expect(page.locator(".toast")).toContainText(message);
      await expect(f.panel).not.toContainText(oldMessage);
      await expect(f.panel).not.toContainText(message);
      await expect(f.panel.getByRole("alert")).toHaveCount(0);
      expect(writes).toHaveLength(1);
      expect(writes[0].body).toEqual({
        patientId: "patient-0",
        appointmentId: "booking-2026-10-13-0",
        appointmentVersion: 3,
      });
      expect(writes[0].key).toBeTruthy();
      await page.clock.runFor(7200);
      await expect(page.locator(".toast")).toHaveCount(0);
      expect(writes).toHaveLength(1);
    });

for (const status of [400, 503])
  test(`${status} unrelated attendance rejection keeps inline recovery`, async ({
    page,
  }) => {
    const f = await fixture(page);
    const message = "Synthetic attendance failure";
    const writes: { body: unknown; key?: string }[] = [];
    await page.route("**/api/v1/staff/visits", (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      writes.push({
        body: request.postDataJSON(),
        key: request.headers()["idempotency-key"],
      });
      return route.fulfill({
        status,
        json: { error: { code: "unavailable", message } },
      });
    });
    await f.panel
      .getByRole("button", { name: "Record attendance", exact: true })
      .first()
      .click();
    await page
      .getByRole("dialog", { name: "Confirm attendance", exact: true })
      .getByRole("button", { name: "Confirm attendance", exact: true })
      .click();
    await expect(f.panel.getByRole("alert")).toHaveText(message);
    await expect(page.locator(".toast")).toHaveCount(0);
    expect(writes).toHaveLength(1);
    if (status === 503) {
      await f.panel
        .getByRole("button", { name: "Retry same request", exact: true })
        .click();
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[1]).toEqual(writes[0]);
      expect(writes[0].key).toBeTruthy();
    }
  });

test("default bookings use today from the server Cairo day despite a wrong device date", async ({
  page,
}) => {
  const f = await fixture(page, { clientTime: "2030-03-01T09:00:00Z" });
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await expect.poll(() => f.reads.at(-1)).toBe("2026-10-13");
  expect(f.mutations).toHaveLength(0);
});

for (const [clientTime, today] of [
  ["2026-04-23T20:30:00Z", "2026-04-23"],
  ["2026-10-29T20:30:00Z", "2026-10-29"],
  ["2026-12-31T10:00:00Z", "2026-12-31"],
])
  test(`booking-only defaults to Cairo today ${today} without queue reads`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      clientTime,
      permissions: ["appointments.manage"],
    });
    await expect(f.date).toHaveValue(today);
    await expect(f.panel).toContainText(`Nour ${today}`);
    expect(f.requests.some((path) => path.includes("/reception/day"))).toBe(
      false,
    );
    expect(f.mutations).toHaveLength(0);
  });

test("clearing an explicit booking date returns to today's bookings", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-20");
  await expect(f.panel).toContainText("Nour 2026-10-20");
  await f.date.fill("");
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await expect.poll(() => f.reads.at(-1)).toBe("2026-10-13");
  expect(f.mutations).toHaveLength(0);
});

test("Arabic booking and waiting rows display Western digits in times", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "ar" });
  const snapshot = f.day();
  f.setDay({
    ...snapshot,
    rows: snapshot.rows.map((row: Record<string, unknown>) => ({
      ...row,
      patientNumber: "2049",
    })),
  });
  await f.pushEvent("reception.queue.changed");
  await expect(
    page.locator(".reception-queue-panel .reception-row-identity bdi"),
  ).toHaveText("2049");
  await expect(
    f.panel.locator(".reception-row-identity bdi").first(),
  ).toHaveText("1001");
  const queueTime = page
    .locator('.reception-queue-panel td[data-column="slot"]')
    .first();
  await expect(queueTime).toBeVisible();
  await expect(queueTime).toContainText("12:00");
  await expect(f.panel.locator(".reception-appointments-table")).toContainText(
    "12:00",
  );
  for (const panel of [f.panel, page.locator(".reception-queue-panel")])
    await expect(panel).not.toContainText(/[\u0660-\u0669\u06f0-\u06f9]/);
  const nativeTimeFields = page.locator(
    '.reception-desk input[type="date"], .reception-desk input[type="time"]',
  );
  await expect(nativeTimeFields).toHaveCount(5);
  for (const field of await nativeTimeFields.all())
    await expect(field).toHaveAttribute("lang", "en");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} waiting summary omits expected bookings without removing their arrival action`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    const snapshot = f.day();
    f.setDay({
      ...snapshot,
      rows: [
        ...snapshot.rows,
        {
          ...snapshot.rows[0],
          id: "appointment:expected",
          appointmentId: "expected",
          visitId: undefined,
          patientId: "expected-patient",
          canonicalPatientId: "expected-patient",
          patientName: "Booked child awaiting arrival",
          kind: "expected",
          status: "expected",
          queueOrder: undefined,
          arrivedAt: undefined,
        },
      ],
      counts: { ...snapshot.counts, expected: 1 },
    });
    await f.pushEvent("reception.queue.changed");
    const queue = page.locator(".reception-queue-panel");
    await expect(
      queue.getByRole("button", {
        name:
          lang === "ar" ? "إثبات حضور ومراجعة" : "Confirm arrival and review",
        exact: true,
      }),
    ).toBeVisible();
    const counts = queue.locator(".reception-counts");
    await expect(counts.locator(":scope > span")).toHaveCount(2);
    await expect(counts).not.toContainText(
      lang === "ar" ? "متوقع" : "Expected",
    );
    await expect(counts).toContainText(lang === "ar" ? "منتظر" : "Waiting");
    await expect(counts).toContainText(lang === "ar" ? "بالغرفة" : "In room");
    expect(f.mutations).toHaveLength(0);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} past bookings retain date filters and authorized editing and cancellation`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    await f.date.fill("2026-10-12");
    await expect(f.panel).toContainText("Nour 2026-10-12");
    await f.pushEvent("reception.queue.changed");
    await expect(f.date).toHaveValue("2026-10-12");
    await expect(f.panel).toContainText("Maya 2026-10-12");
    const note =
      lang === "ar"
        ? "حجوزات الأيام السابقة للعرض فقط."
        : "Past bookings are read-only.";
    await expect(f.panel).not.toContainText(note);
    await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(2);
    await expect(
      f.panel.locator(".reception-icon-action:has(svg.lucide-pencil)"),
    ).toHaveCount(0);
    await expect(f.panel.locator(".reception-action-menu")).toHaveCount(2);
    await f.panel.locator(".reception-action-menu > summary").first().click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", {
        name: lang === "ar" ? "تعديل الزيارة" : "Edit visit",
        exact: true,
      })
      .click();
    const editor = page.locator("#reception-registration-dialog");
    await expect(editor).toBeVisible();
    await expect(page.locator("#reception-booking-history-dialog")).toHaveCount(
      0,
    );
    await expect(page.locator("#reception-cancel-booking-dialog")).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
    await f.panel.locator(".reception-action-menu > summary").last().click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء الزيارة" : "Cancel visit",
        exact: true,
      })
      .click();
    await expect(
      page.locator("#reception-cancel-booking-dialog"),
    ).toBeVisible();
    expect(f.mutations).toHaveLength(0);
  });

test("today remains editable when selected explicitly", async ({ page }) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(2);
  await f.panel.locator(".reception-action-menu > summary").first().click();
  await page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Edit visit", exact: true })
    .click();
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  await expect(page.locator("#reception-booking-history-dialog")).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await f.panel.locator(".reception-action-menu > summary").first().click();
  await page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Cancel visit", exact: true })
    .click();
  await expect(page.locator("#reception-cancel-booking-dialog")).toBeVisible();
  expect(f.mutations).toHaveLength(0);
});

test("the untouched default follows today when the server operating day advances", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect(f.date).toHaveValue("2026-10-13");
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(f.date).toHaveValue("2026-10-14");
  await expect(f.panel).toContainText("Nour 2026-10-14");
  expect(f.mutations).toHaveLength(0);
});

test("server rollover retains an open editor and actions for its selected booking day", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-12");
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await f.panel
    .getByRole("button", { name: "Nour 2026-10-13", exact: true })
    .click();
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(page.locator("#reception-registration-dialog")).toBeVisible();
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(f.panel).not.toContainText("Past bookings are read-only.");
  await expect(f.panel.locator(".reception-reorder-grip")).toHaveCount(2);
  await expect(f.panel.locator(".reception-action-menu")).toHaveCount(2);
  expect(f.mutations).toHaveLength(0);
});

test("booking-only default advances after Cairo midnight without a queue request", async ({
  page,
}) => {
  const f = await fixture(page, {
    clientTime: "2026-10-13T20:59:00Z",
    permissions: ["appointments.manage"],
  });
  await expect(f.date).toHaveValue("2026-10-13");
  await page.clock.runFor(61000);
  await expect(f.date).toHaveValue("2026-10-14");
  await expect(f.panel).toContainText("Nour 2026-10-14");
  expect(f.requests.some((path) => path.includes("/reception/day"))).toBe(
    false,
  );
  expect(f.mutations).toHaveLength(0);
});

test("server rollover retains an open cancellation for its selected booking day", async ({
  page,
}) => {
  const f = await fixture(page);
  await f.date.fill("2026-10-12");
  await f.date.fill("2026-10-13");
  await expect(f.panel).toContainText("Nour 2026-10-13");
  await f.panel.locator(".reception-action-menu > summary").first().click();
  await page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "Cancel visit", exact: true })
    .click();
  await expect(page.locator("#reception-cancel-booking-dialog")).toBeVisible();
  f.setDay({
    ...f.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
  });
  await f.pushEvent("reception.queue.changed");
  await expect(page.locator("#reception-cancel-booking-dialog")).toBeVisible();
  await expect(f.date).toHaveValue("2026-10-13");
  await expect(f.panel.locator(".reception-action-menu")).toHaveCount(2);
  expect(f.mutations).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} closing a booking editor and day rollover never expose booking collection`, async ({
    page,
  }) => {
    await serveRegistrationBuild(page);
    const f = await fixture(page, { lang });
    await f.date.fill("2026-10-12");
    await f.date.fill("2026-10-13");
    await expect(f.panel).toContainText("Nour 2026-10-13");
    await f.panel
      .getByRole("button", { name: "Nour 2026-10-13", exact: true })
      .click();
    await expect(page.locator("#reception-registration-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#reception-registration-dialog")).toHaveCount(0);
    const collect = page.getByRole("button", {
      name: lang === "ar" ? "تحصيل مقدم الموعد" : "Collect booking advance",
      exact: true,
    });
    const advance = page.getByRole("dialog", {
      name: lang === "ar" ? "مقدم الموعد" : "Booking advance",
      exact: true,
    });
    await expect(collect).toHaveCount(0);
    await expect(advance).toHaveCount(0);
    await expect(page.locator(".reception-selection")).toHaveCount(0);
    f.setDay({
      ...f.day(),
      day: "2026-10-14",
      serverNow: "2026-10-13T21:00:01Z",
      nextDayAt: "2026-10-14T21:00:00Z",
    });
    await f.pushEvent("reception.queue.changed");
    await expect(collect).toHaveCount(0);
    await expect(advance).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".reception-selection")).toHaveCount(0);
    if (lang === "ar")
      await page.locator(".reception-desk").screenshot({
        path: test.info().outputPath("booking-without-collection-ar.png"),
      });
    expect(f.mutations).toHaveLength(0);
  });
