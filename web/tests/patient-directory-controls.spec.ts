import {
  expect,
  test,
  type Page,
  type Locator,
  type Route,
} from "@playwright/test";
import {
  defaultIntakeSettings,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

function directoryFixtureReply(
  route: Route,
  response: Parameters<Route["fulfill"]>[0],
) {
  if (
    route.request().url().includes("/staff/patient-visit-history?") &&
    response?.json
  ) {
    const data = response.json.data;
    if (Array.isArray(data))
      response = {
        ...response,
        json: {
          data: {
            items: data.map((row) => ({ ...row, kind: "visit" })),
            counts: { all: data.length },
          },
        },
      };
    else if (data && typeof data.count === "number")
      response = {
        ...response,
        json: { data: { items: [], counts: { all: data.count } } },
      };
  }
  return route.fulfill(response);
}

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} patient directory combines seven arrivals and four bookings at ${width}px`, async ({
      page,
    }) => {
      await directory(page, lang, width, ["patients.read"], "direct", {
        role: width === 390 ? "doctor" : "assistant",
        applicationScopes: {
          [`${width === 390 ? "doctor" : "reception"}/patients`]: {
            patients: 1,
          },
        },
      });
      const items = Array.from({ length: 11 }, (_, i) => ({
        id: `history-${i}`,
        kind: i < 7 ? "visit" : "appointment",
        patientId: "directory-patient",
        status: i < 7 ? "completed" : "scheduled",
        createdAt: "2026-10-01T08:00:00Z",
        startAt: "2026-11-15T08:00:00Z",
        visitType: "exam",
        priority: "normal",
        registrationOrigin: "direct",
        slotAt: "2026-10-01T08:00:00Z",
      }));
      await page.route("**/api/v1/staff/patient-visit-history?**", (route) => {
        const q = new URL(route.request().url()).searchParams;
        expect(q.get("context")).toBe("directory");
        expect(route.request().headers()["x-praxisrx-application"]).toBe(
          `${width === 390 ? "doctor" : "reception"}/patients`,
        );
        const offset = Number(q.get("offset") || 0),
          limit = Math.min(3, Number(q.get("limit") || 100));
        return directoryFixtureReply(route, {
          json: {
            data: {
              items: items.slice(offset, offset + limit),
              counts: { all: 11, visit: 7, appointment: 4 },
            },
          },
          headers: {
            "X-Has-More": String(offset + limit < items.length),
            "X-Page-Limit": String(limit),
          },
        });
      });
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const tab = page.getByRole("button", {
        name: lang === "ar" ? "الزيارات" : "Visits",
        exact: true,
      });
      await expect(tab.locator(".patient-profile-visit-count")).toHaveText(
        "11",
      );
      await tab.click();
      const list = page.locator(".patient-directory-visit-list");
      await expect(list.locator("table")).toHaveCount(11);
      await expect(
        list.getByRole("table", {
          name: /Booked Visit Details|بيانات الزيارة المحجوزة/,
        }),
      ).toHaveCount(4);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} linked guardians open from the patient directory without selecting its row at ${width}px`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      const f = await directory(
        page,
        lang,
        width,
        ["patients.read"],
        "direct",
        {
          role: width === 390 ? "doctor" : "assistant",
          linkedGuardians: [
            {
              name: "Linked mother",
              relationship: "Mother",
              phone: "01012345678",
              address: "A long guardian address ".repeat(8),
            },
            {
              name: "Linked father",
              relationship: "Father",
              phone: "",
              address: "",
            },
          ],
        },
      );
      const root = page.locator(".patient-directory");
      await expect(
        root.getByRole("columnheader", {
          name: ar ? "أولياء الأمور" : "Guardians",
          exact: true,
        }),
      ).toBeVisible();
      const trigger = root.getByRole("button", {
        name: `${ar ? "عرض أولياء الأمور" : "View Guardians"}: Directory patient`,
        exact: true,
      });
      await expect(trigger).toBeVisible();
      expect(
        f.apiReads.filter((path) =>
          path.endsWith("/patients/directory-patient"),
        ),
      ).toHaveLength(0);
      await trigger.focus();
      await trigger.press("Enter");
      const dialog = page.getByRole("dialog", {
        name: ar ? "أولياء الأمور" : "Guardians",
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("columnheader")).toHaveText(
        ar
          ? ["الاسم", "صلة القرابة", "الهاتف", "العنوان"]
          : ["Name", "Relationship", "Phone", "Address"],
      );
      await expect(dialog.locator("tbody tr")).toHaveCount(2);
      await expect(dialog.locator("tbody tr").first()).toContainText(
        "Linked mother",
      );
      await expect(
        dialog.locator("tbody tr").first().locator("td").nth(2),
      ).toHaveText("01012345678");
      await expect(
        dialog.locator("tbody tr").last().locator("td").nth(3),
      ).toHaveText("—");
      await expect(dialog).not.toContainText("Patient father");
      await expect(page.locator(".patient-profile")).toHaveCount(0);
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      await dialog.screenshot({
        path: test.info().outputPath("linked-guardians.png"),
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(
        f.apiReads.some((path) => /\/staff\/(guardians|bindings)/.test(path)),
      ).toBe(false);
      expect(f.writes).toEqual([]);
    });

test("guardian details offer retry after a read failure and reflect a removed link", async ({
  page,
}) => {
  await directory(page, "en", 1440, ["patients.read"], "direct", {
    linkedGuardians: [
      {
        name: "Previously linked guardian",
        relationship: "Parent",
        phone: "01012345678",
        address: "Address",
      },
    ],
  });
  let reads = 0;
  await page.route("**/api/v1/staff/patients/directory-patient", (route) => {
    reads++;
    return reads === 1
      ? directoryFixtureReply(route, {
          status: 503,
          json: {
            error: {
              code: "unavailable",
              message: "Guardian details unavailable",
            },
          },
        })
      : directoryFixtureReply(route, {
          headers: { "X-Has-More": "true" },
          json: {
            data: {
              id: "directory-patient",
              name: "Directory patient",
              linkedGuardians: [],
            },
          },
        });
  });
  await page
    .getByRole("button", {
      name: "View Guardians: Directory patient",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", { name: "Guardians", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Guardian details unavailable");
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog).toContainText(
    "No guardians are linked to this patient.",
  );
  await expect(dialog).not.toContainText("Previously linked guardian");
  await expect(dialog.locator("tbody tr")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Load More", exact: true }),
  ).toHaveCount(0);
});

test("manual patient contacts do not display a linked-guardian action", async ({
  page,
}) => {
  await directory(page, "en");
  await expect(
    page
      .locator(".patient-directory")
      .getByRole("button", { name: /View Guardians/ }),
  ).toHaveCount(0);
});

const visitValue = (table: Locator, label: string) =>
  table
    .getByRole("rowheader", { name: label, exact: true })
    .locator("xpath=following-sibling::td[1]");

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} previous visit details order timestamps, show booking creation and expand wrapped values at ${width}px`, async ({
      page,
    }, info) => {
      const ar = lang === "ar";
      await page.clock.setFixedTime(new Date("2026-10-01T11:00:00Z"));
      const fixture = await directory(page, lang, width, ["*"], "booking");
      const booked = {
        id: "detail-booked",
        registrationOrigin: "booking",
        appointmentId: "booking",
        bookingCreatedAt: "2026-09-28T06:00:00Z",
        bookingStartAt: "2026-10-01T08:30:00Z",
        arrivedAt: "2026-10-01T09:00:00Z",
        createdAt: "2026-10-01T09:00:00Z",
        visitType: "exam",
        priority: "normal",
        source: "phone",
        paymentMode: "cash",
        status: "in_room",
        lifecycle: "closed",
        closedAt: "2026-10-01T10:00:00Z",
        roomSessions: [{ enteredAt: "2026-10-01T09:10:00Z", exitedAt: null }],
        chiefComplaint: "A",
        notes: "B",
        doctorNote: "Review prior report",
        observations: { weight: { value: 20, unit: "kg" } },
      };
      const direct = {
        ...booked,
        id: "detail-direct",
        registrationOrigin: "direct",
        slotAt: "2026-10-01T08:45:00Z",
        status: "post_consultation",
        roomSessions: [
          {
            enteredAt: "2026-10-01T09:10:00Z",
            exitedAt: "2026-10-01T09:30:00Z",
          },
        ],
        chiefComplaint: "x".repeat(250),
        notes: "First line\nSecond line",
        doctorNote: "C",
      };
      await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
        directoryFixtureReply(route, {
          json: {
            data: [
              booked,
              direct,
              {
                ...booked,
                id: "detail-unknown",
                registrationOrigin: undefined,
              },
            ],
          },
        }),
      );
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: ar ? "الزيارات" : "Visits",
          exact: true,
        })
        .click();
      const tables = page.locator(".patient-directory-visit-list table");
      await expect(tables).toHaveCount(3);
      const table = tables.first();
      await expect(
        visitValue(table, ar ? "وقت الانتظار" : "Waiting Time"),
      ).toHaveText("00:10:00");
      await expect(
        visitValue(table, ar ? "وقت الكشف" : "Examination Time"),
      ).toHaveText("00:50:00");
      await expect(
        visitValue(table, ar ? "الخروج من الغرفة" : "Room Exit").locator(
          "time",
        ),
      ).toHaveAttribute("datetime", booked.closedAt);
      await expect(
        visitValue(table, ar ? "وقت الحجز" : "Booking Time").locator("time"),
      ).toHaveAttribute("datetime", booked.bookingCreatedAt);
      for (const index of [1, 2])
        await expect(
          tables.nth(index).getByRole("rowheader", {
            name: ar ? "وقت الحجز" : "Booking Time",
            exact: true,
          }),
        ).toHaveCount(0);
      await expect(
        visitValue(
          tables.nth(1),
          ar ? "الخروج من الغرفة" : "Room Exit",
        ).locator("time"),
      ).toHaveAttribute("datetime", "2026-10-01T09:30:00Z");
      await expect(
        visitValue(table, ar ? "الشكوى" : "Complaint"),
      ).toHaveAttribute("colspan", "1");
      await expect(
        visitValue(table, ar ? "ملاحظات الزيارة" : "Visit Notes"),
      ).toHaveAttribute("colspan", "1");
      await expect(
        visitValue(tables.nth(1), ar ? "الشكوى" : "Complaint"),
      ).toHaveAttribute("colspan", "3");
      await expect(
        visitValue(tables.nth(1), ar ? "ملاحظات الزيارة" : "Visit Notes"),
      ).toHaveAttribute("colspan", "3");
      await expect(
        visitValue(tables.nth(1), ar ? "ملاحظة للطبيب" : "Note to Doctor"),
      ).toHaveAttribute("colspan", "1");
      const doctor = visitValue(table, ar ? "ملاحظة للطبيب" : "Note to Doctor");
      for (const nextWidth of [1440, 390, 1440]) {
        await page.setViewportSize({ width: nextWidth, height: 1000 });
        await expect(doctor).toHaveAttribute(
          "colspan",
          nextWidth === 390 ? "3" : "1",
        );
      }
      await page.clock.setFixedTime(new Date("2026-10-01T12:00:00Z"));
      await expect(
        visitValue(table, ar ? "وقت الكشف" : "Examination Time"),
      ).toHaveText("00:50:00");
      await expect(
        table.locator("tbody").first().getByRole("rowheader"),
      ).toHaveText([
        ar ? "نوع الزيارة" : "Visit Type",
        ar ? "أولوية الزيارة" : "Visit Priority",
        ar ? "حالة الزيارة" : "Visit Status",
        ar ? "المصدر" : "Source",
        ar ? "طريقة الدفع" : "Payment Method",
        ar ? "وقت الحجز" : "Booking Time",
        ar ? "وقت الحضور" : "Arrival Time",
        ar ? "وقت الانتظار" : "Waiting Time",
        ar ? "دخول الغرفة" : "Room Entry",
        ar ? "الخروج من الغرفة" : "Room Exit",
        ar ? "وقت الكشف" : "Examination Time",
        ar ? "ملاحظات الزيارة" : "Visit Notes",
        ar ? "ملاحظة للطبيب" : "Note to Doctor",
        ar ? "الشكوى" : "Complaint",
      ]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`visit-details-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(fixture.writes).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const role of ["assistant", "doctor"] as const)
    for (const width of [390, 1440])
      test(`${lang} ${role} visits show all records and scroll by wheel without a scrollbar at ${width}px`, async ({
        page,
      }, testInfo) => {
        const fixture = await directory(page, lang, width, ["*"], "direct", {
          role,
          patientCount: width === 390 ? 2 : 14,
        });
        await expect(
          page.getByLabel(
            lang === "ar" ? "عدد المرضى المسجلين" : "Registered Patient Count",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          page.getByLabel(
            lang === "ar" ? "عدد المرضى المسجلين" : "Registered Patient Count",
            { exact: true },
          ),
        ).toHaveText(
          lang === "ar"
            ? width === 390
              ? "2 مرضى"
              : "14 مريض"
            : width === 390
              ? "2 patients"
              : "14 patients",
        );
        const visits = Array.from({ length: 17 }, (_, index) => ({
          id: `counted-visit-${index}`,
          patientId: "directory-patient",
          createdAt: "2026-10-01T09:00:00Z",
          slotAt: "2026-10-01T09:00:00Z",
          registrationOrigin: "direct",
          status: "completed",
          visitType: "exam",
          priority: "normal",
          notes: Array.from(
            { length: 6 },
            (_, line) => `${index + 1}: Visit note ${line + 1}`,
          ).join("\n"),
          observations: { weight: { value: 12.5, unit: "kg" } },
        }));
        await page.route(
          "**/api/v1/staff/patient-visit-history?**",
          (route) => {
            const query = new URL(route.request().url()).searchParams;
            if (query.get("view") === "count" || query.get("limit") === "1")
              return directoryFixtureReply(route, {
                json: {
                  data: {
                    count:
                      query.get("patientId") === "directory-patient" ? 17 : 0,
                  },
                },
              });
            const offset = Number(query.get("offset") || 0);
            const limit = Math.min(7, Number(query.get("limit") || 200));
            return directoryFixtureReply(route, {
              json: { data: visits.slice(offset, offset + limit) },
              headers: {
                "X-Has-More": String(offset + limit < visits.length),
                "X-Page-Limit": String(limit),
              },
            });
          },
        );
        await page.route(
          "**/api/v1/staff/patients/directory-patient-1",
          (route) =>
            directoryFixtureReply(route, {
              json: {
                data: {
                  id: "directory-patient-1",
                  name: "Directory patient 2",
                  patientNumber: "2047",
                  dob: "2023-05-01",
                  gender: "female",
                  phone: "01000000001",
                  contacts: [],
                  guardians: [],
                },
              },
            }),
        );
        await page
          .getByRole("button", { name: "Directory patient", exact: true })
          .click();
        const tab = page.getByRole("button", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        });
        await expect(tab.locator(".patient-profile-visit-count")).toHaveText(
          "17",
        );
        const countHeight = await tab
          .locator(".patient-profile-visit-count")
          .evaluate((element) => ({
            height: element.getBoundingClientRect().height,
            lineHeight: parseFloat(getComputedStyle(element).lineHeight),
          }));
        expect(countHeight.height).toBeLessThanOrEqual(
          Math.max(24, countHeight.lineHeight) + 1,
        );
        await tab.click();
        const list = page.locator(".patient-directory-visit-list");
        await expect(list.locator("table")).toHaveCount(17);
        await expect(tab.locator(".patient-profile-visit-count")).toHaveText(
          "17",
        );
        const scroll = await list.evaluate((element) => ({
          hidden: getComputedStyle(element).scrollbarWidth,
          gutter: element.offsetWidth - element.clientWidth,
          overflow: element.scrollHeight > element.clientHeight,
        }));
        expect(scroll.hidden).toBe("none");
        expect(scroll.gutter).toBeLessThanOrEqual(2);
        expect(scroll.overflow).toBe(true);
        await list.hover();
        await page.mouse.wheel(0, 400);
        await expect
          .poll(() => list.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        const profile = page.locator(".patient-profile");
        expect(
          await profile.evaluate(
            (element) => element.offsetWidth - element.clientWidth,
          ),
        ).toBeLessThanOrEqual(2);
        await profile.screenshot({
          path: testInfo.outputPath(`visit-count-${lang}-${role}-${width}.png`),
        });
        await expect(
          page.locator(".patient-directory-visits .reception-pagination"),
        ).toHaveCount(0);
        await page
          .getByRole("button", { name: "Directory patient 2", exact: true })
          .click();
        await expect(tab.locator(".patient-profile-visit-count")).toHaveText(
          "0",
        );
        expect(fixture.writes).toEqual([]);
      });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    for (const role of ["assistant", "doctor"] as const)
      test(`${lang} ${role} previous visit tables do not overlap with multiline notes at ${width}px`, async ({
        page,
      }, testInfo) => {
        const fixture = await directory(page, lang, width, ["*"], "direct", {
          role,
          theme: lang === "ar" ? "light" : "dark",
        });
        const notes = Array.from({ length: 8 }, (_, index) =>
          lang === "ar"
            ? `ملاحظات الزيارة في السطر ${index + 1}`
            : `Visit notes on line ${index + 1}`,
        ).join("\n");
        await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
          directoryFixtureReply(route, {
            json: {
              data: [0, 1].map((index) => ({
                id: `multiline-visit-${index}`,
                patientId: "directory-patient",
                createdAt: `2026-10-${26 - index}T09:00:00Z`,
                slotAt: `2026-10-${26 - index}T09:00:00Z`,
                registrationOrigin: "direct",
                visitType: "exam",
                priority: "urgent",
                source: "phone",
                paymentMode: "cash",
                status: "completed",
                notes,
                doctorNote:
                  lang === "ar"
                    ? `ملاحظة الطبيب للزيارة ${index + 1}`
                    : `Doctor note for visit ${index + 1}`,
                roomSessions: [
                  {
                    enteredAt: `2026-10-${26 - index}T09:10:00Z`,
                    exitedAt: `2026-10-${26 - index}T09:25:00Z`,
                  },
                ],
                observations: {
                  weight: { value: index ? 20 : 8.44, unit: "kg" },
                  height: { value: 50, unit: "cm", posture: "standing" },
                },
              })),
            },
          }),
        );
        await page
          .getByRole("button", { name: "Directory patient", exact: true })
          .click();
        await page
          .getByRole("button", {
            name: lang === "ar" ? "الزيارات" : "Visits",
            exact: true,
          })
          .click();
        const list = page.locator(".patient-directory-visit-list");
        await expect(list.locator("table")).toHaveCount(2);
        await page.evaluate(() => document.fonts.ready);
        const geometry = await list.evaluate((list) => ({
          listHeight: list.clientHeight,
          scrollHeight: list.scrollHeight,
          rows: getComputedStyle(list).gridTemplateRows,
          tables: [...list.querySelectorAll("table")].map((table) => {
            const box = table.getBoundingClientRect();
            const cells = [...table.querySelectorAll("th, td")].map((cell) =>
              cell.getBoundingClientRect(),
            );
            return {
              top: box.top,
              bottom: box.bottom,
              contentBottom: Math.max(...cells.map((cell) => cell.bottom)),
            };
          }),
        }));
        await testInfo.attach("visit-table-geometry", {
          body: JSON.stringify(geometry, null, 2),
          contentType: "application/json",
        });
        await list.evaluate((list) => {
          const first = list.querySelector("table");
          const last = first?.querySelector("tr:last-child");
          if (last)
            list.scrollTop +=
              last.getBoundingClientRect().bottom -
              list.getBoundingClientRect().top -
              list.clientHeight / 2;
        });
        await list.screenshot({
          path: testInfo.outputPath(
            `visit-boundary-${lang}-${role}-${width}.png`,
          ),
        });
        expect(geometry.tables[0].contentBottom).toBeLessThanOrEqual(
          geometry.tables[1].top - 8,
        );
        for (const table of geometry.tables)
          expect(table.contentBottom).toBeLessThanOrEqual(table.bottom + 1);
        await expect(
          list.locator(".patient-directory-visit-notes").first(),
        ).toHaveText(notes);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        expect(fixture.writes).toEqual([]);
      });

async function directory(
  page: Page,
  lang: "ar" | "en",
  width = 1440,
  permissions = ["*"],
  visitOrigin: "direct" | "booking" = "direct",
  options: {
    patientCount?: number;
    doctorNote?: string;
    role?: "assistant" | "doctor";
    applicationScopes?: Record<string, Record<string, number>>;
    theme?: "light" | "dark";
    linkedGuardians?: {
      name: string;
      relationship: string;
      phone: string;
      address: string;
    }[];
  } = {},
) {
  await page.setViewportSize({ width, height: 1000 });
  await receptionFixture(page, {
    lang,
    permissions,
    path: "/staff/patients",
    role: options.role,
    applicationScopes: options.applicationScopes,
    theme: options.theme,
  });
  let patient = {
    id: "directory-patient",
    patientNumber: "2046",
    name: "Directory patient",
    nationalId: "32305010112347",
    dob: "2023-05-01",
    gender: "female",
    phone: "01000000001",
    address: "Alexandria",
    version: 3,
    hasLinkedGuardians: !!options.linkedGuardians?.length,
    linkedGuardians: options.linkedGuardians || [],
    contacts: [
      {
        name: "Patient mother",
        relationship: "Mother",
        phone: "01000000002",
        address: "Family address",
      },
    ],
    guardians: [
      { name: "Patient father", relationship: "Father", phone: "01000000003" },
    ],
  };
  const reads: URL[] = [],
    writes: any[] = [],
    apiReads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET")
      apiReads.push(new URL(request.url()).pathname);
  });
  await page.route("**/api/v1/staff/patients?**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    if (url.searchParams.get("view") === "count")
      return directoryFixtureReply(route, {
        json: { data: { count: options.patientCount || 1 } },
      });
    const offset = Number(url.searchParams.get("offset") || 0);
    const search = (url.searchParams.get("search") || "").toLowerCase();
    const matches = [
      patient.name,
      patient.patientNumber,
      patient.phone,
      patient.address,
    ].some((value) => value.toLowerCase().includes(search));
    return directoryFixtureReply(route, {
      json: {
        data: offset
          ? [{ ...patient, id: "second", name: "Second page patient" }]
          : matches
            ? Array.from({ length: options.patientCount || 1 }, (_, index) =>
                index === 0
                  ? patient
                  : {
                      ...patient,
                      id: `directory-patient-${index}`,
                      name: `Directory patient ${index + 1}`,
                      patientNumber: String(2046 + index),
                    },
              )
            : [],
      },
      headers: {
        "X-Has-More": String(!offset && matches),
        "X-Page-Limit": "10",
      },
    });
  });
  await page.route("**/api/v1/staff/patients/directory-patient", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      writes.push(body);
      patient = { ...patient, ...body, version: patient.version + 1 };
    }
    return directoryFixtureReply(route, { json: { data: patient } });
  });
  await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
    directoryFixtureReply(route, {
      json: {
        data: {
          ...defaultIntakeSettings,
          fields: [
            ...defaultIntakeSettings.fields,
            {
              key: "pain",
              nameAr: "درجة الألم",
              nameEn: "Pain score",
              type: "number",
              unit: "",
            },
            {
              key: "fasting",
              nameAr: "صائم",
              nameEn: "Fasting",
              type: "boolean",
              unit: "",
            },
          ],
        },
      },
    }),
  );
  await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
    directoryFixtureReply(route, {
      json: {
        data: [
          {
            id: "previous-visit",
            createdAt: "2026-10-01T08:55:00Z",
            arrivedAt: "2026-10-01T09:00:00Z",
            slotAt: "2026-10-01T08:45:00Z",
            registrationOrigin: visitOrigin,
            visitType: "exam",
            priority: "urgent",
            source: "phone",
            paymentMode: "transfer",
            transferType: "wallet",
            status: "completed",
            chiefComplaint: "Previous complaint",
            notes: "Recorded visit notes",
            doctorNote:
              options.doctorNote || "Recorded physician note\nSecond line",
            roomSessions: [
              {
                enteredAt: "2026-10-01T09:10:00Z",
                exitedAt: "2026-10-01T09:25:00Z",
              },
              { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null },
            ],
            observations: {
              weight: { value: 12.5, unit: "kg" },
              temperature: { value: 37.2, unit: "°C" },
              height: { value: 95, unit: "cm", posture: "standing" },
              pain: { value: 0, unit: "" },
              fasting: { value: false, unit: "" },
            },
          },
        ],
      },
    }),
  );
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/staff/patients" &&
        response.request().method() === "GET",
    ),
    page.reload(),
  ]);
  await expect(
    page.getByRole("button", { name: patient.name, exact: true }),
  ).toBeVisible();
  return { reads, writes, apiReads, visitOrigin };
}

test("phone patient cards stay above the selected profile and page footer", async ({
  page,
}) => {
  await directory(page, "ar", 375, ["*"], "direct", { patientCount: 10 });
  await page.setViewportSize({ width: 375, height: 825 });
  const rows = page.locator(".patient-directory tbody tr");
  await expect(rows).toHaveCount(10);
  await rows.first().getByRole("button", { name: "Directory patient" }).click();
  const profile = page.locator(".patient-profile");
  await expect(profile.locator(".patient-profile-summary")).toBeVisible();
  await expect(profile.locator(".patient-profile-tabs")).toBeInViewport();
  const placement = await page
    .locator(".reception-patients")
    .evaluate((root) => {
      const bounds = (selector: string) =>
        root.querySelector(selector)!.getBoundingClientRect();
      return {
        lastPatientBottom: bounds(".patient-directory tbody tr:last-child")
          .bottom,
        paginationTop: bounds(".patient-directory-pagination").top,
        directoryBottom: bounds(".patient-directory").bottom,
        profileTop: bounds(".patient-profile").top,
        profileBottom: bounds(".patient-profile").bottom,
        footerTop: document
          .querySelector("footer.attribution")!
          .getBoundingClientRect().top,
      };
    });
  expect(placement.lastPatientBottom).toBeLessThanOrEqual(
    placement.paginationTop,
  );
  expect(placement.directoryBottom).toBeLessThanOrEqual(placement.profileTop);
  expect(placement.profileBottom).toBeLessThanOrEqual(placement.footerTop);
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440]) {
    test(`${lang} compact patient directory filters while typing and paginates at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width);
      const root = page.locator(".patient-directory");
      const initialHeight = await root.evaluate(
        (panel) => panel.getBoundingClientRect().height,
      );
      const search = root.getByPlaceholder(
        lang === "ar"
          ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
          : "Patient name, file number, phone or address",
      );
      await expect(root.locator("th")).toHaveText(
        lang === "ar"
          ? ["الاسم", "رقم الملف", "النوع", "السن", "العنوان", "أولياء الأمور"]
          : ["Name", "File Number", "Gender", "Age", "Address", "Guardians"],
      );
      await root
        .getByRole("button", {
          name: lang === "ar" ? "الصفحة التالية" : "Next Page",
          exact: true,
        })
        .click();
      await expect(root).toContainText("Second page patient");
      await search.fill("A");
      await expect
        .poll(() => f.reads.at(-1)?.searchParams.get("search"))
        .toBe("A");
      expect(f.reads.at(-1)?.searchParams.get("offset") || "0").toBe("0");
      await expect(
        root.getByLabel(lang === "ar" ? "الصفحة 1" : "Page 1", { exact: true }),
      ).toBeVisible();
      const bounds = await root.locator(".toolbar").evaluate((el) => {
        const search = el.querySelector(".search")!.getBoundingClientRect();
        const button = el
          .querySelector(":scope > button")!
          .getBoundingClientRect();
        return {
          center: Math.abs(
            search.y + search.height / 2 - button.y - button.height / 2,
          ),
          height: el.closest(".patient-directory")!.getBoundingClientRect()
            .height,
        };
      });
      if (width > 600) expect(bounds.center).toBeLessThanOrEqual(1);
      expect(bounds.height).toBe(initialHeight);
      await search.fill("no matching patient");
      await expect(root.locator("tbody tr")).toHaveCount(0);
      const emptyHeight = await root.evaluate(
        (panel) => panel.getBoundingClientRect().height,
      );
      if (width === 390) expect(emptyHeight).toBeLessThanOrEqual(initialHeight);
      else expect(emptyHeight).toBe(initialHeight);
      await search.fill("");
      await expect(
        root.getByRole("button", { name: "Directory patient", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`directory-${lang}-${width}.png`),
        fullPage: true,
      });
    });

    test(`${lang} patient profile combines identity, contacts, edits and previous visits at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(
        page,
        lang,
        width,
        ["*"],
        width === 390 ? "direct" : "booking",
      );
      const panelHeights = () =>
        page
          .locator(".patient-directory, .patient-profile")
          .evaluateAll((panels) =>
            panels.map((panel) => panel.getBoundingClientRect().height),
          );
      const [initialHeight] = await panelHeights();
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const profile = page.locator(".patient-profile");
      // A first selection now commits its panel after its initial reads settle.
      if (width > 600)
        await expect.poll(panelHeights).toEqual([initialHeight, initialHeight]);
      await expect(profile).toContainText(
        lang === "ar" ? "الرقم القومى" : "National ID",
      );
      await expect(profile).toContainText(lang === "ar" ? "السن" : "Age");
      await expect(profile).toContainText(
        lang === "ar" ? "جهات الاتصال" : "Contacts",
      );
      await expect(profile).toContainText("Patient mother");
      await expect(profile).toContainText("Patient father");
      const header = profile.locator(".patient-directory-profile-header");
      await expect(header.locator("h2, .patient-name-icon")).toHaveCount(0);
      await expect(header).not.toContainText("Directory patient");
      await expect(
        profile
          .locator(".patient-profile-summary")
          .getByText("Directory patient", {
            exact: true,
          }),
      ).toBeVisible();
      const headerBox = (await header.boundingBox())!;
      const editBox = (await header.getByRole("button").boundingBox())!;
      const innerBottom = await profile.evaluate((panel) => {
        const box = panel.getBoundingClientRect(),
          style = getComputedStyle(panel);
        return (
          box.bottom -
          parseFloat(style.paddingBottom) -
          parseFloat(style.borderBottomWidth)
        );
      });
      expect(
        Math.abs(headerBox.y + headerBox.height - innerBottom),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(editBox.x - headerBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(editBox.width - headerBox.width)).toBeLessThanOrEqual(1);
      await expect(
        profile.locator(".patient-contacts-title .lucide-users"),
      ).toHaveCount(1);
      const contacts = profile.locator(".patient-contacts");
      const contactsBox = (await contacts.boundingBox())!;
      expect(editBox.y).toBeGreaterThanOrEqual(
        contactsBox.y + contactsBox.height,
      );
      await expect(contacts.locator("th")).toHaveText(
        lang === "ar"
          ? ["الاسم", "صلة القرابة", "الهاتف", "العنوان"]
          : ["Name", "Relationship", "Phone", "Address"],
      );
      await expect(
        contacts
          .locator("tbody tr")
          .filter({ hasText: "Patient mother" })
          .locator("td")
          .last(),
      ).toHaveText("Family address");
      await expect(
        contacts
          .locator("tbody tr")
          .filter({ hasText: "Patient father" })
          .locator("td")
          .last(),
      ).toHaveText("—");
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "تعديل" : "Edit",
          exact: true,
        })
        .click();
      const edit = page.getByRole("dialog", {
        name: lang === "ar" ? "تعديل البيانات الأساسية" : "Edit Basic Details",
        exact: true,
      });
      await expect(edit).toHaveClass(/registration-design--patient-only/);
      await expect(edit.locator('[name="name"]')).toHaveValue(
        "Directory patient",
      );
      await expect(edit.locator('[name="nationalId"]')).toHaveValue(
        "32305010112347",
      );
      await expect(edit.locator('[name="dob"]')).toHaveValue("2023-05-01");
      await expect(edit.locator('[data-phone-name="phone"]')).toHaveValue("1000000001");
      await expect(edit.locator('[name="address"]')).toHaveValue("Alexandria");
      await expect(
        edit.locator('input[name="gender"][value="female"]'),
      ).toBeChecked();
      await expect(edit.locator(".registration-contact-card")).toHaveCount(1);
      await expect(
        edit.getByRole("textbox", {
          name: lang === "ar" ? "العنوان 1" : "Address 1",
          exact: true,
        }),
      ).toHaveValue("Family address");
      const footer = edit.locator(".reception-dialog-footer");
      await expect(footer.getByRole("button")).toHaveCount(1);
      await edit.screenshot({
        path: test
          .info()
          .outputPath(`patient-edit-initial-${lang}-${width}.png`),
      });
      await edit.locator('[name="name"]').fill("Unsaved patient name");
      await page.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);
      expect(f.writes).toHaveLength(0);
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "تعديل" : "Edit",
          exact: true,
        })
        .click();
      await expect(edit.locator('[name="name"]')).toHaveValue(
        "Directory patient",
      );
      await edit.locator('[name="address"]').fill("Updated patient address");
      await expect(edit.locator('[name="reason"]')).toHaveCount(0);
      await expect(
        footer.getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeInViewport();
      await edit.screenshot({
        path: test.info().outputPath(`patient-edit-${lang}-${width}.png`),
      });
      await edit
        .getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        })
        .click();
      await expect(edit).toHaveCount(0);
      await expect(profile).toContainText("Updated patient address");
      expect(f.writes).toHaveLength(1);
      expect(f.writes[0]).not.toHaveProperty("reason");
      await page.screenshot({
        path: test.info().outputPath(`profile-basic-${lang}-${width}.png`),
        fullPage: true,
      });
      expect(f.writes[0]).toMatchObject({
        version: 3,
        nationalId: "32305010112347",
        guardians: [
          {
            name: "Patient father",
            relationship: "Father",
            phone: "01000000003",
          },
        ],
        contacts: [
          {
            name: "Patient mother",
            relationship: "Mother",
            phone: "01000000002",
            address: "Family address",
          },
        ],
      });
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        })
        .click();
      await expect(
        profile.locator(".patient-directory-profile-header"),
      ).toHaveCount(0);
      await expect(profile).toContainText("Previous complaint");
      await expect(profile).toContainText("Recorded visit notes");
      await expect(
        profile.getByRole("rowheader", {
          name: lang === "ar" ? "ملاحظات الزيارة" : "Visit Notes",
          exact: true,
        }),
      ).toBeVisible();
      const visit = profile.locator(".patient-directory-visit-list table");
      await expect(
        visitValue(visit, lang === "ar" ? "وقت الانتظار" : "Waiting Time"),
      ).toHaveText(f.visitOrigin === "direct" ? "00:25:00" : "00:10:00");
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "ملاحظة للطبيب" : "Note to Doctor",
              exact: true,
            }),
          })
          .getByRole("cell"),
      ).toHaveText("Recorded physician note\nSecond line");
      await expect(
        visit.getByRole("rowheader", {
          name: lang === "ar" ? "التاريخ" : "Date",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "أولوية الزيارة" : "Visit Priority",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "عاجلة" : "Urgent",
            exact: true,
          }),
      ).toBeVisible();
      await expect(visit).toContainText(
        lang === "ar"
          ? "القياسات والعلامات الحيوية"
          : "Measurements and Vital Signs",
      );
      await expect(visit).toContainText(
        lang === "ar" ? "12.5 كيلوجرام" : "12.5 kg",
      );
      await expect(visit).toContainText(
        lang === "ar" ? "37.2 درجة مئوية" : "37.2 °C",
      );
      await expect(visit).toContainText(
        lang === "ar" ? " . واقف" : " . Standing",
      );
      if (width === 1440)
        expect(
          await visit
            .locator(".patient-directory-measurement-detail")
            .first()
            .evaluate((method) => {
              const value = method.closest("td")!.querySelector("bdi")!;
              return Math.abs(
                method.getBoundingClientRect().top -
                  value.getBoundingClientRect().top,
              );
            }),
        ).toBeLessThanOrEqual(1);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "درجة الألم" : "Pain score",
              exact: true,
            }),
          })
          .getByRole("cell", { name: "0", exact: true }),
      ).toBeVisible();
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "صائم" : "Fasting",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "لا" : "No",
            exact: true,
          }),
      ).toBeVisible();
      const entryLabel = lang === "ar" ? "دخول الغرفة" : "Room Entry";
      const exitLabel = lang === "ar" ? "الخروج من الغرفة" : "Room Exit";
      await expect(
        visit.getByRole("rowheader", { name: entryLabel, exact: true }),
      ).toHaveCount(2);
      await expect(
        visit.getByRole("rowheader", { name: exitLabel, exact: true }),
      ).toHaveCount(1);
      await expect(
        visit.getByRole("rowheader", {
          name:
            f.visitOrigin === "direct"
              ? lang === "ar"
                ? "وقت التسجيل"
                : "Registration Time"
              : lang === "ar"
                ? "وقت الحضور"
                : "Arrival Time",
          exact: true,
        }),
      ).toBeVisible();
      const otherTimeLabel =
        f.visitOrigin === "direct"
          ? lang === "ar"
            ? "وقت الحضور"
            : "Arrival Time"
          : lang === "ar"
            ? "وقت التسجيل"
            : "Registration Time";
      await expect(
        visit.getByRole("rowheader", { name: otherTimeLabel, exact: true }),
      ).toHaveCount(0);
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "المصدر" : "Source",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "الهاتف" : "Phone",
            exact: true,
          }),
      ).toBeVisible();
      await expect(
        visit
          .getByRole("row")
          .filter({
            has: page.getByRole("rowheader", {
              name: lang === "ar" ? "طريقة الدفع" : "Payment Method",
              exact: true,
            }),
          })
          .getByRole("cell", {
            name: lang === "ar" ? "محفظة الكترونية" : "Electronic Wallet",
            exact: true,
          }),
      ).toBeVisible();
      await expect(visit.locator("time")).toHaveCount(4);
      await expect(visit.locator("time").first()).toHaveAttribute(
        "datetime",
        f.visitOrigin === "direct"
          ? "2026-10-01T08:45:00Z"
          : "2026-10-01T09:00:00Z",
      );
      const tableGeometry = await visit.evaluate((table) => ({
        width: table.getBoundingClientRect().width,
        parentWidth: table.parentElement!.getBoundingClientRect().width,
        columns: [...table.querySelector("colgroup")!.children].map(
          (cell) => cell.getBoundingClientRect().width,
        ),
      }));
      expect(tableGeometry.width).toBeLessThanOrEqual(
        tableGeometry.parentWidth + 1,
      );
      expect(
        Math.abs(tableGeometry.columns[0] - tableGeometry.columns[2]),
      ).toBeLessThanOrEqual(1);
      if (width > 600)
        expect(await panelHeights()).toEqual([initialHeight, initialHeight]);
      await page.setViewportSize({ width, height: 550 });
      const shortHeights = await panelHeights();
      if (width > 600)
        expect(shortHeights).toEqual([initialHeight, initialHeight]);
      else {
        const directoryBounds = (await page
          .locator(".patient-directory")
          .boundingBox())!;
        expect(directoryBounds.y + directoryBounds.height).toBeLessThanOrEqual(
          (await profile.boundingBox())!.y,
        );
      }
      await page.setViewportSize({ width, height: 1000 });
      await profile.evaluate((panel) => (panel.scrollTop = 0));
      if (width > 600)
        expect(await panelHeights()).toEqual([initialHeight, initialHeight]);
      await page.screenshot({
        path: test.info().outputPath(`profile-${lang}-${width}.png`),
        fullPage: true,
      });
    });

    test(`${lang} patient panels contain ten rows and long visit details at ${width}px`, async ({
      page,
    }) => {
      const f = await directory(page, lang, width, ["*"], "direct", {
        patientCount: 10,
        doctorNote: Array.from(
          { length: 50 },
          (_, i) => `Physician note line ${i + 1}`,
        ).join("\n"),
      });
      const root = page.locator(".patient-directory");
      const rows = root.locator("tbody tr");
      await expect(rows).toHaveCount(10);
      const geometry = await root.evaluate((panel) => {
        const region = panel.querySelector(".table-wrap")!;
        const rowBoxes = [...panel.querySelectorAll("tbody tr")].map((row) =>
          row.getBoundingClientRect(),
        );
        return {
          height: panel.getBoundingClientRect().height,
          visibleBottom:
            region.getBoundingClientRect().top + region.clientHeight,
          lastBottom: rowBoxes.at(-1)!.bottom,
          rowHeights: rowBoxes.map((row) => row.height),
        };
      });
      expect(geometry.lastBottom).toBeLessThanOrEqual(
        geometry.visibleBottom + 1,
      );
      expect(
        Math.max(...geometry.rowHeights) - Math.min(...geometry.rowHeights),
      ).toBeLessThanOrEqual(1);
      expect(f.reads.at(-1)?.searchParams.get("limit")).toBe("10");
      await root
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      const profile = page.locator(".patient-profile");
      await profile
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        })
        .click();
      await expect(profile).toContainText("Physician note line 50");
      const list = profile.locator(".patient-directory-visit-list");
      const profileHeight = await profile.evaluate(
        (panel) => panel.getBoundingClientRect().height,
      );
      if (width > 600) expect(profileHeight).toBe(geometry.height);
      expect(
        await list.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
          return element.scrollTop;
        }),
      ).toBeGreaterThan(0);
      const search = root.getByRole("textbox");
      await search.fill("no matching patient");
      await expect(rows).toHaveCount(0);
      const emptyHeight = await root.evaluate(
        (panel) => panel.getBoundingClientRect().height,
      );
      if (width === 390) expect(emptyHeight).toBeLessThan(geometry.height);
      else expect(emptyHeight).toBe(geometry.height);
      expect(
        await profile.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(profileHeight);
      await search.fill("");
      await expect(rows).toHaveCount(10);
      expect(
        await root.evaluate((panel) => panel.getBoundingClientRect().height),
      ).toBe(geometry.height);
      await page.locator(".master-detail").screenshot({
        path: test.info().outputPath(`ten-patient-panels-${lang}-${width}.png`),
      });
    });
  }

test("directory add patient uses the desk patient-only registration dialog", async ({
  page,
}) => {
  await directory(page, "ar");
  const writes: { path: string; body: any }[] = [];
  let created: any;
  await page.route("**/api/v1/staff/patients", (route) => {
    const body = route.request().postDataJSON();
    writes.push({ path: new URL(route.request().url()).pathname, body });
    created = {
      ...body,
      id: "created-directory-patient",
      patientNumber: "2047",
      version: 1,
    };
    return directoryFixtureReply(route, { json: { data: created } });
  });
  await page.route(
    "**/api/v1/staff/patients/created-directory-patient",
    (route) => directoryFixtureReply(route, { json: { data: created } }),
  );
  await page.route("**/api/v1/staff/visits", (route) => {
    writes.push({
      path: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return directoryFixtureReply(route, { json: { data: {} } });
  });
  await page.locator(".patient-directory .toolbar > button").click();
  const dialog = page.getByRole("dialog", { name: "تسجيل مريض", exact: true });
  await expect(
    dialog.locator("#registration-new-patient-fields"),
  ).toBeVisible();
  await expect(
    dialog.locator(".registration-visit-fields, .registration-price"),
  ).toHaveCount(0);
  const fieldGeometry = (grid: Element) => {
    const bounds = grid.getBoundingClientRect();
    return [...grid.children].map((field) => {
      const box = field.getBoundingClientRect();
      return {
        x: box.x - bounds.x,
        y: box.y - bounds.y,
        width: box.width,
        height: box.height,
      };
    });
  };
  const creationGeometry = await dialog
    .locator(".registration-new-grid")
    .evaluate(fieldGeometry);
  const fields = dialog.locator("#registration-new-patient-fields");
  await fields.locator('[name="name"]').fill("New directory patient");
  // New patients start on age entry; switch to the exact date of birth.
  await fields
    .getByRole("radio", { name: "استخدام تاريخ الميلاد", exact: true })
    .check();
  await fields
    .getByPlaceholder("YYYY/MM/DD", { exact: true })
    .fill("2023/02/15");
  await fields.locator('input[name="gender"][value="male"]').check();
  await fields.locator('[data-phone-name="phone"]').fill("01022222222");
  await fields.locator('[name="address"]').fill("New patient address");
  await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".patient-profile")).toContainText("2047");
  expect(writes).toHaveLength(1);
  expect(writes[0].path).toBe("/api/v1/staff/patients");
  expect(writes[0].body).toMatchObject({
    name: "New directory patient",
    address: "New patient address",
  });
  await page
    .locator(".patient-profile")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  const edit = page.getByRole("dialog", {
    name: "تعديل البيانات الأساسية",
    exact: true,
  });
  const editGeometry = await edit
    .locator(".registration-new-grid")
    .evaluate(fieldGeometry);
  expect(editGeometry).toHaveLength(creationGeometry.length);
  for (let i = 0; i < editGeometry.length; i++) {
    for (const key of ["x", "y", "width", "height"] as const)
      expect(
        Math.abs(editGeometry[i][key] - creationGeometry[i][key]),
        `Field ${i} ${key} matches patient creation`,
      ).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("header places workspace switch beside the workspace name and keeps notifications before sign out", async ({
  page,
}) => {
  await directory(page, "ar");
  const order = await page
    .locator(".system-header-actions button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label")),
    );
  expect(order.indexOf("تثبيت التطبيق")).toBeGreaterThanOrEqual(0);
  await expect(
    page.locator(".system-header-workspace").getByRole("button", {
      name: "فتح مساحة الإدارة",
      exact: true,
    }),
  ).toBeVisible();
  expect(order).not.toContain("فتح مساحة الإدارة");
  expect(order).not.toContain("الرسائل");
  expect(order.indexOf("الإشعارات")).toBeGreaterThanOrEqual(0);
  expect(order.indexOf("تسجيل الخروج")).toBe(order.indexOf("الإشعارات") + 1);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous visit tables omit missing details and preserve zero and no measurements`, async ({
    page,
  }) => {
    const f = await directory(page, lang, 390);
    await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
      directoryFixtureReply(route, {
        json: {
          data: [
            {
              id: "sparse-visit",
              status: "cancelled",
              lifecycle: "closed",
              priority: "normal",
              notes: " \n ",
              doctorNote: "  ",
              chiefComplaint: "",
              roomSessions: [],
              observations: {
                weight: { value: null, unit: "kg" },
                temperature: { value: "", unit: "°C" },
                height: { value: "  ", unit: "cm" },
              },
            },
            {
              id: "partial-visit",
              status: "in_room",
              lifecycle: "open",
              chiefComplaint: "Recorded complaint",
              doctorNote: "Recorded doctor note",
              roomSessions: [
                { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null },
              ],
              observations: {
                pain: { value: 0 },
                fasting: { value: false },
              },
            },
            { id: "waiting-visit", status: "waiting", lifecycle: "open" },
            {
              id: "examined-visit",
              status: "post_consultation",
              lifecycle: "open",
            },
            { id: "cancelled-visit", status: "cancelled", lifecycle: "open" },
          ],
        },
      }),
    );
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    const profile = page.locator(".patient-profile");
    await profile
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات" : "Visits",
        exact: true,
      })
      .click();
    const visits = profile.locator(".patient-directory-visit-list table");
    await expect(visits).toHaveCount(5);
    await expect(visits.first().getByRole("rowheader")).toHaveText(
      lang === "ar"
        ? ["أولوية الزيارة", "حالة الزيارة"]
        : ["Visit Priority", "Visit Status"],
    );
    const expectedStatuses =
      lang === "ar"
        ? [
            "مغلقة",
            "مفتوحة (بالغرفة)",
            "مفتوحة (منتظر)",
            "مفتوحة (تم الكشف)",
            "مفتوحة (ملغى)",
          ]
        : [
            "Closed",
            "Open (In Room)",
            "Open (Waiting)",
            "Open (Consulted)",
            "Open (Cancelled)",
          ];
    for (const [index, status] of expectedStatuses.entries())
      await expect(
        visitValue(
          visits.nth(index),
          lang === "ar" ? "حالة الزيارة" : "Visit Status",
        ),
      ).toHaveText(status);
    await expect(visits.first().locator("tbody")).toHaveCount(1);
    await expect(visits.nth(1)).toContainText("Recorded complaint");
    await expect(visits.nth(1)).toContainText("Recorded doctor note");
    await expect(
      visits.nth(1).getByRole("rowheader", {
        name: lang === "ar" ? "الخروج من الغرفة" : "Room Exit",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      visits.nth(1).getByRole("cell", { name: "0", exact: true }),
    ).toBeVisible();
    await expect(
      visits.nth(1).getByRole("cell", {
        name: lang === "ar" ? "لا" : "No",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      visits.getByRole("cell", { name: "—", exact: true }),
    ).toHaveCount(0);
    await expect(visits.locator('th[aria-hidden="true"]')).toHaveCount(0);
    // An odd compact item leaves one decorative half-row empty; missing data
    // must not become a hidden header or a hidden populated value.
    for (const spacer of await visits.locator('td[aria-hidden="true"]').all()) {
      await expect(spacer).toHaveText("");
      await expect(spacer).toHaveAttribute("colspan", "2");
      await expect(spacer).not.toHaveAttribute("headers");
    }
    expect(
      await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(f.writes).toHaveLength(0);
    await profile.screenshot({
      path: test.info().outputPath(`populated-visit-details-${lang}.png`),
    });
  });

test("registry readers can review previous visits without an edit action", async ({
  page,
}) => {
  const fixture = await directory(page, "en", 1440, ["patients.read"]);
  await page
    .getByRole("button", { name: "Directory patient", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Visits", exact: true }).click();
  await expect(page.locator(".patient-profile")).toContainText(
    "Previous complaint",
  );
  await expect(page.locator(".patient-profile")).not.toContainText("12.5 kg");
  expect(fixture.apiReads).not.toContain(
    "/api/v1/staff/reception/intake-settings",
  );
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} doctor and reception patients match in layout and workflow at ${width}px`, async ({
      browser,
    }, testInfo) => {
      // This comparison runs both complete workspace journeys sequentially.
      test.setTimeout(90000);
      const views: Record<string, unknown[][]> = {};
      for (const role of ["assistant", "doctor"] as const) {
        const context = await browser.newContext();
        const page = await context.newPage();
        await serveRegistrationBuild(page);
        await page.clock.setFixedTime(new Date("2026-10-25T09:00:00Z"));
        const f = await directory(page, lang, width, ["*"], "booking", {
          role,
          theme: lang === "ar" ? "light" : "dark",
        });
        await page.addStyleTag({
          content:
            "* { transition: none !important; animation: none !important; }",
        });
        const root = page.locator(".reception-app-page");
        const capture = () =>
          root.evaluate((root) => {
            const origin = root.getBoundingClientRect();
            return [root, ...root.querySelectorAll("*")].map((el) => {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return {
                tag: el.tagName,
                class: el.getAttribute("class"),
                text: el.children.length ? "" : el.textContent,
                box: [
                  rect.x - origin.x,
                  rect.y - origin.y,
                  rect.width,
                  rect.height,
                ].map((value) => Math.round(value * 10) / 10),
                style: [
                  "display",
                  "font-size",
                  "font-weight",
                  "line-height",
                  "color",
                  "background-color",
                  "padding",
                  "margin",
                  "gap",
                  "border-radius",
                  "grid-template-columns",
                  "text-align",
                ].map((property) => style.getPropertyValue(property)),
              };
            });
          });
        const snapshots: unknown[][] = [];
        await page.evaluate(() => document.fonts.ready);
        await page
          .getByRole("button", {
            name: lang === "ar" ? "إضافة مريض" : "Add Patient",
            exact: true,
          })
          .click();
        await expect(page.getByRole("dialog")).toHaveClass(
          /registration-design--patient-only/,
        );
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        snapshots.push(await capture());
        await page
          .getByRole("button", { name: "Directory patient", exact: true })
          .click();
        const profile = page.locator(".patient-profile");
        await expect(profile).toContainText("Patient mother");
        await expect(
          profile.locator(".card-title, .row-actions, details"),
        ).toHaveCount(0);
        await expect(profile.locator(".patient-contacts th")).toHaveCount(4);
        snapshots.push(await capture());
        await page.screenshot({
          path: testInfo.outputPath(`${role}-${lang}-${width}.png`),
          fullPage: true,
        });
        await profile
          .getByRole("button", {
            name: lang === "ar" ? "تعديل" : "Edit",
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog");
        await expect(dialog.locator('[name="nationalId"]')).toHaveValue(
          "32305010112347",
        );
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await profile
          .getByRole("button", {
            name: lang === "ar" ? "الزيارات" : "Visits",
            exact: true,
          })
          .click();
        await expect(profile).toContainText("Previous complaint");
        snapshots.push(await capture());
        expect(
          f.apiReads.some((path) =>
            /\/patients\/directory-patient\/(history|duplicates)|\/staff\/(guardians|bindings)/.test(
              path,
            ),
          ),
        ).toBe(false);
        expect(f.writes).toHaveLength(0);
        views[role] = snapshots;
        await context.close();
      }
      const differences: unknown[] = [];
      for (let state = 0; state < views.assistant.length; state++) {
        const expected = views.assistant[state],
          actual = views.doctor[state];
        if (expected.length !== actual.length)
          differences.push({
            state,
            expectedCount: expected.length,
            actualCount: actual.length,
          });
        for (let element = 0; element < expected.length; element++)
          if (
            JSON.stringify(expected[element]) !==
            JSON.stringify(actual[element])
          )
            differences.push({
              state,
              element,
              expected: expected[element],
              actual: actual[element],
            });
      }
      expect(differences.slice(0, 3)).toEqual([]);
    });

test("doctor patients navigation retains the separate patient-file application", async ({
  page,
}) => {
  await receptionFixture(page, {
    lang: "ar",
    permissions: ["*"],
    role: "doctor",
    path: "/staff/patients",
  });
  await expect(page).toHaveURL(/\/staff\/patients$/);
  await expect(page.locator(".doctor-patients")).toBeVisible();
  await page
    .locator("header.system-header")
    .getByRole("button", { name: "مساحة الطبيب", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "تطبيقات الطبيب", exact: true })
    .getByRole("button", { name: "ملفات المرضى", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await expect(page.locator(".patient-file")).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} previous visits show total room time across re-entry at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.clock.setFixedTime(new Date("2026-10-01T10:00:00Z"));
      const f = await directory(page, lang, width, ["patients.read"]);
      const visit = {
        id: "room-history",
        status: "post_consultation",
        createdAt: "2026-10-01T08:00:00Z",
        roomSessions: [
          {
            enteredAt: "2026-10-01T09:10:00Z",
            exitedAt: "2026-10-01T09:25:00Z",
          },
          {
            enteredAt: "2026-10-01T12:30:00+03:00",
            exitedAt: "2026-10-01T12:37:30+03:00",
          },
        ],
      };
      await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
        directoryFixtureReply(route, { json: { data: [visit] } }),
      );
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        })
        .click();
      const profile = page.locator(".patient-profile");
      const duration = visitValue(
        profile,
        lang === "ar" ? "وقت الكشف" : "Examination Time",
      );
      await expect(duration).toHaveText("00:22:30");
      await page.clock.setFixedTime(new Date("2026-10-01T11:00:00Z"));
      await expect(duration).toHaveText("00:22:30");
      await page.reload();
      await page
        .getByRole("button", { name: "Directory patient", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: lang === "ar" ? "الزيارات" : "Visits",
          exact: true,
        })
        .click();
      await expect(duration).toHaveText("00:22:30");
      expect(f.writes).toHaveLength(0);
      expect(
        await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await profile.screenshot({
        path: testInfo.outputPath(`room-time-${lang}-${width}.png`),
      });
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} previous visit total adds the active session and stops after room exit`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-10-01T09:40:00Z"));
    const f = await directory(page, lang);
    const visit = {
      id: "active-room-history",
      status: "in_room",
      createdAt: "2026-10-01T08:00:00Z",
      roomSessions: [
        { enteredAt: "2026-10-01T09:10:00Z", exitedAt: "2026-10-01T09:25:00Z" },
        { enteredAt: "2026-10-01T09:30:00Z", exitedAt: null as string | null },
      ],
    };
    await page.route("**/api/v1/staff/patient-visit-history?**", (route) =>
      directoryFixtureReply(route, { json: { data: [visit] } }),
    );
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات" : "Visits",
        exact: true,
      })
      .click();
    const duration = visitValue(
      page.locator(".patient-profile"),
      lang === "ar" ? "وقت الكشف" : "Examination Time",
    );
    await expect(duration).toHaveText("00:25:00");
    await page.clock.setFixedTime(new Date("2026-10-01T09:40:03Z"));
    await expect(duration).toHaveText("00:25:03");
    visit.status = "post_consultation";
    visit.roomSessions[1].exitedAt = "2026-10-01T09:40:03Z";
    await page.reload();
    await page
      .getByRole("button", { name: "Directory patient", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "الزيارات" : "Visits",
        exact: true,
      })
      .click();
    await expect(duration).toHaveText("00:25:03");
    await page.clock.setFixedTime(new Date("2026-10-01T10:30:00Z"));
    await expect(duration).toHaveText("00:25:03");
    expect(f.writes).toHaveLength(0);
  });
