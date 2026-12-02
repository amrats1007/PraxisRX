import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  receptionFixture,
  openReceptionFilters,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} badge positions are stable from first appearance with slow fonts at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript(() => {
        type Snapshot = {
          x: number;
          y: number;
          width: number;
          arrows: number;
          font: string;
          text: string;
          setStatus: string;
        };
        const samples: Record<
          string,
          { first: Snapshot; last: Snapshot; frames: number; shift: number }
        > = {};
        (
          window as typeof window & { badgeStartup?: typeof samples }
        ).badgeStartup = samples;
        const sample = () => {
          for (const strip of document.querySelectorAll<HTMLElement>(
            ".reception-badge-strip",
          )) {
            if (
              getComputedStyle(strip).visibility !== "visible" ||
              getComputedStyle(strip).opacity === "0" ||
              strip.getBoundingClientRect().width === 0
            )
              continue;
            const item = strip.querySelector<HTMLElement>(
              '.reception-badge-item[data-visible="true"]',
            );
            if (!item) continue;
            const box = item.getBoundingClientRect();
            const content = strip
              .closest(".reception-record-content")!
              .getBoundingClientRect();
            const key = strip.querySelector(".reception-row-secondary")!.id;
            const next = {
              x: box.x - content.x,
              y: box.y - content.y,
              width: box.width,
              arrows: strip.querySelectorAll("button").length,
              text: item.textContent || "",
              setStatus: document.fonts.status,
              font: Array.from(document.fonts).some(
                (font) => font.status === "loading",
              )
                ? "loading"
                : "loaded",
            };
            const entry = (samples[key] ||= {
              first: next,
              last: next,
              frames: 0,
              shift: 0,
            });
            entry.last = next;
            entry.frames++;
            entry.shift = Math.max(
              entry.shift,
              Math.abs(next.x - entry.first.x),
              Math.abs(next.y - entry.first.y),
              Math.abs(next.width - entry.first.width),
            );
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      const fixture = await listFixture(page, {
        lang,
        fontDelay: 400,
        patientDetails: true,
        notes: [lang === "ar" ? "ملاحظة الزيارة" : "Visit note"],
      });
      const firstRecord = page
        .locator(".reception-queue-panel .reception-record")
        .first();
      await firstRecord.scrollIntoViewIfNeeded();
      await expect(firstRecord.locator(".reception-badge-strip")).toBeVisible();
      await expect(firstRecord.locator(".reception-badge-strip")).toHaveCSS(
        "opacity",
        "1",
      );
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              Array.from(document.fonts).filter(
                (font) => font.status === "loading",
              ).length,
          ),
        )
        .toBe(0);
      await page.clock.runFor(300);
      const samples = await page.evaluate(
        () =>
          (
            window as typeof window & {
              badgeStartup?: Record<
                string,
                {
                  first: { arrows: number; font: string; setStatus: string };
                  last: { arrows: number };
                  frames: number;
                  shift: number;
                }
              >;
            }
          ).badgeStartup!,
      );
      await testInfo.attach("first-appearance-geometry", {
        body: JSON.stringify(samples, null, 2),
        contentType: "application/json",
      });
      await page.screenshot({
        path: testInfo.outputPath(`badge-startup-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(Object.keys(samples).length).toBeGreaterThan(0);
      for (const sample of Object.values(samples)) {
        expect(sample.frames).toBeGreaterThan(1);
        expect(sample.first.font).toBe("loaded");
        expect(sample.first.setStatus).toBe("loaded");
        expect(sample.first.arrows).toBe(sample.last.arrows);
        expect(sample.shift, JSON.stringify(sample)).toBeLessThanOrEqual(1);
      }
      if (width === 390) {
        const booking = page
          .locator(".reception-booking-panel .reception-record")
          .first();
        await booking.scrollIntoViewIfNeeded();
        await expect(booking.locator(".reception-badge-strip")).toBeVisible();
        await expect(
          booking.locator(".reception-patient-reference"),
        ).toBeVisible();
      }
      expect(fixture.writes).toEqual([]);
    });

test("badge content remains reachable when a UI font fails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fixture = await listFixture(page, {
    lang: "ar",
    fontDelay: 400,
    fontFailure: true,
  });
  const strip = page
    .locator(".reception-queue-panel .reception-badge-strip")
    .first();
  await expect(strip).toBeVisible();
  await expect(strip.locator(".reception-patient-reference")).toBeVisible();
  await expect(
    strip.getByRole("button", {
      name: "إظهار الشارات جهة اليسار",
      exact: true,
    }),
  ).toBeVisible();
  expect(fixture.writes).toEqual([]);
});

async function listFixture(
  page: Page,
  {
    lang = "ar",
    permissions = ["*"],
    notes = [],
    patientDetails = false,
    fontDelay = 0,
    fontFailure = false,
    cancelled = false,
  }: {
    lang?: "ar" | "en";
    permissions?: string[];
    notes?: string[];
    patientDetails?: boolean;
    fontDelay?: number;
    fontFailure?: boolean;
    cancelled?: boolean;
  } = {},
) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await serveRegistrationBuild(page);
  if (fontDelay || fontFailure)
    await page.route("**/assets/*", async (route) => {
      const url = route.request().url();
      if (!/\.woff2?$/.test(url)) return route.fallback();
      if (fontFailure && url.includes("noto-sans-arabic-arabic-500"))
        return route.abort("failed");
      if (fontDelay)
        await new Promise((resolve) => setTimeout(resolve, fontDelay));
      await route.fallback();
    });
  const f = await receptionFixture(page, { permissions, lang });
  const ar = lang === "ar",
    names = ar
      ? [
          "محمد عبد الرحمن مصطفى محمود إبراهيم عبد العزيز للاختبار",
          "ليلى أحمد محمد محمود عبد الرحمن للاختبار",
        ]
      : [
          "Alexander Christopher Montgomery Richardson Synthetic",
          "Charlotte Elizabeth Montgomery Richardson Synthetic",
        ];
  let rows = names.map((patientName, i) => ({
    id: `list-visit-${i + 1}`,
    kind: "visit",
    visitId: `list-visit-${i + 1}`,
    appointmentId: `list-${i ? "booked" : "internal-direct"}-appointment`,
    registrationOrigin: i ? "booking" : "direct",
    patientId: `list-patient-${i + 1}`,
    canonicalPatientId: `list-patient-${i + 1}`,
    patientNumber: String(4001 + i),
    patientName,
    dob: "2023-05-01",
    gender: i ? "unknown" : "female",
    phone: i ? "" : "+٢٠١٠٠١١١٢٢٣٣",
    ...(patientDetails
      ? {
          nationalId: i ? "" : "32305010112347",
          dobEstimated: i === 1,
        }
      : {}),
    version: i + 2,
    status: cancelled && i ? "cancelled" : "waiting",
    ...(cancelled && i ? { cancelledAt: "2026-10-13T08:55:00Z" } : {}),
    slotAt: "2026-10-13T09:00:00Z",
    arrivedAt: "2026-10-13T08:50:00Z",
    operatingDay: "2026-10-13",
    queueOrder: i + 1,
    visitType: "exam",
    priority: i ? "normal" : "urgent",
    source: ar
      ? "إحالة من عيادة الأطفال الخارجية ومتابعة الأسرة للاختبار"
      : "Referral from community pediatric clinic and family follow-up",
    notes: notes[i] || "",
    readiness: {
      paymentStatus: "settled",
      preparationStatus: "complete",
      settled: true,
      payment: { settled: true, outstandingMinor: 0 },
    },
  }));
  let appointments: any[] = names.map((patientName, i) => ({
    id: `list-booking-${i + 1}`,
    patientId: `list-booked-patient-${i + 1}`,
    patientNumber: String(5001 + i),
    patientName: `${patientName} ${ar ? "حجز" : "Booking"}`,
    gender: i ? "male" : "female",
    phone: i ? "+201009998877" : "+٢٠١٠٠١١١٢٢٣٣",
    paymentMode: i ? "later" : "transfer",
    transferType: i ? "" : "wallet",
    nationalId: "32305010112347",
    dob: "2022-02-15",
    version: i + 4,
    status: cancelled && i ? "cancelled" : "scheduled",
    ...(cancelled && i ? { cancelledAt: "2026-10-13T08:55:00Z" } : {}),
    startAt: `2026-10-13T${10 + i}:00:00Z`,
    createdAt: `2026-10-12T06:${35 + i}:00Z`,
    visitType: "exam",
    priority: i ? "normal" : "urgent",
    source: ar
      ? "حجز هاتفي من الأسرة ومتابعة العيادة للاختبار"
      : "Telephone family booking with community clinic follow-up",
    notes: notes[i] || "",
  }));
  const initialAppointments = structuredClone(appointments);
  const writes: { path: string; method: string; body: any; key?: string }[] =
      [],
    requests: string[] = [];
  page.on("request", (req) => {
    if (
      req.method() === "GET" &&
      new URL(req.url()).pathname.startsWith("/api/")
    )
      requests.push(new URL(req.url()).pathname + new URL(req.url()).search);
    if (
      new URL(req.url()).pathname.startsWith("/api/") &&
      !["GET", "HEAD", "OPTIONS"].includes(req.method())
    )
      writes.push({
        path: new URL(req.url()).pathname,
        method: req.method(),
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
  });
  await page.route("**/api/v1/staff/reception/day?**", (route) =>
    route.fulfill({
      json: {
        data: {
          ...f.day(),
          rows,
          counts: {
            expected: 0,
            waiting: rows.length,
            inRoom: 0,
            postConsultation: 0,
            previous: 0,
          },
        },
      },
      headers: { "X-Has-More": "false" },
    }),
  );
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({
      json: { data: appointments },
      headers: { "X-Has-More": "false" },
    }),
  );
  await page.route("**/api/v1/staff/patients/list-*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const row = [...rows, ...appointments].find(
      (item) => item.patientId === id,
    );
    return route.fulfill({
      json: {
        data: row
          ? {
              id,
              name: row.patientName,
              patientNumber: row.patientNumber,
              dob: row.dob,
              phone: "01011111111",
              gender: "female",
              version: 1,
            }
          : null,
      },
    });
  });
  await page.route("**/api/v1/staff/visits", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON(),
      booking = appointments.find((row) => row.id === body.appointmentId)!;
    const saved = {
      ...booking,
      id: "list-arrived-visit",
      visitId: "list-arrived-visit",
      appointmentId: booking.id,
      registrationOrigin: "booking",
      canonicalPatientId: booking.patientId,
      kind: "visit",
      slotAt: booking.startAt,
      arrivedAt: "2026-10-13T09:00:00Z",
      operatingDay: "2026-10-13",
      status: "waiting",
      queueOrder: rows.length + 1,
      version: 1,
    };
    rows = [...rows, saved];
    appointments = appointments.filter((row) => row.id !== booking.id);
    return route.fulfill({ json: { data: saved } });
  });
  await page.route("**/api/v1/staff/visits/*/queue/reorder", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-3)!,
      body = route.request().postDataJSON();
    const moving = rows.find((row) => row.visitId === id)!;
    rows = rows.filter((row) => row.visitId !== id);
    const anchor = rows.findIndex((row) => row.visitId === body.anchorVisitId);
    rows.splice(anchor + (body.placement === "after" ? 1 : 0), 0, moving);
    rows = rows.map((row, index) => ({
      ...row,
      queueOrder: index + 1,
      version: row.version + 1,
    }));
    return route.fulfill({
      json: { data: rows.find((row) => row.visitId === id) },
    });
  });
  f.setPreferences({ ...f.preferences(), version: 7 });
  f.requests.length = 0;
  await page.reload();
  await expect(page.locator(".reception-desk")).toBeVisible();
  return {
    ...f,
    requests,
    ar,
    names,
    initialAppointments,
    queueSource: rows[0].source,
    bookingSource: appointments[0].source,
    writes,
  };
}

async function arrangement(page: Page, value: "split" | "stacked", ar = true) {
  const group = page.getByRole("group", {
    name: ar ? "ترتيب القائمتين" : "List Arrangement",
    exact: true,
  });
  if (!(await group.isVisible()))
    await page.locator(".reception-display-options > summary").click();
  await expect(group).toBeVisible();
  await group
    .getByRole("button", {
      name:
        value === "split"
          ? ar
            ? "أفقي"
            : "Horizontal"
          : ar
            ? "رأسي"
            : "Vertical",
      exact: true,
    })
    .click();
  await expect(page.locator(".reception-desk")).toHaveAttribute(
    "data-layout",
    value,
  );
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} ledger column controls reveal every column without losing long notes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1027, height: 1000 });
    const note = (
      lang === "ar" ? "ملاحظةطويلةدونمسافات" : "LongNoteWithoutSpaces"
    ).repeat(80);
    const fixture = await listFixture(page, { lang, notes: [note] });
    await arrangement(page, "stacked", fixture.ar);
    for (const width of [768, 900, 1027, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const selector of [
        ".reception-queue-panel",
        ".reception-booking-panel",
      ]) {
        const panel = page.locator(selector);
        const scroller = panel.locator(".reception-table-scroll");
        const controls = panel.getByRole("group", {
          name: fixture.ar ? "تمرير أعمدة الجدول" : "Scroll Table Columns",
          exact: true,
        });
        await expect(controls).toBeVisible();
        await expect(
          panel.locator(":scope > header .reception-table-navigation"),
        ).toHaveCount(1);
        await expect(panel.locator(".reception-table-navigation")).toHaveCount(
          1,
        );
        const header = (await panel.locator(":scope > header").boundingBox())!;
        const navigation = (await controls.boundingBox())!;
        expect(navigation.y).toBeGreaterThanOrEqual(header.y);
        expect(navigation.y + navigation.height).toBeLessThanOrEqual(
          header.y + header.height + 1,
        );
        await expect(scroller).toHaveAttribute("tabindex", "0");
        const forward = controls.getByRole("button", {
          name: fixture.ar
            ? "عرض الأعمدة جهة اليسار"
            : "Show Columns to the Right",
          exact: true,
        });
        const back = controls.getByRole("button", {
          name: fixture.ar
            ? "عرض الأعمدة جهة اليمين"
            : "Show Columns to the Left",
          exact: true,
        });
        await expect(forward).toHaveAttribute(
          "aria-controls",
          (await scroller.getAttribute("id"))!,
        );
        await expect(back).toHaveAttribute(
          "aria-controls",
          (await scroller.getAttribute("id"))!,
        );
        const overlaps = await panel
          .locator(":scope > header")
          .evaluate((header) => {
            const boxes = Array.from(header.children).map((child) =>
              child.getBoundingClientRect(),
            );
            return boxes.flatMap((a, index) =>
              boxes
                .slice(index + 1)
                .filter(
                  (b) =>
                    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
                )
                .map(() => index),
            );
          });
        expect(overlaps, `Header items must not overlap at ${width}px`).toEqual(
          [],
        );
        await expect(back).toBeDisabled();
        await expect(forward).toBeEnabled();
        for (let step = 0; step < 12 && (await forward.isEnabled()); step++) {
          await forward.click();
          await page.clock.runFor(100);
        }
        await expect(forward).toBeDisabled();
        await expect(back).toBeEnabled();
        const actions = panel.locator('thead th[data-column="actions"]');
        const lastCell = panel
          .locator('tbody td[data-column="actions"]')
          .first();
        for (const cell of [actions, lastCell]) {
          const bounds = (await scroller.boundingBox())!;
          const box = (await cell.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(
            bounds.x + bounds.width + 1,
          );
        }
        for (let step = 0; step < 12 && (await back.isEnabled()); step++) {
          await back.click();
          await page.clock.runFor(100);
        }
        await expect(back).toBeDisabled();
        await expect(panel.locator(".reception-visit-notes")).toContainText(
          note,
        );
      }
      await noOverflow(page);
      if (width === 1027)
        await page.locator(".reception-panels").screenshot({
          path: test.info().outputPath(`header-column-controls-${lang}.png`),
        });
    }
    await page.setViewportSize({ width: 390, height: 1000 });
    await expect(
      page.locator(".reception-table-navigation:visible"),
    ).toHaveCount(0);
    await expect(
      page
        .locator('.reception-queue-panel tbody td[data-column="actions"]')
        .first(),
    ).toBeVisible();
    await page.setViewportSize({ width: 1027, height: 1000 });
    await arrangement(page, "split", fixture.ar);
    await expect(
      page.locator("header .reception-table-navigation"),
    ).toHaveCount(0);
    // At desktop width the search row fits on one line; narrower screens wrap.
    await page.setViewportSize({ width: 1600, height: 1000 });
    const searchRow = page.locator(".reception-patient-search");
    const rowBottoms = await Promise.all(
      [
        searchRow.locator(".patient-search input").first(),
        searchRow.locator(".reception-display-options button").first(),
        searchRow.locator(".reception-heading-actions > button").first(),
      ].map(async (control) => {
        const box = (await control.boundingBox())!;
        return box.y + box.height;
      }),
    );
    for (const bottom of rowBottoms)
      expect(Math.abs(bottom - rowBottoms[0])).toBeLessThanOrEqual(1);
    const searchLabel = (await searchRow
      .locator(".patient-search > label")
      .boundingBox())!;
    const searchInput = (await searchRow
      .locator(".patient-search input")
      .first()
      .boundingBox())!;
    expect(searchLabel.height).toBeLessThanOrEqual(searchInput.height + 2);
    await page.setViewportSize({ width: 1027, height: 1000 });
    for (const [collapse, shown, layout] of [
      [
        fixture.ar ? "طي المواعيد" : "Collapse Appointments",
        ".reception-queue-panel",
        "queue",
      ],
      [
        fixture.ar ? "طي الدور" : "Collapse Queue",
        ".reception-booking-panel",
        "appointments",
      ],
    ] as const) {
      await arrangement(page, "split", fixture.ar);
      await page.getByRole("button", { name: collapse, exact: true }).click();
      await expect(page.locator(".reception-desk")).toHaveAttribute(
        "data-layout",
        layout,
      );
      const panel = page.locator(shown);
      await expect(
        panel.locator(":scope > header .reception-table-navigation"),
      ).toHaveCount(1);
      await expect(panel.locator(".reception-table-navigation")).toHaveCount(1);
    }
    expect(
      fixture.writes.filter(
        (write) => !write.path.endsWith("/reception/preferences"),
      ),
    ).toEqual([]);
  });
}

async function visitTimeFixture(page: Page, lang: "ar" | "en") {
  const f = await listFixture(page, { lang });
  const cases = [
    {
      id: "direct-waiting",
      appointmentId: "internal-direct-waiting",
      registrationOrigin: "direct",
      patientName:
        lang === "ar" ? "زيارة مباشرة قيد الانتظار" : "Direct waiting visit",
      source: "phone",
      status: "waiting",
      operatingDay: "2026-10-13",
      slotAt: "2026-10-13T09:15:00Z",
      arrivedAt: "2026-10-13T10:45:00Z",
    },
    {
      id: "booked-waiting",
      patientName:
        lang === "ar" ? "حجز حاضر قيد الانتظار" : "Attended booking waiting",
      appointmentId: "time-booking-waiting",
      registrationOrigin: "booking",
      source: "phone",
      status: "waiting",
      operatingDay: "2026-10-13",
      slotAt: "2026-10-13T08:00:00Z",
      arrivedAt: "2026-10-13T09:30:00Z",
    },
    {
      id: "direct-previous",
      appointmentId: "internal-direct-previous",
      registrationOrigin: "direct",
      patientName:
        lang === "ar"
          ? "زيارة مباشرة من يوم سابق"
          : "Previous-day direct visit",
      source: "staff",
      status: "waiting",
      operatingDay: "2026-10-12",
      slotAt: "2026-10-12T15:10:00Z",
      arrivedAt: "2026-10-12T15:55:00Z",
    },
    {
      id: "booked-in-room",
      patientName:
        lang === "ar" ? "حجز حاضر داخل الغرفة" : "Attended booking in room",
      appointmentId: "time-booking-room",
      registrationOrigin: "booking",
      source: "staff",
      status: "in_room",
      operatingDay: "2026-10-13",
      slotAt: "2026-10-13T08:30:00Z",
      arrivedAt: "2026-10-13T09:20:00Z",
    },
    {
      id: "missing-origin",
      patientName:
        lang === "ar"
          ? "زيارة دون أصل تسجيل مسجل"
          : "Visit without recorded origin",
      appointmentId: "missing-origin-appointment",
      source: "phone",
      status: "waiting",
      operatingDay: "2026-10-13",
      slotAt: "2026-10-13T10:10:00Z",
      arrivedAt: "2026-10-13T10:55:00Z",
    },
  ];
  const rows = cases.map((item, index) => ({
    ...item,
    kind: "visit",
    visitId: item.id,
    patientId: `time-patient-${index + 1}`,
    canonicalPatientId: `time-patient-${index + 1}`,
    patientNumber: String(6001 + index),
    dob: "2023-05-01",
    version: 1,
    queueOrder: index + 1,
    priority: "normal",
    visitType: "exam",
    readiness: {
      paymentStatus: "settled",
      preparationStatus: "complete",
      payment: { settled: true, outstandingMinor: 0 },
    },
  }));
  await page.route("**/api/v1/staff/reception/day?**", (route) =>
    route.fulfill({
      json: {
        data: {
          ...f.day(),
          rows,
          counts: {
            expected: 0,
            waiting: 4,
            inRoom: 1,
            postConsultation: 0,
            previous: 1,
          },
        },
      },
      headers: { "X-Has-More": "false" },
    }),
  );
  const formatted = await page.evaluate(
    ({ cases, lang }) => {
      const formatter = new Intl.DateTimeFormat(
        lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB-u-nu-latn",
        { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" },
      );
      const calendarFormatter = new Intl.DateTimeFormat("en-GB-u-nu-latn", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "Africa/Cairo",
      });
      const fullFormatter = new Intl.DateTimeFormat(
        lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB-u-nu-latn",
        { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" },
      );
      return cases.map((item) => ({
        slot: `${calendarFormatter.format(new Date(item.slotAt))} · ${formatter.format(new Date(item.slotAt))}`,
        arrival: `${calendarFormatter.format(new Date(item.arrivedAt))} · ${formatter.format(new Date(item.arrivedAt))}`,
        slotFull: fullFormatter.format(new Date(item.slotAt)),
        arrivalFull: fullFormatter.format(new Date(item.arrivedAt)),
      }));
    },
    { cases, lang },
  );
  return { ...f, cases, formatted };
}

test("reconnecting refreshes patient badges without reloading the reception page", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
  const row = page.locator(".reception-queue-panel tbody tr").first();
  await expect(row.locator(".reception-patient-gender")).toHaveText("غير محدد");
  await expect(row.locator(".reception-patient-phone")).toHaveText("غير مسجل");
  await expect(page.getByText("متصل بالخادم", { exact: true })).toBeVisible();
  await expect.poll(f.connectionCount).toBe(1);
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });
  for (const [index, updated] of [
    { gender: "female", phone: "+201001112233", label: "أنثى" },
    { gender: "male", phone: "+201009998877", label: "ذكر" },
  ].entries()) {
    const reads = f.requests.filter((path) =>
      path.includes("/reception/day"),
    ).length;
    f.setDay({
      ...f.day(),
      rows: f.day().rows.map((patient: any) => ({ ...patient, ...updated })),
    });
    await f.disconnect();
    await expect.poll(f.connectionCount).toBe(index + 2);
    await expect
      .poll(
        () =>
          f.requests.filter((path) => path.includes("/reception/day")).length,
      )
      .toBeGreaterThan(reads);
    await expect(row.locator(".reception-patient-gender")).toHaveText(
      updated.label,
    );
    await expect(row.locator(".reception-patient-phone bdi")).toHaveText(
      updated.phone,
    );
  }
  expect(navigations).toBe(0);
  expect(f.mutations).toEqual([]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} mixed visit time badges follow explicit origin once in both layouts`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1080 });
    const f = await visitTimeFixture(page, lang),
      queue = page.locator(".reception-queue-panel"),
      bookings = page.locator(".reception-booking-panel");
    for (const timeColumns of [
      ["slot", "arrival"],
      ["slot"],
      ["arrival"],
      [],
    ]) {
      f.setPreferences({
        ...f.preferences(),
        version: f.preferences().version + 1,
        columns: ["name", "status", ...timeColumns, "priority", "source"],
      });
      await page.reload();
      for (const layout of ["split", "stacked"] as const) {
        await arrangement(page, layout, f.ar);
        await expect(queue.locator("tbody tr")).toHaveCount(f.cases.length);
        await expect(queue.locator(".reception-queue-table")).toHaveCount(1);
        await expect(queue.locator(".reception-child")).toHaveText(
          f.cases.map((item) => item.patientName),
        );
        await expect(
          queue.getByRole("heading", {
            name: f.ar ? "منتظرون من يوم سابق" : "Waiting from a previous day",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(bookings.locator("tbody tr")).toHaveCount(2);
        for (const [index, item] of f.cases.entries()) {
          const row = queue.locator("tbody tr").filter({
            has: page.locator(".reception-child", {
              hasText: item.patientName,
            }),
          });
          const badge = row.locator(
              ".reception-visit-time-direct, .reception-visit-time-arrival",
            ),
            linked = item.registrationOrigin === "booking",
            label = linked
              ? f.ar
                ? "وقت الحضور"
                : "Arrival Time"
              : f.ar
                ? "وقت التسجيل"
                : "Registration Time";
          if (item.registrationOrigin) {
            await expect(badge).toHaveCount(1);
            await expect(badge).not.toContainText(label);
            await expect(badge).toContainText(
              f.formatted[index][linked ? "arrival" : "slot"],
            );
            await expect(badge).not.toContainText(
              f.formatted[index][linked ? "slot" : "arrival"],
            );
            await expect(badge).toHaveAttribute(
              "data-tooltip",
              `${label}: ${f.formatted[index][linked ? "arrivalFull" : "slotFull"]}`,
            );
            await expect(badge).toHaveClass(
              linked
                ? /reception-visit-time-arrival/
                : /reception-visit-time-direct/,
            );
            await expect(badge.locator("svg")).toHaveCount(1);
            if (layout === "split")
              await expect(
                row
                  .locator(".reception-row-secondary")
                  .locator(
                    ".reception-visit-time-direct, .reception-visit-time-arrival",
                  ),
              ).toHaveCount(1);
          } else {
            await expect(badge).toHaveCount(0);
            await expect(
              row.locator(".reception-visit-time-badge"),
            ).toHaveCount(0);
          }
          if (layout === "split") {
            await expect(
              row.locator(
                ".reception-child-heading .reception-patient-reference",
              ),
            ).toHaveCount(0);
            expect(
              await row.locator(".reception-row-secondary").evaluate((node) => {
                const reference = node.querySelector(
                    ".reception-patient-reference",
                  )!,
                  age = node.querySelector(".reception-row-identity")!;
                return (
                  reference.closest(".reception-badge-item")
                    ?.nextElementSibling ===
                  age.closest(".reception-badge-item")
                );
              }),
            ).toBe(true);
          }
          await expect(
            row.locator(
              '.reception-pill[aria-label*="التجهيز"], .reception-pill[aria-label*="Preparation"], .reception-pill.complete, .reception-pill.incomplete, .reception-pill.not_started',
            ),
          ).toHaveCount(0);
          await expect(
            row.locator(
              layout === "split"
                ? ".reception-patient-reference"
                : 'td[data-column="identity"]',
            ),
          ).toContainText(String(6001 + index));
        }
        if (layout === "stacked") {
          for (const table of await queue.locator("table").all()) {
            await expect(
              table.locator('thead th[data-column="slot"]'),
            ).toHaveCount(1);
            await expect(
              table.locator('thead th[data-column="arrival"]'),
            ).toHaveCount(0);
          }
          if (timeColumns.length === 2) {
            await expect(
              bookings.locator('thead th[data-column="slot"]'),
            ).toHaveCount(1);
            await expect(
              bookings.locator('thead th[data-column="arrival"]'),
            ).toHaveCount(1);
          }
        }
        await expect(
          bookings.locator(
            ".reception-visit-time-direct, .reception-visit-time-arrival",
          ),
        ).toHaveCount(0);
        if (timeColumns.length === 2) {
          await page.screenshot({
            path: test
              .info()
              .outputPath(`visit-time-${lang}-${layout}-1440.png`),
            fullPage: true,
          });
          if (lang === "ar")
            await queue.screenshot({
              path: test
                .info()
                .outputPath(`visit-time-ar-${layout}-panel-1440.png`),
            });
        }
        await noOverflow(page);
      }
    }
    expect(
      f.writes.filter(
        (write) => write.path !== "/api/v1/staff/reception/preferences",
      ),
    ).toEqual([]);
  });

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  for (const panel of await page.locator(".reception-panel:visible").all()) {
    const bounds = await panel.evaluate((node) => {
      const edge = node.getBoundingClientRect();
      return {
        overflow: node.scrollWidth - node.clientWidth,
        outside: Array.from(node.querySelectorAll("*"))
          .filter(
            (child) => child.getBoundingClientRect().right > edge.right + 1,
          )
          .map((child) => ({
            className: child.getAttribute("class"),
            text: child.textContent?.slice(0, 100),
            width: child.getBoundingClientRect().width,
          })),
      };
    });
    expect(bounds.overflow, JSON.stringify(bounds.outside)).toBeLessThanOrEqual(
      1,
    );
  }
}

async function readablePatientRow(row: Locator) {
  const data = await row.evaluate((node) => {
    const rect = (el: Element | null) => el?.getBoundingClientRect();
    const textLines = (el: Element) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
        centers: number[] = [];
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.textContent?.trim()) continue;
        if (text.parentElement?.closest('[aria-hidden="true"]')) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const box of range.getClientRects())
          if (box.width > 1 && box.height > 1)
            centers.push(box.top + box.height / 2);
      }
      return centers
        .sort((a, b) => a - b)
        .reduce<number[]>((lines, center) => {
          if (!lines.some((line) => Math.abs(line - center) <= 6))
            lines.push(center);
          return lines;
        }, []).length;
    };
    const name = node.querySelector(".reception-child")!,
      nameText = name.querySelector(".patient-name-text")!,
      identity = node.querySelector(".reception-row-identity")!;
    const primary = node.querySelector(".reception-row-primary"),
      secondary = node.querySelector(".reception-row-secondary"),
      notes = node.querySelector(".reception-row-notes");
    const nameBox = rect(name)!,
      identityBox = rect(identity)!;
    const actions = [
      ...node.querySelectorAll(
        ".reception-row-actions button, .reception-row-actions summary",
      ),
    ]
      .filter((el) => !!(el as HTMLElement).offsetParent)
      .map((el) => rect(el)!.bottom);
    const style = getComputedStyle(name);
    return {
      height: node.getBoundingClientRect().height,
      name: {
        height: nameBox.height,
        width: nameBox.width,
        line: parseFloat(style.lineHeight),
        lines: textLines(name),
        top: nameBox.top,
        overflowX: nameText.scrollWidth - nameText.clientWidth,
      },
      identity: {
        height: identityBox.height,
        lines: textLines(identity),
        top: identityBox.top,
        separateColumn: !!identity.closest('td[data-column="age"]'),
      },
      recordWidth: rect(node.querySelector(".reception-record-cell"))?.width,
      tableWidth: rect(node.closest("table"))!.width,
      bands:
        primary && secondary
          ? [rect(primary)!.height, rect(secondary)!.height]
          : [],
      bandLines:
        primary && secondary ? [textLines(primary), textLines(secondary)] : [],
      columnLines: [
        ...node.querySelectorAll(
          "td:not([data-column='name']):not(.reception-actions-cell):not(.reception-record-cell)",
        ),
      ].map(textLines),
      cellOverflows: [
        ...node.querySelectorAll(".reception-fact, .reception-pill"),
      ]
        .filter(
          (el) => !el.closest(".reception-record-cell, .reception-row-notes"),
        )
        .map((el) => {
          const cell = el.closest("td")!,
            box = el.getBoundingClientRect(),
            bounds = cell.getBoundingClientRect(),
            padding = getComputedStyle(cell);
          return {
            text: el.textContent,
            left: bounds.left + parseFloat(padding.paddingLeft) - box.left,
            right: box.right - bounds.right + parseFloat(padding.paddingRight),
          };
        }),
      criticalText: [
        ...node.querySelectorAll<HTMLElement>(
          'td:is([data-column="status"], [data-column="slot"], [data-column="arrival"], [data-column="payment"], [data-column="preparation"], [data-column="identity"], [data-column="age"], [data-column="gender"], [data-column="phone"]) :is(.reception-fact, .reception-pill) > span',
        ),
      ].map((el) => ({
        column: el.closest("td")!.getAttribute("data-column"),
        text: el.textContent,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
      })),
      compactViewport: secondary
        ? (() => {
            const cell = secondary.closest("td")!.getBoundingClientRect(),
              viewport = secondary.getBoundingClientRect();
            return {
              left: cell.left - viewport.left,
              right: viewport.right - cell.right,
              paymentCount: secondary.querySelectorAll(
                ".reception-pill[aria-label]",
              ).length,
              paymentMethods: [
                ...secondary.querySelectorAll(".reception-pill[aria-label]"),
              ]
                .filter(
                  (el) =>
                    !el.closest('[aria-hidden="true"], [data-partial="true"]'),
                )
                .map((el) => {
                  const box = el.getBoundingClientRect();
                  return {
                    text: el.textContent,
                    left: viewport.left - box.left,
                    right: box.right - viewport.right,
                  };
                }),
            };
          })()
        : null,
      actionsBottom: Math.max(...actions),
      textBottom: Math.max(
        nameBox.bottom,
        identityBox.bottom,
        rect(secondary)?.bottom || 0,
        rect(notes)?.bottom || 0,
      ),
      chips: [...node.querySelectorAll(".reception-status")]
        .filter(
          (el) =>
            !!(el as HTMLElement).offsetParent &&
            !el.closest('[aria-hidden="true"]'),
        )
        .map((el) => ({
          height: el.getBoundingClientRect().height,
          line: parseFloat(getComputedStyle(el).lineHeight),
          lines: textLines(el),
        })),
    };
  });
  await test.info().attach("row-metrics.json", {
    body: JSON.stringify(data, null, 2),
    contentType: "application/json",
  });
  expect(data.name.lines, "The full patient name stays on one line").toBe(1);
  expect(
    data.name.overflowX,
    "The full patient name must fit without clipping",
  ).toBeLessThanOrEqual(1);
  expect(
    data.name.width,
    "A desktop name must retain a readable visible width",
  ).toBeGreaterThanOrEqual(100);
  if (data.recordWidth !== undefined)
    expect(
      data.tableWidth - data.recordWidth,
      "Compact record cell must fill its table width",
    ).toBeLessThanOrEqual(3);
  if (!data.identity.separateColumn)
    expect(data.identity.top).toBeGreaterThan(data.name.top);
  expect(data.identity.lines).toBe(1);
  for (const height of data.bands.slice(1))
    expect(height).toBeLessThanOrEqual(40);
  for (const count of [...data.bandLines.slice(1), ...data.columnLines])
    expect(count).toBeLessThanOrEqual(1);
  for (const fact of data.cellOverflows) {
    expect(
      fact.left,
      `${fact.text} must stay inside its cell's start padding`,
    ).toBeLessThanOrEqual(2);
    expect(
      fact.right,
      `${fact.text} must stay inside its cell's end padding`,
    ).toBeLessThanOrEqual(2);
  }
  if (data.recordWidth === undefined) {
    expect(data.criticalText.length).toBeGreaterThan(0);
    for (const text of data.criticalText)
      expect(
        text.scrollWidth - text.clientWidth,
        `${text.column}: ${text.text} must be fully readable`,
      ).toBeLessThanOrEqual(1);
  }
  if (data.compactViewport) {
    expect(data.compactViewport.left).toBeLessThanOrEqual(2);
    expect(data.compactViewport.right).toBeLessThanOrEqual(2);
    for (const pill of data.compactViewport.paymentMethods) {
      expect(pill.text).toMatch(
        /^(غير مدفوع|Unpaid|كاش|Cash|انستاباى|InstaPay|محفظة الكترونية|Electronic Wallet)$/,
      );
      expect(
        pill.left,
        `${pill.text} stays inside the visible badge page`,
      ).toBeLessThanOrEqual(2);
      expect(
        pill.right,
        `${pill.text} stays inside the visible badge page`,
      ).toBeLessThanOrEqual(2);
    }
    if (await row.locator(".reception-record--queue").count())
      expect(data.compactViewport.paymentCount).toBe(1);
  }
  for (const chip of data.chips) {
    expect(chip.lines).toBe(1);
    expect(chip.height).toBeLessThanOrEqual(chip.line + 16);
  }
  expect(
    data.actionsBottom,
    "Actions stay beside the visit details, including optional notes",
  ).toBeLessThanOrEqual(data.textBottom + 12);
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} overflowing badges preview the next badge and use left and right paging controls without a scrollbar`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1440, height: 1080 });
    const f = await listFixture(page, { lang });
    await arrangement(page, "split", f.ar);
    if (f.ar)
      await page.screenshot({
        path: test.info().outputPath("badge-pages-ar-1440.png"),
        fullPage: true,
      });
    for (const panel of [
      ".reception-queue-panel",
      ".reception-booking-panel",
    ]) {
      const row = page.locator(`${panel} tbody tr`).first(),
        strip = row.locator(".reception-badge-strip"),
        source = strip.locator(".reception-record-source"),
        next = strip.getByRole("button", {
          name: f.ar ? "إظهار الشارات جهة اليسار" : "Show Badges to the Right",
          exact: true,
        }),
        previous = strip.getByRole("button", {
          name: f.ar ? "إظهار الشارات جهة اليمين" : "Show Badges to the Left",
          exact: true,
        });
      await expect(strip).toHaveCount(1);
      await expect(next).toBeEnabled();
      await expect(previous).toBeDisabled();
      await expect(source).not.toBeVisible();
      // Leave room for one full badge and half of the following badge.
      await strip.evaluate((node) => {
        const viewport = node.querySelector(".reception-row-secondary")!,
          items = viewport.children,
          first = items[0].getBoundingClientRect(),
          second = items[1].getBoundingClientRect(),
          arrow = node.querySelector("button")!.getBoundingClientRect(),
          gap = parseFloat(getComputedStyle(viewport).columnGap) || 0,
          controlGap = parseFloat(getComputedStyle(node).columnGap) || 0;
        (node as HTMLElement).style.maxWidth =
          `${2 * (arrow.width + controlGap) + first.width + gap + second.width / 2}px`;
      });
      const preview = strip.locator(".reception-badge-item").nth(1);
      await expect(preview).toBeVisible();
      const previewBounds = await preview.evaluate((node) => {
        const badge = node.getBoundingClientRect(),
          viewport = node.parentElement!.getBoundingClientRect();
        return {
          width: badge.width,
          visible:
            Math.min(badge.right, viewport.right) -
            Math.max(badge.left, viewport.left),
        };
      });
      expect(previewBounds.visible).toBeGreaterThan(5);
      expect(previewBounds.visible).toBeLessThan(previewBounds.width - 5);
      await row.screenshot({
        path: test
          .info()
          .outputPath(`partial-badge-${panel.slice(1)}-${lang}.png`),
      });
      await next.click();
      const revealedBounds = await preview.evaluate((node) => {
        const badge = node.getBoundingClientRect(),
          viewport = node.parentElement!.getBoundingClientRect();
        return {
          left: viewport.left - badge.left,
          right: badge.right - viewport.right,
        };
      });
      expect(revealedBounds.left).toBeLessThanOrEqual(1);
      expect(revealedBounds.right).toBeLessThanOrEqual(1);
      await previous.click();
      await strip.evaluate((node) =>
        (node as HTMLElement).style.removeProperty("max-width"),
      );
      // Restore the normal width and let its ResizeObserver/paint complete
      // before collecting the first page; otherwise WebKit can collect the
      // narrow page and then click after the wider page has already replaced it.
      await page.evaluate(async () => {
        for (let frame = 0; frame < 4; frame++)
          await new Promise(requestAnimationFrame);
      });
      const before = await row.boundingBox();
      const seen = new Set<string>();
      const collectPatientBadges = async () => {
        for (const field of ["gender", "phone"]) {
          const badge = strip.locator(`.reception-patient-${field}`);
          if (await badge.isVisible()) seen.add(field);
        }
        if (await strip.locator(".reception-pill[aria-label]").isVisible())
          seen.add("payment");
      };
      if (panel === ".reception-queue-panel") {
        await expect(strip.locator(".reception-patient-gender")).toHaveText(
          f.ar ? "أنثى" : "Female",
        );
        await expect(strip.locator(".reception-patient-phone bdi")).toHaveText(
          "+201001112233",
        );
        await expect(
          strip.locator(".reception-patient-phone bdi"),
        ).toHaveAttribute("dir", "ltr");
        await collectPatientBadges();
      }
      for (let step = 0; step < 12 && (await next.isEnabled()); step++) {
        await next.click();
        if (panel === ".reception-queue-panel") await collectPatientBadges();
      }
      if (panel === ".reception-queue-panel") {
        expect([...seen].sort()).toEqual(["gender", "payment", "phone"]);
        const second = page.locator(`${panel} tbody tr`).nth(1);
        await expect(second.locator(".reception-patient-gender")).toHaveText(
          f.ar ? "غير محدد" : "Unspecified",
        );
        await expect(second.locator(".reception-patient-phone")).toHaveText(
          f.ar ? "غير مسجل" : "Not Recorded",
        );
      }
      await expect(source).toBeVisible();
      await expect(next).toBeDisabled();
      await expect(previous).toBeEnabled();
      expect(
        Math.abs((await row.boundingBox())!.height - before!.height),
      ).toBeLessThanOrEqual(1);
      const viewport = strip.locator(".reception-row-secondary");
      expect(
        await viewport.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      expect(
        await viewport.evaluate((node) => getComputedStyle(node).overflowX),
      ).toBe("hidden");
      for (let step = 0; step < 12 && (await previous.isEnabled()); step++) {
        await previous.focus();
        await page.keyboard.press("Enter");
      }
      await expect(previous).toBeDisabled();
      await expect(source).not.toBeVisible();
    }
    f.setPreferences({
      ...f.preferences(),
      layout: "split",
      columns: ["name", "status"],
    });
    await page.reload();
    await page.setViewportSize({ width: 1920, height: 1080 });
    const queueStrip = page
      .locator(".reception-queue-panel tbody tr")
      .first()
      .locator(".reception-badge-strip");
    await expect(queueStrip.locator("button")).toHaveCount(0);
    await expect(
      queueStrip.locator('.reception-badge-item[data-visible="false"]'),
    ).toHaveCount(0);
    // Phones show every badge, wrapped onto extra lines, instead of paging.
    await page.setViewportSize({ width: 390, height: 1080 });
    await expect(queueStrip.locator("button")).toHaveCount(0);
    await expect(queueStrip.locator(".reception-row-secondary")).toHaveCSS(
      "flex-wrap",
      "wrap",
    );
    await expect(
      queueStrip.locator('.reception-badge-item[data-visible="false"]'),
    ).toHaveCount(0);
    expect(
      await queueStrip.evaluate((strip) => {
        const bounds = strip.getBoundingClientRect();
        return Array.from(
          strip.querySelectorAll(".reception-badge-item"),
          (item) => item.getBoundingClientRect(),
        ).filter(
          (box) =>
            box.width === 0 ||
            box.left < bounds.left - 1 ||
            box.right > bounds.right + 1,
        ).length;
      }),
      "Every badge is shown in full inside the row",
    ).toBe(0);
    if (f.ar)
      await page.screenshot({
        path: test.info().outputPath("badge-pages-ar-390.png"),
        fullPage: true,
      });
    await noOverflow(page);
    expect(
      f.writes.filter(
        (write) => !write.path.endsWith("/reception/preferences"),
      ),
    ).toEqual([]);
  });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} vertical queue follows badge order with distinct patient columns`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1789, height: 1080 });
    const f = await listFixture(page, { lang, patientDetails: true });
    await arrangement(page, "stacked", f.ar);
    const queue = page.locator(".reception-queue-panel"),
      rows = queue.locator("tbody tr");
    for (const width of [1789, 1440, 390]) {
      await page.setViewportSize({ width, height: 1080 });
      await expect(queue.locator('[data-column="status"]')).toHaveCount(0);
      const headers = {
        identity: f.ar ? "رقم الملف" : "File Number",
        age: f.ar ? "العمر" : "Age",
        gender: f.ar ? "النوع" : "Gender",
        phone: f.ar ? "رقم الهاتف" : "Phone Number",
        roomEntry: f.ar ? "وقت دخول الغرفة" : "Room Entry Time",
      };
      expect(
        await queue
          .locator("thead th")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getAttribute("data-column")),
          ),
      ).toEqual([
        "name",
        "identity",
        "age",
        "gender",
        "phone",
        "payment",
        "slot",
        "roomEntry",
        "visitType",
        "source",
        "actions",
      ]);
      await expect(
        queue.locator(
          '[data-column="dob"], [data-column="nationalId"], [data-column="notes"]',
        ),
      ).toHaveCount(0);
      for (const [column, label] of Object.entries(headers)) {
        await expect(queue.locator(`th[data-column="${column}"]`)).toHaveText(
          label,
        );
        await expect(
          queue.locator(`tbody td[data-column="${column}"]`),
        ).toHaveCount(2);
      }
      const first = rows.first();
      await expect(
        first.locator(
          'td[data-column="name"] .reception-row-identity, td[data-column="name"] .reception-patient-reference, td[data-column="name"] .patient-national-id-badge',
        ),
      ).toHaveCount(0);
      await expect(first.locator('td[data-column="age"]')).toContainText(
        f.ar ? "3 سنوات" : "3 years",
      );
      await expect(
        first.locator(
          'td[data-column="identity"] .reception-patient-reference bdi',
        ),
      ).toHaveText("4001");
      await expect(first.locator('td[data-column="identity"] svg')).toHaveCount(
        1,
      );
      await expect(first.locator('td[data-column="gender"]')).toHaveText(
        f.ar ? "أنثى" : "Female",
      );
      await expect(first.locator('td[data-column="phone"] bdi')).toHaveText(
        "+201001112233",
      );
      await expect(
        first.locator('td[data-column="phone"] bdi'),
      ).toHaveAttribute("dir", "ltr");
      await expect(
        rows.nth(1).locator('td[data-column="gender"] .reception-fact > span'),
      ).toHaveText(f.ar ? "غير محدد" : "Unspecified");
      await expect(
        rows.nth(1).locator('td[data-column="phone"] .reception-fact > span'),
      ).toHaveText(f.ar ? "غير مسجل" : "Not Recorded");
      await expect(rows.nth(1).locator('td[data-column="age"]')).not.toContainText(
        "≈",
      );
      const metadataOverflow = await first.evaluate((row) =>
        [
          ...row.querySelectorAll(
            'td:is([data-column="age"], [data-column="gender"], [data-column="phone"], [data-column="identity"])',
          ),
        ].map((cell) => cell.scrollWidth - cell.clientWidth),
      );
      for (const overflow of metadataOverflow)
        expect(overflow).toBeLessThanOrEqual(1);
      const ageTextOverflow = await rows.evaluateAll((items) =>
        items.map((row) => {
          const text = row.querySelector<HTMLElement>(
            'td[data-column="age"] .reception-fact > span',
          )!;
          return text.scrollWidth - text.clientWidth;
        }),
      );
      for (const overflow of ageTextOverflow)
        expect(
          overflow,
          "Age must remain fully readable, including the approximation mark",
        ).toBeLessThanOrEqual(1);
      await noOverflow(page);
      if (f.ar)
        await page.screenshot({
          path: test.info().outputPath(`queue-identity-columns-${width}.png`),
          fullPage: true,
        });
    }
    await arrangement(page, "split", f.ar);
    await expect(
      rows.first().locator(".reception-patient-reference"),
    ).toBeVisible();
    await expect(queue.locator('tbody td[data-column="dob"]')).toHaveCount(0);
    expect(
      f.writes.filter(
        (write) => !write.path.endsWith("/reception/preferences"),
      ),
    ).toEqual([]);
  });

  test(`${lang} visit notes use a compact third line or a second ledger line with aligned actions`, async ({
    page,
  }) => {
    const note =
      lang === "ar"
        ? "ملاحظة اختبار طويلة لمتابعة المريض: يرجى مراجعة البيانات مع الأسرة قبل دخول غرفة الكشف والتأكد من إحضار تقرير المتابعة السابق في الزيارة القادمة."
        : "Long synthetic visit note: review the patient details with the family before the consultation and bring the previous follow-up report to the next visit.";
    await page.setViewportSize({ width: 1440, height: 1080 });
    const f = await listFixture(page, { lang, notes: [note, " \n\t "] });
    for (const width of [1440, 1789, 390]) {
      await page.setViewportSize({ width, height: 1080 });
      for (const layout of ["split", "stacked"] as const) {
        await arrangement(page, layout, f.ar);
        for (const panel of [
          ".reception-queue-panel",
          ".reception-booking-panel",
        ]) {
          const rows = page.locator(`${panel} tbody tr`),
            visit = rows.first(),
            notes = visit.locator(".reception-row-notes"),
            badge = notes.locator(".reception-visit-notes");
          await expect(rows).toHaveCount(2);
          await expect(notes).toHaveCount(1);
          await expect(badge).toContainText(note);
          await expect(badge).not.toHaveAttribute("title");
          await expect(badge).toHaveAttribute("type", "button");
          await expect(badge.locator("svg")).toHaveCount(1);
          const priority = notes.locator(":scope > .reception-urgent-badge");
          await expect(priority).toHaveText(f.ar ? "عاجلة" : "Urgent");
          await expect(
            priority.locator("svg.lucide-triangle-alert"),
          ).toHaveCount(1);
          await expect(
            visit.locator(".reception-row-primary .reception-urgent-badge"),
          ).toHaveCount(0);
          const priorityBox = (await priority.boundingBox())!,
            noteBox = (await badge.boundingBox())!;
          expect(
            Math.abs(
              priorityBox.y +
                priorityBox.height / 2 -
                noteBox.y -
                noteBox.height / 2,
            ),
          ).toBeLessThanOrEqual(1);
          if (f.ar)
            expect(priorityBox.x).toBeGreaterThanOrEqual(
              noteBox.x + noteBox.width,
            );
          else
            expect(priorityBox.x + priorityBox.width).toBeLessThanOrEqual(
              noteBox.x,
            );
          await expect(rows.nth(1).locator(".reception-row-notes")).toHaveCount(
            0,
          );
          const details =
              layout === "split"
                ? await visit.locator(".reception-row-secondary").boundingBox()
                : null,
            third = await notes.boundingBox();
          {
            const reference = await visit
              .locator(".reception-patient-reference")
              .boundingBox();
            expect(reference).not.toBeNull();
            expect(
              Math.abs(
                f.ar
                  ? priorityBox.x +
                      priorityBox.width -
                      reference!.x -
                      reference!.width
                  : priorityBox.x - reference!.x,
              ),
            ).toBeLessThanOrEqual(1);
          }
          if (layout === "split") {
            expect(third!.y).toBeGreaterThanOrEqual(
              details!.y + details!.height + 3,
            );
            await expect(visit.locator('td[data-column="notes"]')).toHaveCount(
              0,
            );
          } else {
            const table = page.locator(panel).locator("table");
            await expect(table.locator('[data-column="notes"]')).toHaveCount(0);
            await expect(
              visit.locator('td[data-column="name"] .reception-row-notes'),
            ).toHaveCount(1);
            const placement = await visit.evaluate((row) => {
              const notes = row
                .querySelector(".reception-row-notes")!
                .getBoundingClientRect();
              const bounds = row.getBoundingClientRect();
              const details = [...row.querySelectorAll("td > *")]
                .filter(
                  (element) =>
                    !element.classList.contains("reception-row-notes"),
                )
                .map((element) => element.getBoundingClientRect());
              return {
                topGap:
                  notes.top - Math.max(...details.map((rect) => rect.bottom)),
                bottomGap: bounds.bottom - notes.bottom,
                startGap: notes.left - bounds.left,
                endGap: bounds.right - notes.right,
              };
            });
            expect(placement.topGap).toBeGreaterThanOrEqual(4);
            expect(placement.bottomGap).toBeGreaterThanOrEqual(4);
            expect(placement.startGap).toBeGreaterThanOrEqual(0);
            expect(placement.endGap).toBeGreaterThanOrEqual(0);
            if (width > 900) {
              const alignment = await table.evaluate((node) => {
                const header = node
                  .querySelector('th[data-column="actions"]')!
                  .getBoundingClientRect();
                return [...node.querySelectorAll("tbody tr")].map((row) => {
                  const icons = [
                    ...row.querySelectorAll(
                      ".reception-row-actions button, .reception-row-actions summary",
                    ),
                  ].map((icon) => icon.getBoundingClientRect());
                  return (
                    (Math.min(...icons.map((rect) => rect.left)) +
                      Math.max(...icons.map((rect) => rect.right))) /
                      2 -
                    (header.left + header.width / 2)
                  );
                });
              });
              for (const difference of alignment)
                expect(Math.abs(difference)).toBeLessThanOrEqual(2);
            }
          }
          expect(third!.height).toBeLessThanOrEqual(30);
          expect(
            await badge.evaluate(
              (node) =>
                node.getBoundingClientRect().width -
                node.parentElement!.getBoundingClientRect().width,
            ),
          ).toBeLessThanOrEqual(1);
          expect(
            await notes.evaluate((node) => node.scrollWidth - node.clientWidth),
          ).toBeLessThanOrEqual(1);
          if (width === 1440) {
            await readablePatientRow(visit);
            await readablePatientRow(rows.nth(1));
          }
        }
        await noOverflow(page);
        if (f.ar)
          await page.screenshot({
            path: test
              .info()
              .outputPath(`visit-notes-ar-${layout}-${width}.png`),
            fullPage: true,
          });
      }
    }
    expect(
      f.writes.filter(
        (write) => !write.path.endsWith("/reception/preferences"),
      ),
    ).toEqual([]);
  });
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} compact row actions sit on the badge line without a divider`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1080 });
    const f = await listFixture(page, {
      lang,
      notes: ["synthetic note"],
      cancelled: true,
    });
    for (const width of [1789, 1440, 900, 390]) {
      await page.setViewportSize({ width, height: 1080 });
      await arrangement(page, "split", f.ar);
      for (const panel of [
        ".reception-queue-panel",
        ".reception-booking-panel",
      ]) {
        const rows = page.locator(`${panel} tbody tr`);
        await expect(rows).toHaveCount(2);
        for (const index of [0, 1]) {
          const layout = await rows.nth(index).evaluate((row) => {
            const strip = row
              .querySelector(".reception-badge-strip")!
              .getBoundingClientRect();
            const actions = row.querySelector(".reception-row-actions")!;
            const style = getComputedStyle(actions);
            return {
              strip: { top: strip.top, bottom: strip.bottom },
              controls: [
                ...actions.querySelectorAll(
                  ":scope > button, :scope > fieldset button, summary",
                ),
              ]
                .map((item) => item.getBoundingClientRect())
                .filter((rect) => rect.height)
                .map((rect) => ({ top: rect.top, bottom: rect.bottom })),
              divider:
                style.borderInlineStartStyle !== "none" &&
                parseFloat(style.borderInlineStartWidth) > 0,
            };
          });
          if (index === 1)
            await expect(
              rows.nth(index).locator(".reception-visit-restore button"),
            ).toBeVisible();
          expect(layout.divider).toBe(false);
          expect(layout.controls.length).toBeGreaterThan(0);
          for (const control of layout.controls)
            if (width > 720)
              expect(
                Math.abs(
                  (control.top + control.bottom) / 2 -
                    (layout.strip.top + layout.strip.bottom) / 2,
                ),
              ).toBeLessThanOrEqual(2);
            else
              expect(control.top).toBeGreaterThanOrEqual(layout.strip.bottom);
        }
      }
      await noOverflow(page);
      await page.screenshot({
        path: test.info().outputPath(`compact-actions-${lang}-${width}.png`),
        fullPage: true,
      });
    }
  });

for (const width of [1440, 390])
  test.describe(`note preview at ${width}px`, () => {
    test.use({ hasTouch: width === 390 });
    for (const lang of ["ar", "en"] as const)
      test(`${lang} note preview wraps full text without shifting the row and supports dismissal`, async ({
        page,
      }, info) => {
        const ar = lang === "ar";
        const note =
          (ar
            ? "ملاحظة للمتابعة: يرجى إحضار التقرير السابق.\nPatient reference 2046 — راجع بيانات الأسرة.\n"
            : "Follow-up note: bring the previous report.\nمرجع المريض 2046 — Review family details.\n"
          ).repeat(9) + "x".repeat(100);
        await page.setViewportSize({ width, height: 950 });
        const fixture = await listFixture(page, { lang, notes: [note] });
        const trigger = page
          .locator(".reception-queue-panel .reception-visit-notes")
          .first();
        await trigger.scrollIntoViewIfNeeded();
        await page.evaluate(() => document.fonts.ready);
        const row = trigger.locator("xpath=ancestor::tr");
        const before = await row.boundingBox();
        if (width === 390) await trigger.tap();
        else await trigger.hover();
        const tooltip = page.getByRole("tooltip");
        await expect(tooltip).toBeVisible();
        await expect(
          tooltip.locator(".reception-note-tooltip-heading, svg"),
        ).toHaveCount(0);
        await expect(
          tooltip.locator(".reception-note-tooltip-text"),
        ).toHaveText(note);
        await expect(trigger).not.toHaveAttribute("title");
        await expect(trigger).toHaveAttribute(
          "aria-describedby",
          (await tooltip.getAttribute("id")) as string,
        );
        const bounds = (await tooltip.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(8);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 8);
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(950);
        const after = (await row.boundingBox())!;
        expect(after.height).toBe(before!.height);
        expect(after.y).toBe(before!.y);
        expect(
          await tooltip.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        const body = tooltip.locator(".reception-note-tooltip-text");
        expect(
          await body.evaluate((el) => el.scrollHeight > el.clientHeight),
        ).toBe(true);
        // Enter the full note with the keyboard before moving off its trigger.
        await trigger.focus();
        await trigger.press("ArrowDown");
        await expect(body).toBeFocused();
        await body.hover();
        await page.mouse.wheel(0, 120);
        await expect(tooltip).toBeVisible();
        await page.screenshot({
          path: info.outputPath(`note-preview-${lang}-${width}.png`),
        });
        await page.keyboard.press("Escape");
        await expect(tooltip).toHaveCount(0);
        await page.keyboard.press("Tab");
        await trigger.focus();
        await expect(tooltip).toBeVisible();
        await page.keyboard.press("ArrowDown");
        await expect(
          tooltip.locator(".reception-note-tooltip-text"),
        ).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(tooltip).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await trigger.click();
        await expect(tooltip).toBeVisible();
        await page
          .locator("header.system-header .system-header-application")
          .click();
        await expect(tooltip).toHaveCount(0);
        expect(
          fixture.writes.filter(
            (write) => !write.path.endsWith("/reception/preferences"),
          ),
        ).toEqual([]);
      });
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} note preview closes immediately after leaving a clicked trigger`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await listFixture(page, { lang, notes: ["Follow-up note"] });
    const trigger = page
      .locator(".reception-queue-panel .reception-visit-notes")
      .first();
    await trigger.click();
    // Keep this regression focused even in browsers that do not focus on click.
    await trigger.focus();
    await expect(trigger).toBeFocused();
    const hint = page.getByRole("tooltip");
    await expect(hint).toBeVisible();
    await page.clock.pauseAt(new Date());
    await page.mouse.move(0, 0);
    await expect(hint).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).not.toHaveAttribute("aria-describedby");
    await trigger.hover();
    await page.clock.runFor(999);
    await expect(hint).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(hint).toBeVisible();
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [1440, 1600, 1920]) {
    test(`${lang} ${width}px split and stacked lists keep full patient names and facts readable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1080 });
      const f = await listFixture(page, { lang });
      for (const layout of ["split", "stacked"] as const) {
        await arrangement(page, layout, f.ar);
        const queue = page.locator(".reception-queue-panel"),
          booking = page.locator(".reception-booking-panel");
        await expect(queue.locator("tbody tr")).toHaveCount(2);
        await expect(booking.locator("tbody tr")).toHaveCount(2);
        if (layout === "stacked") {
          for (const panel of [queue, booking]) {
            const timeColumns =
              panel === queue ? ["slot"] : ["slot", "arrival"];
            expect(
              await panel
                .locator("thead th")
                .evaluateAll((cells) =>
                  cells.map((cell) => cell.getAttribute("data-column")),
                ),
            ).toEqual([
              "name",
              "identity",
              "age",
              "gender",
              "phone",
              "payment",
              ...timeColumns,
              "visitType",
              "source",
              "actions",
            ]);
            await expect(
              panel.locator(
                '[data-column="notes"], [data-column="dob"], [data-column="nationalId"]',
              ),
            ).toHaveCount(0);
          }
        }
        for (const [index, row] of (
          await booking.locator("tbody tr").all()
        ).entries()) {
          await expect(row.locator(".patient-national-id-badge")).toHaveCount(
            0,
          );
          await expect(row.locator(".reception-patient-gender")).toHaveText(
            index ? (f.ar ? "ذكر" : "Male") : f.ar ? "أنثى" : "Female",
          );
          await expect(row.locator(".reception-patient-phone")).toHaveText(
            index ? "+201009998877" : "+201001112233",
          );
          await expect(row.locator(".reception-payment-method")).toHaveText(
            index
              ? f.ar
                ? "غير مدفوع"
                : "Unpaid"
              : f.ar
                ? "محفظة الكترونية"
                : "Electronic Wallet",
          );
          const strip = row.locator(".reception-badge-strip");
          const next = strip.getByRole("button", {
            name: f.ar
              ? "إظهار الشارات جهة اليسار"
              : "Show Badges to the Right",
            exact: true,
          });
          const previous = strip.getByRole("button", {
            name: f.ar ? "إظهار الشارات جهة اليمين" : "Show Badges to the Left",
            exact: true,
          });
          for (const selector of [
            ".reception-patient-gender",
            ".reception-patient-phone",
            ".reception-payment-method",
          ]) {
            const badge = row.locator(selector);
            for (let step = 0; step < 8 && !(await badge.isVisible()); step++)
              await next.click();
            await expect(badge).toBeVisible();
          }
          if (f.ar && index === 0)
            await row.screenshot({
              path: test.info().outputPath(`booking-contact-${layout}.png`),
            });
          for (
            let step = 0;
            step < 8 &&
            (await previous.count()) &&
            (await previous.isEnabled());
            step++
          )
            await previous.click();
          const bookingTime = row.locator(".reception-booking-time-badge");
          await expect(bookingTime).toHaveCount(1);
          await expect(bookingTime).not.toContainText(
            f.ar ? "وقت الحجز" : "Booking Time",
          );
          await expect(bookingTime).toHaveText(new RegExp(`09:${35 + index}`));
          await expect(bookingTime.locator("time")).toHaveAttribute(
            "datetime",
            f.initialAppointments[index].createdAt,
          );
          await expect(bookingTime).toHaveAttribute("data-tooltip", /12.*2026/);
        }
        for (const panel of [queue, booking]) {
          await expect(
            panel.locator(
              '.reception-record-priority, [data-column="priority"]',
            ),
          ).toHaveCount(0);
          await expect(panel.locator(".reception-urgent-badge")).toHaveText(
            f.ar ? "عاجلة" : "Urgent",
          );
          await expect(
            panel.locator('tr[data-priority="normal"] .reception-urgent-badge'),
          ).toHaveCount(0);
          await expect(
            panel
              .locator("tbody")
              .getByText(f.ar ? "عادية" : "Normal", { exact: true }),
          ).toHaveCount(0);
          const backgrounds = await panel
            .locator("tbody tr")
            .evaluateAll((rows) =>
              rows.map((row) => getComputedStyle(row).backgroundColor),
            );
          expect(backgrounds[0]).toBe(backgrounds[1]);
          const neutral = panel.locator(".reception-fact").first();
          const palette = await neutral.evaluate((el) => ({
            color: getComputedStyle(el).color,
            background: getComputedStyle(el).backgroundColor,
          }));
          for (const badge of await panel
            .locator(
              '.reception-fact, .reception-pill:not(.reception-payment-method[data-tone="danger"], .reception-urgent-badge)',
            )
            .all()) {
            await expect(badge).toHaveCSS("color", palette.color);
            await expect(badge).toHaveCSS(
              "background-color",
              palette.background,
            );
          }
          const urgent = panel.locator('tr[data-priority="urgent"]').first();
          await expect(
            urgent.locator(".reception-row-primary .reception-urgent-badge"),
          ).toHaveCount(0);
          await expect(
            urgent.locator(
              ".reception-row-notes > .reception-urgent-badge svg.lucide-triangle-alert",
            ),
          ).toHaveCount(1);
          const positions = await urgent.evaluate((el) => ({
            primary: el
              .querySelector(".reception-row-primary")!
              .getBoundingClientRect()
              .toJSON(),
            name: el
              .querySelector(".reception-child")!
              .getBoundingClientRect()
              .toJSON(),
            badge: el
              .querySelector(".reception-urgent-badge")!
              .getBoundingClientRect()
              .toJSON(),
          }));
          expect(positions.badge.y).toBeGreaterThanOrEqual(
            positions.primary.bottom + 3,
          );
          const unpaid = panel
            .locator('.reception-payment-method[data-tone="danger"]')
            .first();
          if (await unpaid.count()) {
            await expect(unpaid).not.toHaveCSS("color", palette.color);
            const priority = urgent.locator(".reception-urgent-badge");
            for (const theme of ["light", "dark"]) {
              await page.evaluate((value) => {
                document.documentElement.dataset.theme = value;
              }, theme);
              const paymentPalette = await unpaid.evaluate((el) => ({
                color: getComputedStyle(el).color,
                background: getComputedStyle(el).backgroundColor,
                border: getComputedStyle(el).borderTopColor,
              }));
              await expect(priority).toHaveCSS("color", paymentPalette.color);
              await expect(priority.locator("svg")).toHaveCSS(
                "color",
                paymentPalette.color,
              );
              await expect(priority).toHaveCSS(
                "background-color",
                paymentPalette.background,
              );
              await expect(priority).toHaveCSS(
                "border-top-color",
                paymentPalette.border,
              );
            }
            await page.evaluate(() => {
              document.documentElement.dataset.theme = "light";
            });
          }
        }
        await queue.locator(".reception-child").first().click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(queue.locator("button.reception-child")).toHaveCount(0);
        if (f.ar && width === 1440) {
          const row = queue.locator("tbody tr").first();
          for (const name of ["الشكوى والقياسات", "نتائج الفحوصات"])
            await expect(
              row.getByRole("button", { name, exact: true }),
            ).toHaveCount(0);
          await expect(
            row.getByRole("button", { name: "خروج من الغرفة", exact: true }),
          ).toHaveCount(0);
          await row.locator(".reception-action-menu > summary").click();
          const items = page.locator(".reception-action-menu-items");
          for (const name of ["الشكوى والقياسات", "نتائج الفحوصات"])
            await expect(
              items.getByRole("button", { name, exact: true }),
            ).toBeVisible();
          if (layout === "split")
            await page.screenshot({
              path: test.info().outputPath("queue-actions-menu-ar-1440.png"),
              fullPage: true,
            });
          await page.keyboard.press("Escape");
        }
        const a = (await queue.boundingBox())!,
          b = (await booking.boundingBox())!;
        if ([1440, 1920].includes(width))
          await page.screenshot({
            path: test.info().outputPath(`lists-${layout}-${width}.png`),
            fullPage: true,
          });
        if (layout === "split") {
          expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(2);
          expect(
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
          ).toBeLessThanOrEqual(1);
        } else {
          expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
          expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(2);
        }
        for (const row of await page
          .locator(".reception-panel tbody tr")
          .all()) {
          await readablePatientRow(row);
          await expect(row.locator(".reception-child")).toHaveAttribute(
            "data-tooltip",
            /.+/,
          );
        }
        for (const [panel, fullSource] of [
          [queue, f.queueSource],
          [booking, f.bookingSource],
        ] as const) {
          const sources = panel.locator(
            layout === "stacked"
              ? 'td[data-column="source"] .reception-fact'
              : ".reception-record-source .reception-fact",
          );
          await expect(sources).toHaveCount(2);
          for (const source of await sources.all()) {
            expect(await source.getAttribute("data-tooltip")).toContain(
              fullSource,
            );
            if (layout === "stacked") {
              const texts = panel.locator(
                'td:is([data-column="visitType"], [data-column="source"]) .reception-fact > span',
              );
              for (const overflow of await texts.evaluateAll((items) =>
                items.map((item) => item.scrollWidth - item.clientWidth),
              ))
                expect(
                  overflow,
                  "Visit type and source badges must show their full text",
                ).toBeLessThanOrEqual(1);
            }
            if (layout === "split") {
              const strip = source.locator(
                "xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' reception-badge-strip ')]",
              );
              const next = strip.getByRole("button", {
                name: f.ar
                  ? "إظهار الشارات جهة اليسار"
                  : "Show Badges to the Right",
                exact: true,
              });
              for (
                let step = 0;
                step < 12 &&
                (!(await source.isVisible()) ||
                  (await source
                    .locator('xpath=ancestor::*[@data-partial="true"]')
                    .count()) > 0);
                step++
              )
                await next.click();
              await expect(source).toBeVisible();
              const bounds = await source.evaluate((node) => {
                const box = node.getBoundingClientRect(),
                  viewport = node
                    .closest(".reception-row-secondary")!
                    .getBoundingClientRect();
                return {
                  left: viewport.left - box.left,
                  right: box.right - viewport.right,
                };
              });
              expect(
                bounds.left,
                "Optional source can be reached with the badge arrows",
              ).toBeLessThanOrEqual(2);
              expect(
                bounds.right,
                "Optional source can be reached with the badge arrows",
              ).toBeLessThanOrEqual(2);
            }
          }
        }
        await noOverflow(page);
      }
      expect(
        f.writes.filter(
          (write) => write.path !== "/api/v1/staff/reception/preferences",
        ),
      ).toEqual([]);
    });
  }

test("arrangement persists with its version and Both lists restores the remembered arrangement", async ({
  page,
}) => {
  const f = await listFixture(page, { lang: "en" });
  await arrangement(page, "stacked", false);
  await expect
    .poll(
      () =>
        f.writes.filter((write) =>
          write.path.endsWith("/reception/preferences"),
        ).length,
    )
    .toBe(1);
  const saved = f.writes[0];
  expect(saved).toMatchObject({
    method: "PUT",
    body: { version: 7, layout: "stacked" },
  });
  expect(saved.key).toBeTruthy();
  await page.reload();
  await expect(page.locator(".reception-desk")).toHaveAttribute(
    "data-layout",
    "stacked",
  );
  for (const name of ["Queue Only", "Bookings Only"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Both Lists", exact: true }).click();
    await expect(page.locator(".reception-desk")).toHaveAttribute(
      "data-layout",
      "stacked",
    );
  }
  expect(
    f.writes.filter(
      (write) => write.path !== "/api/v1/staff/reception/preferences",
    ),
  ).toEqual([]);
});

for (const permissions of [["queue.read"], ["appointments.manage"]]) {
  test(`${permissions[0]} exposes only its authorized panel without protected reads or actions`, async ({
    page,
  }) => {
    const f = await listFixture(page, { permissions });
    const queueOnly = permissions[0] === "queue.read";
    await expect(
      page.locator(
        queueOnly ? ".reception-queue-panel" : ".reception-booking-panel",
      ),
    ).toBeVisible();
    await expect(
      page.locator(
        queueOnly ? ".reception-booking-panel" : ".reception-queue-panel",
      ),
    ).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: "ترتيب القائمتين", exact: true }),
    ).toHaveCount(0);
    expect(
      f.requests.some((path) =>
        path.includes(
          queueOnly ? "/staff/appointments" : "/staff/reception/day",
        ),
      ),
    ).toBe(false);
    if (queueOnly)
      await expect(
        page.locator(
          ".reception-reorder-grip, .reception-action-menu, .reception-appointment-attendance",
        ),
      ).toHaveCount(0);
    expect(f.writes).toEqual([]);
  });
}

test("stacked panels keep collapse and filter states independent", async ({
  page,
}) => {
  const f = await listFixture(page, { lang: "en" });
  await arrangement(page, "stacked", false);
  await openReceptionFilters(page, "queue");
  await page
    .locator(".reception-queue-panel")
    .getByRole("combobox", { name: "Visit Priority", exact: true })
    .selectOption("urgent");
  const bookings = page.locator(".reception-booking-panel"),
    queue = page.locator(".reception-queue-panel");
  await expect(
    bookings.getByRole("button", { name: "Filters", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await queue
    .getByRole("button", { name: "Collapse Queue", exact: true })
    .click();
  await expect(queue).toBeHidden();
  await expect(bookings).toBeVisible();
  await openReceptionFilters(page, "appointments");
  await bookings
    .getByRole("combobox", { name: "Booking Source", exact: true })
    .selectOption("phone");
  await page.getByRole("button", { name: "Both Lists", exact: true }).click();
  await expect(
    queue.getByRole("combobox", {
      name: "Visit Priority",
      exact: true,
    }),
  ).toHaveValue("urgent");
  await expect(
    bookings.getByRole("combobox", { name: "Booking Source", exact: true }),
  ).toHaveValue("phone");
  await expect
    .poll(() =>
      f.requests
        .filter((path) => path.startsWith("/api/v1/staff/reception/day?"))
        .at(-1),
    )
    .toContain("priority=urgent");
  await expect
    .poll(() =>
      f.requests
        .filter((path) => path.startsWith("/api/v1/staff/appointments?"))
        .at(-1),
    )
    .toContain("source=phone");
  await arrangement(page, "split", false);
  await expect(
    queue.getByRole("button", { name: "Filters", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    bookings.getByRole("button", { name: "Filters", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} consulted badge uses the server total independently of the current page and stays beside queue counts`, async ({
    page,
  }) => {
    const f = await listFixture(page, { lang }),
      labels = f.ar
        ? ["منتظر", "بالغرفة", "تم الكشف", "ملغى"]
        : ["Waiting", "In Room", "Consulted", "Cancelled"];
    await page.route("**/api/v1/staff/reception/day?**", (route) =>
      route.fulfill({
        json: {
          data: {
            ...f.day(),
            rows: [{ ...f.day().rows[0], patientName: f.names[0] }],
            counts: {
              expected: 0,
              waiting: 19,
              inRoom: 2,
              postConsultation: 7,
              cancelled: 3,
              previous: 91,
            },
            hasMore: true,
          },
        },
        headers: { "X-Has-More": "true" },
      }),
    );
    await page.reload();
    const queue = page.locator(".reception-queue-panel"),
      header = queue.locator(":scope > header"),
      counts = header.getByRole("group", {
        name: f.ar ? "حالة الانتظار" : "Queue Counts",
        exact: true,
      }),
      badges = counts.getByRole("button");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const layout of ["split", "stacked"] as const) {
        await arrangement(page, layout, f.ar);
        await expect(queue.locator("tbody tr")).toHaveCount(1);
        await expect(badges).toHaveCount(4);
        for (const [index, count] of [19, 2, 7, 3].entries()) {
          await expect(badges.nth(index)).toContainText(labels[index]);
          await expect(badges.nth(index).locator("b")).toHaveText(
            String(count),
          );
          await expect(badges.nth(index)).toBeVisible();
        }
        const h = (await header.boundingBox())!,
          c = (await counts.boundingBox())!,
          boxes = await badges.evaluateAll((nodes) =>
            nodes.map((node) => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return { x, y, width, height };
            }),
          );
        // Headers use unequal title/action columns and allow wrapped counts on
        // narrow screens. All four totals must remain contained and readable.
        expect(c.x).toBeGreaterThanOrEqual(h.x);
        expect(c.x + c.width).toBeLessThanOrEqual(h.x + h.width);
        for (const current of boxes) {
          expect(current.x).toBeGreaterThanOrEqual(c.x - 1);
          expect(current.x + current.width).toBeLessThanOrEqual(
            c.x + c.width + 1,
          );
          expect(current.y).toBeGreaterThanOrEqual(c.y - 1);
          expect(current.y + current.height).toBeLessThanOrEqual(
            c.y + c.height + 1,
          );
        }
        for (let index = 0; index < boxes.length; index++) {
          for (const other of boxes.slice(index + 1)) {
            const current = boxes[index];
            const overlapX =
              Math.min(current.x + current.width, other.x + other.width) -
              Math.max(current.x, other.x);
            const overlapY =
              Math.min(current.y + current.height, other.y + other.height) -
              Math.max(current.y, other.y);
            expect(Math.min(overlapX, overlapY)).toBeLessThanOrEqual(1);
            if (overlapY > 1)
              expect(
                Math.abs(
                  current.y + current.height / 2 - other.y - other.height / 2,
                ),
              ).toBeLessThanOrEqual(2);
          }
        }
        await noOverflow(page);
        await header.screenshot({
          path: test
            .info()
            .outputPath(`queue-counts-${lang}-${width}-${layout}.png`),
        });
      }
    }
    expect(
      f.writes.filter(
        (write) => !write.path.endsWith("/reception/preferences"),
      ),
    ).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} actions menus stay anchored from their first visible frame at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      const fixture = await listFixture(page, { lang });
      await arrangement(page, "stacked", lang === "ar");
      await page.evaluate(() => document.fonts.ready);
      for (const panel of ["queue", "booking"]) {
        const summary = page
          .locator(`.reception-${panel}-panel .reception-action-menu > summary`)
          .first();
        await summary.scrollIntoViewIfNeeded();
        await page.evaluate(() => {
          const frames: { x: number; y: number }[] = [];
          (
            window as typeof window & { menuOpeningFrames?: typeof frames }
          ).menuOpeningFrames = frames;
          const sample = () => {
            const menu = document.querySelector(".reception-action-menu-items");
            if (menu) {
              const { x, y } = menu.getBoundingClientRect();
              frames.push({ x, y });
            }
            if (frames.length < 10) requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        });
        await summary.click();
        const menu = page.locator(".reception-action-menu-items");
        await expect(menu).toBeVisible();
        await page.clock.runFor(200);
        const frames = await page.evaluate(
          () =>
            (
              window as typeof window & {
                menuOpeningFrames?: { x: number; y: number }[];
              }
            ).menuOpeningFrames!,
        );
        await testInfo.attach(`${panel}-opening-frames`, {
          body: JSON.stringify(frames),
          contentType: "application/json",
        });
        expect(frames.length).toBeGreaterThan(1);
        const final = (await menu.boundingBox())!;
        for (const frame of frames) {
          expect(
            Math.abs(frame.x - final.x),
            `${panel} horizontal jump`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(frame.y - final.y),
            `${panel} vertical jump`,
          ).toBeLessThanOrEqual(1);
        }
        const anchor = (await summary.boundingBox())!;
        expect(final.x).toBeGreaterThanOrEqual(0);
        expect(final.x + final.width).toBeLessThanOrEqual(width);
        expect(
          Math.min(
            Math.abs(final.y - anchor.y - anchor.height),
            Math.abs(final.y + final.height - anchor.y),
          ),
        ).toBeLessThanOrEqual(12);
        await expect(menu.getByRole("button").first()).toBeFocused();
        await summary.click();
        await expect(menu).toHaveCount(0);
        await expect(summary).toBeFocused();
      }
      expect(
        fixture.writes.filter(
          (write) => !write.path.endsWith("/reception/preferences"),
        ),
      ).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} mouse opening actions menus does not show the first action hint at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1080 });
      await listFixture(page, { lang });
      for (const panel of ["queue", "booking"]) {
        const summary = page
          .locator(`.reception-${panel}-panel .reception-action-menu > summary`)
          .first();
        await summary.click();
        const menu = page.locator(".reception-action-menu-items"),
          first = menu.getByRole("button").first(),
          hint = page.getByRole("tooltip");
        await expect(menu).toBeVisible();
        await expect(first).toBeFocused();
        await page.clock.runFor(500);
        await expect(hint).toHaveCount(0);
        const label = await first.getAttribute("data-tooltip");
        if (label) {
          await first.hover();
          await expect(hint).toHaveText(label);
        }
        await summary.click();
        await expect(menu).toHaveCount(0);
        await summary.press("Enter");
        await expect(first).toBeFocused();
        if (label) {
          await expect(hint).toHaveText(label);
          await page.keyboard.press("Escape");
        }
        await expect(hint).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
      }
    });

test("compact actions menu is keyboard accessible without issuing a visit command", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
  const f = await listFixture(page, { lang: "en" }),
    row = page.locator(".reception-queue-panel tbody tr").first(),
    menu = row.locator(".reception-action-menu"),
    summary = menu.locator(":scope > summary");
  await expect(summary).toHaveAccessibleName("More Actions");
  await summary.focus();
  await summary.press("Enter");
  const items = page.locator(".reception-action-menu-items"),
    edit = items.getByRole("button", { name: "Edit Visit", exact: true });
  await expect(edit).toBeVisible();
  await expect(items.getByRole("button").first()).toBeFocused();
  for (
    let i = 0;
    i < 8 && !(await edit.evaluate((node) => node === document.activeElement));
    i++
  )
    await page.keyboard.press("Tab");
  await expect(edit).toBeFocused();
  await edit.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    f.writes.filter(
      (write) => write.path !== "/api/v1/staff/reception/preferences",
    ),
  ).toEqual([]);
});

test("booking entry leaves attendance unchanged until its anchored attendance command", async ({
  page,
}) => {
  const f = await listFixture(page, { lang: "en" }),
    booking = f.initialAppointments[0];
  await arrangement(page, "stacked", false);
  const row = page
    .locator(".reception-booking-panel tbody tr")
    .filter({ hasText: booking.patientName });
  await row
    .getByRole("button", { name: booking.patientName, exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    f.writes.filter((write) => write.path.endsWith("/visits")),
  ).toHaveLength(0);
  await page.getByRole("dialog").press("Escape");
  await row
    .getByRole("button", { name: "Record Attendance", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Confirm Attendance", exact: true })
    .getByRole("button", { name: "Confirm Attendance", exact: true })
    .click();
  await expect
    .poll(
      () => f.writes.filter((write) => write.path.endsWith("/visits")).length,
    )
    .toBe(1);
  const arrival = f.writes.find((write) => write.path.endsWith("/visits"))!;
  expect(arrival.body).toEqual({
    patientId: booking.patientId,
    appointmentId: booking.id,
    appointmentVersion: booking.version,
  });
  expect(arrival.key).toBeTruthy();
  await expect(
    page
      .locator(".reception-queue-panel")
      .getByText(booking.patientName, { exact: true }),
  ).toBeVisible();
});

test("two-band row keyboard reordering preserves source and anchor versions", async ({
  page,
}) => {
  const f = await listFixture(page, { lang: "en" });
  await arrangement(page, "stacked", false);
  const grip = page
    .locator(".reception-queue-panel")
    .getByRole("button", { name: `Reorder ${f.names[0]}`, exact: true });
  await expect(grip).toBeEnabled();
  await grip.press("Space");
  await grip.press("ArrowDown");
  await grip.press("Enter");
  await expect
    .poll(
      () =>
        f.writes.filter((write) => write.path.endsWith("/queue/reorder"))
          .length,
    )
    .toBe(1);
  const move = f.writes.find((write) => write.path.endsWith("/queue/reorder"))!;
  expect(move.path).toBe("/api/v1/staff/visits/list-visit-1/queue/reorder");
  expect(move.body).toMatchObject({
    version: 2,
    anchorVisitId: "list-visit-2",
    anchorVersion: 3,
    placement: "after",
  });
  expect(move.key).toBeTruthy();
  await expect(
    page.locator(".reception-queue-panel tbody .reception-child"),
  ).toHaveText([f.names[1], f.names[0]]);
});

test("390px lists keep long content inside the viewport and actions reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await listFixture(page);
  for (const layout of ["split", "stacked"] as const) {
    await arrangement(page, layout);
    await expect(page.locator(".reception-queue-panel")).toBeVisible();
    await expect(page.locator(".reception-booking-panel")).toBeVisible();
    await noOverflow(page);
  }
  const queue = page.locator(".reception-queue-panel"),
    row = queue.locator("tbody tr").first(),
    summary = row.locator(".reception-action-menu > summary");
  await summary.scrollIntoViewIfNeeded();
  await summary.press("Enter");
  const edit = page
    .locator(".reception-action-menu-items")
    .getByRole("button", { name: "تعديل الزيارة", exact: true });
  await edit.scrollIntoViewIfNeeded();
  await expect(edit).toBeInViewport();
  expect(
    await edit.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return hit === node || (!!hit && node.contains(hit));
    }),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("lists-mobile-390.png"),
    fullPage: true,
  });
});
