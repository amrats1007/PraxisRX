import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
test.use({ serviceWorkers: "block" });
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
    counts: { expected: 2, waiting: 2, inRoom: 0, previous: 0 },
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
test("new patient opens demographics directly from the desk", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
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
    .getByRole("button", { name: "Register arrival", exact: true })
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
  await expect(
    page.getByRole("dialog").locator('input[name="name"]'),
  ).toBeVisible();
  expect(fixture.mutations).toHaveLength(0);
});
test("assistant has one header and app strip without sidebar", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: [
      "queue.read",
      "appointments.manage",
      "tasks.manage",
      "patients.read",
      "chat.use",
    ],
  });
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.locator(".system-header")).toHaveCount(1);
  await expect(page.locator(".reception-app-strip")).toBeVisible();
  await expect(
    page.locator(".sidebar,.mobile-overlay,.menu-button"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Today's queue", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Appointments", exact: true }),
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
    await expect(page.locator(".reception-app-strip")).toBeVisible();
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
test("legacy assistant links preserve child context", async ({ page }) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "patients.read", "chat.use"],
    path: "/staff/queue",
  });
  await page.getByText("Little Nour", { exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .locator(".reception-app-strip")
    .getByRole("button", { name: "Patient files", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(
    page.getByRole("button", { name: "Little Nour", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".reception-selection")).toContainText(
    "Little Nour",
  );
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
    await expect(page.locator(".reception-app-strip")).toHaveCount(0);
    if (profile.role !== "admin")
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
  await page.getByLabel("Appointment date", { exact: true }).fill("2026-10-14");
  await page.getByText("More appointment filters", { exact: true }).click();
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
  const before = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  f.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBeGreaterThan(before);
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("2026-10-14");
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.locator(".reception-operating-day")).toHaveAttribute(
    "data-day",
    "2026-10-13",
  );
});
test("filters reset page and name sort does not reorder work", async ({
  page,
}) => {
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
  await page
    .getByRole("combobox", { name: "Queue sort", exact: true })
    .selectOption("name");
  await expect
    .poll(() =>
      f.requests.some(
        (path) => path.includes("sort=name") && !path.includes("offset=200"),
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
  await expect(page.locator(".reception-operating-day")).toHaveAttribute(
    "data-day",
    "2026-10-13",
  );
  f.setDay({
    ...near,
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
    room: { ...near.rows[0], patientName: "Room child", status: "in_room" },
  });
  await page.clock.runFor(1100);
  await expect(page.locator(".reception-operating-day")).toHaveAttribute(
    "data-day",
    "2026-10-14",
  );
  expect(
    f.requests.filter((path) => path.includes("reception/day")).length,
  ).toBe(initial + 2);
  await expect(page.locator(".reception-room")).toContainText("Room child");
  await expect(
    page.getByRole("heading", { name: "Waiting from a previous day" }),
  ).toBeVisible();
});
test("wake refresh coalesces visibility and focus without changing appointment date", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await page.getByLabel("Appointment date", { exact: true }).fill("2026-10-14");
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
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("2026-10-14");
});

test("task registry and messaging only accounts default to their real work", async ({
  page,
}) => {
  for (const profile of [
    { permissions: ["tasks.manage"], path: "assistant-tasks" },
    { permissions: ["patients.read"], path: "patient-file" },
    { permissions: ["chat.use"], path: "family-messages" },
  ]) {
    const f = await receptionFixture(page, {
      permissions: profile.permissions,
    });
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
    await expect(page.locator(".reception-app-strip")).toBeVisible();
    expect(
      f.requests.filter((path) =>
        /reception\/(day|preferences)|\/(appointments|dashboard|workflow-settings|users|guardians)(\?|$)/.test(
          path,
        ),
      ),
    ).toEqual([]);
    if (profile.path !== "patient-file")
      expect(
        f.requests.filter((path) => /\/patients(\?|$)/.test(path)),
      ).toEqual([]);
    await page
      .getByRole("button", { name: "Workspace home", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
  }
});

test("appointment saved views restore server filters and customization without search or date", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await page.getByLabel("Appointment date", { exact: true }).fill("2026-10-14");
  await page.getByText("More appointment filters", { exact: true }).click();
  await page
    .getByLabel("Search appointments", { exact: true })
    .fill("Transient");
  await page
    .getByRole("combobox", { name: "Appointment priority", exact: true })
    .selectOption("urgent");
  await page
    .getByRole("combobox", { name: "Appointment sort", exact: true })
    .selectOption("name");
  await page
    .getByRole("button", { name: "Customize desk", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Appointment status", exact: true })
    .selectOption("waiting");
  await page
    .getByRole("combobox", { name: "Appointment visit type", exact: true })
    .selectOption("exam");
  await page.getByLabel("Appointment source", { exact: true }).fill("phone");
  await page
    .getByLabel("Appointments from time", { exact: true })
    .fill("09:30");
  await page.getByLabel("Appointments to time", { exact: true }).fill("12:00");
  const custom = page.locator(".reception-customization");
  await custom
    .getByRole("combobox", { name: "Density", exact: true })
    .selectOption("compact");
  await custom.getByLabel("Source", { exact: true }).uncheck();
  await custom
    .getByRole("combobox", { name: "View panel", exact: true })
    .selectOption("appointments");
  await custom.getByLabel("View name", { exact: true }).fill("Urgent bookings");
  await custom
    .getByRole("button", { name: "Add saved view", exact: true })
    .click();
  await custom
    .getByRole("button", { name: "Save workspace view", exact: true })
    .click();
  await expect.poll(() => f.mutations.length).toBe(1);
  const saved = f.mutations[0].body.views[0];
  expect(saved.filters).toMatchObject({
    priority: "urgent",
    status: "waiting",
    visitType: "exam",
    source: "phone",
    fromTime: "09:30",
    toTime: "12:00",
  });
  expect(saved.sort).toBe("name");
  expect(saved.filters).not.toHaveProperty("search");
  expect(saved.filters).not.toHaveProperty("day");
  await page
    .getByRole("combobox", { name: "Appointment priority", exact: true })
    .selectOption("all");
  await page
    .getByRole("button", { name: "Urgent bookings", exact: true })
    .click();
  await expect
    .poll(() =>
      f.requests.some(
        (path) =>
          path.includes("appointments?") &&
          path.includes("day=2026-10-14") &&
          path.includes("priority=urgent") &&
          path.includes("sort=name") &&
          !path.includes("search=Transient"),
      ),
    )
    .toBe(true);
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
});

test("appointment filters reset the server page without a queue mutation", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toBeVisible();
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
  await page.getByText("More appointment filters", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Appointment priority", exact: true })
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
