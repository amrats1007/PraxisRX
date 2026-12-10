import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

test("guardian booking fields first appear with the clinic rules applied", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page);
  await expect(page.locator(".guardian-home")).toBeVisible();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let rulesReads = 0;
  await page.route("**/api/v1/guardian/booking-rules", async (route) => {
    if (++rulesReads === 1) {
      await held;
      await route.fulfill({
        status: 503,
        json: { error: { code: "unavailable", message: "Rules unavailable" } },
      });
      return;
    }
    await route.fulfill({
      json: { data: { requestsDisabled: false, urgentDisabled: true } },
    });
  });
  const requested = page.waitForRequest("**/api/v1/guardian/booking-rules");
  const card = page.locator(".guardian-booking-form-card");
  const visitType = card.getByRole("combobox", { name: "Visit Type" });
  try {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Book a Visit" })
      .click();
    await requested;
    await expect(card).toHaveCount(0);
    await expect(visitType).toBeHidden();
    await expect(
      page.getByRole("status", { name: "Loading data..." }),
    ).toBeVisible();
  } finally {
    release();
  }
  const error = card.getByRole("alert");
  await expect(error).toContainText("Rules unavailable");
  await expect(visitType).toBeHidden();
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(visitType).toBeEnabled();
  await expect(card.getByRole("radio", { name: "Urgent" })).toBeDisabled();
});

test("guardian booking sections appear together after their initial reads", async ({
  page,
}) => {
  await guardianWorkspaceFixture(page);
  await expect(page.locator(".guardian-home")).toBeVisible();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let releaseHistory!: () => void;
  const heldHistory = new Promise<void>((resolve) => {
    releaseHistory = resolve;
  });
  const confirmed = /\/api\/v1\/guardian\/appointments\?.*includeTestResults=true/;
  const history = "**/api/v1/guardian/booking-requests?status=history&limit=5";
  await page.route(confirmed, async (route) => {
    await held;
    await route.fallback();
  });
  await page.route(history, async (route) => {
    await heldHistory;
    await route.fallback();
  });
  try {
    const requested = Promise.all([
      page.waitForRequest(confirmed),
      page.waitForRequest(history),
    ]);
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Book a Visit" })
      .click();
    await requested;
    await expect(
      page.getByRole("status", { name: "Loading data..." }),
    ).toBeVisible();
    await expect(page.locator(".guardian-booking-layout")).toHaveCount(0);
    release();
    for (const name of [
      "Request a Visit",
      "Confirmed Bookings",
      "Visit Booking Requests",
    ]) {
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    }
    await expect(
      page.getByRole("combobox", { name: "Visit Type" }),
    ).toBeEnabled();
  } finally {
    release();
    releaseHistory();
  }
});

test("guardian booking headers align both lines beside the section icon in Arabic", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  const existingDivider = page.locator(".guardian-booking-disclosure").first();
  const dividerColor = await existingDivider.evaluate(
    (element) => getComputedStyle(element).borderBlockStartColor,
  );
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const name of [
      "طلب حجز زيارة",
      "الحجوزات المؤكدة",
      "طلبات حجز زيارة",
    ]) {
      const header = page.locator(".card-title").filter({
        has: page.getByRole("heading", { name, exact: true }),
      });
      const title = (await header.locator("h2").boundingBox())!;
      const subtitle = (await header
        .locator(".card-title-subtitle")
        .boundingBox())!;
      const icon = (await header.locator("svg").first().boundingBox())!;
      expect.soft(title.x + title.width).toBeLessThan(icon.x);
      expect.soft(subtitle.x + subtitle.width).toBeLessThan(icon.x);
      expect.soft(subtitle.y).toBeGreaterThan(title.y);
      expect
        .soft(icon.y + icon.height / 2)
        .toBeCloseTo((title.y + subtitle.y + subtitle.height) / 2, 0);
      if (name !== "طلبات حجز زيارة") {
        await expect.soft(header).toHaveCSS("border-bottom-width", "1px");
        await expect
          .soft(header)
          .toHaveCSS("border-bottom-color", dividerColor);
      }
    }
  }
});

test("guardian booking lists follow a long form without clipping their content", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  const side = page.locator(".guardian-booking-side");
  const layout = page.locator(".guardian-booking-layout");
  const history = side.locator(".guardian-booking-history summary");
  await page.getByRole("button", { name: "إضافة نتيجة فحص" }).click();
  await expect(side).toHaveCSS("position", "sticky");
  await expect(side).toHaveCSS("overflow-y", "visible");
  const submit = page.getByRole("button", { name: "إرسال طلب الحجز" });
  await submit.scrollIntoViewIfNeeded();
  await page.mouse.move(850, 450);
  await page.mouse.wheel(0, 1400);
  await expect(
    page.getByRole("heading", { name: "طلب حجز زيارة", exact: true }),
  ).not.toBeInViewport();
  await expect(submit).toBeInViewport();
  await expect(history).toBeInViewport();
  expect(
    (await side.boundingBox())!.y - (await layout.boundingBox())!.y,
  ).toBeGreaterThan(160);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await submit.scrollIntoViewIfNeeded();
  await expect(
    side.getByRole("heading", { name: "الحجوزات المؤكدة" }),
  ).toBeInViewport();
  await expect(
    side.getByRole("heading", { name: "طلبات حجز زيارة" }),
  ).toBeInViewport();
  await expect(history).toBeInViewport();

  // When the columns are equally tall, both stay in the normal page flow.
  await side.evaluate((element) => {
    element.style.minBlockSize = `${element.parentElement!.offsetHeight}px`;
  });
  await expect(side).toHaveCSS("position", "static");
  await side.evaluate((element) =>
    element.style.removeProperty("min-block-size"),
  );
  await expect(side).toHaveCSS("position", "sticky");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(side).toHaveCSS("position", "static");
});

test("guardian booking history has a compact gap and the confirmed date icon is centered", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  const history = page.locator(".guardian-booking-history");
  const date = page.getByRole("textbox", {
    name: "تاريخ الحجوزات المؤكدة",
    exact: true,
  });
  const lastPending = page
    .locator(".guardian-booking-disclosure")
    .first()
    .getByRole("article")
    .last();
  const calendarIcon = page.locator(".guardian-confirmed-date button svg");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.soft(history).toHaveCSS("border-top-width", "0px");
    await expect.soft(date).toHaveCSS("height", "34px");
    const pending = (await lastPending.boundingBox())!;
    const historyHeader = (await history.locator("summary").boundingBox())!;
    expect
      .soft(historyHeader.y - (pending.y + pending.height))
      .toBeCloseTo(12, 0);
    const field = (await date.boundingBox())!;
    const icon = (await calendarIcon.boundingBox())!;
    expect
      .soft(icon.y + icon.height / 2)
      .toBeCloseTo(field.y + field.height / 2, 0);
  }
});

test("guardian submits a request without the booking notice", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, { guardian: true });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(
    page.getByText(
      "Booking request awaiting clinic review; the time is unconfirmed",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expectFieldHints(page.locator("body"));
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page
    .getByLabel("Chief Complaint", { exact: true })
    .fill("New parent complaint");
  await page
    .getByRole("button", { name: "Send Booking Request", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/guardian/booking-requests");
  expect(fixture.posts[0].body).toMatchObject({
    patientId: "child",
    chiefComplaint: "New parent complaint",
  });
  // The guardian asks for a day; the clinic team sets the time.
  expect(fixture.posts[0].body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(fixture.posts[0].body).not.toHaveProperty("startAt");
  expect(fixture.posts[0].body).not.toHaveProperty("source");
  await expect(
    page
      .locator(".guardian-confirmed-bookings")
      .getByText("نورا محمد", { exact: true }),
  ).toHaveCount(0);
});
test("guardian Arabic booking uses visit labels and no booking notice", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    arabic: true,
    legacy: true,
  });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(
    page.getByText("طلب حجز بانتظار مراجعة العيادة؛ الوقت غير مؤكد", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expectFieldHints(page.locator("body"));
  await expect(
    page.getByRole("button", { name: "حجز زيارة", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const name of [
    "طلب حجز زيارة",
    "الحجوزات المؤكدة",
    "طلبات حجز زيارة",
  ]) {
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByText("تابع الطلبات التي أرسلتها ولم تراجعها العيادة بعد."),
  ).toBeVisible();
  await expect(
    page.locator(".guardian-confirmed-bookings .card-title-subtitle"),
  ).toHaveText("تظهر هنا الزيارات المؤكدة للتاريخ المختار.");
  const priorityChoices = page.getByRole("radiogroup", { name: "الأولوية" });
  for (const name of ["عادية", "عاجلة"]) {
    await expect(
      priorityChoices.getByRole("radio", { name, exact: true }),
    ).toBeAttached();
  }
  await expect(
    page.locator(
      '.guardian-confirmed-bookings .guardian-booking-tag[data-tone="normal"]',
    ),
  ).toHaveText("عادية");
  const pendingSummary = page.locator("summary").filter({
    hasText: "بانتظار مراجعة العيادة",
  });
  const pendingRequest = page
    .locator(".guardian-booking-requests-card")
    .getByRole("article");
  const cancelRequest = pendingRequest
    .locator(".guardian-booking-request-actions")
    .getByRole("button", { name: "إلغاء الطلب", exact: true });
  await expect(pendingSummary).toBeVisible();
  await expect(pendingRequest).toBeVisible();
  await expect(
    pendingRequest.getByText("بانتظار المراجعة", { exact: true }),
  ).toHaveCount(0);
  await expect(cancelRequest).toBeVisible();
  await expect(pendingRequest.getByText("اليوم المطلوب:")).toHaveCount(0);
  await expect(
    pendingRequest.getByText("2030/01/14", { exact: true }),
  ).toBeVisible();
  await expect(
    pendingRequest.locator(".guardian-booking-request-note"),
  ).toHaveText([
    "الشكوى الرئيسية: Cough for two days",
    "ملاحظات: Parent's original note",
  ]);
  const history = page.locator(".guardian-booking-history");
  const summary = history.locator("summary");
  await expect(history).not.toHaveAttribute("open", "");
  await expect(
    summary.getByText("سجل طلبات الحجز", { exact: true }),
  ).toBeVisible();
  await expect(
    history.getByText("اطّلع على حالة طلبات حجز الزيارة السابقة."),
  ).toHaveCount(0);
  await pendingSummary.click();
  await expect(pendingRequest).toBeHidden();
  await summary.click();
  await expect(history).toHaveAttribute("open", "");
  await pendingSummary.click();
  await expect(pendingRequest).toBeVisible();
  await expect(history).toHaveAttribute("open", "");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page
      .locator(".touch-nav")
      .getByRole("button", { name: "حجز زيارة", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await cancelRequest.click();
  const dialog = page.getByRole("dialog", { name: "إلغاء طلب الحجز" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("2030/01/14", { exact: true })).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "تأكيد الإلغاء" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "رجوع", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(posts).toHaveLength(0);

  await cancelRequest.click();
  const reason = "تغيّر الموعد المناسب";
  await dialog.getByRole("textbox", { name: "السبب" }).fill(reason);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog).toBeHidden();
  expect(posts[0]).toMatchObject({
    path: "/guardian/booking-requests/request/cancel",
    body: { reason, version: 1 },
  });
  const cancelledRequest = history.getByRole("article");
  const cancelledBadge = cancelledRequest.getByText("ملغي", { exact: true });
  await expect(cancelledBadge).toBeVisible();
  await expect(
    cancelledRequest.getByRole("button", { name: "تعديل الطلب" }),
  ).toHaveCount(0);
  await expect(cancelledRequest.getByText(reason, { exact: true })).toHaveCount(
    0,
  );
  await cancelledBadge.hover();
  await expect(page.getByRole("tooltip")).toHaveText(`سبب الألغاء: ${reason}`);
});
test("guardian booking history shows five requests per page", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true, arabic: true });
  const past = Array.from({ length: 9 }, (_, index) => ({
    id: `past-${index + 1}`,
    patientName: `Patient ${index + 1}`,
    startAt: "2030-01-13T09:00:00Z",
    dayOnly: true,
    effectiveStatus: [0, 2, 3].includes(index) ? "approved" : "cancelled",
    appointmentBookingDay: index < 4 ? "2030-01-13" : undefined,
    appointmentBookingOrder: index < 4 && index !== 2 ? index + 3 : undefined,
    appointmentStatus: index === 3 ? "cancelled" : "scheduled",
    priority: index === 1 ? "urgent" : "normal",
  }));
  await page.route("**/api/v1/guardian/booking-requests?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("status") !== "history") return route.fallback();
    const limit = Number(query.get("limit"));
    const offset = Number(query.get("offset") || 0);
    return route.fulfill({
      json: {
        data: {
          requests: past.slice(offset, offset + limit),
          total: past.length,
        },
      },
      headers: {
        "X-Has-More": String(offset + limit < past.length),
        "X-Page-Limit": String(limit),
      },
    });
  });
  await page.reload();
  const history = page.locator(".guardian-booking-history");
  await history.getByText("سجل طلبات الحجز", { exact: true }).click();
  await expect(history.locator("summary bdi")).toHaveText("9");
  await expect(history.getByRole("article")).toHaveCount(5);
  await expect(history.getByText("Patient 1", { exact: true })).toBeVisible();
  const firstPriority = history
    .getByRole("article")
    .filter({ hasText: "Patient 1" })
    .locator('.guardian-booking-tag[data-tone="normal"]');
  await expect(firstPriority).toHaveText("عادية");
  await expect(firstPriority.locator("svg")).toBeVisible();
  const positionBadges = history.locator(
    '.guardian-booking-tag[data-tone="position"]',
  );
  await expect(positionBadges).toHaveCount(0);
  await expect(
    history.locator('.guardian-booking-tag[data-tone="urgent"]'),
  ).toHaveText("عاجلة");
  const pager = history.locator(".reception-pagination");
  await expect(pager.locator("button svg")).toHaveCount(2);
  // The arrows are the same compact squares as the other list pagers.
  for (const arrow of await pager.locator("button").all()) {
    const box = (await arrow.boundingBox())!;
    expect(box.width).toBeCloseTo(28, 0);
    expect(box.height).toBeCloseTo(28, 0);
  }
  await pager.locator("button").last().click();
  await expect(history.getByRole("article")).toHaveCount(4);
  await expect(history.getByText("Patient 6", { exact: true })).toBeVisible();
  await expect(pager.locator("button").last()).toBeDisabled();
  await pager.locator("button").first().click();
  await expect(history.getByRole("article")).toHaveCount(5);
  const pending = page.locator('article[data-status="pending"]');
  await expect(pending).toHaveCount(1);
  const pendingPriority = pending.locator(
    '.guardian-booking-tag[data-tone="normal"]',
  );
  await expect(pendingPriority).toHaveText("عادية");
  await expect(pendingPriority.locator("svg")).toBeVisible();
});

test("approved legacy booking remains confirmed and cancellable", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, {
    guardian: true,
    legacy: true,
  });
  const calendar = page.locator(".guardian-confirmed-bookings");
  await expect(calendar.getByText("نورا محمد", { exact: true })).toBeVisible();
  const priority = calendar.locator('.guardian-booking-tag[data-tone="normal"]');
  await expect(priority).toHaveText("Normal");
  await expect(priority.locator("svg")).toBeVisible();
  await expect(
    calendar.locator('.guardian-booking-tag[data-tone="position"]'),
  ).toHaveCount(0);
  await calendar
    .getByRole("button", { name: "Cancel Booking", exact: true })
    .click();
  await page.getByLabel("Reason", { exact: true }).fill("Family cancellation");
  await page
    .getByRole("button", { name: "Confirm Cancellation", exact: true })
    .click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].path).toBe("/guardian/appointments/legacy/cancel");
});

test("confirmed bookings use a date independent of the booking request", async ({
  page,
}) => {
  const { reads, posts } = await bookingRequestFixture(page, {
    guardian: true,
  });
  const requestDate = page.getByRole("textbox", { name: "Date", exact: true });
  const confirmedDate = page.getByRole("textbox", {
    name: "Confirmed Bookings Date",
    exact: true,
  });
  await expect(confirmedDate).toHaveValue("14/01/2030");

  await requestDate.fill("16/01/2030");
  await requestDate.press("Tab");
  await expect(confirmedDate).toHaveValue("14/01/2030");

  await confirmedDate.fill("13/01/2030");
  await confirmedDate.press("Tab");
  await expect
    .poll(() =>
      reads.filter((path) => path.startsWith("/guardian/appointments?day=")),
    )
    .toEqual([
      "/guardian/appointments?day=2030-01-14&bookingsOnly=true&limit=25&includeTestResults=true",
      "/guardian/appointments?day=2030-01-13&bookingsOnly=true&limit=25&includeTestResults=true",
    ]);
  await expect(requestDate).toHaveValue("16/01/2030");

  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page.getByRole("button", { name: "Send Booking Request" }).click();
  await expect.poll(() => posts[0]?.body.day).toBe("2030-01-16");
});

test("guardian patient pagination has one control and reaches additional linked patients", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.route("**/api/v1/guardian/children?**", (route) => {
    const more = !new URL(route.request().url()).searchParams.has("offset");
    return route.fulfill({
      json: {
        data: {
          patients: [
            {
              id: more ? "child" : "second",
              name: more ? "First Child" : "Second Child",
              verified: true,
            },
          ],
          requests: [],
          patientsHasMore: more,
        },
      },
      headers: { "X-Has-More": String(more), "X-Page-Limit": "25" },
    });
  });
  await page.reload();
  const pagination = page.locator(
    ".guardian-booking-requests form .pagination button",
  );
  await expect(pagination).toHaveCount(1);
  await pagination.click();
  await page.locator(".patient-picker select").selectOption("second");
  await expect(page.locator(".patient-picker select")).toHaveValue("second");
});

test("guardian requests a day without choosing a time; the clinic team sets it", async ({
  page,
}) => {
  await bookingRequestFixture(page, { guardian: true });
  await page.locator(".patient-picker select").selectOption("child");
  await expect(page.locator(".slots, .booking-slot-field")).toHaveCount(0);
  await expect(page.getByText("Booking Time", { exact: true })).toHaveCount(0);
  const send = page.getByRole("button", {
    name: "Send Booking Request",
    exact: true,
  });
  await expect(send).toBeDisabled();
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await expect(send).toBeEnabled();
});

test("guardian sees the clinic closure as a toast only after pressing send", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    arabic: true,
    schedule: {
      weeklyHours: [{ day: 3, opens: "02:00", closes: "10:00" }],
    },
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page
    .getByRole("combobox", { name: "نوع الزيارة", exact: true })
    .selectOption("consult");
  const date = page.getByRole("textbox", { name: "التاريخ", exact: true });
  await date.fill("2030/01/15");
  await date.press("Tab");
  await expect(date).toHaveValue("2030/01/15");

  const closedMessage = /العيادة لا تعمل في هذا اليوم/;
  await expect(page.getByText(closedMessage)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /أقرب يوم عمل/ })).toHaveCount(0);

  const send = page.getByRole("button", {
    name: "إرسال طلب الحجز",
    exact: true,
  });
  await send.click();
  const toast = page.getByRole("alert").filter({ hasText: closedMessage });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("أقرب يوم عمل");
  await expect(toast).toContainText("2030/01/16");
  expect(posts).toHaveLength(0);

  await date.fill("2030/01/16");
  await date.press("Tab");
  await send.click();
  await expect.poll(() => posts[0]?.body.day).toBe("2030-01-16");
});

test("guardian can request today only until the clinic opens in Cairo", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    now: "2030-01-13T22:58:00Z",
    schedule: {
      weeklyHours: [
        { day: 1, opens: "01:00", closes: "10:00" },
        { day: 2, opens: "02:00", closes: "10:00" },
        { day: 3, opens: "02:00", closes: "10:00" },
      ],
    },
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page.clock.pauseAt(new Date("2030-01-13T22:59:59Z"));
  const send = page.getByRole("button", { name: "Send Booking Request" });
  const date = page.getByRole("textbox", { name: "Date", exact: true });
  await expect(date).toHaveValue("14/01/2030");
  await expect(send).toBeEnabled();

  await page.clock.runFor(1_000);
  await expect(send).toBeEnabled();
  const cutoffMessage = /today’s booking requests have closed/i;
  await expect(page.getByText(cutoffMessage)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Next Open Day/ })).toHaveCount(
    0,
  );
  await send.click();
  const cutoffToast = page
    .getByRole("alert")
    .filter({ hasText: cutoffMessage });
  await expect(cutoffToast).toBeVisible();
  await expect(cutoffToast).toContainText("15/01/2030");
  expect(posts).toHaveLength(0);

  await date.fill("16/01/2030");
  await date.press("Tab");
  await send.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].body.day).toBe("2030-01-16");

  await expect(date).toHaveValue("");
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await date.fill("14/01/2030");
  await date.press("Tab");
  await page.clock.fastForward(23 * 60 * 60 * 1_000);
  await expect(send).toBeDisabled();
  await expect(page.getByText(/the selected day has passed/i)).toBeVisible();
  await page.getByRole("button", { name: /Next Open Day/ }).click();
  await expect(date).toHaveValue("15/01/2030");
  await expect(send).toBeEnabled();
});

const openRules = {
  requestsDisabled: false,
  sameDayDisabled: false,
  urgentDisabled: false,
  complaintRequired: false,
  minAdvanceDays: 0,
  maxAdvanceDays: 0,
  multipleSameDayAllowed: true,
};

test("guardian form says when the clinic stopped booking requests", async ({
  page,
}) => {
  await bookingRequestFixture(page, {
    guardian: true,
    rules: { ...openRules, requestsDisabled: true },
  });
  await expect(
    page.getByText(
      "The clinic is not taking booking requests right now. Contact the clinic to book.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send Booking Request", exact: true }),
  ).toBeDisabled();
});

test("guardian form applies same-day, urgent and complaint rules before sending", async ({
  page,
}) => {
  const fixture = await bookingRequestFixture(page, {
    guardian: true,
    rules: {
      ...openRules,
      sameDayDisabled: true,
      urgentDisabled: true,
      complaintRequired: true,
    },
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  const send = page.getByRole("button", {
    name: "Send Booking Request",
    exact: true,
  });
  await expect(
    page.getByText(
      "The clinic does not take booking requests for the same day.",
    ),
  ).toBeVisible();
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: /Earliest Allowed Day/ }).click();
  await expect(
    page.getByText(
      "The clinic does not take booking requests for the same day.",
    ),
  ).toHaveCount(0);
  await expect(page.locator('input[value="urgent"]')).toBeDisabled();
  await expect(
    page.getByText("The clinic is not taking urgent requests right now."),
  ).toBeVisible();
  // The clinic requires a chief complaint before the request can be sent.
  await expect(send).toBeDisabled();
  await page
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Fever since yesterday");
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].body.day).toBe("2030-01-15");
});

test("guardian form flags a second pending request for the same patient and day", async ({
  page,
}) => {
  await bookingRequestFixture(page, {
    guardian: true,
    rules: { ...openRules, multipleSameDayAllowed: false },
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await expect(
    page.getByText(
      "You already have a request for this patient on this day awaiting clinic review.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send Booking Request", exact: true }),
  ).toBeDisabled();
});

for (const kind of ["result", "attachments"] as const) {
  test(`guardian booking result dialog fills its width with only ${kind}`, async ({ page }) => {
    await bookingRequestFixture(page, {
      guardian: true,
      testResults: [{
        name: "CBC",
        category: "laboratory",
        testDate: "",
        source: "",
        provider: "",
        result: kind === "result" ? "Normal" : "",
        attachments: kind === "attachments"
          ? [{ id: "report", name: "a.pdf", mediaType: "application/pdf", size: 10 }]
          : [],
      }],
    });
    const request = page.locator('.guardian-booking-request-item[data-status="pending"]');
    await request.getByRole("button", { name: "Result", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Test Result" });
    const metadata = dialog.locator(".booking-test-result-meta");
    await expect(metadata).toContainText("CBC");
    await expect(metadata).toContainText("Category: Laboratory");
    await expect(metadata.locator("small")).toHaveCount(1);
    await expect(metadata).toHaveCSS("border-bottom-width", "1px");
    const layout = dialog.locator(".booking-test-result-dialog-layout");
    const content = layout.locator(kind === "result" ? "section > p" : "section > ul > li");
    await expect(content).toBeVisible();
    expect((await dialog.boundingBox())!.width).toBeCloseTo(640, 0);
    const available = await layout.boundingBox();
    const actual = await content.boundingBox();
    expect(actual!.width).toBeCloseTo(available!.width, 0);
  });
}

test("guardian edits a pending request and opens its test report on demand", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    arabic: true,
    legacy: true,
    rules: { ...openRules, multipleSameDayAllowed: false, investigationCategories: ["اختبارات الحساسية"] },
    testResults: [
      {
        name: "CBC",
        category: "laboratory",
        testDate: "2030-01-12",
        source: "تقرير المعمل",
        provider: "مختبر الاختبار",
        result: "نتيجة الفحص للاختبار",
        attachments: [
          {
            id: "report",
            name: "cbc.png",
            mediaType: "image/png",
            size: 10,
          },
        ],
      },
    ],
  });
  const request = page.locator(
    '.guardian-booking-request-item[data-status="pending"]',
  );
  await expect(
    request.getByRole("button", { name: "إلغاء الطلب", exact: true }),
  ).toBeVisible();
  await expect(request.getByText("كما أبلغ بها ولي الأمر")).toHaveCount(0);
  await expect(request.getByText("نتيجة الفحص للاختبار")).toHaveCount(0);
  await expect(request.getByText("cbc.png")).toHaveCount(0);
  const confirmed = page.locator(".guardian-confirmed-bookings");
  await expect(confirmed.getByText("Cough for two days")).toBeVisible();
  await expect(confirmed.getByText("Parent's original note")).toBeVisible();
  await expect(confirmed.getByText("Reception notes")).toHaveCount(0);
  for (const group of [request, confirmed]) {
    await expect(group.locator(".booking-test-result-summary-text")).toContainText("مصدر النتيجة: تقرير المعمل · جهة الفحص: مختبر الاختبار");
  }
  await expect(confirmed.locator(".guardian-confirmed-item > header button")).toHaveCount(0);
  await expect(request.locator("header button")).toHaveCount(0);
  const confirmedCancel = confirmed.getByRole("button", {
    name: "إلغاء الحجز",
    exact: true,
  });
  await expect(confirmedCancel).toBeVisible();
  const confirmedResultsBox = (await confirmed
    .locator(".guardian-booking-test-results")
    .boundingBox())!;
  const confirmedActionsBox = (await confirmed
    .locator(".guardian-booking-request-actions")
    .boundingBox())!;
  const confirmedCancelBox = (await confirmedCancel.boundingBox())!;
  expect(confirmedCancelBox.y).toBeGreaterThanOrEqual(
    confirmedResultsBox.y + confirmedResultsBox.height - 1,
  );
  expect(confirmedCancelBox.width).toBeCloseTo(confirmedActionsBox.width, 0);
  expect(confirmedCancelBox.width).toBeCloseTo(confirmedResultsBox.width, 0);

  const requestEdit = request.getByRole("button", {
    name: "تعديل الطلب",
    exact: true,
  });
  const requestCancel = request.getByRole("button", {
    name: "إلغاء الطلب",
    exact: true,
  });
  const requestResultsBox = (await request
    .locator(".guardian-booking-test-results")
    .boundingBox())!;
  const requestActionsBox = (await request
    .locator(".guardian-booking-request-actions")
    .boundingBox())!;
  const requestEditBox = (await requestEdit.boundingBox())!;
  const requestCancelBox = (await requestCancel.boundingBox())!;
  expect(requestEditBox.y).toBeGreaterThanOrEqual(
    requestResultsBox.y + requestResultsBox.height - 1,
  );
  expect(requestCancelBox.y).toBeGreaterThanOrEqual(
    requestResultsBox.y + requestResultsBox.height - 1,
  );
  expect(Math.abs(requestEditBox.y - requestCancelBox.y)).toBeLessThanOrEqual(
    1,
  );
  expect(requestEditBox.width).toBeCloseTo(requestCancelBox.width, 0);
  const combinedRowWidth =
    Math.max(
      requestEditBox.x + requestEditBox.width,
      requestCancelBox.x + requestCancelBox.width,
    ) - Math.min(requestEditBox.x, requestCancelBox.x);
  expect(combinedRowWidth).toBeCloseTo(requestActionsBox.width, 0);
  expect(combinedRowWidth).toBeCloseTo(requestResultsBox.width, 0);
  await page.route("**/api/v1/guardian/booking-requests/files/report", (route) => route.fulfill({
    contentType: "image/png",
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/C6UAAAAASUVORK5CYII=", "base64"),
  }));
  await expect(page.getByText("النتائج المسجلة بواسطة ولي الأمر")).toHaveCount(0);
  await expect(
    request.getByRole("heading", { name: "نتائج فحوصات خارجية", exact: true }),
  ).toBeVisible();
  await expect(request.locator(".booking-test-result-summary-text")).toHaveCSS(
    "white-space",
    "nowrap",
  );
  await request.getByRole("button", { name: "النتيجة", exact: true }).click();
  const result = page.getByRole("dialog", { name: "نتيجة الفحص" });
  await expect(result.getByText("نتيجة الفحص للاختبار")).toBeVisible();
  expect((await result.boundingBox())!.width).toBeCloseTo(640, 0);
  const reportLayout = result.locator(".booking-test-result-dialog-layout");
  const metadata = result.locator(".booking-test-result-meta");
  await expect(metadata.getByText("CBC", { exact: true })).toBeVisible();
  await expect(metadata).toContainText("الفئة: تحليل");
  await expect(metadata).toContainText("تاريخ الفحص: 2030/01/12");
  await expect(metadata).toContainText("مصدر النتيجة: تقرير المعمل");
  await expect(metadata).toContainText("جهة الفحص: مختبر الاختبار");
  await expect(metadata).toHaveCSS("border-bottom-width", "1px");
  const [textPanel, attachmentsPanel] = await Promise.all(
    (await reportLayout.locator(":scope > section").all()).map((section) =>
      section.boundingBox(),
    ),
  );
  // The result sits above its attachments, each spanning the window.
  const layoutWidth = (await reportLayout.boundingBox())!.width;
  const metadataPanel = (await metadata.boundingBox())!;
  expect(metadataPanel.y + metadataPanel.height).toBeLessThan(textPanel!.y);
  expect(metadataPanel.width).toBeCloseTo(layoutWidth, 0);
  expect(attachmentsPanel!.y).toBeGreaterThan(textPanel!.y + textPanel!.height);
  expect(textPanel!.x).toBeCloseTo(attachmentsPanel!.x, 0);
  expect(textPanel!.width).toBeCloseTo(layoutWidth, 0);
  expect(attachmentsPanel!.width).toBeCloseTo(layoutWidth, 0);
  await expect(result.getByText("cbc.png")).toBeVisible();
  await expect(result.getByRole("button", { name: "تنزيل" })).toBeVisible();
  await result.getByRole("button", { name: "عرض" }).click();
  const preview = page.getByRole("dialog", { name: "cbc.png" });
  await expect(preview.getByRole("img", { name: "cbc.png" })).toBeVisible();
  await preview.getByRole("button", { name: "إغلاق" }).click();
  await expect(preview).toBeHidden();
  await expect(result).toBeVisible();
  await expect(result.getByRole("button", { name: "عرض" })).toBeFocused();
  await result.getByRole("button", { name: "إغلاق" }).click();
  await expect(result).toBeHidden();

  const edit = page.locator(".guardian-booking-form-card");
  const notes = edit.getByRole("textbox", { name: "ملاحظات", exact: true });
  await notes.fill("مسودة طلب جديد");
  await request
    .getByRole("button", { name: "تعديل الطلب", exact: true })
    .click();
  await expect(
    edit.getByRole("heading", { name: "تعديل الطلب", exact: true }),
  ).toBeVisible();
  await expect(edit.getByText("الفحص 1", { exact: true })).toHaveCount(0);
  await expect(
    edit.locator(".booking-test-result-attachment > small + ul").getByRole("button", {
      name: "حذف المرفق cbc.png",
    }),
  ).toBeVisible();
  await expect(
    edit.getByRole("button", { name: "حذف الفحص", exact: true }),
  ).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(
    edit.getByRole("textbox", { name: "النتيجة", exact: true }),
  ).toHaveValue("نتيجة الفحص للاختبار");
  const editDate = edit.getByRole("textbox", { name: "التاريخ", exact: true });
  await edit.getByRole("combobox", { name: "الفئة" }).selectOption("اختبارات الحساسية");
  await expect(editDate).toHaveValue("2030/01/14");
  await editDate.fill("2030/01/15");
  await editDate.press("Tab");
  await notes.fill("ملاحظة معدّلة");
  await edit
    .getByRole("button", { name: "حفظ التعديلات", exact: true })
    .click();
  await expect(request.getByText("ملاحظة معدّلة")).toBeVisible();
  await expect(notes).toHaveValue("مسودة طلب جديد");
  expect(posts[0]).toMatchObject({
    path: "/guardian/booking-requests/request",
    body: {
      version: 1,
      day: "2030-01-15",
      notes: "ملاحظة معدّلة",
      testResults: [{ name: "CBC", category: "اختبارات الحساسية", attachmentIds: ["report"] }],
    },
  });
  await request.getByRole("button", { name: "النتيجة", exact: true }).click();
  await expect(result.getByText("cbc.png")).toBeVisible();
});

test("guardian can rebook a cancelled request day and the form clears after sending", async ({
  page,
}) => {
  const { posts } = await bookingRequestFixture(page, {
    guardian: true,
    arabic: true,
    rules: { ...openRules, multipleSameDayAllowed: false },
  });
  const patient = page.locator(".patient-picker select");
  const date = page.getByRole("textbox", { name: "التاريخ", exact: true });
  const type = page.getByRole("combobox", { name: "نوع الزيارة", exact: true });
  const send = page.getByRole("button", {
    name: "إرسال طلب الحجز",
    exact: true,
  });
  const duplicate = page.getByText(
    "لديك طلب حجز لهذا المريض في اليوم نفسه بانتظار مراجعة العيادة.",
    { exact: true },
  );
  const pending = page.locator(".guardian-booking-disclosure").first();

  await patient.selectOption("child");
  await type.selectOption("consult");
  await expect(duplicate).toBeVisible();
  await pending
    .getByRole("button", { name: "إلغاء الطلب", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "إلغاء طلب الحجز" });
  await dialog
    .getByRole("textbox", { name: "السبب" })
    .fill("تغيّر الموعد المناسب");
  await dialog.getByRole("button", { name: "تأكيد الإلغاء" }).click();
  await expect(duplicate).toHaveCount(0);
  await expect(send).toBeEnabled();

  await page.locator('input[value="urgent"]').check();
  await send.click();
  await expect(pending.getByRole("article")).toBeVisible();
  expect(posts[1]).toMatchObject({
    path: "/guardian/booking-requests",
    body: {
      patientId: "child",
      day: "2030-01-14",
      visitType: "consult",
      priority: "urgent",
    },
  });
  await expect(patient).toHaveValue("");
  await expect(date).toHaveValue("");
  await expect(type).toHaveValue("");
  await expect(page.locator('input[value="normal"]')).toBeChecked();
  await expect(duplicate).toHaveCount(0);
  await expect(send).toBeDisabled();
  await expect(
    page.getByRole("textbox", { name: "تاريخ الحجوزات المؤكدة" }),
  ).toHaveValue("2030/01/14");

  await patient.selectOption("child");
  await type.selectOption("consult");
  await expect(duplicate).toHaveCount(0);
  await expect(send).toBeDisabled();
  await date.fill("2030/01/14");
  await date.press("Tab");
  await expect(duplicate).toBeVisible();
  await expect(send).toBeDisabled();
});
