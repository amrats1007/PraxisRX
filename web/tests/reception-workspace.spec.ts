import { test, expect } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
test("approved desk presents patient rows and guards room review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 1187 });
  const fixture = await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
  });
  const people = ["سليم أحمد", "مريم خالد", "ليلى عمر", "آدم محمود"];
  const snapshot = fixture.day();
  const rows = people.map((patientName, index) => ({
    ...snapshot.rows[0],
    id: `appointment:preview-${index}`,
    appointmentId: `preview-${index}`,
    patientId: `RX-001${index}`,
    canonicalPatientId: `RX-001${index}`,
    patientName,
    kind: index < 2 ? "visit" : "expected",
    status: index < 2 ? "waiting" : "expected",
    visitId: index < 2 ? `visit-${index}` : undefined,
    queueOrder: index < 2 ? index + 1 : undefined,
    slotAt: `2026-10-13T0${index + 6}:30:00Z`,
    readiness:
      index < 2
        ? {
            paymentStatus: index === 0 ? "outstanding" : "settled",
            preparationStatus: index === 0 ? "incomplete" : "complete",
          }
        : undefined,
  }));
  fixture.setDay({
    ...snapshot,
    rows,
    counts: {
      expected: 2,
      waiting: 2,
      inRoom: 0,
      postConsultation: 0,
      previous: 0,
    },
  });
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({
      json: {
        data: people.slice(1).map((patientName, index) => ({
          id: `booking-${index}`,
          patientId: `RX-001${index + 1}`,
          patientName,
          startAt: `2026-10-14T0${index + 6}:30:00Z`,
          status: "scheduled",
          visitType: "exam",
          source: "phone",
          version: 1,
        })),
      },
    }),
  );
  fixture.pushEvent("reception.queue.changed");
  const queue = page.locator(".reception-queue-panel");
  await expect(
    queue.getByRole("button", { name: "إثبات حضور ومراجعة", exact: true }),
  ).toHaveCount(2);
  const enter = queue.getByRole("button", { name: "دخول الغرفة", exact: true });
  await expect(enter.nth(0)).toBeDisabled();
  await expect(enter.nth(1)).toBeEnabled();
  await expect(
    page.getByRole("combobox", { name: "ابحث عن المريض أولًا", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.screenshot({
    path: "../.local/reception-redesign/desktop.png",
    fullPage: true,
  });
  await enter.nth(1).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(fixture.mutations).toHaveLength(0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "إغلاق", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect(page.locator(".reception-panel:visible")).toHaveCount(2);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: "../.local/reception-redesign/mobile.png",
    fullPage: true,
  });
});
test("desk search opens the existing registration dialog without writing", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
    permissions: [
      "queue.read",
      "queue.manage",
      "appointments.manage",
      "patients.read",
    ],
  });
  await page.route("**/api/v1/staff/patients?search=**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "p1",
            name: "Little Nour",
            dob: "2023-05-01",
            phone: "01000000001",
            address: "Synthetic street",
          },
        ],
      },
    }),
  );
  await page
    .getByRole("combobox", { name: "Find the patient first", exact: true })
    .fill("Nour");
  await page.getByRole("option").filter({ hasText: "Little Nour" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText("Selected child: Little Nour", { exact: true }),
  ).toBeVisible();
  expect(fixture.mutations).toHaveLength(0);
});
test("new patient opens standalone demographics after an existing visit draft", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: [
      "queue.read",
      "queue.manage",
      "patients.read",
      "patients.register",
    ],
  });
  await page.route("**/api/v1/staff/patients?search=**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "p1",
            name: "Little Nour",
            dob: "2023-05-01",
            phone: "01000000001",
            address: "Synthetic street",
          },
        ],
      },
    }),
  );
  await page
    .getByRole("button", { name: "Register / book visit", exact: true })
    .click();
  const previous = page.getByRole("dialog");
  await previous
    .getByRole("combobox", { name: "Search child", exact: true })
    .fill("Nour");
  await previous.getByRole("option").filter({ hasText: "Little Nour" }).click();
  await expect(
    previous.getByText("Selected child: Little Nour", { exact: true }),
  ).toBeVisible();
  await previous.press("Escape");
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  const patientDialog = page.getByRole("dialog", {
    name: "Register patient",
    exact: true,
  });
  await expect(patientDialog).toBeVisible();
  await expect(patientDialog.locator('input[name="name"]')).toBeVisible();
  await expect(patientDialog.locator('input[name="name"]')).toHaveValue("");
  await expect(
    patientDialog.locator(
      ".registration-mode-choice, .registration-visit-fields, .registration-intake-details, .registration-results-details",
    ),
  ).toHaveCount(0);
  await expect(
    patientDialog.getByRole("button", {
      name: "Save",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    patientDialog.getByLabel("Identity status", { exact: true }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("assistant has one header and app cards without sidebar", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: [
      "queue.read",
      "appointments.manage",
      "patients.read",
      "chat.use",
    ],
  });
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.locator(".system-header")).toHaveCount(1);
  await expect(page.locator(".reception-app-cards")).toHaveCount(0);
  await expect(
    page.locator(".sidebar,.mobile-overlay,.menu-button"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Waiting list", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Booking list", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Booking review", exact: true }),
  ).toHaveCount(0);
});
test("queue only never requests appointments", async ({ page }) => {
  const f = await receptionFixture(page, { permissions: ["queue.read"] });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  expect(
    f.requests.filter((path) =>
      /\/(appointments|patients|dashboard|workflow-settings)(\?|$)/.test(path),
    ),
  ).toEqual([]);
  expect(
    f.requests.filter((path) =>
      /reception\/day.*(payment|preparation)=/.test(path),
    ),
  ).toEqual([]);
});
test("booking only never requests reception day", async ({ page }) => {
  const f = await receptionFixture(page, {
    permissions: ["appointments.manage"],
  });
  await expect(page.getByText("Little Adam", { exact: true })).toBeVisible();
  expect(
    f.requests.filter((path) =>
      /reception\/day|\/(patients|dashboard|workflow-settings)(\?|$)/.test(
        path,
      ),
    ),
  ).toEqual([]);
});
test("intake payment and result only accounts retain their work entry", async ({
  page,
}) => {
  for (const permission of [
    "visits.intake",
    "payments.record",
    "payments.verify",
    "results.capture",
    "refunds.request",
  ]) {
    const f = await receptionFixture(page, { permissions: [permission] });
    await expect(page.locator(".reception-app-cards")).toHaveCount(0);
    await expect(page).toHaveURL(
      /\/staff\/reception(?:\?section=(intake|payments|results))?$/,
    );
    expect(
      f.requests.filter((path) =>
        /\/(appointments|patients|dashboard|workflow-settings)(\?|$)/.test(
          path,
        ),
      ),
    ).toEqual([]);
    if (permission === "refunds.request") {
      expect(
        f.requests.filter((path) => /reception\/(day|preferences)/.test(path)),
      ).toEqual([]);
      await page.getByRole("button", { name: "Refunds", exact: true }).click();
      await expect(
        page.getByText("Request refund", { exact: true }).first(),
      ).toBeVisible();
    }
  }
});
test("legacy assistant links and generic navigation keep patient selection clear", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "patients.read", "chat.use"],
    path: "/staff/queue",
  });
  await page.getByText("Little Nour", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("header .system-header-workspace-home").click();
  await page
    .locator(".reception-app-cards")
    .getByRole("button", { name: "Patient files", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await expect(page.locator(".reception-selection")).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain("p1");
});
test("doctor guardian and administration keep current shell", async ({
  page,
}) => {
  for (const profile of [
    {
      role: "doctor",
      portal: "staff",
      permissions: ["clinical.read", "patients.read"],
      path: "/staff",
    },
    { role: "", portal: "guardian", permissions: [], path: "/guardian" },
    {
      role: "admin",
      portal: "staff",
      permissions: ["users.manage"],
      path: "/staff",
    },
  ]) {
    await receptionFixture(page, profile);
    await expect(page.locator(".reception-app-cards")).toHaveCount(0);
    if (profile.role === "doctor")
      await expect(page.locator(".doctor-app-cards")).toBeVisible();
    else if (profile.portal === "guardian")
      await expect(page.locator(".sidebar")).toBeVisible();
    else await expect(page.locator(".administration-home")).toBeVisible();
  }
});
test("booking browser date and operating day survive live room refresh", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage", "clinical.read"],
  });
  await openReceptionFilters(page, "appointments");
  await page.getByLabel("Booking date", { exact: true }).fill("2026-10-14");
  await expect
    .poll(() =>
      f.requests.some((path) => path.includes("appointments?day=2026-10-14")),
    )
    .toBe(true);
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBeGreaterThan(0);
  f.setDay({
    ...f.day(),
    rows: f.day().rows.map((row: any) => ({ ...row, dob: "2023-10-14" })),
  });
  const before = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  f.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBeGreaterThan(before);
  await expect(page.getByLabel("Booking date", { exact: true })).toHaveValue(
    "2026-10-14",
  );
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(
    page.locator(".reception-queue-panel .reception-row-identity"),
  ).toContainText("2 years 11 months");
  await expect(page.locator(".reception-operating-day")).toHaveCount(0);
});
for (const lang of ["ar", "en"] as const)
  test(`${lang} queue date browses days independently and survives live updates`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1050 });
    const f = await receptionFixture(page, {
      lang,
      permissions: ["queue.read", "appointments.manage"],
    });
    const queueDate = page.getByLabel(
      lang === "ar" ? "تاريخ قائمة الانتظار" : "Queue date",
      { exact: true },
    );
    const bookingDate = page.getByLabel(
      lang === "ar" ? "تاريخ الحجز" : "Booking date",
      { exact: true },
    );
    const reads: URL[] = [];
    let hasMore = true;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith("/reception/day")) reads.push(url);
    });
    await page.route("**/api/v1/staff/reception/day?**", (route) => {
      const selected =
        new URL(route.request().url()).searchParams.get("day") || f.day().day;
      return route.fulfill({
        json: {
          data: {
            ...f.day(),
            day: selected,
            hasMore,
            rows: f.day().rows.map((row: any) => ({
              ...row,
              operatingDay: selected,
              patientName: `Queue child ${selected}`,
            })),
          },
        },
        headers: { "X-Has-More": String(hasMore) },
      });
    });
    await expect(queueDate).toHaveValue(f.day().day);
    await bookingDate.fill("2026-10-15");
    f.pushEvent("reception.queue.changed");
    const next = page.locator(".reception-queue-panel").getByRole("button", {
      name: lang === "ar" ? "الصفحة التالية للدور" : "Next queue page",
      exact: true,
    });
    await expect(next).toBeEnabled();
    await next.click();
    await expect
      .poll(() => reads.at(-1)?.searchParams.get("offset"))
      .toBe("200");
    hasMore = false;
    await queueDate.fill("2026-10-12");
    await expect
      .poll(() => reads.at(-1)?.searchParams.get("day"))
      .toBe("2026-10-12");
    expect(reads.at(-1)?.searchParams.get("offset")).toBeNull();
    await expect(
      page.locator(".reception-queue-panel .reception-child"),
    ).toHaveText(["Queue child 2026-10-12"]);
    await expect(bookingDate).toHaveValue("2026-10-15");
    const before = reads.length;
    f.pushEvent("reception.queue.changed");
    await expect.poll(() => reads.length).toBeGreaterThan(before);
    await expect(queueDate).toHaveValue("2026-10-12");
    expect(reads.at(-1)?.searchParams.get("day")).toBe("2026-10-12");
    await queueDate.fill("");
    await expect(queueDate).toHaveValue(f.day().day);
    await expect.poll(() => reads.at(-1)?.searchParams.get("day")).toBeNull();
    await expect(bookingDate).toHaveValue("2026-10-15");
    expect(f.mutations).toEqual([]);
    for (const width of [1920, 390, 320]) {
      await page.setViewportSize({ width, height: 1050 });
      await expect(queueDate).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`queue-date-${lang}-${width}.png`),
        fullPage: true,
      });
    }
  });

test("filters reset page without reordering work", async ({ page }) => {
  const f = await receptionFixture(page, { permissions: ["queue.read"] });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  f.setDay({ ...f.day(), hasMore: true });
  f.pushEvent("reception.queue.changed");
  await page
    .getByRole("button", { name: "Next queue page", exact: true })
    .click();
  await expect
    .poll(() => f.requests.some((path) => path.includes("offset=200")))
    .toBe(true);
  await openReceptionFilters(page, "queue");
  await page
    .getByRole("combobox", { name: "Visit priority", exact: true })
    .selectOption("urgent");
  await expect
    .poll(() =>
      f.requests.some(
        (path) =>
          path.includes("priority=urgent") && !path.includes("offset=200"),
      ),
    )
    .toBe(true);
  expect(f.mutations).toEqual([]);
});

test("server midnight refreshes once and retains occupied room", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T20:59:00Z") });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  const near = {
    ...f.day(),
    serverNow: "2026-10-13T20:59:59Z",
    nextDayAt: "2026-10-13T21:00:00Z",
    rows: f.day().rows.map((row: any) => ({ ...row, dob: "2023-10-14" })),
  };
  f.setDay(near);
  const initial = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  f.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBe(initial + 1);
  await expect(
    page.locator(".reception-queue-panel .reception-row-identity"),
  ).toContainText("2 years 11 months");
  f.setDay({
    ...near,
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
    room: { ...near.rows[0], patientName: "Room child", status: "in_room" },
  });
  await page.clock.runFor(1100);
  await expect(
    page.locator(".reception-queue-panel .reception-row-identity"),
  ).toContainText("3 years");
  await expect(
    page.locator(".reception-queue-panel .reception-row-identity"),
  ).not.toContainText("11 months");
  expect(
    f.requests.filter((path) => path.includes("reception/day")).length,
  ).toBe(initial + 2);
  await expect(page.locator(".reception-room")).toHaveCount(0);
  const queue = page.locator(".reception-queue-panel");
  await expect(queue.locator(".reception-queue-table")).toHaveCount(1);
  await expect(queue.locator(".reception-empty")).toHaveCount(0);
  await expect(
    queue.getByRole("heading", { name: "Waiting from a previous day" }),
  ).toHaveCount(0);
  await expect(queue.locator(".reception-child")).toHaveText(["Little Nour"]);

  // A new arrival after midnight shares the same ordered list as the child
  // who was already waiting, without moving the older visit below it.
  f.setDay({
    ...f.day(),
    rows: [
      near.rows[0],
      {
        ...near.rows[0],
        id: "visit:v2",
        appointmentId: undefined,
        visitId: "v2",
        patientId: "p2",
        canonicalPatientId: "p2",
        patientName: "Little Adam",
        operatingDay: "2026-10-14",
        arrivedAt: "2026-10-13T21:01:00Z",
        queueOrder: 2,
      },
    ],
    counts: { ...f.day().counts, waiting: 2, previous: 1 },
  });
  f.pushEvent("reception.queue.changed");
  await expect(queue.locator(".reception-child")).toHaveText([
    "Little Nour",
    "Little Adam",
  ]);
  await expect(queue.locator(".reception-queue-table")).toHaveCount(1);
  expect(f.mutations).toEqual([]);
});
test("wake refresh coalesces visibility and focus without changing appointment date", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await openReceptionFilters(page, "appointments");
  await page.getByLabel("Booking date", { exact: true }).fill("2026-10-14");
  const before = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  await page.clock.runFor(31000);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBe(before + 1);
  await expect(page.getByLabel("Booking date", { exact: true })).toHaveValue(
    "2026-10-14",
  );
});

test("registry and messaging only accounts start at home without unauthorized reads", async ({
  page,
}) => {
  for (const profile of [
    { permissions: ["patients.read"], path: "dashboard" },
    { permissions: ["chat.use"], path: "dashboard" },
  ]) {
    const f = await receptionFixture(page, {
      permissions: profile.permissions,
      path: "/staff",
    });
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
    await expect(page.locator(".reception-app-cards")).toBeVisible();
    expect(
      f.requests.filter((path) =>
        /reception\/(day|preferences)|\/(appointments|dashboard|workflow-settings|users|guardians)(\?|$)/.test(
          path,
        ),
      ),
    ).toEqual([]);
    expect(
      f.requests.filter((path) => /\/(tasks|chat)(\?|$)/.test(path)),
    ).toEqual([]);
    if (!profile.permissions.includes("patients.read"))
      expect(
        f.requests.filter((path) => /\/patients(\?|$)/.test(path)),
      ).toEqual([]);
    await page
      .getByRole("button", { name: "Workspace home", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
  }
});

test("stored appointment view restores server filters columns and density without transient search or changing date", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  f.setPreferences({
    ...f.preferences(),
    density: "compact",
    columns: ["name", "status", "visitType"],
    views: [
      {
        id: "urgent-bookings",
        name: "Urgent bookings",
        panel: "appointments",
        sort: "name",
        filters: {
          priority: "urgent",
          status: "waiting",
          visitType: "exam",
          source: "phone",
          fromTime: "09:30",
          toTime: "12:00",
        },
      },
    ],
  });
  await page.reload();
  await openReceptionFilters(page, "appointments");
  await page.getByLabel("Booking date", { exact: true }).fill("2026-10-14");
  await page
    .locator(".reception-booking-panel")
    .getByRole("searchbox", { name: "Search", exact: true })
    .fill("Transient");
  await page
    .getByRole("button", { name: "Urgent bookings", exact: true })
    .click();
  await expect(page.getByLabel("Booking date", { exact: true })).toHaveValue(
    "2026-10-14",
  );
  await expect(
    page
      .locator(".reception-booking-panel")
      .getByRole("searchbox", { name: "Search", exact: true }),
  ).toHaveValue("");
  await expect
    .poll(() => {
      const path = f.requests
        .filter((path) => path.includes("/appointments?"))
        .at(-1);
      if (!path) return null;
      return Object.fromEntries(
        new URL(path, "http://fixture.invalid").searchParams,
      );
    })
    .toMatchObject({
      day: "2026-10-14",
      priority: "urgent",
      status: "scheduled",
      visitType: "exam",
      source: "phone",
      sort: "name",
    });
  const query = new URL(
    f.requests.filter((path) => path.includes("/appointments?")).at(-1)!,
    "http://fixture.invalid",
  ).searchParams;
  expect(query.get("search") || "").toBe("");
  expect(query.has("fromTime")).toBe(false);
  expect(query.has("toTime")).toBe(false);
  await expect(page.locator(".reception-appointments-table")).toHaveClass(
    /compact/,
  );
  await expect(
    page
      .locator(".reception-appointments-table th")
      .filter({ hasText: "Source" }),
  ).toHaveCount(0);
  expect(
    f.requests.filter((path) =>
      /appointments.*(payment|preparation)=/.test(path),
    ),
  ).toEqual([]);
  expect(f.mutations).toHaveLength(0);
});

test("appointment filters reset the server page without a queue mutation", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await openReceptionFilters(page, "appointments");
  await expect(page.getByLabel("Booking date", { exact: true })).toBeVisible();
  f.setAppointmentHasMore(true);
  f.pushEvent("appointment.book");
  const next = page
    .locator(".reception-booking-panel")
    .getByRole("button", { name: "Next page", exact: true });
  await expect(next).toBeEnabled();
  await next.click();
  await expect
    .poll(() =>
      f.requests.some(
        (path) => path.includes("appointments?") && path.includes("offset=200"),
      ),
    )
    .toBe(true);
  await page
    .locator(".reception-booking-panel")
    .getByRole("combobox", { name: "Visit priority", exact: true })
    .selectOption("urgent");
  await expect
    .poll(() => {
      const last =
        f.requests.filter((path) => path.includes("appointments?")).at(-1) ||
        "";
      return last.includes("priority=urgent") && !last.includes("offset=200");
    })
    .toBe(true);
  expect(f.mutations).toEqual([]);
});
