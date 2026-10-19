import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const) {
  test(`reception ${lang} starts at home with server counts and links to the desk`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff",
    });
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".reception-home")).toBeVisible();
    await expect(
      page.locator(".reception-home .reception-app-cards button"),
    ).toHaveCount(3);
    await expect(page.locator(".sidebar, .reception-desk")).toHaveCount(0);
    fixture.setDay({
      ...fixture.day(),
      counts: {
        expected: 21,
        waiting: 38,
        inRoom: 1,
        postConsultation: 7,
        previous: 0,
      },
      room: {
        ...fixture.day().rows[0],
        patientName: "Room Synthetic",
        status: "in_room",
      },
    });
    fixture.pushEvent("reception.queue.changed");
    await expect(page.locator('[data-metric="waiting"] strong')).toHaveText(
      "38",
    );
    await expect(page.locator('[data-metric="expected"] strong')).toHaveText(
      "21",
    );
    await expect(
      page.locator('[data-metric="postConsultation"] strong'),
    ).toHaveText("7");
    await expect(page.locator(".reception-home-room")).toContainText(
      "Room Synthetic",
    );
    await expect(page.locator(".reception-home-waiting")).toContainText(
      "Little Nour",
    );
    expect(
      fixture.requests.some((path) => /\/staff\/dashboard/.test(path)),
    ).toBe(false);
    await page
      .locator(".reception-home-feature")
      .getByRole("button", {
        name: ar ? "فتح مكتب حجز وتسجيل" : "Open Booking and registration desk",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/reception$/);
    await expect(page.locator(".reception-desk")).toBeVisible();
    await page
      .getByRole("button", {
        name: ar ? "الصفحة الرئيسية لمساحة العمل" : "Workspace home",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".reception-home")).toBeVisible();
    expect(fixture.mutations).toHaveLength(0);
  });
}

for (const permission of [
  "appointments.manage",
  "patients.read",
  "payments.record",
  "chat.use",
]) {
  test(`home with ${permission} does not request unauthorized operational data`, async ({
    page,
  }) => {
    const fixture = await receptionFixture(page, {
      permissions: [permission],
      path: "/staff",
    });
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".reception-home")).toBeVisible();
    await expect(page.locator(".reception-home-metrics")).toHaveCount(0);
    expect(
      fixture.requests.filter((path) =>
        /reception\/day|\/(dashboard|appointments|tasks|chat)(\?|$)/.test(path),
      ),
    ).toEqual([]);
    expect(fixture.mutations).toHaveLength(0);
  });
}

test("intake home uses only granted visit summaries", async ({ page }) => {
  const fixture = await receptionFixture(page, {
    permissions: ["visits.intake"],
    path: "/staff",
  });
  await expect(page.locator('[data-metric="waiting"] strong')).toHaveText("1");
  await expect(page.locator('[data-metric="expected"]')).toHaveCount(0);
  expect(
    fixture.requests.filter((path) =>
      /\/(patients|appointments|dashboard|tasks|chat)(\?|$)/.test(path),
    ),
  ).toEqual([]);
});

test("home waiting duration follows the server clock and preserves every occupied room", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2030-01-14T06:00:00Z") });
  const fixture = await receptionFixture(page, {
    permissions: ["*"],
    path: "/staff",
  });
  const waiting = {
    ...fixture.day().rows[0],
    arrivedAt: "2026-10-19T09:00:00Z",
    operatingDay: "2026-10-19",
    notes: "Not a clinical complaint",
  };
  const firstRoom = {
    ...waiting,
    id: "room-one",
    visitId: "room-one",
    patientName: "First room patient",
    status: "in_room",
  };
  const secondRoom = {
    ...firstRoom,
    id: "room-two",
    visitId: "room-two",
    patientName: "Second room patient",
    queueOrder: 2,
  };
  fixture.setDay({
    ...fixture.day(),
    day: "2026-10-19",
    serverNow: "2026-10-19T09:12:00Z",
    nextDayAt: "2026-10-19T21:00:00Z",
    rows: [waiting],
    room: firstRoom,
    rooms: [firstRoom, secondRoom],
  });
  fixture.pushEvent("reception.queue.changed");
  const table = page.getByRole("table", { name: "Waiting list" });
  await expect(table).toContainText("12 minutes");
  await expect(table).toContainText("Examination");
  await expect(table).not.toContainText("Not a clinical complaint");
  await expect(page.locator(".reception-home-room")).toContainText(
    "First room patient",
  );
  await expect(page.locator(".reception-home-room")).toContainText(
    "Second room patient",
  );
  await expect(page.locator(".reception-home-room")).not.toContainText(
    "Room available",
  );
  await page.clock.runFor(60000);
  await expect(table).toContainText("13 minutes");
  expect(fixture.mutations).toHaveLength(0);
});

test("a failed home summary shows a retry instead of empty statistics", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
    permissions: ["queue.read"],
    path: "/staff",
  });
  await expect(page.locator('[data-metric="waiting"] strong')).toHaveText("1");
  await page.route("**/api/v1/staff/reception/day?**", (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "unavailable", message: "Summary unavailable" } },
    }),
  );
  fixture.pushEvent("reception.queue.changed");
  await expect(page.locator(".reception-home [role=alert]")).toBeVisible();
  await expect(page.locator(".reception-home-metrics")).toHaveCount(0);
  await page.unroute("**/api/v1/staff/reception/day?**");
  await page
    .locator(".reception-home [role=alert]")
    .getByRole("button")
    .click();
  await expect(page.locator('[data-metric="waiting"] strong')).toHaveText("1");
  expect(fixture.mutations).toHaveLength(0);
});

test("populated Arabic home preserves waiting and room context on desktop and phone", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fixture = await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
    path: "/staff",
  });
  const names = [
    "محمد ناصر الدوسري",
    "لينا عبدالله المقرن",
    "علي أحمد الزهراني",
  ];
  const rows = names.map((patientName, index) => ({
    ...fixture.day().rows[0],
    id: `waiting-${index}`,
    visitId: `waiting-${index}`,
    patientId: `patient-${index}`,
    patientName,
    queueOrder: index + 1,
    operatingDay: "2026-10-19",
    arrivedAt: [
      "2026-10-19T09:29:00Z",
      "2026-10-19T09:13:00Z",
      "2026-10-19T09:00:00Z",
    ][index],
  }));
  const room = {
    ...rows[0],
    id: "occupied-room",
    visitId: "occupied-room",
    patientName: "سارة خالد العتيبي",
    status: "in_room",
  };
  fixture.setDay({
    ...fixture.day(),
    day: "2026-10-19",
    serverNow: "2026-10-19T09:41:00Z",
    nextDayAt: "2026-10-19T21:00:00Z",
    rows,
    room,
    rooms: [room],
    counts: {
      expected: 8,
      waiting: 6,
      inRoom: 1,
      postConsultation: 2,
      previous: 0,
    },
  });
  fixture.pushEvent("reception.queue.changed");
  await expect(page.locator(".reception-home-room")).toContainText(
    room.patientName,
  );
  await expect(page.locator(".reception-home-waiting tbody tr")).toHaveCount(3);
  for (const width of [1487, 390]) {
    await page.setViewportSize({ width, height: width === 1487 ? 1058 : 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await page
        .locator(".reception-home-table-scroll")
        .evaluate((table) => table.scrollWidth <= table.clientWidth + 1),
    ).toBe(true);
    for (const name of names)
      await expect(page.locator(".reception-home-waiting")).toContainText(name);
    await page.screenshot({
      path: test.info().outputPath(`selected-reception-home-${width}.png`),
      fullPage: true,
    });
  }
  expect(errors).toEqual([]);
  expect(fixture.mutations).toHaveLength(0);
});

test("home refreshes at server midnight and coalesces wake events", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T20:59:00Z") });
  const fixture = await receptionFixture(page, {
    permissions: ["queue.read"],
    path: "/staff",
  });
  await expect(page.locator('[data-metric="waiting"] strong')).toHaveText("1");
  fixture.setDay({
    ...fixture.day(),
    serverNow: "2026-10-13T20:59:59Z",
    nextDayAt: "2026-10-13T21:00:00Z",
  });
  fixture.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () =>
        fixture.requests.filter((path) => path.includes("reception/day"))
          .length,
    )
    .toBe(2);
  fixture.setDay({
    ...fixture.day(),
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
    counts: {
      expected: 0,
      waiting: 0,
      inRoom: 0,
      postConsultation: 0,
      previous: 0,
    },
    rows: [],
  });
  await page.clock.runFor(1100);
  await expect(page.locator(".reception-home time")).toHaveAttribute(
    "datetime",
    "2026-10-14",
  );
  await expect(page.locator('[data-metric="waiting"] strong')).toHaveText("0");
  await page.clock.runFor(31000);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect
    .poll(
      () =>
        fixture.requests.filter((path) => path.includes("reception/day"))
          .length,
    )
    .toBe(4);
});

for (const lang of ["ar", "en"] as const)
  for (const theme of ["light", "dark"] as const)
    for (const width of [320, 390, 768, 1920])
      test(`home ${lang} ${theme} fits ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await receptionFixture(page, {
          permissions: ["*"],
          lang,
          theme,
          path: "/staff",
        });
        await expect(page.locator(".reception-home-waiting")).toContainText(
          "Little Nour",
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        expect(
          await page
            .locator(".reception-app-card-copy")
            .evaluateAll((items) =>
              items.every((item) =>
                [...item.children].every(
                  (text) => text.scrollWidth <= text.clientWidth + 1,
                ),
              ),
            ),
        ).toBe(true);
        if (lang === "ar" && [390, 1920].includes(width))
          await page.screenshot({
            path: test
              .info()
              .outputPath(`reception-home-${theme}-${width}.png`),
            fullPage: true,
          });
      });
