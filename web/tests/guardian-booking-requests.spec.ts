import { test, expect } from "@playwright/test";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { expectFieldHints } from "./helpers/field-hint-checks";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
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
      "طلبات حجز الزيارة",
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
      if (name !== "طلبات حجز الزيارة") {
        await expect.soft(header).toHaveCSS("border-bottom-width", "1px");
        await expect.soft(header).toHaveCSS("border-bottom-color", dividerColor);
      }
    }
  }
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
    "طلبات حجز الزيارة",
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
  const pendingSummary = page.locator("summary").filter({
    hasText: "بانتظار مراجعة العيادة",
  });
  const pendingRequest = page
    .locator(".guardian-booking-requests-card")
    .getByRole("article");
  const cancelRequest = pendingRequest
    .locator("header")
    .getByRole("button", { name: "إلغاء طلب الحجز", exact: true });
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
    effectiveStatus: "cancelled",
  }));
  await page.route("**/api/v1/guardian/booking-requests?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("status") !== "history") return route.fallback();
    const limit = Number(query.get("limit"));
    const offset = Number(query.get("offset") || 0);
    return route.fulfill({
      json: {
        data: { requests: past.slice(offset, offset + limit), total: past.length },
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
  await history.locator(".pagination button").last().click();
  await expect(history.getByRole("article")).toHaveCount(4);
  await expect(history.getByText("Patient 6", { exact: true })).toBeVisible();
  await expect(history.locator(".pagination button").last()).toBeDisabled();
  await history.locator(".pagination button").first().click();
  await expect(history.getByRole("article")).toHaveCount(5);
  await expect(page.locator('article[data-status="pending"]')).toHaveCount(1);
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
  await calendar
    .getByRole("button", { name: "Cancel Appointment", exact: true })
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
  const { reads, posts } = await bookingRequestFixture(page, { guardian: true });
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
      "/guardian/appointments?day=2030-01-14&limit=25",
      "/guardian/appointments?day=2030-01-13&limit=25",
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
    page.getByText("The clinic does not take booking requests for the same day."),
  ).toBeVisible();
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: /Earliest Allowed Day/ }).click();
  await expect(
    page.getByText("The clinic does not take booking requests for the same day."),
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
