import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { defaultRegistrationSources } from "../src/registration-sources-model";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

test.use({ serviceWorkers: "block" });

async function requestsFixture(
  page: Page,
  lang = "ar",
  writable = true,
  review = false,
  appointmentsLevel = 3,
) {
  await serveRegistrationBuild(page);
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  await page.clock.setFixedTime(new Date("2026-10-21T09:00:00Z"));
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const requests: string[] = [],
    writes: any[] = [];
  const permissions = [
    "appointments.read",
    "patients.read",
    ...(writable
      ? [
          "appointments.create",
          "appointments.manage",
          "appointments.delete",
          "patients.create",
        ]
      : []),
    ...(review ? ["appointments.review", "guardians.read"] : []),
  ];
  let booked = false,
    fail = false;
  const patient = {
    id: "p1",
    name: "نور أحمد",
    patientNumber: "17",
    dob: "2023-05-01",
    gender: "female",
    phone: "01011111111",
    address: "القاهرة",
    nationalId: "32305010112347",
    contacts: [
      {
        name: "أحمد ولي الأمر",
        relationship: "الأب",
        phone: "01022222222",
        address: "الجيزة",
      },
    ],
    version: 1,
  };
  const followup = {
    id: "f1",
    rootRecordId: "f1",
    recordVersion: 2,
    source: "doctor_followup",
    patientId: "p1",
    sourcePatientId: "p1",
    patientName: patient.name,
    patientNumber: "17",
    sourceVisitId: "v1",
    savedAt: "2026-10-21T08:00:00Z",
    doctorName: "الطبيب",
    requestedDate: "2026-10-25",
    visitType: "exam",
    visitTypeNameAr: "متابعة",
    visitTypeNameEn: "Review",
    bookingStatus: "pending",
    appointmentId: "",
    followupChanged: false,
  };
  let followups: any[] = [followup];
  const types = [
    {
      id: "exam",
      nameAr: "متابعة",
      nameEn: "Review",
      priceMinor: 10000,
      enabled: true,
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    requests.push(path + url.search);
    let data: any = [],
      hasMore = false;
    if (req.method() !== "GET") {
      writes.push({ path, body: req.postDataJSON() });
      if (path === "/staff/appointments") {
        if (fail)
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "تغيرت المتابعة، راجع أحدث بياناتها",
              },
            },
          });
        booked = true;
        data = {
          id: "a1",
          patientId: "p1",
          patientName: patient.name,
          visitType: "exam",
          priority: "normal",
          source: "doctor-followup",
          status: "scheduled",
          version: 1,
          bookingDay: req.postDataJSON().day,
          bookingOrder: 1,
        };
      }
    } else if (path === "/setup") data = { required: false, development: true };
    else if (path === "/staff/holidays/availability")
      data = allAllowedHolidayAvailability(url, "2026-10-21");
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "s",
          name: "الاستقبال",
          portal: "staff",
          workspaceRole: "assistant",
          permissions,
          ...(review
            ? {
                applicationScopesConfigured: true,
                applicationLevels: {
                  patients: 1,
                  guardians: 1,
                  appointments: appointmentsLevel,
                  visits: 0,
                  intake: 0,
                },
                applicationScopes: {
                  "reception/booking-requests": {
                    patients: 1,
                    appointments: 3,
                  },
                  "reception/guardian-portal": {
                    patients: 1,
                    guardians: 1,
                    appointments: appointmentsLevel,
                  },
                },
              }
            : {}),
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path === "/public/clinic")
      data = {
        clinic: { nameAr: "العيادة", nameEn: "Clinic" },
        visitTypes: types,
        policies: [],
      };
    else if (path === "/staff/registration-sources")
      data = { value: defaultRegistrationSources(), version: 0 };
    else if (path === "/staff/application-access")
      data = openApplicationStates(permissions);
    else if (path === "/staff/reception/followups") {
      const status = url.searchParams.get("status") || "pending";
      const filtered = followups
        .map((row) => ({
          ...row,
          bookingStatus: booked ? "booked" : row.bookingStatus,
          appointmentId: booked ? "a1" : row.appointmentId,
          bookingDay: booked ? "2026-10-25" : row.bookingDay,
          bookingOrder: booked ? 1 : row.bookingOrder,
        }))
        .filter(
          (row) =>
            (status === "all" || status === row.bookingStatus) &&
            (!url.searchParams.get("source") ||
              url.searchParams.get("source") === "all" ||
              url.searchParams.get("source") === row.source) &&
            (!url.searchParams.get("day") ||
              url.searchParams.get("day") === row.requestedDate) &&
            (!url.searchParams.get("search") ||
              (row.patientName + row.patientNumber).includes(
                url.searchParams.get("search")!,
              )),
        );
      const offset = Number(url.searchParams.get("offset") || 0);
      data = filtered.slice(offset, offset + 25);
      hasMore = filtered.length > offset + 25;
    } else if (path === "/staff/patients/p1") data = patient;
    else if (path === "/staff/workflow-settings")
      data = { schedule: { visitTypes: types } };
    else if (path === "/staff/reception/booking-position")
      data = {
        day: url.searchParams.get("day") || "2026-10-21",
        nextBookingOrder: 1,
        bookings: [],
      };
    else if (path === "/staff/reception/preferences")
      data = {
        version: 0,
        layout: "split",
        queueShare: 55,
        density: "comfortable",
        columns: [],
        views: [],
      };
    else if (path === "/staff/reception/day")
      data = {
        day: "2026-10-21",
        serverNow: "2026-10-21T09:00:00Z",
        counts: {},
        rows: [],
        room: null,
      };
    await route.fulfill({
      json: { data },
      headers: { "X-Has-More": String(hasMore), "X-Page-Limit": "25" },
    });
  });
  await page.goto("/staff/dashboard");
  return {
    requests,
    writes,
    connected: () => !!socket,
    pushEvent: (action: string) =>
      socket?.send(JSON.stringify({ action, resource: "followups" })),
    setRows: (rows: any[]) => {
      followups = rows;
    },
    followup,
    patient,
    fail: (value: boolean) => {
      fail = value;
    },
  };
}

for (const lang of ["ar", "en"])
  test(`${lang} guardian bookings move from booking requests into the guardian portal tab`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await requestsFixture(page, lang, true, true);
    const guardianRequest = {
      id: "guardian-request",
      patientId: "p1",
      patientName: f.patient.name,
      guardianId: "g1",
      guardianName: "ولي أمر الاختبار",
      startAt: "2026-10-26T09:00:00Z",
      visitType: "exam",
      priority: "normal",
      chiefComplaint: "طلب عبر البوابة",
      notes: "ملاحظة ولي الأمر",
      status: "pending",
      effectiveStatus: "pending",
      version: 3,
    };
    const guardianRow = {
      ...f.followup,
      id: guardianRequest.id,
      source: "guardian_portal",
      requestedDate: guardianRequest.startAt,
      guardianRequest,
    };
    const doctorRow = { ...f.followup, notes: "Book after the lab results" };
    f.setRows([doctorRow, guardianRow]);
    const approvals: any[] = [];
    const approvalScopes: string[] = [];
    await page.route(
      "**/api/v1/staff/booking-requests/guardian-request/approve",
      (route) => {
        approvals.push(route.request().postDataJSON());
        approvalScopes.push(
          route.request().headers()["x-praxisrx-application"],
        );
        f.setRows([
          doctorRow,
          {
            ...guardianRow,
            bookingStatus: "booked",
            appointmentId: "guardian-appointment",
            bookingDay: "2026-10-26",
            bookingOrder: 1,
          },
        ]);
        return route.fulfill({
          json: {
            data: {
              outcome: "approved",
              appointment: {
                id: "guardian-appointment",
                patientId: "p1",
                status: "scheduled",
                bookingDay: "2026-10-26",
                bookingOrder: 1,
              },
            },
          },
        });
      },
    );
    await page
      .getByRole("button", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      })
      .click();
    const rows = page.locator(".reception-followup-request");
    await expect(rows).toHaveCount(1);
    await expect(
      rows.nth(0).locator(".reception-request-source-column dt"),
    ).toHaveText(ar ? "المصدر" : "Source");
    await expect(rows.nth(0).locator(".reception-request-source")).toHaveText(
      ar ? "متابعة الطبيب" : "Doctor Follow-Up",
    );
    const notesLabel = ar ? "الملاحظات" : "Notes";
    const notesHeader = page
      .locator(".reception-request-list-header")
      .getByText(notesLabel, { exact: true });
    // Doctor follow-ups show the doctor's notes; external tests are guardian-only.
    await expect(notesHeader).toHaveCount(1);
    await expect(
      page
        .locator(".reception-request-list-header")
        .getByText(ar ? "الفحوصات" : "Tests", { exact: true }),
    ).toHaveCount(0);
    await expect(rows.nth(0).locator(".reception-request-notes dd")).toHaveText(
      doctorRow.notes,
    );
    expect(
      f.requests.some((path) => path.includes("includeGuardian=true")),
    ).toBe(false);
    await expect(
      page.getByRole("combobox", {
        name: ar ? "المصدر" : "Source",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      f.requests.some((path) => path.includes("source=doctor_followup")),
    ).toBe(true);
    await page.goto("/staff/guardian-portal");
    await page
      .getByRole("tab", {
        name: ar ? "طلبات الحجز" : "Booking Requests",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(1);
    await expect(rows.locator(".reception-request-source")).toHaveText(
      ar ? "بوابة ولي الأمر" : "Guardian Portal",
    );
    expect(
      f.requests.some(
        (path) =>
          path.includes("includeGuardian=true") &&
          path.includes("source=guardian_portal"),
      ),
    ).toBe(true);
    await expect(page.locator('[role="tabpanel"]:visible')).toHaveCount(1);
    for (const width of [1440, 1200, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(rows.locator(".reception-request-source")).toBeVisible();
      await expect(
        rows.getByText(guardianRequest.notes, { exact: true }),
      ).toBeVisible();
      await expect(notesHeader).toHaveCount(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`sources-${lang}-${width}.png`),
        fullPage: true,
      });
    }
    await rows
      .getByRole("button", {
        name: ar ? "استكمال الحجز" : "Complete Booking",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: ar ? "تسجيل/حجز زيارة" : "Register / Book Visit",
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByLabel(ar ? "التاريخ" : "Date", { exact: true }),
    ).toHaveValue(ar ? "2026/10/26" : "26/10/2026");
    await expect(
      dialog.getByLabel(ar ? "نوع الزيارة" : "Visit Type", { exact: true }),
    ).toHaveValue("exam");
    const source = dialog.getByLabel(
      ar ? "مصدر التسجيل / الحجز" : "Registration / Booking Source",
      { exact: true },
    );
    await expect(source).toHaveValue("guardian");
    await expect(source).toBeDisabled();
    const visitNotes = dialog.getByLabel(
      ar ? "ملاحظات" : "Organizational Notes",
      { exact: true },
    );
    await expect(visitNotes).toHaveValue("");
    await visitNotes.fill("Reception note");
    // Without intake rights the guardian's complaint is shown, not editable.
    await expect(dialog.locator(".registration-intake-details")).toContainText(
      guardianRequest.chiefComplaint,
    );
    await expect(
      dialog.getByLabel(ar ? "الشكوى الرئيسية" : "Chief Complaint", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(dialog.getByRole("searchbox")).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: ar ? "تسجيل زيارة" : "Register Visit",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole("button", {
        name: ar ? "حجز زيارة" : "Book Visit",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    // Staff no longer reject or cancel a guardian's request.
    for (const name of ar
      ? ["رفض الطلب", "إلغاء الطلب"]
      : ["Reject Request", "Cancel Request"])
      await expect(
        dialog.getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    expect(f.writes).toHaveLength(0);
    await page.screenshot({
      path: test.info().outputPath(`guardian-booking-dialog-${lang}.png`),
    });
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(approvals).toEqual([
      {
        version: 3,
        reason: "",
        day: "2026-10-26",
        visitType: "exam",
        priority: "normal",
        notes: "Reception note",
        paymentMode: "later",
      },
    ]);
    expect(approvalScopes).toEqual(["reception/guardian-portal"]);
    expect(
      f.writes.filter((write) => write.path === "/staff/appointments"),
    ).toHaveLength(0);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page
      .getByRole("combobox", {
        name: ar ? "حالة الحجز" : "Booking Status",
      })
      .selectOption("booked");
    await expect(notesHeader).toBeVisible();
    await expect(
      rows.getByText(guardianRequest.notes, { exact: true }),
    ).toBeVisible();
  });

for (const lang of ["ar", "en"])
  test(`${lang} reception app completes a saved doctor follow-up through the ordinary booking form`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await requestsFixture(page, lang);
    await page
      .getByRole("button", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/booking-requests$/);
    await expect(
      page.getByRole("heading", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      }),
    ).toBeVisible();
    const row = page.locator(".reception-followup-request");
    await expect(row).toContainText("نور أحمد");
    await expect(row).toContainText(ar ? "متابعة الطبيب" : "Doctor Follow-Up");
    const headers = page.locator(".reception-request-list-header > span");
    const visitDate = row.locator(".reception-request-visit-date");
    const position = row.locator(".reception-request-position");
    await expect(headers).toHaveCount(6);
    await expect(visitDate).toHaveCount(0);
    await expect(position).toHaveCount(0);
    await row
      .getByRole("button", {
        name: ar ? "استكمال الحجز" : "Complete Booking",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByLabel(ar ? "التاريخ" : "Date", { exact: true }),
    ).toHaveValue(ar ? "2026/10/25" : "25/10/2026");
    await expect(
      dialog.getByLabel(ar ? "نوع الزيارة" : "Visit Type", { exact: true }),
    ).toHaveValue("exam");
    await expect(dialog.getByRole("searchbox")).toHaveCount(0);
    const identity = dialog.getByRole("region", {
      name: ar ? "بيانات المريض المختار" : "Selected Patient Details",
      exact: true,
    });
    await expect(identity).toContainText(f.patient.phone);
    await expect(identity).toContainText(f.patient.address);
    await expect(identity).toContainText(f.patient.nationalId);
    await expect(identity.locator('[data-field="dob"]')).toContainText(
      ar ? "2023/05/01" : "01/05/2023",
    );
    await expect(identity.locator('[data-field="gender"]')).toContainText(
      ar ? "أنثى" : "Female",
    );
    await expect(identity).toContainText(f.patient.contacts[0].name);
    await expect(identity).toContainText(f.patient.contacts[0].phone);
    await expect(
      dialog.getByRole("button", {
        name: ar ? "تعديل بيانات المريض" : "Edit Patient Details",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(f.requests).toContain("/staff/patients/p1");
    expect(f.writes).toHaveLength(0);
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/appointments")?.body,
    ).toMatchObject({
      patientId: "p1",
      day: "2026-10-25",
      visitType: "exam",
      source: "doctor-followup",
      followupRecordId: "f1",
      followupRecordVersion: 2,
    });
    const bookingStatus = page.getByLabel(
      ar ? "حالة الحجز" : "Booking Status",
      {
        exact: true,
      },
    );
    // "All" mixes booked and unbooked rows, so it keeps the booking columns.
    await bookingStatus.selectOption("all");
    await expect(row).toBeVisible();
    await expect(headers).toHaveCount(8);
    await expect(visitDate).toHaveCount(1);
    await expect(position).toHaveCount(1);
    await bookingStatus.selectOption("booked");
    await expect(headers.nth(4)).toHaveText(
      ar ? "تاريخ الزيارة" : "Visit Date",
    );
    await expect(headers.nth(5)).toHaveText(ar ? "الدور" : "Position");
    await expect(
      row.locator(".reception-request-visit-date time"),
    ).toHaveAttribute("datetime", "2026-10-25");
    await expect(row.locator(".reception-request-position dd")).toHaveText("1");
    await expect(row.locator(".reception-request-booking")).toHaveCount(0);
    expect(f.requests.some((p) => p.includes("/staff/records"))).toBe(false);
  });

for (const source of ["doctor_followup", "guardian_portal"] as const)
  test(`${source} actions use the linked booking and hide after attendance`, async ({
    page,
  }) => {
    const guardian = source === "guardian_portal";
    const f = await requestsFixture(page, "en", true, guardian, 5);
    const future = {
      ...f.followup,
      source,
      ...(guardian
        ? {
            appointmentActionable: true,
            guardianRequest: { notes: "Parent's booking note" },
          }
        : {}),
      patientName: "Future Booking",
      bookingStatus: "booked",
      appointmentId: "a-future",
      appointmentStatus: "scheduled",
      bookingDay: "2026-10-25",
    };
    const past = {
      ...future,
      id: "f-past",
      patientName: "Past Booking",
      appointmentId: "a-past",
      appointmentActionable: true,
      bookingDay: "2026-10-19",
    };
    const attended = {
      ...past,
      id: "f-attended",
      patientName: "Attended Booking",
      appointmentId: "a-attended",
      appointmentStatus: "arrived",
      appointmentActionable: false,
    };
    const rows = [future, past, attended];
    f.setRows(rows);
    await page.route(
      "**/api/v1/staff/appointments?appointmentId=*",
      (route) => {
        const query = new URL(route.request().url()).searchParams;
        const id = query.get("appointmentId");
        const row = rows.find((entry) => entry.appointmentId === id);
        expect(query.get("status")).toBe("scheduled");
        expect(query.get("patientId")).toBe(f.followup.patientId);
        if (row === future && !guardian)
          expect(query.get("day")).toBe(future.bookingDay);
        return route.fulfill({
          json: {
            data: row
              ? [
                  ...(row === future
                    ? [{ id: "a-other", status: "scheduled" }]
                    : []),
                  {
                    id,
                    patientId: row.patientId,
                    patientName: row.patientName,
                    status: "scheduled",
                    visitType: "exam",
                    priority: "normal",
                    source: guardian ? "guardian" : "doctor-followup",
                    bookingDay: row.bookingDay,
                    version: 4,
                  },
                ]
              : [],
          },
        });
      },
    );
    await page.route("**/api/v1/staff/appointments/a-future", async (route) => {
      expect(route.request().method()).toBe("PUT");
      if (guardian)
        expect(route.request().headers()["x-praxisrx-application"]).toBe(
          "reception/guardian-portal",
        );
      expect(route.request().postDataJSON()).toMatchObject({
        day: "2026-10-26",
        version: 4,
      });
      future.bookingDay = "2026-10-26";
      await route.fulfill({
        json: {
          data: {
            id: future.appointmentId,
            version: 5,
            bookingDay: future.bookingDay,
          },
        },
      });
    });
    await page.route(
      "**/api/v1/staff/appointments/a-past/cancel",
      async (route) => {
        expect(route.request().postDataJSON()).toEqual({
          version: 4,
          reason: "Patient requested cancellation",
        });
        if (guardian) {
          expect(route.request().headers()["x-praxisrx-application"]).toBe(
            "reception/guardian-portal",
          );
          past.appointmentStatus = "cancelled";
          past.appointmentActionable = false;
        } else past.bookingStatus = "pending";
        await route.fulfill({
          json: { data: { id: past.appointmentId, status: "cancelled" } },
        });
      },
    );
    if (guardian) {
      await page.goto("/staff/guardian-portal");
      await page
        .getByRole("tab", { name: "Booking Requests", exact: true })
        .click();
    } else {
      await page
        .getByRole("button", {
          name: "Follow-Up Booking Requests",
          exact: true,
        })
        .click();
    }
    await page
      .getByLabel("Booking Status", { exact: true })
      .selectOption("booked");
    const cards = page.locator(".reception-followup-request");
    const futureRow = cards.filter({ hasText: future.patientName });
    const pastRow = cards.filter({ hasText: past.patientName });
    const attendedRow = cards.filter({ hasText: attended.patientName });
    await expect(attendedRow).toBeVisible();
    await expect(attendedRow.getByRole("button")).toHaveCount(0);
    if (guardian)
      await expect(futureRow).toContainText("Parent's booking note");
    await expect(
      pastRow.getByRole("button", { name: "Edit Visit" }),
    ).toBeVisible();
    const edit = futureRow.getByRole("button", { name: "Edit Visit" });
    const cancel = futureRow.getByRole("button", { name: "Cancel Visit" });
    for (const action of [edit, cancel]) {
      await expect(action).toBeVisible();
      await expect(action).toHaveText("");
      await expect(action.locator("svg")).toBeVisible();
    }

    await edit.click();
    const dialog = page.getByRole("dialog");
    const date = dialog.getByLabel("Date", { exact: true });
    await expect(date).toHaveValue("25/10/2026");
    await date.fill("26/10/2026");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      futureRow.locator(".reception-request-visit-date time"),
    ).toHaveAttribute("datetime", "2026-10-26");

    await pastRow.getByRole("button", { name: "Cancel Visit" }).click();
    await dialog
      .getByLabel("Cancellation Reason")
      .fill("Patient requested cancellation");
    await dialog
      .getByRole("button", { name: "Confirm Cancellation", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText("Visit cancelled");
    if (guardian) {
      await expect(pastRow).toContainText("Cancelled");
      await expect(pastRow.getByRole("button")).toHaveCount(0);
    } else await expect(pastRow).toHaveCount(0);
  });

for (const lang of ["ar", "en"])
  test(`${lang} an undated follow-up requires choosing a booking date`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await requestsFixture(page, lang);
    f.setRows([{ ...f.followup, requestedDate: "" }]);
    await page
      .getByRole("button", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      })
      .click();
    const row = page.locator(".reception-followup-request");
    await expect(row.locator(".reception-request-date dd")).toHaveText(
      ar ? "غير محدد" : "Not Specified",
    );
    await row
      .getByRole("button", {
        name: ar ? "استكمال الحجز" : "Complete Booking",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const date = dialog.getByLabel(ar ? "التاريخ" : "Date", { exact: true });
    await expect(date).toHaveValue("");
    await expect(
      dialog.getByRole("button", { name: ar ? "حفظ" : "Save", exact: true }),
    ).toBeDisabled();
    await date.fill(ar ? "2026/10/25" : "25/10/2026");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((write) => write.path === "/staff/appointments")?.body,
    ).toMatchObject({
      day: "2026-10-25",
      followupRecordId: f.followup.id,
      followupRecordVersion: f.followup.recordVersion,
    });
  });

test("a failed follow-up booking keeps the patient and chosen booking fields", async ({
  page,
}) => {
  const f = await requestsFixture(page);
  f.fail(true);
  await page
    .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
    .click();
  await page
    .getByRole("button", { name: "استكمال الحجز", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("تغيرت المتابعة");
  await expect(dialog.getByLabel("التاريخ", { exact: true })).toHaveValue(
    "2026/10/25",
  );
  await expect(dialog).toContainText("نور أحمد");
  expect(f.writes.filter((w) => w.path === "/staff/appointments")).toHaveLength(
    1,
  );
});

test("read-only reception can inspect requests without booking or clinical access", async ({
  page,
}) => {
  const f = await requestsFixture(page, "ar", false);
  await page
    .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
    .click();
  await expect(page.locator(".reception-followup-request")).toContainText(
    "نور أحمد",
  );
  await expect(
    page.getByRole("button", { name: "استكمال الحجز", exact: true }),
  ).toHaveCount(0);
  expect(f.requests.some((p) => p.includes("/staff/records"))).toBe(false);
  expect(f.writes).toHaveLength(0);
});

test("saved follow-up changes refresh reception immediately without clinical record reads", async ({
  page,
}) => {
  const f = await requestsFixture(page);
  await page
    .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
    .click();
  await expect(page.locator(".reception-followup-request")).toContainText(
    "نور أحمد",
  );
  await expect.poll(f.connected).toBe(true);
  f.setRows([
    {
      ...f.followup,
      id: "new-followup",
      patientName: "آدم الجديد",
      recordVersion: 3,
    },
  ]);
  f.pushEvent("reception.followups.changed");
  await expect(page.locator(".reception-followup-request")).toContainText(
    "آدم الجديد",
  );
  expect(f.requests.some((path) => path.includes("/staff/records"))).toBe(
    false,
  );
});

for (const source of ["doctor_followup", "guardian_portal"] as const) {
  test(`${source} patient search keeps booking requests visible while results load`, async ({
    page,
  }) => {
    const f = await requestsFixture(page, "ar", true, true);
    // Guardian rows always carry the guardian's request, as the API sends.
    const origin =
      source === "guardian_portal" ? { guardianRequest: { notes: "" } } : {};
    f.setRows([
      { ...f.followup, source, ...origin },
      {
        ...f.followup,
        source,
        ...origin,
        id: "f2",
        patientName: "مريم الاختبار",
      },
    ]);
    if (source === "doctor_followup") {
      await page
        .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
        .click();
    } else {
      await page.goto("/staff/guardian-portal");
      await page.getByRole("tab", { name: "طلبات الحجز", exact: true }).click();
    }

    const list = page.locator(".reception-followup-requests");
    const rows = list.locator(".reception-followup-request");
    await expect(rows).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    const before = await list.boundingBox();
    const search = page.getByRole("searchbox", {
      name: "اسم المريض، رقم المريض، الهاتف أو العنوان",
    });
    const heldResponse = Promise.withResolvers<void>();
    const matchesSearch = (url: URL) =>
      url.pathname === "/api/v1/staff/reception/followups" &&
      url.searchParams.get("source") === source &&
      url.searchParams.get("search") === "مريم";
    await page.route(matchesSearch, async (route) => {
      await heldResponse.promise;
      await route.fallback();
    });
    try {
      const started = page.waitForRequest((request) =>
        matchesSearch(new URL(request.url())),
      );
      await search.fill("مريم");
      await started;
      await expect(list).toBeVisible({ timeout: 1500 });
      await expect(list).toHaveAttribute("aria-busy", "true");
      await expect(rows).toHaveCount(2);
      expect(await list.boundingBox()).toEqual(before);
      await expect(
        rows.first().getByRole("button", { name: "استكمال الحجز" }),
      ).toBeDisabled();
      await expect(search).toBeFocused();
    } finally {
      heldResponse.resolve();
    }
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("مريم الاختبار");
    await expect(
      rows.getByRole("button", { name: "استكمال الحجز" }),
    ).toBeEnabled();
    await expect(search).toBeFocused();
    await search.clear();
    await expect(rows).toHaveCount(2);
    await search.fill("5555555555555555");
    const empty = list.locator(".reception-requests-empty");
    await expect(empty.locator("p")).toHaveText(
      "لا توجد طلبات زيارات مطابقة للبحث والتصفية الحالية.",
    );
    await expect(empty.locator("svg")).toHaveCount(0);
    if (source === "guardian_portal") {
      f.setRows([]);
      await search.clear();
      await expect(empty.locator("p")).toHaveText(
        "لا توجد طلبات زيارات بانتظار الحجز.",
      );
      await expect(empty.locator("svg")).toHaveCount(0);
    }
  });
}

test("request filtering and pagination preserve the full list across pages", async ({
  page,
}) => {
  const f = await requestsFixture(page);
  f.setRows(
    Array.from({ length: 26 }, (_, i) => ({
      ...f.followup,
      id: "f" + i,
      patientName: "مريض " + i,
      patientNumber: String(i + 1),
    })),
  );
  await page
    .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
    .click();
  await expect(page.locator(".reception-followup-request")).toHaveCount(25);
  await expect(
    page.getByRole("button", { name: "الصفحة التالية", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "الصفحة السابقة", exact: true }),
  ).toHaveCount(1);
  const pagination = page.getByRole("navigation", {
    name: "ترقيم الصفحات",
    exact: true,
  });
  await pagination
    .getByRole("button", { name: "الصفحة التالية", exact: true })
    .click();
  await expect(page.locator(".reception-followup-request")).toHaveCount(1);
  await expect(page.locator(".reception-followup-request")).toContainText(
    "مريض 25",
  );
  await page
    .getByRole("searchbox", {
      name: "اسم المريض، رقم المريض، الهاتف أو العنوان",
      exact: true,
    })
    .fill("مريض 5");
  await expect(page.locator(".reception-followup-request")).toHaveCount(1);
  await expect(page.locator(".reception-followup-request")).toContainText(
    "مريض 5",
  );
  await expect(pagination).toBeVisible();
  await expect(pagination.locator(".reception-page-number")).toHaveText("1");
  await expect(
    pagination.getByRole("button", { name: "الصفحة التالية", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("تاريخ الزيارة", { exact: true }).fill("2026/10/24");
  await expect(page.locator(".reception-requests-empty")).toBeVisible();
  await expect(page.locator(".reception-followup-request")).toHaveCount(0);
  expect(
    f.requests.some(
      (path) => path.includes("search=") && path.includes("day=2026-10-24"),
    ),
  ).toBe(true);
});

for (const width of [390, 1440])
  test(`booking requests remain compact at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const fixture = await requestsFixture(page);
    await page
      .getByRole("button", { name: "طلبات حجز المتابعة", exact: true })
      .click();
    await expect(page.locator(".reception-followup-request")).toBeVisible();
    const followupDate = page.locator(
      '.reception-followup-request time[datetime="2026-10-25"]',
    );
    await expect(followupDate).toBeVisible();
    await expect(followupDate).not.toContainText(/\d:\d/);
    expect((await followupDate.boundingBox())!.height).toBeLessThan(30);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`booking-requests-${width}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "استكمال الحجز", exact: true })
      .click();
    const identity = page
      .getByRole("dialog")
      .getByRole("region", { name: "بيانات المريض المختار", exact: true });
    await expect(identity).toContainText(fixture.patient.phone);
    await expect(identity).toContainText(fixture.patient.contacts[0].phone);
    expect(
      await identity.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`complete-booking-${width}.png`),
      fullPage: true,
    });
  });

test("a guardian's day request is booked by day without a time or reason", async ({
  page,
}) => {
  const f = await requestsFixture(page, "en", true, true);
  // The request names a clinic day; startAt holds the end of that day.
  const guardianRequest = {
    id: "guardian-day-request",
    patientId: "p1",
    patientName: f.patient.name,
    guardianId: "g1",
    guardianName: "Synthetic Guardian",
    startAt: "2026-10-26T17:00:00Z",
    dayOnly: true,
    visitType: "exam",
    priority: "normal",
    chiefComplaint: "Portal request",
    notes: "",
    status: "pending",
    effectiveStatus: "pending",
    version: 2,
  };
  f.setRows([
    {
      ...f.followup,
      id: guardianRequest.id,
      source: "guardian_portal",
      requestedDate: guardianRequest.startAt,
      guardianRequest,
    },
  ]);
  const approvals: any[] = [];
  await page.route(
    "**/api/v1/staff/booking-requests/guardian-day-request/approve",
    (route) => {
      approvals.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          data: {
            outcome: "approved",
            appointment: {
              id: "guardian-day-appointment",
              patientId: "p1",
              status: "scheduled",
              bookingDay: route.request().postDataJSON().day,
              bookingOrder: 1,
            },
          },
        },
      });
    },
  );
  await page.goto("/staff/guardian-portal");
  await page
    .getByRole("tab", { name: "Booking Requests", exact: true })
    .click();
  await page
    .locator(".reception-followup-request")
    .getByRole("button", { name: "Complete Booking", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Register / Book Visit" });
  // Staff book the requested day by position, with no time or reason field.
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue(
    "26/10/2026",
  );
  await expect(
    dialog.getByLabel("Appointment Time", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByText("Reason / agreement with the guardian"),
  ).toHaveCount(0);
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(approvals).toHaveLength(1);
  expect(approvals[0]).toMatchObject({
    version: 2,
    reason: "",
    day: "2026-10-26",
  });
  expect(approvals[0].startAt).toBeUndefined();
});

test("reception may book a guardian request for another day and type details", async ({
  page,
}) => {
  const f = await requestsFixture(page, "en", true, true);
  const guardianRequest = {
    id: "guardian-adjusted-request",
    patientId: "p1",
    patientName: f.patient.name,
    guardianId: "g1",
    guardianName: "Synthetic Guardian",
    startAt: "2026-10-26T17:00:00Z",
    dayOnly: true,
    visitType: "exam",
    priority: "normal",
    chiefComplaint: "",
    notes: "",
    status: "pending",
    effectiveStatus: "pending",
    version: 5,
  };
  f.setRows([
    {
      ...f.followup,
      id: guardianRequest.id,
      source: "guardian_portal",
      requestedDate: guardianRequest.startAt,
      guardianRequest,
    },
  ]);
  const approvals: any[] = [];
  await page.route(
    "**/api/v1/staff/booking-requests/guardian-adjusted-request/approve",
    (route) => {
      approvals.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          data: {
            outcome: "approved",
            appointment: {
              id: "guardian-adjusted-appointment",
              patientId: "p1",
              status: "scheduled",
              bookingDay: route.request().postDataJSON().day,
              bookingOrder: 1,
            },
          },
        },
      });
    },
  );
  await page.goto("/staff/guardian-portal");
  await page
    .getByRole("tab", { name: "Booking Requests", exact: true })
    .click();
  await page
    .locator(".reception-followup-request")
    .getByRole("button", { name: "Complete Booking", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Register / Book Visit" });
  const date = dialog.getByLabel("Date", { exact: true });
  await date.fill("27/10/2026");
  await date.blur();
  await dialog.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await dialog
    .getByLabel("Organizational Notes", { exact: true })
    .fill("Called the guardian");
  await dialog
    .getByLabel("Note to Doctor", { exact: true })
    .fill("Asked about a fever");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(approvals).toEqual([
    {
      version: 5,
      reason: "",
      day: "2026-10-27",
      visitType: "exam",
      priority: "urgent",
      notes: "Called the guardian",
      paymentMode: "later",
      doctorNote: "Asked about a fever",
    },
  ]);
});

test("booked follow-ups show the booking's own visit type beside the request", async ({
  page,
}) => {
  const f = await requestsFixture(page, "en");
  const changed = {
    ...f.followup,
    id: "f-changed",
    patientName: "Changed Type",
    bookingStatus: "booked",
    appointmentId: "a-changed",
    appointmentStatus: "scheduled",
    appointmentActionable: true,
    bookingDay: "2026-10-25",
    appointmentVisitType: "exam-urgent",
    appointmentVisitTypeNameAr: "كشف مستعجل",
    appointmentVisitTypeNameEn: "Urgent Exam",
  };
  const same = {
    ...changed,
    id: "f-same",
    patientName: "Same Type",
    appointmentId: "a-same",
    appointmentVisitType: "exam",
    appointmentVisitTypeNameAr: "متابعة",
    appointmentVisitTypeNameEn: "Review",
  };
  f.setRows([changed, same]);
  await page
    .getByRole("button", { name: "Follow-Up Booking Requests", exact: true })
    .click();
  await page
    .getByLabel("Booking Status", { exact: true })
    .selectOption("booked");
  const cards = page.locator(".reception-followup-request");
  const changedType = cards
    .filter({ hasText: "Changed Type" })
    .locator(".reception-request-visit-type dd");
  await expect(changedType.locator("span")).toHaveText("Urgent Exam");
  await expect(changedType.locator("small")).toHaveText("Requested: Review");
  const sameType = cards
    .filter({ hasText: "Same Type" })
    .locator(".reception-request-visit-type dd");
  await expect(sameType).toHaveText("Review");
  await expect(sameType.locator("small")).toHaveCount(0);
});

test("a booked request whose visit was cancelled says so instead of keeping its position", async ({
  page,
}) => {
  const f = await requestsFixture(page, "en");
  const booked = {
    ...f.followup,
    id: "f-live",
    patientName: "Live Booking",
    bookingStatus: "booked",
    appointmentId: "a-live",
    appointmentStatus: "scheduled",
    appointmentActionable: true,
    bookingDay: "2026-10-25",
    bookingOrder: 3,
  };
  const cancelled = {
    ...booked,
    id: "f-cancelled",
    patientName: "Cancelled Booking",
    appointmentId: "a-cancelled",
    appointmentStatus: "cancelled",
    appointmentActionable: false,
    bookingOrder: 2,
  };
  f.setRows([booked, cancelled]);
  await page
    .getByRole("button", { name: "Follow-Up Booking Requests", exact: true })
    .click();
  await page
    .getByLabel("Booking Status", { exact: true })
    .selectOption("booked");
  const cards = page.locator(".reception-followup-request");
  const live = cards.filter({ hasText: "Live Booking" });
  await expect(live.locator(".reception-request-position dd")).toHaveText("3");
  await expect(live.locator(".reception-request-visit-date small")).toHaveCount(
    0,
  );
  const ended = cards.filter({ hasText: "Cancelled Booking" });
  await expect(ended.locator(".reception-request-position dd")).toHaveText("—");
  await expect(ended.locator(".reception-request-visit-date small")).toHaveText(
    "Cancelled",
  );
});

for (const lang of ["ar", "en"])
  test(`${lang} completing a follow-up whose requested type is no longer offered shows it as unavailable`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await requestsFixture(page, lang);
    f.setRows([
      {
        ...f.followup,
        visitType: "retired",
        visitTypeNameAr: "كشف",
        visitTypeNameEn: "Consult",
      },
    ]);
    await page
      .getByRole("button", {
        name: ar ? "طلبات حجز المتابعة" : "Follow-Up Booking Requests",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "استكمال الحجز" : "Complete Booking",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const type = dialog.getByLabel(ar ? "نوع الزيارة" : "Visit Type", {
      exact: true,
    });
    await expect(type).toHaveValue("retired");
    const shown = type.locator("option:checked");
    await expect(shown).toHaveText(
      ar ? "كشف (غير متاح)" : "Consult (Unavailable)",
    );
    await expect(shown).toHaveAttribute("disabled", "");
    await type.selectOption("exam");
    await expect(type).toHaveValue("exam");
    await expect(type.locator('option[value="retired"]')).toHaveCount(0);
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(
      f.writes.find((w) => w.path === "/staff/appointments")?.body,
    ).toMatchObject({ visitType: "exam", followupRecordId: "f1" });
  });

test("follow-up edit and cancel explain when the clinic switched them off", async ({
  page,
}) => {
  const f = await requestsFixture(page, "en");
  await page.route("**/api/v1/staff/reception/registration-policy", (route) =>
    route.fulfill({
      json: { data: { disableCancellation: true, disableRescheduling: true } },
    }),
  );
  f.setRows([
    {
      ...f.followup,
      bookingStatus: "booked",
      appointmentId: "a-blocked",
      appointmentStatus: "scheduled",
      appointmentActionable: true,
      bookingDay: "2026-10-25",
    },
  ]);
  await page
    .getByRole("button", { name: "Follow-Up Booking Requests", exact: true })
    .click();
  await page
    .getByLabel("Booking Status", { exact: true })
    .selectOption("booked");
  const card = page.locator(".reception-followup-request");
  const edit = card.getByRole("button", { name: "Edit Visit", exact: true });
  const cancel = card.getByRole("button", {
    name: "Cancel Visit",
    exact: true,
  });
  await expect(edit).toBeDisabled();
  await expect(edit).toHaveAttribute(
    "data-tooltip",
    "Booking edits are turned off in Registration & Booking Rules.",
  );
  await expect(cancel).toBeDisabled();
  await expect(cancel).toHaveAttribute(
    "data-tooltip",
    "Cancellation is turned off in Registration & Booking Rules.",
  );
  expect(f.writes).toHaveLength(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} reception reads the external test results a guardian reported`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 1440 : 390, height: 900 });
    const f = await requestsFixture(page, lang, true, true);
    const guardianRequest = {
      id: "guardian-results-request",
      patientId: "p1",
      patientName: f.patient.name,
      guardianId: "g1",
      guardianName: "Synthetic Guardian",
      startAt: "2026-10-26T17:00:00Z",
      dayOnly: true,
      visitType: "exam",
      priority: "normal",
      chiefComplaint: "Portal request",
      notes: "Guardian booking note",
      status: "pending",
      effectiveStatus: "pending",
      version: 1,
      testResults: [
        {
          name: "Chest X-ray",
          category: "imaging",
          testDate: "2026-10-18",
          source: "",
          provider: "Scan Center",
          result: "No consolidation",
          attachments: [
            {
              id: "report",
              name: "xray.png",
              mediaType: "image/png",
              size: 9,
            },
          ],
        },
        {
          name: "Blood count",
          result: "Report reviewed",
        },
      ],
    };
    f.setRows([
      {
        ...f.followup,
        id: guardianRequest.id,
        source: "guardian_portal",
        requestedDate: guardianRequest.startAt,
        guardianRequest,
      },
      {
        ...f.followup,
        id: "guardian-request-without-results",
        source: "guardian_portal",
        requestedDate: guardianRequest.startAt,
        guardianRequest: {
          ...guardianRequest,
          id: "guardian-request-without-results",
          notes: "No tests submitted",
          testResults: [],
        },
      },
    ]);
    await page.goto("/staff/guardian-portal");
    await page
      .getByRole("tab", {
        name: ar ? "طلبات الحجز" : "Booking Requests",
        exact: true,
      })
      .click();
    const rows = page.locator(".reception-followup-request");
    const row = rows.filter({ hasText: "Guardian booking note" });
    const noTests = rows.filter({ hasText: "No tests submitted" });
    await expect(noTests).toBeVisible();
    const resultLabel = ar ? "النتيجة" : "Result";
    await expect(
      noTests.getByRole("button", { name: resultLabel, exact: true }),
    ).toHaveCount(0);
    await expect(row.locator(".reception-request-notes dd")).toHaveText(
      "Guardian booking note",
    );
    const resultButton = row.getByRole("button", {
      name: resultLabel,
      exact: true,
    });
    const testsLabel = ar ? "الفحوصات" : "Tests";
    await expect(row.getByText(testsLabel, { exact: true })).toHaveCount(1);
    if (ar) {
      await expect(
        page
          .locator(".reception-request-list-header")
          .getByText(testsLabel, { exact: true }),
      ).toBeVisible();
    }
    await resultButton.press("Enter");
    const reported = page.getByRole("dialog", {
      name: ar
        ? "نتائج فحوصات خارجية كما أبلغ بها ولي الأمر"
        : "External Test Results As reported by the guardian",
      exact: true,
    });
    await expect(reported).toBeVisible();
    await expect(
      reported.getByText(f.patient.name, { exact: true }),
    ).toHaveCount(0);
    await expect(
      reported.getByText("Chest X-ray", { exact: true }),
    ).toBeVisible();
    const result = reported.locator("li").filter({
      has: page.getByText("Chest X-ray", { exact: true }),
    });
    // Each result starts as a closed card under the window's own title.
    await expect(
      reported.getByText("النتائج المسجلة بواسطة ولي الأمر"),
    ).toHaveCount(0);
    await expect(result.getByText("No consolidation")).toBeHidden();
    await result.locator("summary").click();
    await expect(
      result.getByRole("heading", { name: resultLabel, exact: true }),
    ).toBeVisible();
    await expect(result.getByText("No consolidation")).toBeVisible();
    await expect(reported.getByText("Scan Center")).toBeVisible();
    await expect(
      reported.getByText(ar ? "أشعة" : "Imaging", { exact: true }),
    ).toBeVisible();
    await expect(
      reported.getByText("Blood count", { exact: true }),
    ).toBeVisible();
    await reported
      .locator(".booking-test-result-item")
      .filter({ hasText: "Blood count" })
      .locator("summary")
      .click();
    await expect(reported.getByText("Report reviewed")).toBeVisible();
    // Staff open the guardian's report through the staff file route.
    await page.route("**/api/v1/staff/booking-requests/files/report", (route) =>
      route.fulfill({
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/C6UAAAAASUVORK5CYII=",
          "base64",
        ),
        contentType: "image/png",
      }),
    );
    await expect(
      result.getByRole("heading", {
        name: ar ? "المرفقات" : "Attachments",
        exact: true,
      }),
    ).toBeVisible();
    const attachment = result.locator("li").filter({ hasText: "xray.png" });
    await expect(
      attachment.getByRole("button", {
        name: ar ? "تنزيل" : "Download",
        exact: true,
      }),
    ).toBeVisible();
    const view = attachment.getByRole("button", {
      name: ar ? "عرض" : "View",
      exact: true,
    });
    await view.click();
    const preview = page.getByRole("dialog", { name: "xray.png", exact: true });
    await expect(preview.getByRole("img", { name: "xray.png" })).toBeVisible();
    const close = ar ? "إغلاق" : "Close";
    await preview.getByRole("button", { name: close, exact: true }).click();
    await expect(view).toBeFocused();
    await reported.getByRole("button", { name: close, exact: true }).click();
    await expect(resultButton).toBeFocused();

    await row
      .getByRole("button", {
        name: ar ? "استكمال الحجز" : "Complete Booking",
        exact: true,
      })
      .click();
    const booking = page.getByRole("dialog", {
      name: ar ? "تسجيل/حجز زيارة" : "Register / Book Visit",
    });
    await expect(booking).toBeVisible();
    await expect(booking.getByText("Chest X-ray", { exact: true })).toHaveCount(
      0,
    );
  });
}

// "All" shows the booking columns beside the guardian columns; a pending
// row's labelled "Complete Booking" button must still fit its actions column.
test("all requests keep complete booking inside its row", async ({ page }) => {
  const f = await requestsFixture(page, "ar", true, true);
  const request = {
    id: "guardian-pending",
    patientId: "p1",
    patientName: f.patient.name,
    guardianId: "g1",
    guardianName: "ولي أمر الاختبار",
    startAt: "2026-10-26T09:00:00Z",
    visitType: "exam",
    priority: "normal",
    chiefComplaint: "",
    notes: "ملاحظة طويلة من ولي الأمر عن حالة المريض",
    status: "pending",
    effectiveStatus: "pending",
    version: 1,
  };
  const pending = {
    ...f.followup,
    id: request.id,
    source: "guardian_portal",
    requestedDate: request.startAt,
    guardianRequest: request,
  };
  f.setRows([
    pending,
    {
      ...pending,
      id: "guardian-booked",
      bookingStatus: "booked",
      appointmentId: "guardian-appointment",
      bookingDay: "2026-10-26",
      bookingOrder: 1,
      guardianRequest: {
        ...request,
        id: "guardian-booked",
        status: "approved",
      },
    },
  ]);
  await page.goto("/staff/guardian-portal");
  await page.getByRole("tab", { name: "طلبات الحجز", exact: true }).click();
  await page.getByLabel("حالة الحجز", { exact: true }).selectOption("all");
  const row = page.locator(".reception-followup-request", {
    has: page.getByRole("button", { name: "استكمال الحجز" }),
  });
  await expect(row).toHaveCount(1);
  for (const width of [1920, 1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const button = await row
      .getByRole("button", { name: "استكمال الحجز" })
      .boundingBox();
    const box = await row.boundingBox();
    expect(button && box).toBeTruthy();
    expect(button!.x).toBeGreaterThanOrEqual(box!.x);
    expect(button!.x + button!.width).toBeLessThanOrEqual(box!.x + box!.width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: test.info().outputPath("all-requests-actions.png"),
  });
});
