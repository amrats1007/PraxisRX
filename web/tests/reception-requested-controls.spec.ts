import { expect, test } from "@playwright/test";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const width of [1920, 901, 390, 320])
  test(`Arabic booking source sits with other filters while the compact date stays centered at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
    const bookings = page.locator(".reception-booking-panel");
    const date = bookings.getByLabel("تاريخ الحجز", { exact: true });
    const source = bookings.getByRole("combobox", {
      name: "مصدر الحجز",
      exact: true,
    });
    const controls = bookings.locator(
      "header .reception-booking-header-controls",
    );
    await expect(date).toBeVisible();
    await expect(source).toBeHidden();
    await expect(bookings.locator("header input[type=date]")).toHaveCount(1);
    await expect(bookings.locator("header select")).toHaveCount(0);
    const headerBox = (await bookings.locator("header").boundingBox())!;
    const controlsBox = (await controls.boundingBox())!;
    const dateBox = (await date.boundingBox())!;
    expect(
      Math.abs(
        controlsBox.x +
          controlsBox.width / 2 -
          headerBox.x -
          headerBox.width / 2,
      ),
    ).toBeLessThanOrEqual(2);
    expect(dateBox.height).toBeLessThanOrEqual(32);
    expect(dateBox.width).toBeLessThanOrEqual(130);
    expect(
      await bookings
        .locator("header")
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
    await openReceptionFilters(page, "appointments", "ar");
    await expect(source).toBeVisible();
    await expect(
      bookings.locator(".reception-booking-tools .reception-booking-source"),
    ).toHaveCount(1);
    await source.selectOption("phone");
    await date.fill("2026-10-14");
    await expect
      .poll(() =>
        f.requests.some((path) => path.includes("appointments?day=2026-10-14")),
      )
      .toBe(true);
    f.pushEvent("reception.queue.changed");
    await expect(date).toHaveValue("2026-10-14");
    await expect(source).toHaveValue("phone");
    await expect(
      bookings.getByText("خيارات تصفية إضافية", { exact: true }),
    ).toHaveCount(0);
    await expect(
      bookings.locator(
        ".reception-booking-tools details, .reception-booking-tools summary",
      ),
    ).toHaveCount(0);
    await expect(
      bookings.locator(
        ".reception-booking-tools .reception-filter-fields > label",
      ),
    ).toHaveCount(9);
    await expect(
      bookings.getByLabel("بحث المواعيد", { exact: true }),
    ).toBeVisible();
    await expect(
      bookings.getByLabel("مصدر الموعد", { exact: true }),
    ).toHaveValue("phone");
    await source.selectOption("all");
    await expect(
      bookings.getByLabel("مصدر الموعد", { exact: true }),
    ).toHaveValue("");
    await expect
      .poll(() => {
        const path = f.requests
          .filter((path) => path.includes("appointments?"))
          .at(-1);
        return path
          ? new URL(path, "http://fixture.invalid").searchParams.has("source")
          : true;
      })
      .toBe(false);
    await bookings.screenshot({
      path: test.info().outputPath(`booking-header-ar-${width}.png`),
    });
  });

test("Arabic empty lists use the requested visit wording", async ({ page }) => {
  const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({ json: { data: [] } }),
  );
  f.setDay({
    ...f.day(),
    rows: [],
    counts: {
      expected: 0,
      waiting: 0,
      inRoom: 0,
      postConsultation: 0,
      previous: 0,
    },
  });
  await page.reload();
  await expect(
    page.locator(".reception-queue-panel .reception-empty"),
  ).toHaveText("لا توجد زيارات مسجلة تطابق العرض");
  await expect(
    page.locator(".reception-booking-panel .reception-empty"),
  ).toHaveText("لا توجد زيارات محجوزة تطابق العرض");
});

test("one room button follows visit state and a consulted visit can confirm reentry", async ({
  page,
}) => {
  const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
  const base = f.day().rows[0];
  const waiting = {
    ...base,
    appointmentId: undefined,
    id: "visit:waiting",
    visitId: "waiting",
    patientName: "مريض منتظر",
  };
  const room = {
    ...base,
    appointmentId: undefined,
    id: "visit:room",
    visitId: "room",
    patientName: "مريض بالغرفة",
    status: "in_room",
  };
  const consulted = {
    ...base,
    appointmentId: undefined,
    id: "visit:consulted",
    visitId: "consulted",
    patientName: "مريض تم الكشف عليه",
    status: "post_consultation",
    version: 7,
  };
  f.setDay({
    ...f.day(),
    rows: [waiting, room, consulted],
    room,
    counts: {
      expected: 0,
      waiting: 1,
      inRoom: 1,
      postConsultation: 1,
      previous: 0,
    },
  });
  f.pushEvent("reception.queue.changed");
  const queue = page.locator(".reception-queue-panel");
  const waitingRow = queue
    .locator("tbody tr")
    .filter({ hasText: waiting.patientName });
  const roomRow = queue
    .locator("tbody tr")
    .filter({ hasText: room.patientName });
  const consultedRow = queue
    .locator("tbody tr")
    .filter({ hasText: consulted.patientName });
  await expect(waitingRow).toBeVisible();
  await expect(waitingRow.locator(".reception-status.waiting")).toHaveCount(0);
  await expect(roomRow.locator(".reception-status.in_room")).toHaveCount(0);
  await expect(
    queue.locator('.reception-queue-counts [data-status="in_room"]'),
  ).toContainText("1");
  for (const row of [waitingRow, consultedRow]) {
    await expect(row.locator(".reception-room-action")).toHaveCount(1);
    await expect(
      row.getByRole("button", { name: "دخول الغرفة", exact: true }),
    ).toBeDisabled();
    await expect(
      row.getByRole("button", { name: "خروج من الغرفة", exact: true }),
    ).toHaveCount(0);
  }
  await expect(
    roomRow.getByRole("button", { name: "خروج من الغرفة", exact: true }),
  ).toBeEnabled();
  await expect(roomRow.locator(".reception-room-action")).toHaveCount(1);
  f.setDay({ ...f.day(), rows: [waiting, consulted], room: null });
  f.pushEvent("reception.queue.changed");
  await expect(
    waitingRow.getByRole("button", { name: "دخول الغرفة", exact: true }),
  ).toBeEnabled();
  await page.route(
    "**/api/v1/staff/reception/visits/consulted/preparation",
    (route) => route.fulfill({ json: { data: { visit: consulted } } }),
  );
  await consultedRow
    .getByRole("button", { name: "دخول الغرفة", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "دخول الغرفة", exact: true });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "دخول الغرفة", exact: true })
    .click();
  await expect
    .poll(
      () =>
        f.mutations.filter((call) => call.path.endsWith("/room-entry")).length,
    )
    .toBe(1);
  expect(
    f.mutations.find((call) => call.path.endsWith("/room-entry")),
  ).toMatchObject({
    path: "/api/v1/staff/visits/consulted/room-entry",
    body: { version: 7 },
  });
});
