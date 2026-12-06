import { expect, test, type Page } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";
import { openReceptionFilters } from "./helpers/reception-fixture";
import { numericDate } from "../src/clinic-settings/clinic-date";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function fixture(
  page: Page,
  {
    lang = "en",
    uncertain = false,
    summaryFailure = false,
    rejectArrival = false,
  }: {
    lang?: "ar" | "en";
    uncertain?: boolean;
    summaryFailure?: boolean;
    rejectArrival?: boolean;
  } = {},
) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const f = await registrationDesignFixture(page, {
    lang,
    extraPermissions: ["visits.intake"],
  });
  const serverDay = "2026-10-30",
    next: Record<string, number> = { [serverDay]: 7, "2026-10-31": 3 };
  const writes: { method: string; path: string; body: any; key?: string }[] =
      [],
    summaryReads: string[] = [],
    applied = new Map<string, any>();
  let rows: any[] = [],
    queue = f.day(),
    failSummary = summaryFailure;
  const holds = new Map<string, { started: () => void; done: Promise<void> }>();
  await page.route(
    "**/api/v1/staff/reception/booking-position*",
    async (route) => {
      const requestedDay = new URL(route.request().url()).searchParams.get(
          "day",
        ),
        day = requestedDay || serverDay;
      summaryReads.push(requestedDay || "server-default");
      const held = holds.get(day);
      if (held) {
        held.started();
        await held.done;
      }
      if (failSummary) {
        failSummary = false;
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Position temporarily unavailable",
            },
          },
        });
      }
      return route.fulfill({
        json: { data: { day, nextBookingOrder: next[day] || 1 } },
      });
    },
  );
  await page.route("**/api/v1/staff/appointments?**", (route) => {
    const params = new URL(route.request().url()).searchParams,
      day = params.get("day");
    return route.fulfill({
      json: {
        data: rows.filter(
          (row) =>
            (!day || (row.bookingDay || row.startAt?.slice(0, 10)) === day) &&
            (params.get("status") === "all" || row.status === "scheduled"),
        ),
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.route("**/api/v1/staff/reception/day?**", (route) =>
    route.fulfill({
      json: { data: queue },
      headers: { "X-Has-More": "false" },
    }),
  );
  await page.route(
    /\/api\/v1\/staff\/appointments(?:\/position-booking)?$/,
    async (route) => {
      const req = route.request();
      if (!["POST", "PUT"].includes(req.method())) return route.fallback();
      const body = req.postDataJSON(),
        key = req.headers()["idempotency-key"];
      writes.push({
        method: req.method(),
        path: new URL(req.url()).pathname,
        body,
        key,
      });
      // Match appointmentUpdateInput's strict JSON contract. Creation fields
      // cannot be reused when editing an existing booking.
      if (req.method() === "PUT") {
        const allowed = new Set([
          "version",
          "startAt",
          "day",
          "bookingOrder",
          "visitType",
          "priority",
          "source",
          "notes",
          "doctorNote",
          "chiefComplaint",
          "paymentMode",
          "transferType",
          "reason",
          "capacityOverride",
        ]);
        if (Object.keys(body).some((field) => !allowed.has(field)))
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: "invalid_input",
                message: "Invalid appointment update fields",
              },
            },
          });
      }
      if (!applied.has(key)) {
        const existing = rows.find((row) => row.id === "position-booking"),
          saved = {
            ...existing,
            ...body,
            id: "position-booking",
            patientId: f.patient.id,
            patientName: f.patient.name,
            bookingDay: body.day,
            bookingOrder:
              body.bookingOrder ??
              (existing?.bookingDay === body.day
                ? existing.bookingOrder
                : (next[body.day] ?? 1)),
            startAt: "",
            createdAt: existing?.createdAt || queue.serverNow,
            status: "scheduled",
            version: existing ? existing.version + 1 : 1,
          };
        rows = [...rows.filter((row) => row.id !== saved.id), saved];
        applied.set(key, saved);
      }
      if (
        uncertain &&
        writes.filter((write) => write.path.endsWith("/appointments"))
          .length === 1
      )
        return route.abort("failed");
      return route.fulfill({ json: { data: applied.get(key) } });
    },
  );
  await page.route("**/api/v1/staff/visits", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    const body = req.postDataJSON();
    writes.push({
      method: req.method(),
      path: new URL(req.url()).pathname,
      body,
      key: req.headers()["idempotency-key"],
    });
    if (rejectArrival && !body.appointmentId)
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: "invalid_request",
            message: "Synthetic arrival rejected",
          },
        },
      });
    const row = rows.find((row) => row.id === body.appointmentId)!;
    const saved = {
      ...row,
      id: "position-attended-visit",
      visitId: "position-attended-visit",
      kind: "visit",
      registrationOrigin: "booking",
      appointmentId: row.id,
      canonicalPatientId: row.patientId,
      status: "waiting",
      arrivedAt: queue.serverNow,
      slotAt: queue.serverNow,
      operatingDay: queue.day,
      queueOrder: 2,
      version: 1,
    };
    rows = rows.map((item) =>
      item.id === row.id
        ? {
            ...item,
            status: "confirmed",
            visitId: saved.id,
            version: item.version + 1,
          }
        : item,
    );
    queue = {
      ...queue,
      rows: [...queue.rows, saved],
      counts: { ...queue.counts, waiting: 2 },
    };
    return route.fulfill({ json: { data: saved } });
  });
  const open = async (chooseBooking = true) => {
    const search = page
      .locator(".reception-patient-search")
      .getByRole("combobox");
    await search.fill("");
    await search.fill("Nour");
    await page
      .locator(".reception-patient-search")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const dialog = page.getByRole("dialog");
    const bookingMode = dialog.getByRole("button", {
      name: f.ar ? "حجز زيارة" : "Book Visit",
      exact: true,
    });
    if (
      chooseBooking &&
      (await bookingMode.getAttribute("aria-pressed")) !== "true"
    )
      await bookingMode.click();
    return dialog;
  };
  const showDay = async (day: string) => {
    const panel = page.locator(".reception-booking-panel");
    await openReceptionFilters(page, "appointments", lang);
    await panel
      .getByLabel(f.ar ? "تاريخ الحجز" : "Booking Date", { exact: true })
      .fill(numericDate(day, lang));
    return panel;
  };
  return {
    ...f,
    serverDay,
    next,
    writes,
    summaryReads,
    applied,
    open,
    showDay,
    rows: () => rows,
    setRows: (value: any[]) => (rows = value),
    holdDay: (day: string) => {
      let release!: () => void, started!: () => void;
      const done = new Promise<void>((resolve) => (release = resolve)),
        pending = new Promise<void>((resolve) => (started = resolve));
      holds.set(day, { done, started });
      return { pending, release };
    },
  };
}

function noTime(body: any) {
  for (const key of [
    "startAt",
    "slotAt",
    "endAt",
    "arrivedAt",
    "attendance",
    "queueOrder",
  ])
    expect(body).not.toHaveProperty(key);
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} registration and booking hide manual order and the server appends before explicit attendance`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1080 });
    const f = await fixture(page, { lang }),
      dialog = await f.open(false),
      date = dialog.getByLabel(f.ar ? "التاريخ" : "Date", { exact: true });
    await expect(
      dialog.getByLabel(f.ar ? "الدور" : "Queue Position", { exact: true }),
    ).toHaveCount(0);
    await dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book Visit",
        exact: true,
      })
      .click();
    await expect(date).toHaveValue(f.serverDay);
    await expect(
      dialog.getByLabel(f.ar ? "الدور" : "Booking Position", { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator('input[type="time"]')).toHaveCount(0);
    expect(f.summaryReads).toContain("server-default");
    if (f.ar) {
      await dialog.locator(".registration-visit-fields").screenshot({
        path: test.info().outputPath("booking-day-position-fields-ar.png"),
      });
      await page.screenshot({
        path: test.info().outputPath("booking-day-position-ar.png"),
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 900 });
      await date.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath("booking-day-position-ar-390.png"),
        fullPage: true,
      });
      await page.setViewportSize({ width: 1440, height: 1080 });
    }
    f.next[f.serverDay] = 8; // A concurrent booking advances the server suggestion.
    await dialog
      .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body).toMatchObject({
      patientId: f.patient.id,
      day: f.serverDay,
    });
    expect(f.writes[0].body).not.toHaveProperty("bookingOrder");
    expect(f.writes[0].body).not.toHaveProperty("createdAt");
    noTime(f.writes[0].body);
    expect(f.writes[0].key).toBeTruthy();
    const bookings = await f.showDay(f.serverDay),
      row = bookings.locator("tbody tr").filter({ hasText: f.patient.name });
    const position = row.locator('.reception-rank[data-booking-order="8"]');
    await expect(position).toHaveText("8");
    await expect(row.locator(".reception-rank")).toHaveCount(1);
    await expect(
      row.locator(".reception-booking-time-badge time"),
    ).toHaveAttribute("datetime", f.rows()[0].createdAt);
    await expect(row.locator(".reception-booking-order")).toHaveCount(0);
    await expect(
      row.getByText(f.ar ? "حجز مؤكد" : "Confirmed booking", { exact: true }),
    ).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1080 });
      const rankBox = (await position.boundingBox())!,
        nameBox = (await row.locator(".reception-child").boundingBox())!;
      if (f.ar)
        expect(rankBox.x).toBeGreaterThanOrEqual(nameBox.x + nameBox.width);
      else expect(rankBox.x + rankBox.width).toBeLessThanOrEqual(nameBox.x);
      if (f.ar)
        await bookings.screenshot({
          path: test.info().outputPath(`booking-list-position-ar-${width}.png`),
        });
    }
    await page.setViewportSize({ width: 1440, height: 1080 });
    await expect(
      page
        .locator(".reception-queue-panel")
        .locator(".reception-child")
        .filter({ hasText: f.patient.name }),
    ).toHaveCount(0);
    await row
      .getByRole("button", {
        name: f.ar ? "الحضور" : "Record Attendance",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog", {
        name: f.ar ? "تأكيد تسجيل الحضور" : "Confirm Attendance",
        exact: true,
      })
      .getByRole("button", {
        name: f.ar ? "تسجيل الحضور" : "Confirm Attendance",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].body).toEqual({
      patientId: f.patient.id,
      appointmentId: "position-booking",
      appointmentVersion: 1,
    });
    await expect(
      page
        .locator(".reception-queue-panel")
        .locator(".reception-child")
        .filter({ hasText: f.patient.name }),
    ).toBeVisible();
    expect(f.rows()[0].bookingOrder).toBe(8);
    expect(f.mutations).toEqual([]);
  });

test("changing booking day ignores an older day's late suggestion and lets the server assign order", async ({
  page,
}) => {
  const f = await fixture(page),
    dialog = await f.open(),
    date = dialog.getByLabel("Date", { exact: true }),
    save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(date).toHaveValue(f.serverDay);
  const old = f.holdDay("2026-11-01");
  await date.fill("2026-11-01");
  await old.pending;
  await expect(save).toBeEnabled();
  await date.fill("2026-10-31");
  old.release();
  await expect(date).toHaveValue("2026-10-31");
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    day: "2026-10-31",
  });
  expect(f.writes[0].body).not.toHaveProperty("bookingOrder");
  expect(f.rows()[0].bookingOrder).toBe(3);
  noTime(f.writes[0].body);
});

test("uncertain day-position booking takes precedence over a rejected arrival and replays its frozen draft after reopening", async ({
  page,
}) => {
  const f = await fixture(page, { uncertain: true, rejectArrival: true }),
    dialog = await f.open(false),
    date = dialog.getByLabel("Date", { exact: true });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByText("Synthetic arrival rejected", { exact: true }),
  ).toBeVisible();
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].path).toBe("/api/v1/staff/visits");
  await dialog.getByRole("button", { name: "Book Visit", exact: true }).click();
  await expect(date).toHaveValue(f.serverDay);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  await expect(date).toBeDisabled();
  await dialog.press("Escape");
  await f.open(false);
  await expect(
    dialog.getByRole("button", { name: "Book Visit", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(date).toHaveValue(f.serverDay);
  await expect(date).toBeDisabled();
  await dialog
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(3);
  expect(f.writes[2]).toEqual(f.writes[1]);
  expect(f.applied.size).toBe(1);
  expect(f.writes[1].body).not.toHaveProperty("bookingOrder");
  noTime(f.writes[1].body);
});

for (const changeDay of [false, true])
  test(`editing a positioned booking ${changeDay ? "moves day with automatic order" : "preserves its current order"} without sending rank`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: changeDay ? 390 : 1440,
      height: changeDay ? 844 : 1000,
    });
    const f = await fixture(page);
    f.setRows([
      {
        id: "position-booking",
        patientId: f.patient.id,
        patientName: f.patient.name,
        bookingDay: f.serverDay,
        bookingOrder: 4,
        startAt: "",
        status: "scheduled",
        visitType: "exam",
        priority: "normal",
        version: 7,
      },
    ]);
    const bookings = await f.showDay(f.serverDay);
    await bookings.locator(".reception-action-menu > summary").first().click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", { name: "Edit Visit", exact: true })
      .click();
    const dialog = page.getByRole("dialog"),
      date = dialog.getByLabel("Date", { exact: true });
    await expect(date).toHaveValue(f.serverDay);
    await expect(date).toBeDisabled();
    await dialog.getByRole("button", { name: "Edit", exact: true }).click();
    if (changeDay) await date.fill("2026-10-31");
    await expect(
      dialog.getByLabel("Booking Position", { exact: true }),
    ).toHaveCount(0);
    await expect(
      dialog.getByLabel("Booking change reason", { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator(".registration-intake-details")).toHaveCount(0);
    await page.screenshot({
      path: test
        .info()
        .outputPath(`booking-edit-${changeDay ? "mobile" : "desktop"}.png`),
      fullPage: true,
    });
    await dialog.locator(".registration-save").click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      method: "PUT",
      path: "/api/v1/staff/appointments/position-booking",
      body: {
        day: changeDay ? "2026-10-31" : f.serverDay,
        version: 7,
      },
    });
    expect(f.writes[0].body).not.toHaveProperty("bookingOrder");
    expect(f.writes[0].body).not.toHaveProperty("reason");
    expect(f.writes[0].body).not.toHaveProperty("chiefComplaint");
    expect(f.rows()[0].bookingOrder).toBe(changeDay ? 3 : 4);
    noTime(f.writes[0].body);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} booking edit keeps a visit type disabled after booking`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    f.setRows([
      {
        id: "position-booking",
        patientId: f.patient.id,
        patientName: f.patient.name,
        bookingDay: f.serverDay,
        bookingOrder: 4,
        startAt: "",
        status: "scheduled",
        visitType: "3a572d2d-8ccd-449f-ad28-71861d19b5a3",
        visitTypeNameAr: "متابعة موقوفة",
        visitTypeNameEn: "Retired follow-up",
        priority: "normal",
        source: "phone",
        paymentMode: "later",
        version: 7,
      },
    ]);
    const bookings = await f.showDay(f.serverDay);
    await bookings.locator(".reception-action-menu > summary").first().click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", {
        name: f.ar ? "تعديل الزيارة" : "Edit Visit",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const type = dialog.getByLabel(f.ar ? "نوع الزيارة" : "Visit Type", {
      exact: true,
    });
    await expect(type).toHaveValue("3a572d2d-8ccd-449f-ad28-71861d19b5a3");
    await expect(type.locator("option:checked")).toHaveText(
      f.ar ? "متابعة موقوفة" : "Retired follow-up",
    );
    await dialog
      .getByRole("button", { name: f.ar ? "تعديل" : "Edit", exact: true })
      .click();
    await dialog
      .getByLabel(f.ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Kept retired type");
    await dialog.locator(".registration-save").click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      method: "PUT",
      path: "/api/v1/staff/appointments/position-booking",
      body: {
        visitType: "3a572d2d-8ccd-449f-ad28-71861d19b5a3",
        notes: "Kept retired type",
        version: 7,
      },
    });
  });

for (const lang of ["ar", "en"] as const)
  for (const conflict of [false, true])
    test(`${lang} booking edit ${conflict ? "reviews a conflict automatically before explicit retry" : "saves payment and notes after a rejected request"} without the latest-appointment button`, async ({
      page,
    }) => {
      const f = await fixture(page, { lang });
      f.setRows([
        {
          id: "position-booking",
          patientId: f.patient.id,
          patientName: f.patient.name,
          bookingDay: f.serverDay,
          bookingOrder: 4,
          startAt: "",
          status: "scheduled",
          visitType: "exam",
          priority: "normal",
          source: "phone",
          paymentMode: "later",
          notes: "Original note",
          version: 7,
        },
      ]);
      const bookings = await f.showDay(f.serverDay);
      const openEdit = async () => {
        await bookings
          .locator(".reception-action-menu > summary")
          .first()
          .click();
        await page
          .locator(".reception-action-menu-items")
          .getByRole("button", {
            name: f.ar ? "تعديل الزيارة" : "Edit Visit",
            exact: true,
          })
          .click();
        return page.getByRole("dialog");
      };
      let dialog = await openEdit();
      await dialog
        .getByRole("button", { name: f.ar ? "تعديل" : "Edit", exact: true })
        .click();
      await dialog
        .getByLabel(f.ar ? "ملاحظات" : "Notes", { exact: true })
        .fill("Saved booking edit");
      await dialog
        .getByLabel(f.ar ? "طريقة الدفع" : "Payment Method", { exact: true })
        .selectOption("cash");
      const attempts: any[] = [];
      await page.route(
        "**/api/v1/staff/appointments/position-booking",
        (route) => {
          attempts.push(route.request().postDataJSON());
          if (attempts.length > 1) return route.fallback();
          if (conflict)
            f.setRows([
              { ...f.rows()[0], version: 8, notes: "Another user's edit" },
            ]);
          return route.fulfill({
            status: conflict ? 409 : 400,
            json: {
              error: {
                code: conflict ? "conflict" : "invalid_input",
                message: conflict
                  ? "Appointment changed"
                  : "Review the payment choice",
              },
            },
          });
        },
      );
      await dialog.locator(".registration-save").click();
      await expect(page.locator('.toast[role="alert"]')).toContainText(
        conflict ? "Appointment changed" : "Review the payment choice",
      );
      const removedButton = () =>
        dialog.getByRole("button", {
          name: f.ar ? "مراجعة آخر بيانات الموعد" : "Review Latest Appointment",
          exact: true,
        });
      await expect(removedButton()).toHaveCount(0);
      expect(attempts).toHaveLength(1);
      if (conflict) {
        const reviewedName = f.ar
          ? "راجعت بيانات الموعد"
          : "Use Reviewed Appointment";
        await expect(
          dialog.getByRole("button", { name: reviewedName, exact: true }),
        ).toBeVisible();
        await expect(dialog.locator(".registration-save")).toBeDisabled();
        // Closing cannot discard the edits or make the stale version writable.
        await page.keyboard.press("Escape");
        dialog = await openEdit();
        await expect(removedButton()).toHaveCount(0);
        await dialog
          .getByRole("button", { name: reviewedName, exact: true })
          .click();
        await dialog
          .getByRole("button", { name: f.ar ? "تعديل" : "Edit", exact: true })
          .click();
      }
      await expect(
        dialog.getByLabel(f.ar ? "ملاحظات" : "Notes", { exact: true }),
      ).toHaveValue("Saved booking edit");
      await dialog.locator(".registration-save").click();
      await expect(dialog).toHaveCount(0);
      expect(attempts).toHaveLength(2);
      expect(attempts[1]).toMatchObject({
        version: conflict ? 8 : 7,
        notes: "Saved booking edit",
        paymentMode: "cash",
      });
      expect(attempts[1]).not.toHaveProperty("patientId");
      expect(f.rows()[0]).toMatchObject({
        patientId: f.patient.id,
        bookingOrder: 4,
        status: "scheduled",
        notes: "Saved booking edit",
        paymentMode: "cash",
      });
      await bookings.screenshot({
        path: test.info().outputPath("saved-booking.png"),
      });
    });

test("a failed order suggestion does not block saving the selected date with automatic order", async ({
  page,
}) => {
  const f = await fixture(page, { summaryFailure: true }),
    dialog = await f.open(),
    save = dialog.getByRole("button", { name: "Save", exact: true });
  await dialog.getByLabel("Date", { exact: true }).fill(f.serverDay);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body).toMatchObject({ day: f.serverDay });
  expect(f.writes[0].body).not.toHaveProperty("bookingOrder");
});

test("mixed booking lists reorder positioned rows through their own command without swapping timed appointments", async ({
  page,
}) => {
  const f = await fixture(page);
  let rows = [
    {
      id: "position-a",
      patientName: "Position A",
      bookingDay: f.serverDay,
      bookingOrder: 1,
      startAt: "",
      version: 3,
    },
    {
      id: "position-b",
      patientName: "Position B",
      bookingDay: f.serverDay,
      bookingOrder: 2,
      startAt: "",
      version: 4,
    },
    {
      id: "timed-a",
      patientName: "Timed appointment",
      startAt: "2026-10-30T10:00:00Z",
      version: 5,
    },
  ].map((row) => ({
    ...row,
    patientId: f.patient.id,
    status: "scheduled",
    visitType: "exam",
    priority: "normal",
  }));
  f.setRows(rows);
  await page.route(
    "**/api/v1/staff/appointments/position-a/reorder",
    (route) => {
      const req = route.request();
      f.writes.push({
        method: req.method(),
        path: new URL(req.url()).pathname,
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
      rows = rows
        .map((row) =>
          row.id === "position-a"
            ? { ...row, bookingOrder: 2, version: 4 }
            : row.id === "position-b"
              ? { ...row, bookingOrder: 1, version: 5 }
              : row,
        )
        .sort((a, b) => (a.bookingOrder || 100) - (b.bookingOrder || 100));
      f.setRows(rows);
      return route.fulfill({ json: { data: { saved: true } } });
    },
  );
  const panel = await f.showDay(f.serverDay),
    grip = panel.getByRole("button", {
      name: "Reorder booking for Position A",
      exact: true,
    });
  const timedRow = panel
    .locator("tbody tr")
    .filter({ hasText: "Timed appointment" });
  await expect(timedRow.locator(".reception-rank")).toHaveText("—");
  await expect(timedRow.locator("[data-booking-order]")).toHaveCount(0);
  await expect(grip).toBeEnabled();
  await expect(
    panel.getByRole("button", {
      name: "Swap appointment time for Timed appointment",
      exact: true,
    }),
  ).toHaveCount(0);
  await grip.press("Space");
  await grip.press("ArrowDown");
  await grip.press("Enter");
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/appointments/position-a/reorder",
    body: {
      version: 3,
      targetAppointmentId: "position-b",
      targetVersion: 4,
      day: f.serverDay,
      placement: "after",
      reason: "Drag and drop booking list reorder",
    },
  });
  expect(f.writes[0].key).toBeTruthy();
  await expect(
    panel
      .locator("tbody tr")
      .filter({ hasText: "Position A" })
      .locator('[data-booking-order="2"]'),
  ).toBeVisible();
  expect(f.rows().find((row) => row.id === "timed-a").startAt).toBe(
    "2026-10-30T10:00:00Z",
  );
  await page
    .getByRole("group", { name: "List Arrangement", exact: true })
    .getByRole("button", { name: "Vertical", exact: true })
    .click();
  const positionedRow = panel
    .locator("tbody tr")
    .filter({ hasText: "Position A" });
  await expect(panel.locator("table")).toHaveAttribute(
    "data-presentation",
    "ledger",
  );
  await expect(
    positionedRow.locator('.reception-rank[data-booking-order="2"]'),
  ).toHaveText("2");
  await expect(positionedRow.locator(".reception-rank")).toHaveCount(1);
  await expect(panel.locator(".reception-booking-order")).toHaveCount(0);
  await expect(
    panel.getByText("Confirmed booking", { exact: true }),
  ).toHaveCount(0);
});
