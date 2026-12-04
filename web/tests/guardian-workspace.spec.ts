import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { guardianWorkspaceFixture } from "./helpers/guardian-workspace-fixture";

// Synthetic API responses exercise the real portal shell and components.
test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian header aligns with the page and footer`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1919, height: 900 });
    await guardianWorkspaceFixture(page, { lang });
    await expect(page.locator(".guardian-home")).toBeVisible();

    for (const width of [1919, 1024, 850, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const edges = await page.locator(".system-header").evaluate((header) => {
        const contentEdges = (element: Element) => {
          const { left, right } = element.getBoundingClientRect();
          const { paddingLeft, paddingRight } = getComputedStyle(element);
          return [
            left + parseFloat(paddingLeft),
            right - parseFloat(paddingRight),
          ];
        };
        return {
          header: contentEdges(header),
          page: contentEdges(document.querySelector(".workspace-main")!),
          footer: contentEdges(
            document.querySelector(".workspace > .attribution")!,
          ),
        };
      });
      for (const edge of [0, 1]) {
        expect(
          edges.header[edge],
          `${width}px header edge ${edge}`,
        ).toBeCloseTo(edges.page[edge]);
        expect(
          edges.footer[edge],
          `${width}px footer edge ${edge}`,
        ).toBeCloseTo(edges.page[edge]);
      }
    }
  });

  test(`${lang} guardian shows visit summaries inline for the selected linked patient`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const summaries = [
      {
        id: "newest",
        patientId: child.id,
        patientName: child.name,
        bookingOrder: 81,
        queueOrder: 1,
        visitType: "consultation",
        priority: "normal",
        lifecycle: "closed",
        registrationOrigin: "direct",
        slotAt: "2026-10-12T08:00:00Z",
        source: "walk-in",
        sourceNameAr: "تسجيل مباشر",
        sourceNameEn: "Direct Reception",
        paymentMode: "later",
        roomSessions: [
          {
            enteredAt: "2026-10-12T08:00:11Z",
            exitedAt: "2026-10-12T08:15:11Z",
          },
        ],
        chiefComplaint: "Synthetic complaint",
        notes: "Private visit note",
        doctorNote: "Private doctor note",
        observations: { weight: { value: 12 } },
        visitDate: "2026-10-12",
      },
      {
        id: "older",
        patientId: child.id,
        patientName: child.name,
        bookingOrder: 42,
        registrationOrigin: "booking",
        bookingCreatedAt: "2026-09-30T13:00:00Z",
        arrivedAt: "2026-10-01T08:00:00Z",
        roomSessions: [
          {
            enteredAt: "2026-10-01T08:15:00Z",
            exitedAt: "2026-10-01T08:30:00Z",
          },
        ],
        visitDate: "2026-10-01",
      },
      {
        id: "archived",
        patientId: child.id,
        patientName: child.name,
        bookingOrder: 31,
        visitType: "consultation",
        priority: "urgent",
        status: "post_consultation",
        arrivedAt: "2026-09-01T08:00:00Z",
        consultationStartedAt: "2026-09-01T08:05:00Z",
        consultationEndedAt: "2026-09-01T08:30:00Z",
        visitDate: "2026-09-01",
      },
      {
        id: "second",
        patientId: "second-child",
        patientName: "Second Child",
        bookingOrder: 77,
        visitDate: "2026-10-08",
      },
    ];
    await page.setViewportSize({ width: ar ? 390 : 1280, height: 900 });
    await guardianWorkspaceFixture(page, { lang, twoChildren: true });
    await page.route("**/api/v1/guardian/visits?**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const results = summaries.filter(
        (visit) =>
          visit.patientId === params.get("patientId") &&
          (!params.has("id") || visit.id === params.get("id")),
      );
      const offset = Number(params.get("offset") || 0);
      const limit = 2;
      await route.fulfill({
        json: { data: results.slice(offset, offset + limit) },
        headers: {
          "X-Has-More": String(offset + limit < results.length),
          "X-Page-Limit": String(limit),
        },
      });
    });
    await page.goto("/guardian/visits");

    const tables = page.getByRole("table", {
      name: ar ? /^بيانات الزيارة/ : /^Visit Details/,
    });
    const summary = page.getByRole("region", {
      name: ar ? "ملخص الزيارة" : "Visit Summary",
    });
    await expect(tables).toHaveCount(2);
    // The visits pager keeps the square arrows of the other lists: compact
    // on desktop, full tap targets on phones (touch-admin.css).
    const pagerArrows = page.locator(".reception-pagination button");
    await expect(pagerArrows).toHaveCount(2);
    const arrowSize = ar ? 44 : 28;
    for (const arrow of await pagerArrows.all()) {
      const box = (await arrow.boundingBox())!;
      expect(box.width).toBeCloseTo(arrowSize, 0);
      expect(box.height).toBeCloseTo(arrowSize, 0);
    }
    const newest = tables.first();
    await expect(newest.getByRole("rowheader")).toHaveText(
      ar
        ? [
            "نوع الزيارة",
            "أولوية الزيارة",
            "المصدر",
            "طريقة الدفع",
            "وقت التسجيل",
            "الشكوى",
          ]
        : [
            "Visit Type",
            "Visit Priority",
            "Source",
            "Payment Method",
            "Registration Time",
            "Complaint",
          ],
    );
    await expect(
      newest.locator('time[datetime="2026-10-12T08:00:00Z"]'),
    ).toBeVisible();
    for (const value of [
      "Synthetic complaint",
      ar ? "تسجيل مباشر" : "Direct Reception",
      ar ? "غير مدفوع" : "Unpaid",
    ])
      await expect(
        newest.getByRole("cell", { name: value, exact: true }),
      ).toBeVisible();
    await expect(
      newest.getByText(
        /Private visit note|Private doctor note|القياسات والعلامات الحيوية|Measurements and Vital Signs/,
      ),
    ).toHaveCount(0);
    await expect(tables.last().getByRole("rowheader")).toHaveText(
      ar ? ["وقت الحجز", "وقت الحضور"] : ["Booking Time", "Arrival Time"],
    );
    const first = (await tables.first().boundingBox())!;
    const second = (await tables.last().boundingBox())!;
    expect(second.y).toBeGreaterThan(first.y + first.height);
    expect(first.width).toBe(second.width);
    const next = page
      .getByRole("navigation", { name: ar ? "ترقيم الصفحات" : "Pagination" })
      .getByRole("button")
      .last();
    await next.click();
    await expect(tables).toHaveAccessibleName(
      ar ? "بيانات الزيارة · 2026/09/01" : "Visit Details · 01/09/2026",
    );
    await expect(tables.getByText("Synthetic complaint")).toHaveCount(0);

    await page
      .getByRole("button", { name: ar ? /^تفاصيل زيارة / : /^Visit Details / })
      .click();
    await expect(summary.getByText(child.name, { exact: true })).toBeVisible();
    // Date, visit type and priority read as tags beside the child's name.
    await expect(summary.locator(".guardian-booking-tag")).toHaveText([
      ar ? "2026/09/01" : "01/09/2026",
      ar ? "كشف" : "Consultation",
      ar ? "عاجلة" : "Urgent",
    ]);
    await expect(
      summary.locator(".guardian-visit-priority[data-tone='urgent']"),
    ).toBeVisible();
    await expect(summary.locator(".badge, dl")).toHaveCount(0);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await summary.evaluate((card) => card.scrollWidth <= card.clientWidth),
      ).toBe(true);
    }
    await page
      .getByRole("button", { name: ar ? "كل الزيارات" : "All Visits" })
      .click();

    await page
      .getByRole("button", { name: "Second Child", exact: true })
      .click();
    await expect(tables).toHaveCount(1);
    await expect(tables).toHaveAccessibleName(
      ar ? "بيانات الزيارة · 2026/10/08" : "Visit Details · 08/10/2026",
    );
    await expect(tables.getByText("Synthetic complaint")).toHaveCount(0);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} verified guardian sees received results without approval`, async ({
    page,
  }) => {
    await portal(page, { lang });
    const calls: string[] = [];
    await page.route("**/api/v1/guardian/visits?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "visit-b",
              patientId: child.id,
              visitDate: "2026-11-10",
              status: "completed",
            },
            {
              id: "visit-a",
              patientId: child.id,
              visitDate: "2026-11-01",
              status: "completed",
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/guardian/test-orders?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "received-cbc",
              patientId: child.id,
              visitId: "visit-a",
              // Captured in the later visit, where the history lists results.
              resultVisitId: "visit-b",
              name: "Synthetic CBC",
              status: "resulted",
              version: 3,
              result: { text: "Received result immediately available" },
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/guardian/attachments?*", (route) => {
      calls.push(new URL(route.request().url()).pathname);
      return route.fulfill({
        json: {
          data: [
            {
              id: "result-file",
              patientId: child.id,
              testOrderId: "received-cbc",
              name: "CBC-report.pdf",
            },
          ],
        },
      });
    });
    await page.goto("/guardian/children");
    await page
      .getByRole("button", {
        name:
          lang === "ar"
            ? "السجلات الطبية للمريض Synthetic Child"
            : "Medical Records for Synthetic Child",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("button", {
        name: /Sign record|Review and approve|توقيع السجل|اعتماد النتيجة/,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الفحوصات" : "Tests",
        exact: true,
      })
      .click();
    // Results are listed collapsed in the visit that captured them.
    await page.locator("summary").filter({ hasText: "Synthetic CBC" }).click();
    await expect(
      page.getByText("Received result immediately available", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("CBC-report.pdf", { exact: true }),
    ).toBeVisible();
    expect(calls).toContain("/api/v1/guardian/attachments");
  });
}

const child = {
  id: "synthetic-child",
  name: "Synthetic Child",
  nationalId: "30000000000000",
  dob: "2023-05-02",
  gender: "female",
  phone: "+201000000001",
  address: "Synthetic address",
  relationship: "parent",
  version: 1,
};
const request = {
  id: "synthetic-request",
  name: "Pending Child",
  dob: "2024-02-02",
  gender: "male",
  relationship: "parent",
  status: "pending",
};

async function portal(
  page: Page,
  options: {
    lang?: "ar" | "en";
    path?: string;
    authenticated?: boolean;
    empty?: boolean;
    childrenError?: boolean;
    more?: boolean;
    twoChildren?: boolean;
    twoAppointments?: boolean;
    mustChangePassword?: boolean;
    policiesAcknowledged?: boolean;
    clinicInfo?: boolean;
  } = {},
) {
  await serveRegistrationBuild(page);
  // At this UTC time the clinic's Cairo calendar is already October 12.
  await page.clock.install({ time: new Date("2026-10-11T22:00:00Z") });
  await page.addInitScript((lang) => {
    localStorage.setItem("praxisrx-language", lang);
    localStorage.setItem("praxisrx-theme", "light");
  }, options.lang || "en");
  const appointments = [
    {
      id: "today-appointment",
      patientId: child.id,
      patientName: child.name,
      startAt: "2026-10-12T10:00:00Z",
      endAt: "2026-10-12T10:20:00Z",
      visitType: "consultation",
      priority: "normal",
      status: "scheduled",
      priceMinor: 20000,
      version: 1,
    },
  ];
  const confirmedBooking = {
    ...appointments[0],
    id: "today-confirmed-booking",
    bookingDay: "2026-10-12",
    bookingOrder: 2,
    priority: "urgent",
  };
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    let data: unknown;
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic") {
      data = {
        guardianPortalEnabled: true,
        clinic: {
          nameAr: "عيادة اصطناعية للأطفال",
          nameEn: "Synthetic children's clinic",
          specialtyAr: "طب الأطفال",
          specialtyEn: "Pediatrics",
          phone: "+201000000001",
          address: "Synthetic street",
          ...(options.clinicInfo
            ? {
                emails: [
                  "care@synthetic-clinic.test",
                  "office@synthetic-clinic.test",
                ],
                mapsUrl: "https://maps.example.test/clinic",
                services: [
                  {
                    id: "s1",
                    nameAr: "متابعة النمو",
                    nameEn: "Growth Follow-Up",
                    enabled: true,
                  },
                  {
                    id: "s2",
                    nameAr: "التطعيمات",
                    nameEn: "Vaccinations",
                    enabled: true,
                  },
                  {
                    id: "s3",
                    nameAr: "خدمة متوقفة",
                    nameEn: "Disabled Service",
                    enabled: false,
                  },
                ],
              }
            : {}),
        },
        schedule: options.clinicInfo
          ? {
              weeklyHours: [
                { day: 6, opens: "05:06", closes: "10:06" },
                { day: 0, opens: "01:01", closes: "08:02" },
                { day: 0, opens: "15:36", closes: "20:36" },
                ...[1, 2, 3, 4].map((day) => ({
                  day,
                  opens: "10:00",
                  closes: "18:00",
                })),
              ],
            }
          : {},
        policies: [],
        visitTypes: [
          {
            id: "consultation",
            nameAr: "كشف",
            nameEn: "Consultation",
            enabled: true,
            priceMinor: 20000,
          },
        ],
      };
    } else if (path.endsWith("/auth/me")) {
      if (options.authenticated === false) {
        await route.fulfill({
          status: 401,
          json: { error: { code: "unauthorized", message: "Sign In" } },
        });
        return;
      }
      data = {
        actor: {
          id: "synthetic-guardian",
          portal: "guardian",
          name: "Synthetic Guardian",
          permissions: [],
          mustChangePassword: options.mustChangePassword || false,
        },
        csrf: "synthetic-csrf",
        policiesAcknowledged: options.policiesAcknowledged ?? true,
      };
    } else if (path === "/guardian/children") {
      if (options.childrenError) {
        await route.fulfill({
          status: 503,
          json: {
            error: { code: "unavailable", message: "Children unavailable" },
          },
        });
        return;
      }
      const continuation = Number(url.searchParams.get("offset") || 0) > 0;
      data = {
        patients: options.empty
          ? []
          : continuation
            ? [{ ...child, id: "second-child", name: "Second Child" }]
            : options.twoChildren
              ? [child, { ...child, id: "second-child", name: "Second Child" }]
              : [child],
        requests: options.empty || continuation ? [] : [request],
        patientsHasMore: !!options.more && !continuation,
        requestsHasMore: false,
      };
      await route.fulfill({
        json: { data },
        headers: {
          "X-Has-More": String(!!options.more && !continuation),
          "X-Page-Limit": "25",
          "X-Page-Offset": continuation ? "25" : "0",
        },
      });
      return;
    } else if (path === "/guardian/booking-requests") {
      data = options.empty
        ? []
        : [
            {
              id: "synthetic-booking-request",
              patientId: child.id,
              patientName: child.name,
              guardianId: "synthetic-guardian",
              startAt: "2026-10-13T10:00:00Z",
              visitType: "consultation",
              priority: "normal",
              chiefComplaint: "",
              notes: "",
              status: "pending",
              effectiveStatus: "pending",
              version: 1,
            },
          ];
    } else if (path === "/guardian/appointments") {
      data =
        options.empty || url.searchParams.get("day") !== "2026-10-12"
          ? []
          : options.twoAppointments
            ? [confirmedBooking, ...appointments]
            : appointments;
    } else if (path === "/guardian/financial-summary") {
      data = {
        chargesMinor: 20000,
        receiptsMinor: 10000,
        refundsMinor: 0,
        accountBalanceMinor: 10000,
        chargeOutstandingMinor: 10000,
        unallocatedCreditMinor: 0,
        asOf: "2026-10-12T08:00:00Z",
      };
    } else if (path === "/guardian/policies") data = { policies: [] };
    else if (path === "/guardian/clinical-profiles") data = {};
    else if (path === "/guardian/growth") data = {};
    else if (path === "/guardian/payment-channels") data = [];
    else if (path === "/guardian/profile")
      data = { name: "Synthetic Guardian" };
    else if (path.startsWith("/guardian/")) data = [];
    else {
      await route.fulfill({
        status: 404,
        json: {
          error: { code: "not_found", message: "Unexpected fixture route" },
        },
      });
      return;
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto(options.path || "/guardian");
}

test("guardian home shows verified children, no addition requests and actual Cairo-day appointments", async ({
  page,
}, testInfo) => {
  const appointmentsRequest = page.waitForRequest((request) =>
    new URL(request.url()).pathname.endsWith("/guardian/appointments"),
  );
  await portal(page);
  expect(
    new URL((await appointmentsRequest).url()).searchParams.get("bookingsOnly"),
  ).toBe("true");
  const home = page.locator(".guardian-home");
  await expect(
    home.getByRole("heading", {
      name: "Booking Requests Awaiting Review",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    home.getByText("1 booking request awaiting reception approval", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    home.getByText("Synthetic Guardian", { exact: false }),
  ).toBeVisible();
  await expect(
    home
      .locator(".guardian-child-card")
      .getByRole("heading", { name: "Synthetic Child", exact: true }),
  ).toBeVisible();
  // Addition requests no longer exist, even if an old one is returned.
  await expect(home.getByText("Pending Child", { exact: true })).toHaveCount(0);
  await expect(
    home.getByRole("heading", { name: "Today’s Appointments", exact: true }),
  ).toBeVisible();
  await expect(home.getByText("Consultation", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: `../.local/portal-workspaces/guardian-home-en-${testInfo.project.name}.png`,
    fullPage: true,
  });
  // Home patient cards are summaries only; actions live on the Patients page.
  await expect(
    home.locator(".guardian-child-card").getByRole("button"),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`today's appointment cards fill their own row on desktop and mobile (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await portal(page, { lang, twoAppointments: true });
    const list = page.locator(".guardian-today-list");
    const cards = list.getByRole("article");
    await expect(cards).toHaveCount(2);
    const tags = cards.first().locator(".guardian-booking-tag");
    await expect(tags).toHaveText(
      lang === "ar" ? ["كشف", "عاجلة"] : ["Consultation", "Urgent"],
    );
    await expect(tags.locator("svg")).toHaveCount(2);
    await expect(tags.first()).toHaveCSS("border-radius", "999px");
    const normalPriority = cards.last().locator('[data-tone="normal"]');
    await expect(normalPriority).toHaveText(lang === "ar" ? "عادية" : "Normal");
    await expect(normalPriority.locator("svg")).toBeVisible();
    const timedSlot = cards.last().locator('[data-tone="position"]');
    await expect(timedSlot.locator("svg")).toBeVisible();
    await expect(timedSlot.locator("bdi")).not.toBeEmpty();
    await expect(list.locator('[data-field="nationalId"], .badge')).toHaveCount(
      0,
    );

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const geometry = await list.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const cards = [...element.querySelectorAll("article")];
        const [first, second] = cards.map((card) =>
          card.getBoundingClientRect(),
        );
        return {
          sideBySide: cards.every((card) => {
            const name = card.querySelector("h3")!.getBoundingClientRect();
            const badges = card
              .querySelector(".guardian-booking-tags")!
              .getBoundingClientRect();
            const nameCenter = name.top + name.height / 2;
            const badgesCenter = badges.top + badges.height / 2;
            return (
              (name.right < badges.left || badges.right < name.left) &&
              Math.abs(nameCenter - badgesCenter) < 1
            );
          }),
          badgesAtOppositeEdge: cards.every((card) => {
            const group = card.querySelector(".guardian-booking-tags")!;
            const groupBounds = group.getBoundingClientRect();
            const badges = [...group.children].map((badge) =>
              badge.getBoundingClientRect(),
            );
            const left = Math.min(...badges.map((badge) => badge.left));
            const right = Math.max(...badges.map((badge) => badge.right));
            const gap =
              getComputedStyle(card).direction === "rtl"
                ? left - groupBounds.left
                : groupBounds.right - right;
            return Math.abs(gap) < 1;
          }),
          leftOffsets: [first.left - bounds.left, second.left - bounds.left],
          rightOffsets: [
            first.right - bounds.right,
            second.right - bounds.right,
          ],
          gap: second.top - first.bottom,
          overflow: element.scrollWidth - element.clientWidth,
        };
      });
      for (const offset of [
        ...geometry.leftOffsets,
        ...geometry.rightOffsets,
      ]) {
        expect(Math.abs(offset)).toBeLessThan(1);
      }
      expect(geometry.gap).toBeGreaterThan(0);
      expect(geometry.overflow).toBe(0);
      if (width === 390) {
        // Badges that do not fit beside the name follow below it on a phone.
        const last = cards.last();
        const name = (await last.locator("h3").boundingBox())!;
        const badges = (await last
          .locator(".guardian-booking-tags")
          .boundingBox())!;
        expect(badges.y).toBeGreaterThanOrEqual(name.y + name.height);
        continue;
      }
      expect(geometry.sideBySide).toBe(true);
      expect(geometry.badgesAtOppositeEdge).toBe(true);
    }
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} guardian clinic hours start on Sunday and align split periods`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await portal(page, { lang, clinicInfo: true });
    const schedule = page.locator(".guardian-hours-list");
    const days = schedule.locator("dt");
    await expect(days.first()).toHaveText(lang === "ar" ? "الأحد" : "Sunday");
    await expect(days.last()).toHaveText(lang === "ar" ? "السبت" : "Saturday");
    const periods = schedule.locator(".clinic-period");
    await expect(periods).toHaveCount(7);
    await page.evaluate(() => document.fonts.ready);

    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const times = await periods.evaluateAll((ranges) =>
        ranges.map((range) => {
          const [opening, closing] = Array.from(range.children, (time) =>
            time.getBoundingClientRect(),
          );
          const row = range.closest("dl > div")!;
          const day = row.querySelector("dt")!.getBoundingClientRect();
          const rtl = getComputedStyle(range).direction === "rtl";
          return {
            start: rtl ? opening.right : opening.left,
            end: rtl ? closing.left : closing.right,
            fitsWithinRow:
              row.scrollWidth === row.clientWidth &&
              (rtl
                ? closing.right < opening.left && opening.right < day.left
                : opening.right < closing.left && day.right < opening.left),
            top: opening.top,
          };
        }),
      );
      for (const time of times) {
        expect(time.start).toBeCloseTo(times[0].start, 0);
        expect(time.end).toBeCloseTo(times[0].end, 0);
        expect(time.fitsWithinRow).toBe(true);
      }
      expect(times[1].top).toBeGreaterThan(times[0].top);
    }
  });
}

test("guardian home shows the clinic week, services and child facts, and the menu offers the clinic email", async ({
  page,
}) => {
  await portal(page, { clinicInfo: true });
  const home = page.locator(".guardian-home");
  const hours = home.locator(".guardian-clinic-hours");
  await expect(
    hours.getByRole("heading", { name: "Clinic Hours", exact: true }),
  ).toBeVisible();
  // The fixture clock is Monday 12 October in Cairo, just after midnight.
  await expect(hours.locator("[data-today]")).toContainText("Monday");
  await expect(hours.locator("[data-today]")).toContainText("10:00 AM");
  await expect(hours.getByText("Closed Now", { exact: true })).toBeVisible();
  await expect(
    hours.locator("div").filter({ hasText: "Friday" }).locator("dd"),
  ).toHaveText("Closed");
  const services = home.locator(".guardian-clinic-services");
  await expect(services.getByText("Growth Follow-Up")).toBeVisible();
  await expect(services.getByText("Disabled Service")).toHaveCount(0);
  // Visit types and prices belong to booking, not to the services list.
  await expect(services.getByText("Consultation")).toHaveCount(0);
  // The services card lists services only; booking lives on its own page.
  await expect(services.getByRole("button")).toHaveCount(0);
  const card = home.locator(".guardian-child-card");
  await expect(card.locator('[data-field="gender"] dd')).toHaveText("Female");
  await expect(card.locator('[data-field="relationship"] dd')).toHaveText(
    "Parent",
  );
  await expect(card.locator('[data-field="age"] dd')).toHaveText(
    "3 years 5 months",
  );
  // Every clinic email is listed, and the map link sits under the address.
  await expect(home.locator(".guardian-help .clinic-email a")).toHaveText([
    /care@synthetic-clinic\.test/,
    /office@synthetic-clinic\.test/,
  ]);
  await expect(
    home.locator(".guardian-help .clinic-address + .clinic-map-link"),
  ).toBeVisible();
  await expect(
    page.locator(".family-menu-clinic").getByRole("link", { name: "Email" }),
  ).toHaveAttribute("href", "mailto:care@synthetic-clinic.test");
  await home.getByRole("button", { name: "Linked Patients: 1" }).click();
  await expect(page).toHaveURL(/\/guardian\/children$/);
});

test("Back and Forward restore the child selected for each guardian records entry", async ({
  page,
}) => {
  await portal(page, { twoChildren: true, path: "/guardian/children" });
  const cards = page.locator(".guardian-children");
  const patient = page.locator(".guardian-patient-summary");
  await cards
    .getByRole("button", {
      name: "Medical Records for Synthetic Child",
      exact: true,
    })
    .click();
  await expect(patient).toContainText("Synthetic Child");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: "Patients", exact: true })
    .click();
  await cards
    .getByRole("button", {
      name: "Medical Records for Second Child",
      exact: true,
    })
    .click();
  await expect(patient).toContainText("Second Child");

  await page.goBack();
  await expect(page).toHaveURL(/\/guardian\/children$/);
  await expect(cards).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/guardian\/records$/);
  await expect(patient).toContainText("Synthetic Child");

  await page.goForward();
  await expect(page).toHaveURL(/\/guardian\/children$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/guardian\/records$/);
  await expect(patient).toContainText("Second Child");
});

test("guardian medical records show only clinic vaccinations for the selected child", async ({
  page,
}) => {
  test.slow();
  await guardianWorkspaceFixture(page, {
    path: "/guardian/children",
    twoChildren: true,
  });
  const outsideVaccinations = [
    {
      id: "outside-legacy-dose",
      kind: "vaccination",
      body: {
        vaccineName: "Outside Legacy Vaccine",
        administrationLocation: "outside",
      },
    },
    {
      id: "historical-dose",
      kind: "vaccination_history",
      body: { vaccineName: "Previously Received Vaccine" },
    },
  ];
  await page.route("**/api/v1/guardian/records?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("kind") === "vaccination,vaccination_administration") {
      await route.fulfill({
        json: {
          data:
            query.get("patientId") === "synthetic-child"
              ? [
                  {
                    id: "clinic-dose",
                    kind: "vaccination_administration",
                    createdAt: "2026-10-10T10:00:00Z",
                    body: {
                      vaccineName: "Synthetic Vaccine",
                      doseLabel: "Dose 1",
                      administeredDate: "2026-10-10",
                      answers: {
                        vaccineType: "Synthetic Brand",
                        lotNumber: "LOT-123",
                      },
                    },
                  },
                  {
                    id: "legacy-dose",
                    kind: "vaccination",
                    body: {
                      vaccineName: "Legacy Clinic Vaccine",
                      lotNumber: "LOT-456",
                    },
                  },
                  ...outsideVaccinations,
                ]
              : outsideVaccinations,
        },
      });
    } else await route.fallback();
  });

  const care = page.getByRole("navigation", { name: "Patient Care Sections" });
  const vaccination = care.getByRole("button", {
    name: "Vaccination",
    exact: true,
  });
  await page
    .getByRole("button", { name: "Medical Records for Synthetic Child" })
    .click();
  await vaccination.click();
  await expect(
    page.getByRole("heading", { name: "Synthetic Vaccine", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Legacy Clinic Vaccine", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic Brand", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("LOT-123", { exact: true })).toBeVisible();
  await expect(page.getByText("LOT-456", { exact: true })).toBeVisible();
  const timeline = page.getByRole("list", { name: "Visit Timeline" });
  const entries = timeline.getByRole("listitem");
  await expect(entries).toHaveCount(2);
  await expect(
    entries
      .first()
      .locator('.clinical-history-date time[datetime="2026-10-10"]'),
  ).toBeVisible();
  await expect(entries.first().locator("time")).toHaveCount(1);
  await expect(
    timeline.getByRole("heading", { name: "Visit Vaccine Administration" }),
  ).toHaveCount(0);
  const administration = timeline.locator(
    ".clinical-summary-vaccination-details",
  );
  await expect(administration.first().locator("dl")).toHaveCSS(
    "display",
    "grid",
  );
  await expect(administration.first().locator("dd").first()).toHaveCSS(
    "border-top-style",
    "solid",
  );
  await expect(timeline.locator("dt")).toHaveText([
    "Vaccine",
    "Dose",
    "Target Age",
    "Vaccine Type",
    "Lot Number",
    "Vaccine",
    "Dose",
    "Target Age",
    "Vaccine Type",
    "Lot Number",
  ]);
  await expect(
    timeline.locator(".vaccination-record-section-title"),
  ).toHaveText([
    "Dose Details",
    "Administration Details",
    "Dose Details",
    "Administration Details",
  ]);
  for (const { body } of outsideVaccinations) {
    await expect(page.getByText(body.vaccineName, { exact: true })).toHaveCount(
      0,
    );
  }
  await page.getByRole("button", { name: "Change Patient" }).click();
  await page
    .getByRole("button", { name: "Medical Records for Second Child" })
    .click();
  await vaccination.click();
  await expect(
    page.getByText(
      "No in-clinic vaccinations have been recorded for this patient.",
    ),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    page.getByText("Synthetic Vaccine", { exact: true }),
  ).toHaveCount(0);
});

test("accounts page can be scoped to the selected child", async ({ page }) => {
  await portal(page, { path: "/guardian/finance" });
  await page
    .getByLabel("Patient", { exact: true })
    .selectOption("synthetic-child");
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(
    "synthetic-child",
  );
  await expect(
    page.getByText("100.00", { exact: false }).first(),
  ).toBeVisible();
});

test("new guardian sees an actionable child verification state", async ({
  page,
}) => {
  await portal(page, { empty: true });
  const home = page.locator(".guardian-home");
  await expect(
    home.locator(".guardian-start").getByRole("heading", {
      name: "No patients are linked to your account yet.",
      exact: true,
    }),
  ).toBeVisible();
  // The clinic links children after in-person verification; there is no
  // request to send.
  await expect(home.locator(".guardian-start")).toContainText(
    "The clinic team links your children to your account",
  );
  await expect(
    home.getByRole("button", { name: "Request Patient Registration" }),
  ).toHaveCount(0);
});

test("guardian home offers continued child results without claiming a complete count", async ({
  page,
}) => {
  await portal(page, { more: true });
  const home = page.locator(".guardian-home");
  await home
    .getByRole("button", { name: "Load More Patients", exact: true })
    .click();
  await expect(
    home.getByRole("heading", { name: "Second Child", exact: true }),
  ).toBeVisible();
  await expect(
    home
      .locator(".guardian-child-card")
      .getByRole("heading", { name: "Synthetic Child", exact: true }),
  ).toBeVisible();
});

test("child loading errors remain visible and retain independent appointment results", async ({
  page,
}) => {
  await portal(page, { childrenError: true });
  const home = page.locator(".guardian-home");
  await expect(home.getByRole("alert")).toContainText("Children unavailable");
  await expect(home.getByText("Consultation", { exact: true })).toBeVisible();
  await expect(
    home.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
});

test("Arabic guardian home keeps child actions accessible within a narrow viewport", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await portal(page, { lang: "ar" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const home = page.locator(".guardian-home");
  await expect(
    home.locator(".guardian-child-card").getByText("Synthetic Child", {
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: `../.local/portal-workspaces/guardian-home-ar-mobile-${testInfo.project.name}.png`,
    fullPage: true,
  });
  if (testInfo.project.name === "chromium")
    await page.screenshot({
      path: "test-results/guardian-preview/home-ar-mobile.png",
      fullPage: true,
    });
});

for (const area of ["guardian", "staff"] as const) {
  test(`${area} login presents the portal-specific entry while retaining accessible credentials`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await portal(page, { lang: "ar", path: "/" + area, authenticated: false });
    await expect(page.locator(".portal-entry")).toBeVisible();
    await expect(
      page.getByLabel("اسم المستخدم", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("كلمة المرور", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "تسجيل الدخول", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "إنشاء حساب ولي أمر", exact: true }),
    ).toHaveCount(area === "guardian" ? 1 : 0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: `../.local/portal-workspaces/${area}-entry-ar-mobile-${testInfo.project.name}.png`,
      fullPage: true,
    });
    if (testInfo.project.name === "chromium")
      await page.screenshot({
        path: `test-results/guardian-preview/${area}-entry-ar-mobile.png`,
        fullPage: true,
      });
  });
}

test("guardian home stays behind the temporary-password gate", async ({
  page,
}) => {
  await portal(page, { mustChangePassword: true });
  await expect(page.getByLabel("New Password", { exact: true })).toBeVisible();
  await expect(page.locator(".guardian-home")).toHaveCount(0);
});

test("registration Back returns to guardian sign-in and allows starting again", async ({
  page,
}) => {
  await portal(page, { authenticated: false });
  await page
    .getByRole("button", { name: "Create Guardian Account", exact: true })
    .click();
  const registration = page.locator(".guardian-signup");
  await expect(
    registration.getByLabel("Full Name", { exact: true }),
  ).toBeVisible();
  // Sign-up replaces only the sign-in card; the portal page stays.
  await expect(page.locator(".portal-entry-story")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await registration
    .getByRole("button", { name: "Back to Sign In", exact: true })
    .click();
  await expect(page.locator(".portal-entry-guardian")).toBeVisible();
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Create Guardian Account", exact: true })
    .click();
  await expect(
    registration.getByLabel("Full Name", { exact: true }),
  ).toBeVisible();
});

test("guardian home stays behind the current-policy gate", async ({ page }) => {
  await portal(page, { policiesAcknowledged: false });
  await expect(
    page.getByRole("heading", {
      name: "Review Current Clinic Policies",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".guardian-home")).toHaveCount(0);
});
