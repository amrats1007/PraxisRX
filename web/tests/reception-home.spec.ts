import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test("long reception metric captions keep the icon next to the count", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
    path: "/staff",
  });
  const metric = page.locator('[data-metric="expected"]');
  await expect(metric.locator("strong")).toBeVisible();
  const gap = await metric.evaluate((item) => {
    const icon = item
      .querySelector(".reception-home-metric-icon")!
      .getBoundingClientRect();
    const number = item.querySelector("strong")!.getBoundingClientRect();
    return icon.left - number.right;
  });
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(16);
});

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
    ).toHaveCount(6);
    await expect(
      page.locator(".reception-home .reception-app-cards").getByRole("button", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator(".sidebar, .reception-desk")).toHaveCount(0);
    fixture.setDay({
      ...fixture.day(),
      rows: fixture.day().rows.map((row: any) => ({
        ...row,
        nationalId: "32305010112347",
        priority: "urgent",
        operatingDay: "2020-01-01",
      })),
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
        patientNumber: "2046",
        dobEstimated: true,
        gender: "female",
        address: "القاهرة، شارع الاختبار 12",
        status: "in_room",
        nationalId: "32305010112347",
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
    await expect(
      page.locator(".reception-home-metrics [data-metric] > span:nth-child(2)"),
    ).toHaveText(
      ar
        ? ["حجوزات بانتظار الحضور", "منتظر", "بالغرفة", "تم الكشف"]
        : [
            "Bookings Awaiting Arrival",
            "Patients Waiting",
            "In the Examination Room",
            "Consulted",
          ],
    );
    await expect(page.locator(".reception-home-room")).toContainText(
      "Room Synthetic",
    );
    await expect(page.locator(".reception-home-waiting")).toContainText(
      "Little Nour",
    );
    const waiting = page.locator(".reception-home-waiting");
    await expect(waiting).not.toContainText(
      ar ? "منتظر من يوم سابق" : "Waiting from a previous day",
    );
    await expect(
      waiting.getByRole("columnheader", {
        name: ar ? "أولوية الزيارة" : "Visit Priority",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      waiting.getByRole("columnheader", {
        name: ar ? "السن" : "Age",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      waiting.locator("tbody .reception-home-age-column"),
    ).toHaveText(ar ? "3 سنوات و5 أشهر" : "3 years 5 months");
    await expect(waiting.locator(".patient-national-id-badge")).toHaveCount(0);
    const room = page.locator(".reception-home-room");
    await expect(
      room.locator(".reception-home-queue-order, .reception-home-room-status"),
    ).toHaveCount(0);
    await expect(room).not.toContainText(
      ar ? "داخل غرفة الكشف" : "In the Examination Room",
    );
    const badges = room.locator(".reception-home-room-badges");
    await expect(badges.locator(".reception-pill")).toHaveCount(7);
    await expect(badges.locator(".room-patient-visit-type")).toHaveText(
      ar ? "كشف" : "Examination",
    );
    await expect(badges.locator(".room-patient-file")).toHaveText("2046");
    await expect(badges.locator(".room-patient-age")).not.toContainText("≈");
    await expect(badges.locator(".room-patient-dob time")).toHaveAttribute(
      "datetime",
      fixture.day().room.dob,
    );
    await expect(badges.locator(".room-patient-gender")).toHaveText(
      ar ? "أنثى" : "Female",
    );
    await expect(badges.locator(".room-patient-address")).toHaveText(
      fixture.day().room.address,
    );
    await expect(badges.locator(".room-patient-time")).toHaveAttribute(
      "data-tooltip",
      ar ? "وقت الحضور" : "Arrival Time",
    );
    await expect(badges.locator(".room-patient-time time")).toHaveAttribute(
      "datetime",
      fixture.day().room.arrivedAt,
    );
    await expect(badges.locator(".patient-national-id-badge")).toHaveCount(0);
    const panelBox = (await waiting.boundingBox())!,
      linkBox = (await waiting
        .locator(".reception-home-desk-link")
        .boundingBox())!;
    expect(
      ar
        ? linkBox.x - panelBox.x
        : panelBox.x + panelBox.width - linkBox.x - linkBox.width,
    ).toBeLessThanOrEqual(24);
    expect(
      fixture.requests.some((path) => /\/staff\/dashboard/.test(path)),
    ).toBe(false);
    await page
      .locator(".reception-home .reception-app-cards")
      .getByRole("button", {
        name: ar ? "مكتب حجز وتسجيل" : "Booking and Registration Desk",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/reception$/);
    await expect(page.locator(".reception-desk")).toBeVisible();
    await page
      .getByRole("button", {
        name: ar ? "مساحة الاستقبال" : "Reception Workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".reception-home")).toBeVisible();
    expect(fixture.mutations).toHaveLength(0);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`reception ${lang} room details use direct registration time and preserve unknown data`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const fixture = await receptionFixture(page, {
      permissions: ["queue.read"],
      lang,
      path: "/staff",
    });
    const visit = {
      ...fixture.day().rows[0],
      id: "direct-room",
      visitId: "direct-room",
      patientName: "Direct room patient",
      status: "in_room",
      registrationOrigin: "direct",
      slotAt: "2026-10-13T07:00:00Z",
      arrivedAt: "2026-10-13T08:50:00Z",
      dob: "",
      gender: "unknown",
      address: "",
      visitType: "6579fcd1-8fac-4032-b810-cab82faea15a",
      visitTypeNameAr: "متابعة مسجلة",
      visitTypeNameEn: "Recorded follow-up",
    };
    fixture.setDay({ ...fixture.day(), room: visit, rooms: [visit] });
    fixture.pushEvent("reception.queue.changed");
    const badges = page.locator(".reception-home-room-badges");
    await expect(badges.locator(".room-patient-visit-type")).toHaveText(
      ar ? "متابعة مسجلة" : "Recorded follow-up",
    );
    await expect(badges.locator(".room-patient-visit-type")).toHaveAttribute(
      "data-tooltip",
      ar ? "نوع الزيارة" : "Visit Type",
    );
    await expect(badges.locator(".room-patient-time")).toHaveAttribute(
      "data-tooltip",
      ar ? "وقت التسجيل" : "Registration Time",
    );
    await expect(badges.locator(".room-patient-time time")).toHaveAttribute(
      "datetime",
      visit.slotAt,
    );
    for (const field of ["file", "age", "dob", "gender", "address"]) {
      await expect(badges.locator(`.room-patient-${field}`)).toHaveText("—");
    }
    fixture.setDay({
      ...fixture.day(),
      rooms: [{ ...visit, visitTypeNameAr: "", visitTypeNameEn: "" }],
    });
    fixture.pushEvent("reception.queue.changed");
    await expect(badges.locator(".room-patient-visit-type")).toHaveText(
      ar ? "نوع زيارة غير متاح" : "Visit Type Unavailable",
    );
    expect(fixture.mutations).toHaveLength(0);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`reception ${lang} home lists name disabled visit types instead of their IDs`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const disabledType = {
      visitType: "3a572d2d-8ccd-449f-ad28-71861d19b5a3",
      visitTypeNameAr: "متابعة موقوفة",
      visitTypeNameEn: "Retired follow-up",
    };
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff",
      prepareDay: (day) => ({
        ...day,
        rows: day.rows.map((row: any) => ({ ...row, ...disabledType })),
      }),
      appointmentRows: [
        {
          id: "a2",
          patientId: "p2",
          patientName: "Little Adam",
          startAt: "2026-10-13T09:00:00Z",
          status: "scheduled",
          bookingOrder: 1,
          version: 1,
          ...disabledType,
        },
        {
          id: "a3",
          patientId: "p3",
          patientName: "Little Salma",
          startAt: "2026-10-13T09:30:00Z",
          status: "scheduled",
          bookingOrder: 2,
          version: 1,
          visitType: "deleted-type",
        },
      ],
    });
    const name = ar ? "متابعة موقوفة" : "Retired follow-up";
    const visitCells = (panel: string) =>
      page.locator(`${panel} tbody .reception-home-visit-column`);
    await expect(visitCells(".reception-home-waiting")).toHaveText([name]);
    await expect(visitCells(".reception-home-bookings")).toHaveText([
      name,
      ar ? "نوع زيارة غير متاح" : "Visit Type Unavailable",
    ]);
    await expect(page.locator(".reception-home")).not.toContainText(
      disabledType.visitType,
    );
    expect(fixture.mutations).toHaveLength(0);
  });
}

for (const permission of [
  "appointments.manage",
  "patients.read",
  "payments.record",
]) {
  test(`home with ${permission} requests only authorized operational data`, async ({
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
      fixture.requests.filter(
        (path) =>
          /reception\/day|\/(dashboard|tasks|chat)(\?|$)/.test(path) ||
          (permission !== "appointments.manage" &&
            /\/appointments(\?|$)/.test(path)),
      ),
    ).toEqual([]);
    if (permission === "appointments.manage")
      await expect(page.locator(".reception-home-bookings")).toContainText(
        "Little Adam",
      );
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
    queueOrder: 9,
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
  const table = page.getByRole("table", { name: "Waiting List" });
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
    "Room Available",
  );
  await expect(page.locator(".reception-home-room-patient h3")).toHaveText([
    "First room patient",
    "Second room patient",
  ]);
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
    "Amr Abdelghani محمد عبدالله عبدالرحمن أحمد مصطفى للاختبار",
    "علي أحمد الزهراني",
  ];
  const rows = names.map((patientName, index) => ({
    ...fixture.day().rows[0],
    id: `waiting-${index}`,
    visitId: `waiting-${index}`,
    patientId: `patient-${index}`,
    patientName,
    nationalId: "32305010112347",
    patientNumber: String(2046 + index),
    dob: ["2026-10-01", "2021-05-17", ""][index],
    dobEstimated: index === 1,
    priority: index === 0 ? "urgent" : "normal",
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
    gender: "female",
    address:
      "عنوان طويل للاختبار شارع محمد ناصر الدوسري مبنى 123 الدور الرابع بجوار المستشفى المركزي، القاهرة",
    status: "in_room",
  };
  fixture.setDay({
    ...fixture.day(),
    day: "2026-10-19",
    serverNow: "2026-10-19T09:41:00Z",
    nextDayAt: "2026-10-19T21:00:00Z",
    rows,
    room,
    rooms: [
      room,
      {
        ...room,
        id: "normal-room",
        visitId: "normal-room",
        patientName: "علي أحمد الزهراني",
        priority: "normal",
        dob: rows[1].dob,
        dobEstimated: true,
      },
    ],
    counts: {
      expected: 8,
      waiting: 6,
      inRoom: 2,
      postConsultation: 2,
      previous: 0,
    },
  });
  fixture.pushEvent("reception.queue.changed");
  await expect(page.locator(".reception-home-room")).toContainText(
    room.patientName,
  );
  await expect(page.locator(".reception-home-waiting tbody tr")).toHaveCount(3);
  await expect(
    page.locator(".reception-home-waiting tbody .reception-home-age-column"),
  ).toHaveText(["18 يوم", "5 سنوات و5 أشهر", "تاريخ الميلاد غير مسجل"]);
  const estimatedRoom = page.locator('[data-visit-id="normal-room"]');
  await expect(estimatedRoom.locator(".room-patient-age")).toHaveText(
    "5 سنوات و5 أشهر",
  );
  await expect(estimatedRoom.locator(".room-patient-dob")).toContainText("≈");
  const rowBackgrounds = await page
    .locator(".reception-home-waiting tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) => getComputedStyle(row).backgroundColor),
    );
  expect(rowBackgrounds[0]).not.toBe(rowBackgrounds[1]);
  for (const width of [1487, 390]) {
    await page.setViewportSize({ width, height: width === 1487 ? 1058 : 900 });
    const phone = width === 390;
    await expect(
      page.locator(".reception-home-waiting .reception-home-table-scroll"),
    ).toHaveCSS("overflow-x", phone ? "visible" : "auto");
    expect(
      await page.locator("tbody .reception-home-age-column").evaluateAll(
        (cells, narrow) =>
          cells
            .filter((cell) => {
              const text = document.createRange();
              const value =
                cell.querySelector(".reception-home-summary-value") ?? cell;
              text.selectNodeContents(value);
              const rects = [...text.getClientRects()];
              if (narrow) {
                const box = cell.getBoundingClientRect();
                const visible = value.getBoundingClientRect();
                return (
                  visible.left < box.left - 1 || visible.right > box.right + 1
                );
              }
              const tops = rects.map((rect) => rect.top);
              return (
                Math.max(...tops) - Math.min(...tops) >
                parseFloat(getComputedStyle(cell).lineHeight) / 2
              );
            })
            .map((cell) => cell.textContent),
        phone,
      ),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const address = page.locator(
      '[data-visit-id="occupied-room"] .room-patient-address',
    );
    await expect(address).toHaveText(room.address);
    expect(
      await address.evaluate(
        (badge) => badge.scrollWidth <= badge.clientWidth + 1,
      ),
    ).toBe(true);
    expect(
      await page
        .locator(".reception-home-waiting .patient-name-text")
        .evaluateAll(
          (items, phone) =>
            items
              .map((item) => {
                const style = getComputedStyle(item);
                const name = item.getBoundingClientRect();
                const cell = item.closest("td")!.getBoundingClientRect();
                return {
                  text: item.textContent,
                  name: name.toJSON(),
                  cell: cell.toJSON(),
                  lineHeight: style.lineHeight,
                  whiteSpace: style.whiteSpace,
                  textOverflow: style.textOverflow,
                  clientWidth: item.clientWidth,
                  scrollWidth: item.scrollWidth,
                  valid:
                    (phone ||
                      name.height <= parseFloat(style.lineHeight) + 1) &&
                    name.left >= cell.left &&
                    name.right <= cell.right + 1 &&
                    style.whiteSpace === "nowrap" &&
                    (phone
                      ? style.textOverflow === "ellipsis" &&
                        item.closest("strong")?.getAttribute("data-tooltip") ===
                          item.textContent
                      : item.scrollWidth <= item.clientWidth + 1 &&
                        style.textOverflow !== "ellipsis"),
                };
              })
              .filter((item) => !item.valid),
          phone,
        ),
    ).toEqual([]);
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
  await page.clock.pauseAt(new Date("2026-10-13T20:59:10Z"));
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

// The clinic closes its workday the next morning, so after Cairo midnight the
// home booking list keeps showing the still-open workday's bookings.
test("home bookings follow the open workday after Cairo midnight", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T21:30:00Z") });
  const fixture = await receptionFixture(page, {
    permissions: ["*"],
    path: "/staff",
    prepareDay: (day) => ({
      ...day,
      day: "2026-10-13",
      serverNow: "2026-10-13T21:30:00Z",
      nextDayAt: "2026-10-14T21:00:00Z",
    }),
  });
  await expect(page.locator(".reception-home-bookings")).toBeVisible();
  const bookingDays = () =>
    fixture.requests
      .filter((path) => path.startsWith("/api/v1/staff/appointments?"))
      .map((path) => new URLSearchParams(path.split("?")[1]).get("day"));
  await expect.poll(bookingDays).toContain("2026-10-13");
  expect(bookingDays()).not.toContain("2026-10-14");
  // The heading still names today's calendar date in Cairo.
  await expect(page.locator(".reception-home time")).toHaveAttribute(
    "datetime",
    "2026-10-14",
  );
  expect(fixture.mutations).toHaveLength(0);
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
