import { test, expect, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import {
  doctorFixture as doctor,
  designVisit,
} from "./helpers/doctor-workspace-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} doctor metrics keep the same icon-to-number spacing`, async ({
    page,
  }) => {
    await doctor(page, {
      lang,
      dashboard: {
        counts: {
          appointmentsToday: 0,
          waiting: 0,
          inRoom: 0,
          completedToday: 0,
        },
      },
    });
    const metrics = page.locator(".doctor-home .staff-home-stats > div");
    await expect(metrics).toHaveCount(4);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => document.fonts.ready);
      const gaps = await metrics.evaluateAll((items) =>
        items.map((item) => {
          const icon = item.querySelector("svg")!.getBoundingClientRect();
          const value = document.createRange();
          value.selectNodeContents(item.querySelector("strong")!);
          const number = value.getBoundingClientRect();
          return getComputedStyle(item).direction === "rtl"
            ? icon.left - number.right
            : number.left - icon.right;
        }),
      );
      expect(Math.min(...gaps)).toBeGreaterThan(0);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    }
  });

  test(`mobile ${lang} doctor home shows its banner with the date beside the title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.clock.setFixedTime(new Date("2026-11-24T10:00:00Z"));
    await doctor(page, { lang });
    const intro = page.locator(".doctor-home .workspace-page-heading");
    const title = intro.locator(".page-heading-title");
    const date = intro.locator(".workspace-heading-date");
    await expect(intro).toHaveCSS("border-top-width", "2px");
    await expect(intro).toHaveCSS("border-radius", "12px");
    await expect(date).toContainText("2026");
    await expect(date.locator("svg")).toBeVisible();
    const weekday = date.locator(".workspace-heading-weekday");
    await expect(weekday).toHaveText(lang === "ar" ? "الثلاثاء،" : "Tue,");
    expect(
      await date.evaluate((chip) => {
        const positions = Array.from(
          chip.querySelectorAll("svg, .workspace-heading-date-copy > span"),
          (part) => part.getBoundingClientRect(),
        );
        return (
          Math.min(...positions.map((part) => part.bottom)) -
          Math.max(...positions.map((part) => part.top))
        );
      }),
    ).toBeGreaterThan(0);
    const heading = (await title.boundingBox())!;
    const calendar = (await date.boundingBox())!;
    expect(
      Math.min(heading.y + heading.height, calendar.y + calendar.height),
    ).toBeGreaterThan(Math.max(heading.y, calendar.y));
    expect(
      lang === "ar"
        ? heading.x - calendar.x - calendar.width
        : calendar.x - heading.x - heading.width,
    ).toBeGreaterThanOrEqual(0);
    for (const item of [
      title,
      weekday,
      date.locator(".workspace-heading-calendar-day"),
    ]) {
      expect(
        await item.evaluate((node) => {
          const text = document.createRange();
          text.selectNodeContents(node);
          const rects = [...text.getClientRects()].filter(
            (rect) => rect.height > 0,
          );
          return (
            Math.max(...rects.map((rect) => rect.bottom)) -
            Math.min(...rects.map((rect) => rect.top))
          );
        }),
      ).toBeLessThanOrEqual(24);
    }
    await intro.screenshot({
      path: test.info().outputPath(`workspace-date-${lang}.png`),
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(intro).toHaveCSS("border-top-width", "2px");
    await expect(date).toBeVisible();
  });

  test(`mobile ${lang} waiting and booking cards contain long patient details`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const patientName =
      lang === "ar"
        ? "اسمالمريضالطويلجداً".repeat(4)
        : "LongPatientName".repeat(5);
    const bookedAt = "2026-10-22T08:07:00Z";
    const waiting = {
      ...designVisit,
      id: "long-waiting",
      status: "waiting",
      patientName,
      queueOrder: 1,
    };
    await doctor(page, {
      lang,
      dashboard: {
        day: "2026-10-23",
        counts: { waiting: 1 },
        queue: [waiting],
      },
      bookings: [
        {
          ...waiting,
          id: "long-booking",
          status: "scheduled",
          bookingOrder: 1,
          bookingDay: "2026-10-23",
          createdAt: bookedAt,
          startAt: "2026-10-23T11:45:00Z",
        },
      ],
    });
    for (const panel of [".doctor-home-waiting", ".doctor-home-bookings"]) {
      const row = page.locator(`${panel} table tbody tr`).first();
      await expect(row.locator(".patient-name-text")).toHaveText(patientName);
      expect(
        await row.evaluate((card, rtl) => {
          const order = card
            .querySelector(".reception-home-queue-order")!
            .getBoundingClientRect();
          const name = card
            .querySelector(".patient-name-label")!
            .getBoundingClientRect();
          return rtl
            ? order.left >= name.right - 1
            : order.right <= name.left + 1;
        }, lang === "ar"),
      ).toBe(true);
      const badges = row.locator(".reception-home-summary-badge");
      await expect(badges).toHaveCount(3);
      expect(
        await badges.evaluateAll((items) => {
          const tops = items.map((item) => item.getBoundingClientRect().top);
          return Math.max(...tops) - Math.min(...tops);
        }),
      ).toBeLessThanOrEqual(1);
      expect((await row.boundingBox())!.height).toBeLessThanOrEqual(78);
    }
    const bookingTime = page.locator(
      ".doctor-home-bookings .reception-home-booking-time-column time",
    );
    await expect(bookingTime).toHaveText(
      lang === "ar"
        ? /22\u200f?\/10\u200f?\/2026 · 11:07 ص/
        : "22/10/2026 · 11:07",
    );
    await expect(bookingTime).toHaveAttribute("datetime", bookedAt);
    expect(
      await bookingTime.evaluate((node) => {
        const badgeText = node.closest("bdi")!;
        return badgeText.scrollWidth - badgeText.clientWidth;
      }),
    ).toBeLessThanOrEqual(1);
    const bookingHeader = page.locator(".doctor-home-bookings > header");
    await expect(bookingHeader.locator(":scope > svg")).toBeVisible();
    expect(
      await bookingHeader.evaluate((header, rtl) => {
        const title = header.querySelector("h2")!.getBoundingClientRect();
        const date = header
          .querySelector(".numeric-date-control")!
          .getBoundingClientRect();
        const icon = header
          .querySelector(":scope > svg")!
          .getBoundingClientRect();
        return (
          (rtl
            ? icon.right <= date.left && date.right <= title.left
            : title.right <= date.left && date.right <= icon.left) &&
          Math.abs(icon.top + icon.height / 2 - date.top - date.height / 2) <= 1
        );
      }, lang === "ar"),
    ).toBe(true);
    const bookingDate = bookingHeader.locator(".reception-home-booking-date");
    expect(
      await bookingDate.evaluate((node: HTMLInputElement) => {
        const styles = getComputedStyle(node);
        const canvas = document.createElement("canvas").getContext("2d")!;
        canvas.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
        return (
          node.clientWidth -
          parseFloat(styles.paddingLeft) -
          parseFloat(styles.paddingRight) -
          canvas.measureText(node.value).width
        );
      }),
    ).toBeGreaterThanOrEqual(-1);
    await page
      .locator(".doctor-home-waiting, .doctor-home-bookings")
      .first()
      .screenshot({
        path: test.info().outputPath(`waiting-cards-${lang}.png`),
      });
    await page.locator(".doctor-home-bookings").screenshot({
      path: test.info().outputPath(`booking-cards-${lang}.png`),
    });
  });
}

test("doctor workspace requests operational dashboard without lifetime aggregates", async ({
  page,
}) => {
  const dashboards: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/staff/dashboard") dashboards.push(url);
  });
  await doctor(page);
  await expect.poll(() => dashboards.length).toBeGreaterThan(0);
  expect(
    dashboards.every((url) => url.searchParams.get("view") === "workday"),
  ).toBe(true);
});

function doctorHome(page: Page, lang: "ar" | "en" = "en") {
  return page.locator("header.system-header").getByRole("button", {
    name: lang === "ar" ? "مساحة الطبيب" : "Doctor Workspace",
    exact: true,
  });
}

for (const lang of ["ar", "en"] as const)
  test(`doctor ${lang} names the open application in the header instead of a page banner`, async ({
    page,
  }) => {
    await doctor(page, { lang, permissions: ["patients.read"] });
    const title = lang === "ar" ? "المرضى" : "Patients";
    await page
      .locator(".doctor-app-cards")
      .getByRole("button", { name: title, exact: true })
      .click();
    await expect(page).toHaveURL(/\/staff\/patients$/);
    const header = page.locator("header.system-header");
    await expect(header.locator(".system-header-application")).toHaveText(
      title,
    );
    await expect(doctorHome(page, lang)).toBeVisible();
    await expect(page.locator("main .workspace-page-heading")).toHaveCount(0);
    await expect(page.locator(".page-heading-home")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toHaveClass(/visually-hidden/);
    await doctorHome(page, lang).click();
    await expect(header.locator(".system-header-application")).toHaveCount(0);
  });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`doctor ${lang} opens the shared patients application at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const { child, writes } = await doctor(page, {
        lang,
        permissions: ["patients.read"],
      });
      const nav = page.locator(".doctor-app-cards");
      await nav
        .getByRole("button", {
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(/\/staff\/patients$/);
      await expect(page.locator(".patient-directory")).toContainText(
        child.name,
      );
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "إضافة مريض" : "Add Patient",
          exact: true,
        }),
      ).toHaveCount(0);
      await page.getByRole("row").filter({ hasText: child.name }).click();
      await expect(page.locator(".patient-profile")).toContainText(child.phone);
      await expect(
        page.locator(".patient-profile .patient-edit-button"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "فتح السجل السريري" : "Open clinical record",
          exact: true,
        }),
      ).toHaveCount(0);
      await page.reload();
      await expect(page).toHaveURL(/\/staff\/patients$/);
      await expect(page.locator(".patient-directory")).toContainText(
        child.name,
      );
      await page.screenshot({
        path: test.info().outputPath(`doctor-patients-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await doctorHome(page, lang).click();
      await expect(
        nav.getByRole("button", {
          name: lang === "ar" ? "المرضى" : "Patients",
          exact: true,
        }),
      ).toBeVisible();
      expect(writes).toEqual([]);
    });

test("doctor patients keeps creation and editing behind their existing grants", async ({
  page,
}) => {
  const { child, writes } = await doctor(page, {
    permissions: [
      "patients.read",
      "patients.create",
      "patients.register",
      "appointments.manage",
    ],
  });
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", { name: "Patients", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Add Patient", exact: true }),
  ).toBeVisible();
  const request = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname === "/api/v1/staff/patients" &&
      url.searchParams.get("search") === child.name
    );
  });
  await page
    .locator(".patient-directory")
    .getByRole("textbox", { name: "Search", exact: true })
    .fill(child.name);
  await request;
  await page.getByRole("row").filter({ hasText: child.name }).click();
  await expect(
    page.locator(".patient-profile .patient-edit-button"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Book for this child", exact: true }),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
});

for (const lang of ["ar", "en"] as const) {
  test(`doctor home ${lang} shows every waiting visit and booking across server pages`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    const waiting = Array.from({ length: 6 }, (_, i) => ({
      id: `waiting-${i}`,
      patientId: `child-${i}`,
      patientName: `Waiting child ${i + 1}`,
      status: "waiting",
      lifecycle: "open",
      queueOrder: i + 1,
      visitType: "exam",
      patientDob: "2020-05-17",
      patientDobEstimated: true,
      arrivedAt: "2026-10-23T10:00:00Z",
    }));
    const booked = Array.from({ length: 9 }, (_, i) => ({
      ...waiting[i % waiting.length],
      id: `booking-${i}`,
      patientName: `Booked child ${i + 1}`,
      status: "scheduled",
      bookingOrder: i + 1,
      bookingDay: "2026-10-23",
      arrivedAt: null,
    }));
    const f = await doctor(page, {
      lang,
      bookings: booked,
      bookingCount: 9,
      pageSize: 2,
      ...(lang === "en"
        ? {
            permissions: [
              "patients.read",
              "clinical.read",
              "clinical.write",
              "appointments.read",
            ],
          }
        : {}),
      dashboard: {
        day: "2026-10-23",
        serverNow: "2026-10-23T22:30:00Z",
        nextDayAt: "2026-10-24T09:00:00Z",
        counts: {
          waiting: 6,
          inRoom: 2,
          appointmentsToday: 9,
          completedToday: 3,
        },
        queue: waiting,
        rooms: [1, 2].map((i) => ({
          visitId: `room-${i}`,
          patientId: `room-child-${i}`,
          patientName: `Room child ${i}`,
          patientNumber: String(2000 + i),
          patientDob: "2020-05-17",
          patientGender: "female",
          patientAddress: "Recorded patient address",
          visitType: "exam",
          arrivedAt: "2026-10-23T10:00:00Z",
        })),
      },
    });
    const room = page.locator(".doctor-home-room"),
      waitingPanel = page.locator(".doctor-home-waiting"),
      bookings = page.locator(".doctor-home-bookings");
    await expect(bookings).toBeVisible();
    await expect(room.locator(".reception-home-room-patient")).toHaveCount(2);
    await expect(room.locator(".room-patient-visit-type")).toHaveText(
      lang === "ar" ? ["كشف جديد", "كشف جديد"] : ["Examination", "Examination"],
    );
    await expect(
      room.locator(".reception-home-room-badges .room-patient-address"),
    ).toHaveText(["Recorded patient address", "Recorded patient address"]);
    await expect(waitingPanel.getByRole("table")).toBeVisible();
    await expect(waitingPanel.locator("thead th")).toHaveText(
      lang === "ar"
        ? ["#", "اسم المريض", "السن", "نوع الزيارة", "منذ"]
        : ["#", "Patient Name", "Age", "Visit Type", "Waiting"],
    );
    await expect(
      waitingPanel.locator("tbody tr").first().locator("td").first(),
    ).toHaveText("1");
    await expect(
      waitingPanel
        .locator("tbody tr")
        .first()
        .locator(".reception-home-age-column"),
    ).toContainText("6");
    await expect(waitingPanel.locator(".doctor-home-waiting-row")).toHaveCount(
      6,
    );
    await expect(waitingPanel.locator(".patient-name-text")).toHaveText(
      waiting.map((row) => row.patientName),
    );
    await expect(bookings.locator("tbody tr")).toHaveCount(9);
    await expect(bookings.locator("tbody .patient-name-text")).toHaveText(
      booked.map((row) => row.patientName),
    );
    await expect(room.locator(".reception-home-panel-count")).toHaveText("2");
    await expect(
      waitingPanel.locator(".reception-home-panel-count"),
    ).toHaveText("6");
    await expect(bookings.locator(".reception-home-panel-count")).toHaveText(
      "9",
    );
    expect(
      f.bookingQueries.some(
        (query) =>
          new URLSearchParams(query).get("day") === "2026-10-23" &&
          new URLSearchParams(query).get("offset") === "8",
      ),
    ).toBe(true);
    const rb = (await room.boundingBox())!,
      wb = (await waitingPanel.boundingBox())!,
      bb = (await bookings.boundingBox())!,
      grid = (await page
        .locator(".doctor-home > .reception-home-panels")
        .boundingBox())!;
    expect(Math.abs(rb.width - grid.width)).toBeLessThan(2);
    expect(rb.y + rb.height).toBeLessThan(wb.y);
    expect(Math.abs(wb.y - bb.y)).toBeLessThan(2);
    expect(Math.abs(wb.width - bb.width)).toBeLessThan(2);
    await expect(room.locator("button")).toHaveCount(0);
    await expect(waitingPanel.locator("button")).toHaveCount(0);
    // The only booking-list control is its day calendar.
    await expect(bookings.locator("button")).toHaveCount(1);
    await expect(
      bookings.locator(".numeric-date-control > button"),
    ).toHaveCount(1);
    await page.screenshot({
      path: test.info().outputPath(`doctor-home-lists-${lang}-desktop.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 900 });
    const mw = (await waitingPanel.boundingBox())!,
      mb = (await bookings.boundingBox())!;
    expect(mw.y + mw.height).toBeLessThan(mb.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`doctor-home-lists-${lang}-phone.png`),
      fullPage: true,
    });
    expect(f.writes).toHaveLength(0);
  });
  // The doctor workspace never loads reception.css, so the pager must carry
  // its own compact reception styling.
  test(`doctor home ${lang} pagers use the compact reception pager`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    const waiting = Array.from({ length: 12 }, (_, i) => ({
      id: `waiting-${i}`,
      patientId: `child-${i}`,
      patientName: `Waiting child ${i + 1}`,
      status: "waiting",
      lifecycle: "open",
      queueOrder: i + 1,
      visitType: "exam",
      patientDob: "2020-05-17",
      arrivedAt: "2026-10-23T10:00:00Z",
    }));
    const booked = waiting.map((row, i) => ({
      ...row,
      id: `booking-${i}`,
      patientName: `Booked child ${i + 1}`,
      status: "scheduled",
      bookingOrder: i + 1,
      bookingDay: "2026-10-23",
      arrivedAt: null,
    }));
    await doctor(page, {
      lang,
      bookings: booked,
      bookingCount: 12,
      dashboard: {
        day: "2026-10-23",
        serverNow: "2026-10-23T10:30:00Z",
        nextDayAt: "2026-10-24T09:00:00Z",
        counts: { waiting: 12, inRoom: 0, appointmentsToday: 12 },
        queue: waiting,
        rooms: [],
      },
    });
    for (const panel of [".doctor-home-waiting", ".doctor-home-bookings"]) {
      const pager = page.locator(`${panel} .reception-pagination`);
      await expect(pager).toBeVisible();
      const style = await pager.evaluate((nav) => {
        const button = nav.querySelector("button")!.getBoundingClientRect();
        const css = getComputedStyle(nav);
        return {
          width: button.width,
          height: button.height,
          gap: css.columnGap,
          border: css.borderTopWidth,
        };
      });
      expect(style).toEqual({
        width: 28,
        height: 28,
        gap: "6px",
        border: "1px",
      });
    }
  });
  test(`doctor home ${lang} booking list shows creation times and browses another day`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await doctor(page, {
      lang,
      bookings: [
        {
          id: "booking-1",
          patientId: "child-1",
          patientName: "Booked child",
          phone: "01012345678",
          createdAt: "2026-10-22T08:07:00Z",
          startAt: "2026-10-23T11:45:00Z",
          status: "scheduled",
          bookingOrder: 1,
          bookingDay: "2026-10-23",
          visitType: "exam",
          dob: "2020-05-17",
        },
        {
          id: "booking-2",
          patientName: "Recent booking without a recorded time",
          status: "scheduled",
          bookingOrder: 2,
          bookingDay: "2026-10-23",
          startAt: "2026-10-23T12:00:00Z",
          visitType: "exam",
        },
      ],
      dashboard: {
        day: "2026-10-23",
        serverNow: "2026-10-23T10:30:00Z",
        nextDayAt: "2026-10-24T09:00:00Z",
        counts: { waiting: 0, inRoom: 0, appointmentsToday: 1 },
        queue: [],
        rooms: [],
      },
    });
    const bookings = page.locator(".doctor-home-bookings");
    await expect(bookings.locator("thead th").last()).toHaveText(
      ar ? "وقت الحجز" : "Booking Time",
    );
    await expect(
      bookings.locator("tbody .reception-home-booking-time-column"),
    ).toHaveText([
      ar ? /22\u200f?\/10\u200f?\/2026 · 11:07 ص/ : "22/10/2026 · 11:07",
      "—",
    ]);
    await expect(bookings.locator("tbody")).not.toContainText("01012345678");
    await expect(bookings.locator("thead")).not.toContainText(
      ar ? "الموعد" : "Appointment",
    );
    const date = bookings.getByLabel(ar ? "تاريخ الحجز" : "Booking Date", {
      exact: true,
    });
    // The visible field uses the clinic's localized numeric date format.
    const shown = (iso: string) =>
      ar ? iso.replaceAll("-", "/") : iso.split("-").reverse().join("/");
    await expect(date).toHaveValue(shown("2026-10-23"));
    const calendar = bookings.locator(".numeric-date-control > button");
    await expect(calendar).toBeVisible();
    // The list icon stays at the header end and the date sits in its centre.
    await expect(bookings.locator("header > svg")).toBeVisible();
    const offCentre = await bookings.locator("header").evaluate((header) => {
      const box = header.getBoundingClientRect();
      const control = header
        .querySelector(".numeric-date-control")!
        .getBoundingClientRect();
      return Math.abs(
        (control.left + control.right) / 2 - (box.left + box.right) / 2,
      );
    });
    expect(offCentre).toBeLessThanOrEqual(1);
    expect((await calendar.boundingBox())!.height).toBeLessThanOrEqual(32);
    await date.fill(shown("2026-10-27"));
    const queried = (key: string, value: string) =>
      f.bookingQueries.some((query) => {
        const params = new URLSearchParams(query);
        return params.get("day") === "2026-10-27" && params.get(key) === value;
      });
    await expect.poll(() => queried("status", "scheduled")).toBe(true);
    await expect.poll(() => queried("countsOnly", "true")).toBe(true);
    await expect(date).toHaveValue(shown("2026-10-27"));
    expect(f.writes).toHaveLength(0);
  });
}

test("doctor home application cards share reception card layout and appearance", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await doctor(page, { lang: "ar" });
  const properties = async (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((card) => {
        const style = getComputedStyle(card),
          icon = card.querySelector(":scope > svg:first-child")!,
          copy = card.querySelector(".home-app-card-copy")!,
          title = card.querySelector("strong")!,
          description = card.querySelector("small")!;
        const i = icon.getBoundingClientRect(),
          c = copy.getBoundingClientRect(),
          t = title.getBoundingClientRect(),
          d = description.getBoundingClientRect();
        return {
          display: style.display,
          padding: style.padding,
          minHeight: style.minHeight,
          radius: style.borderRadius,
          gap: style.gap,
          background: style.backgroundColor,
          border: style.borderColor,
          iconWidth: i.width,
          iconHeight: i.height,
          titleSize: getComputedStyle(title).fontSize,
          centeredCopy: Math.abs(c.y + c.height / 2 - (i.y + i.height / 2)) < 2,
          descriptionBelowTitle: d.y >= t.bottom,
          copyBesideIcon: c.right <= i.x || c.x >= i.right,
        };
      });
  const actual = await properties(".doctor-home .doctor-app-card");
  expect(actual.centeredCopy).toBe(true);
  expect(actual.descriptionBelowTitle).toBe(true);
  expect(actual.copyBesideIcon).toBe(true);
  await receptionFixture(page, {
    permissions: ["*"],
    lang: "ar",
    path: "/staff",
  });
  await expect(
    page.locator(".reception-home .reception-app-card").first(),
  ).toBeVisible();
  expect(actual).toEqual(
    await properties(".reception-home .reception-app-card"),
  );
});

test("doctor home avoids booking reads without appointment read authority", async ({
  page,
}) => {
  const f = await doctor(page, {
    permissions: ["patients.read", "clinical.read", "clinical.write"],
  });
  await expect(page.locator(".doctor-home-room")).toBeVisible();
  await expect(page.locator(".doctor-home-bookings")).toHaveCount(0);
  expect(f.bookingQueries).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`doctor ${lang} has application cards and keeps administration separate`, async ({
    page,
  }) => {
    const { writes } = await doctor(page, { lang });
    const nav = page.locator(".doctor-app-cards");
    await expect(page.locator(".staff-home .doctor-app-cards")).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(3);
    await expect(
      nav.getByRole("button", {
        name: lang === "ar" ? "الرسائل" : "Messages",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        name: lang === "ar" ? "مسارات العمل" : "Workflows",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      await nav
        .locator("strong")
        .evaluateAll((labels) =>
          labels.every((label) => label.scrollWidth <= label.clientWidth),
        ),
    ).toBe(true);
    await expect(
      page.locator(".sidebar, .mobile-overlay, .menu-button"),
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      lang === "ar" ? "مساحة الطبيب" : "Doctor Workspace",
    );
    await nav
      .getByRole("button", {
        name: lang === "ar" ? "الكشف على المرضى" : "Clinical Workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await expect(doctorHome(page, lang)).toBeVisible();
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "فتح مساحة الإدارة" : "Open Administration Workspace",
        exact: true,
      })
      .click();
    await expect(page.locator(".doctor-app-cards, .sidebar")).toHaveCount(0);
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "العودة إلى مساحة عملي" : "Return to My Workspace",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await doctorHome(page, lang).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(nav).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/staff\/clinical$/);
    await expect(nav).toHaveCount(0);
    await doctorHome(page, lang).click();
    await expect(nav).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test("doctor cards respect grants and remain accessible on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await doctor(page, { permissions: ["patients.read", "clinical.write"] });
  await expect(page.locator(".doctor-app-cards button")).toHaveCount(3);
  await expect(page.locator(".doctor-app-cards")).not.toContainText(
    "Appointments",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const lang of ["ar", "en"] as const) {
  test(`doctor ${lang} opens the shared patient file and starts a fresh selection when reopening`, async ({
    page,
  }) => {
    const { child, reads, writes } = await doctor(page, {
      lang,
      visit: designVisit,
    });
    const openFile = () =>
      page
        .locator(".doctor-app-cards")
        .getByRole("button", {
          name: lang === "ar" ? "ملفات المرضى" : "Patient Files",
          exact: true,
        })
        .click();
    await openFile();
    await expect(page).toHaveURL(/\/staff\/patient-file$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      lang === "ar" ? "ملفات المرضى" : "Patient Files",
    );
    await page.screenshot({
      path: test.info().outputPath(`patient-file-${lang}.png`),
      fullPage: true,
    });
    await expect(page.locator(".doctor-app-cards, .sidebar")).toHaveCount(0);
    await page
      .getByRole("combobox", {
        name: lang === "ar" ? "ابحث عن المريض أولًا" : "Find the Patient First",
      })
      .fill(child.name);
    await page.getByRole("option").filter({ hasText: child.name }).click();
    await expect(
      page.locator(".patient-file-search").getByRole("combobox"),
    ).toHaveValue(child.name);
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "العودة لمكتب الاستقبال" : "Return to reception",
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("tab", {
        name: lang === "ar" ? "تفاصيل الزيارات" : "Visit Details",
        exact: true,
      })
      .click();
    await expect(page.getByRole("tabpanel")).toContainText(
      designVisit.chiefComplaint,
    );
    await doctorHome(page, lang).click();
    await openFile();
    await expect(
      page.locator(".patient-file-search").getByRole("combobox"),
    ).toHaveValue("");
    await expect(page.locator(".patient-file")).not.toContainText(
      designVisit.chiefComplaint,
    );
    expect(reads).toContain("/staff/patients/child-1");
    expect(writes).toHaveLength(0);
  });
}

test("doctor patient files expose only granted sections", async ({ page }) => {
  const { child, reads, writes } = await doctor(page, {
    permissions: ["patients.read", "clinical.write"],
  });
  await page
    .locator(".doctor-app-cards")
    .getByRole("button", {
      name: "Patient Files",
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", {
      name: "Find the Patient First",
    })
    .fill(child.name);
  await page.getByRole("option").filter({ hasText: child.name }).click();
  await expect(page.getByRole("tab")).toHaveText(["Basic Information"]);
  await page
    .getByRole("tab", { name: "Basic Information", exact: true })
    .click();
  await expect(page.getByRole("tabpanel")).toContainText(child.phone);
  expect(
    reads.some((path) =>
      /\/(visits|records|clinical-profiles|appointments|test-orders|charges|chat)(?:\/|$)/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(writes).toHaveLength(0);
});

test("write-only doctor cannot open patient files without a file grant", async ({
  page,
}) => {
  const { reads, writes } = await doctor(page, {
    permissions: ["clinical.write"],
  });
  await expect(page.locator(".doctor-app-cards button")).toHaveCount(1);
  await expect(
    page.locator(".doctor-app-cards").getByRole("button", {
      name: "Patient Files",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.goto("/staff/patient-file");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".patient-file")).toHaveCount(0);
  await page.goto("/staff/patients");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(page.locator(".doctor-patients")).toHaveCount(0);
  await expect(
    page
      .locator(".doctor-app-cards")
      .getByRole("button", { name: "Patients", exact: true }),
  ).toHaveCount(0);
  expect(
    reads.some((path) =>
      /\/(patients|visits|records|clinical-profiles)(?:\/|$)/.test(path),
    ),
  ).toBe(false);
  expect(writes).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 768, 1440, 1920]) {
    test(`doctor ${lang} applications fit ${width}px with aligned header and no page overflow`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await doctor(page, { lang });
      const nav = page.locator(".doctor-app-cards");
      await expect(nav.getByRole("button")).toHaveCount(3);
      for (const app of await nav.getByRole("button").all()) {
        await app.click();
        if (new URL(page.url()).pathname === "/staff/clinical") {
          await expect(
            page.locator(".page-heading[data-banner='true']"),
          ).toHaveCount(0);
          await expect(page.locator(".clinical-overview")).toBeVisible();
          await expect(page.locator(".clinical-room-list")).toBeVisible();
          await expect(
            page.locator(".clinical-workspace > .toolbar"),
          ).toHaveCount(0);
          await expect(
            page.locator(".clinical-workspace .patient-picker"),
          ).toHaveCount(0);
        } else {
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        }
        const alignment = await page
          .locator(".system-header")
          .evaluate((bar) => {
            const bounds = bar.getBoundingClientRect(),
              style = getComputedStyle(bar),
              content = document
                .querySelector(".workspace-main")!
                .getBoundingClientRect();
            const workspaceStyle = getComputedStyle(
              document.querySelector(".workspace-main")!,
            );
            return {
              left:
                bounds.left +
                parseFloat(style.paddingLeft) -
                content.left -
                parseFloat(workspaceStyle.paddingLeft),
              right:
                bounds.right -
                parseFloat(style.paddingRight) -
                content.right +
                parseFloat(workspaceStyle.paddingRight),
              fullWidth: Math.abs(
                bounds.width - document.documentElement.clientWidth,
              ),
            };
          });
        expect(Math.abs(alignment.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(alignment.right)).toBeLessThanOrEqual(1);
        expect(alignment.fullWidth).toBeLessThanOrEqual(1);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (lang === "ar" && [390, 1920].includes(width)) {
          await page.screenshot({
            path: test
              .info()
              .outputPath(
                `doctor-${new URL(page.url()).pathname.split("/").at(-1)}-ar-${width}.png`,
              ),
            fullPage: true,
          });
        }
        await doctorHome(page, lang).click();
      }
    });
  }

test("a doctor can reselect a room patient and retain an unsaved examination after home navigation", async ({
  page,
}) => {
  await doctor(page, { visit: designVisit });
  const nav = page.locator(".doctor-app-cards");
  await nav
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page
    .locator('.clinical-room-list [data-visit-id="design-visit"]')
    .click();
  await page
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  const history = page.getByRole("textbox", {
    name: "General condition",
    exact: true,
  });
  await history.fill("Unsaved note retained");
  await expect(nav).toHaveCount(0);
  await page
    .locator("header.system-header .system-header-workspace-home")
    .click();
  await nav
    .getByRole("button", { name: "Clinical Workspace", exact: true })
    .click();
  await page
    .locator('.clinical-room-list [data-visit-id="design-visit"]')
    .click();
  await page
    .getByRole("button", { name: "Medical Examination", exact: true })
    .click();
  await expect(history).toHaveValue("Unsaved note retained");
});
for (const removed of ["appointments"])
  test("removed doctor " + removed + " link returns home", async ({ page }) => {
    const { writes } = await doctor(page);
    await page.goto("/staff/" + removed);
    await expect(page).toHaveURL(/\/staff\/dashboard$/);
    await expect(page.locator(".doctor-app-cards button")).toHaveCount(3);
    await expect(
      page.locator(".doctor-patients,.doctor-appointments"),
    ).toHaveCount(0);
    await expect(page.locator(".doctor-home-bookings tbody tr")).toHaveCount(1);
    expect(writes).toHaveLength(0);
  });

test("removed doctor messages deep link returns home without chat requests", async ({
  page,
}) => {
  const { reads, writes } = await doctor(page);
  await page.goto("/staff/chat");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await expect(
    page.getByRole("heading", {
      name: "Doctor Workspace",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".doctor-chat, .staff-home-workflow")).toHaveCount(
    0,
  );
  expect(reads.some((path) => /\/chat(?:\/|$)/.test(path))).toBe(false);
  expect(writes).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`selected reception-style doctor home ${lang} matches reception without extra patient actions`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1586, height: 996 });
    const since = (minutes: number) =>
      new Date(Date.now() - minutes * 60000).toISOString();
    const roomVisits = [
      {
        ...designVisit,
        id: "room-adam",
        patientId: "adam",
        patientName: "آدم أحمد",
        arrivedAt: since(35),
        enteredAt: since(22),
        chiefComplaint: "ألم في الحلق وصعوبة في البلع",
      },
      {
        ...designVisit,
        patientName: "ليلى عمر",
        arrivedAt: since(28),
        enteredAt: since(15),
        chiefComplaint: "صداع متكرر مع دوخة خفيفة",
      },
    ];
    const waiting = ["سارة علي", "محمد خالد", "نور حسن", "عمر عبدالله"].map(
      (patientName, index) => ({
        ...designVisit,
        id: `waiting-${index}`,
        patientId: `waiting-child-${index}`,
        patientName,
        status: "waiting",
        visitType: "exam",
        arrivedAt: since([10, 18, 25, 40][index]),
      }),
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const { writes } = await doctor(page, {
      lang,
      patientName: roomVisits[1].patientName,
      visit: roomVisits[1],
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "visits.manage",
        "reports.read",
      ],
      dashboard: {
        counts: {
          appointmentsToday: 12,
          waiting: 4,
          inRoom: 2,
          completedToday: 6,
        },
        queue: [...roomVisits, ...waiting],
        rooms: roomVisits.map((visit) => ({ ...visit, visitId: visit.id })),
      },
    });
    await expect(page.locator(".doctor-app-cards button")).toHaveCount(3);
    await expect(page.locator(".doctor-home-room-row")).toHaveCount(2);
    await expect(page.locator(".doctor-home-waiting-row")).toHaveCount(4);
    await page.screenshot({
      path: test.info().outputPath(`doctor-home-selected-${lang}.png`),
      fullPage: true,
    });
    await expect(
      page.locator(".doctor-home > .reception-home-panels button"),
    ).toHaveCount(0);
    await expect(
      page.locator(".doctor-home > .reception-home-panels"),
    ).not.toContainText(roomVisits[1].chiefComplaint);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الكشف على المرضى" : "Clinical Workspace",
        exact: true,
      })
      .click();
    const roomOption = page.locator(
      `.clinical-room-option[data-visit-id="${designVisit.id}"]`,
    );
    await expect(roomOption).toHaveAttribute("aria-pressed", "false");
    await roomOption.click();
    await expect(roomOption).toHaveAttribute("aria-pressed", "true");
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const width of [320, 768, 1487]) {
  test(`populated doctor home fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1058 });
    const patientName = "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار";
    await doctor(page, {
      lang: "ar",
      patientName,
      permissions: [
        "patients.read",
        "clinical.read",
        "clinical.write",
        "appointments.manage",
        "visits.manage",
      ],
      dashboard: {
        counts: {
          waiting: 1,
          appointmentsToday: 2,
          completedToday: 1,
          inRoom: 1,
        },
        room: {
          patientName,
          patientId: "child-1",
          visitId: "design-visit",
          enteredAt: designVisit.arrivedAt,
        },
        queue: [
          { ...designVisit, patientName },
          {
            ...designVisit,
            id: "waiting-visit",
            status: "waiting",
            patientName,
          },
        ],
      },
    });
    await expect(
      page.getByRole("heading", {
        name: "أوامر الطبيب التي تحتاج التنفيذ",
        exact: true,
      }),
    ).toHaveCount(0);
    for (const screen of ["الرئيسية"]) {
      await doctorHome(page, "ar").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: test.info().outputPath(`populated-${screen}-${width}.png`),
        fullPage: true,
      });
    }
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`doctor ${lang} home uses the room occupancy count without task access`, async ({
    page,
  }) => {
    const { reads } = await doctor(page, {
      lang,
      dashboard: {
        counts: {
          waiting: 0,
          appointmentsToday: 0,
          completedToday: 0,
          inRoom: 7,
        },
        rooms: [],
        queue: [],
      },
    });
    const metric = page.locator(".staff-home-stats > div").filter({
      hasText: lang === "ar" ? "بالغرفة" : "Patients in the Room",
    });
    await expect(metric).toBeVisible();
    await expect(metric.locator("strong")).toHaveText("7");
    expect(reads.some((path) => /\/tasks(?:\?|\/|$)/.test(path))).toBe(false);
    await expect(page.locator("body")).not.toContainText(
      lang === "ar" ? "مهام تحتاج التنفيذ" : "Tasks to complete",
    );
  });
}

async function openDesignExamination(page: Page, lang: "ar" | "en") {
  await page
    .getByRole("button", {
      name: lang === "ar" ? "الكشف على المرضى" : "Clinical Workspace",
      exact: true,
    })
    .click();
  await page
    .locator(`.clinical-room-option[data-visit-id="${designVisit.id}"]`)
    .click();
  await page
    .getByRole("button", {
      name: lang === "ar" ? "الفحص الطبى" : "Medical Examination",
      exact: true,
    })
    .click();
  await expect(
    page.locator('.clinical-room-option[aria-pressed="true"]'),
  ).toHaveAttribute("data-visit-id", designVisit.id);
  await expect(page.locator(".clinical-overview-identity")).toHaveCount(0);
}

for (const lang of ["ar", "en"] as const) {
  test(`clinical ${lang} summary keeps visit facts and saves the actual draft fields`, async ({
    page,
  }) => {
    const { writes } = await doctor(page, { lang, visit: designVisit });
    await openDesignExamination(page, lang);
    const summary = page.locator(".clinical-patient-summary");
    await expect(summary).toContainText(designVisit.chiefComplaint);
    await expect(summary).toContainText(
      lang === "ar" ? "14 كيلوجرام" : "14 kg",
    );
    await expect(
      summary.getByRole("button", {
        name: lang === "ar" ? "تغيير الطفل" : "Change child",
        exact: true,
      }),
    ).toHaveCount(0);
    const form = page.locator(".configured-examination-form");
    const finding = form.getByRole("textbox", {
      name: lang === "ar" ? "الحالة العامة" : "General condition",
      exact: true,
    });
    await finding.fill("Normal synthetic examination");
    // The current tab's command actions are rendered in its shared action bar.
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect
      .poll(
        () => writes.filter((call) => call.path === "/staff/records").length,
      )
      .toBe(1);
    expect(
      writes.find((call) => call.path === "/staff/records")?.body,
    ).toMatchObject({
      patientId: "child-1",
      visitId: designVisit.id,
      kind: "medical_examination",
      body: {
        answers: { general: "Normal synthetic examination" },
      },
    });
    await expect(finding).toHaveValue("Normal synthetic examination");
    await expect(finding).toBeDisabled();
  });
}

for (const width of [320, 768, 1487]) {
  test(`selected clinical design handles long patient names at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1058 });
    await doctor(page, {
      lang: "ar",
      visit: designVisit,
      patientName: "آدم أحمد محمد عبد الرحمن مصطفى محمود للاختبار",
    });
    await openDesignExamination(page, "ar");
    const dimensions = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      outside: [...document.querySelectorAll("*")]
        .map((el) => ({
          tag: el.tagName,
          className: el.className,
          name: el.getAttribute("name"),
          scroll: el.scrollWidth,
          client: el.clientWidth,
          rect: el.getBoundingClientRect().toJSON(),
        }))
        .filter(
          (el) =>
            el.rect.width > 0 &&
            (el.rect.left < -1 ||
              el.rect.right > innerWidth + 1 ||
              el.scroll > el.client + 1),
        )
        .slice(0, 18),
    }));
    await page.screenshot({
      path: test.info().outputPath(`clinical-selected-${width}.png`),
      fullPage: true,
    });
    expect(
      dimensions.documentWidth,
      JSON.stringify(dimensions.outside),
    ).toBeLessThanOrEqual(dimensions.viewport);
    await expect(
      page.getByRole("textbox", { name: "الحالة العامة", exact: true }),
    ).toBeVisible();
  });
}
