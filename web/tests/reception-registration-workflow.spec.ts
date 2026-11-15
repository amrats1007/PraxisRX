import { expect, test, type Locator, type Page } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function selectedPatient(page: Page, lang: "ar" | "en") {
  const f = await registrationDesignFixture(page, {
    lang,
    extraPermissions: [
      "visits.intake",
      "visits.intake.create",
      "results.capture",
      "attachments.upload",
    ],
  });
  const deskSearch = page.locator(".reception-patient-search");
  const search = deskSearch.getByRole("combobox");
  await search.fill("Nour");
  await deskSearch
    .getByRole("option")
    .filter({ hasText: f.patient.name })
    .click();
  const dialog = page.getByRole("dialog");
  return { ...f, dialog, search };
}

async function openSection(section: Locator) {
  if (!(await section.evaluate((node: HTMLDetailsElement) => node.open)))
    await section.locator(":scope > summary").click();
}

for (const lang of ["ar", "en"] as const) {
  for (const mode of ["arrival", "booking"] as const) {
    test(`${lang} ${mode} doctor note stays separate through drafts and request retry`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
      const f = await registrationDesignFixture(page, { lang });
      const open = async () => {
        const search = page
          .locator(".reception-patient-search")
          .getByRole("combobox");
        await search.fill("");
        await search.fill("Nour");
        await page
          .getByRole("option")
          .filter({ hasText: f.patient.name })
          .click();
        return page.getByRole("dialog");
      };
      const dialog = await open();
      const label = f.ar ? "ملاحظة للطبيب" : "Note to doctor";
      const note = "ملاحظة مستقلة للطبيب\nSecond line for this visit";
      if (mode === "booking") {
        await dialog
          .getByRole("button", {
            name: f.ar ? "حجز زيارة" : "Book visit",
            exact: true,
          })
          .click();
        await dialog
          .getByLabel(f.ar ? "التاريخ" : "Date", { exact: true })
          .fill(f.ar ? "2026/10/20" : "20/10/2026");
      }
      await dialog.getByLabel(label, { exact: true }).fill(note);
      await dialog
        .getByLabel(f.ar ? "ملاحظات" : "Organizational notes", { exact: true })
        .fill("Organizational only");
      await dialog.press("Escape");
      await open();
      if (mode === "booking")
        await dialog
          .getByRole("button", {
            name: f.ar ? "حجز زيارة" : "Book visit",
            exact: true,
          })
          .click();
      await expect(dialog.getByLabel(label, { exact: true })).toHaveValue(note);
      await dialog.screenshot({
        path: test
          .info()
          .outputPath(`doctor-note-registration-${lang}-${mode}.png`),
      });
      const writes: { path: string; body: any; key?: string }[] = [];
      const path = mode === "booking" ? "appointments" : "visits";
      await page.route(`**/api/v1/staff/${path}`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        writes.push({
          path,
          body: route.request().postDataJSON(),
          key: route.request().headers()["idempotency-key"],
        });
        if (writes.length === 1)
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Synthetic uncertain note save",
              },
            },
          });
        return route.fulfill({
          json: {
            data: {
              ...writes[0].body,
              id: "note-visit",
              version: 1,
              status: mode === "booking" ? "scheduled" : "waiting",
            },
          },
        });
      });
      await page.route(
        "**/api/v1/staff/visits/note-visit/registration",
        (route) => {
          writes.push({
            path: "registration",
            body: route.request().postDataJSON(),
            key: route.request().headers()["idempotency-key"],
          });
          return route.fulfill({
            json: {
              data: {
                ...writes[0].body,
                ...writes.at(-1)!.body,
                id: "note-visit",
                version: 2,
              },
            },
          });
        },
      );
      await dialog
        .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
        .click();
      await dialog
        .getByRole("button", {
          name: f.ar ? "إعادة نفس الطلب" : "Retry same request",
          exact: true,
        })
        .click();
      if (mode === "arrival")
        await dialog
          .getByRole("button", {
            name: f.ar ? "استكمال التسجيل" : "Continue registration",
            exact: true,
          })
          .click();
      await expect(dialog).toHaveCount(0);
      expect(writes[0].body.doctorNote).toBe(note);
      expect(writes[1]).toEqual(writes[0]);
      if (mode === "booking")
        expect(writes[0].body.notes).toBe("Organizational only");
      else
        expect(writes[2].body).toMatchObject({
          doctorNote: note,
          notes: "Organizational only",
        });
    });
  }
}

test("patient-only registration does not expose a visit doctor note", async ({
  page,
}) => {
  await registrationDesignFixture(page, { lang: "en", patientOnly: true });
  await page
    .locator(".reception-heading-actions")
    .getByRole("button", { name: "New patient", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByLabel("Note to doctor", { exact: true }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} search copy and removed registration controls stay consistent in both modes`, async ({
    page,
  }) => {
    const f = await selectedPatient(page, lang);
    await expect(f.search).toHaveAttribute(
      "placeholder",
      f.ar
        ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
        : "Patient name, patient number, phone or address",
    );
    await expect(
      f.dialog.getByRole("button", {
        name: f.ar ? "مريض جديد" : "New patient",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(f.dialog.locator('input[type="file"]')).toHaveCount(0);
    await expect(f.dialog.locator(".registration-results-details")).toHaveCount(
      0,
    );
    await expect(
      f.dialog.getByText(
        f.ar
          ? "بيانات المريض وتفاصيل الزيارة والحجز"
          : "Patient details, visit registration and booking",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      f.dialog.getByText(
        f.ar
          ? "مراجعة المريض والحجز والتجهيز في نافذة واحدة"
          : "Review the patient, booking and preparation in one window",
        { exact: true },
      ),
    ).toHaveCount(0);
    const save = f.dialog.getByRole("button", {
      name: f.ar ? "حفظ" : "Save",
      exact: true,
    });
    await expect(save).toBeVisible();
    await expect(
      f.dialog.getByText(
        f.ar
          ? "الرسوم والبيانات المطلوبة تُستكمل قبل الدخول لغرفة الكشف. النتائج اختيارية."
          : "Complete required intake and fees before room entry. Results are optional.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    await expect(save).toBeVisible();
    await expect(
      f.dialog.getByText(
        f.ar
          ? "الحجز لا يثبت الحضور. يبدأ الدور عند حضور المريض في يوم الموعد."
          : "Booking does not record arrival. Queue order starts when the patient attends.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await expect(f.dialog.locator(".registration-results-details")).toHaveCount(
      0,
    );
    expect(f.mutations).toEqual([]);
  });

  test(`${lang} mode switching preserves complaint and measurements while booking submits only complaint`, async ({
    page,
  }) => {
    const complaintText =
      "Synthetic complaint retained across modes\nSecond complaint line";
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await selectedPatient(page, lang),
      complaint = f.dialog.locator(".registration-intake-details"),
      measurements = f.dialog.locator(".registration-intake-details"),
      complaintInput = f.dialog.getByLabel(
        f.ar ? "الشكوى الرئيسية" : "Chief complaint",
        { exact: true },
      );
    await openSection(complaint);
    const [firstLine, secondLine] = complaintText.split("\n");
    await complaintInput.fill(firstLine);
    await complaintInput.press("Enter");
    await complaintInput.pressSequentially(secondLine);
    await expect(complaintInput).toHaveValue(complaintText);
    await openSection(measurements);
    const weight = f.dialog.getByLabel(f.ar ? "الوزن" : "Weight", {
        exact: true,
      }),
      temperature = f.dialog.getByLabel(f.ar ? "درجة الحرارة" : "Temperature", {
        exact: true,
      }),
      height = f.dialog.getByLabel(f.ar ? "الطول" : "Height", { exact: true }),
      posture = f.dialog.getByLabel(
        f.ar ? "وضع قياس الطول" : "Height posture",
        { exact: true },
      );
    await weight.fill("15");
    await temperature.fill("37.2");
    await height.fill("98");
    await posture.selectOption("recumbent");
    const labels = await measurements
      .locator("input, select, textarea")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("aria-label")),
      );
    expect(labels).toEqual(
      f.ar
        ? [
            "الشكوى الرئيسية",
            "الطول",
            "وضع قياس الطول",
            "الوزن",
            "درجة الحرارة",
          ]
        : [
            "Chief complaint",
            "Height",
            "Height posture",
            "Weight",
            "Temperature",
          ],
    );
    await expect(complaint.locator("input[type=number]")).toHaveCount(3);
    await expect(
      measurements.getByLabel(f.ar ? "الشكوى الرئيسية" : "Chief complaint", {
        exact: true,
      }),
    ).toHaveCount(1);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    await expect(
      measurements.locator('input[type="number"], select'),
    ).toHaveCount(0);
    await openSection(complaint);
    await expect(complaintInput).toHaveValue(complaintText);
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "تسجيل زيارة" : "Register visit",
        exact: true,
      })
      .click();
    await openSection(measurements);
    await expect(weight).toHaveValue("15");
    await expect(temperature).toHaveValue("37.2");
    await expect(height).toHaveValue("98");
    await expect(posture).toHaveValue("recumbent");
    await f.dialog
      .getByRole("button", {
        name: f.ar ? "حجز زيارة" : "Book visit",
        exact: true,
      })
      .click();
    await f.dialog
      .getByLabel(f.ar ? "التاريخ" : "Date", { exact: true })
      .fill(f.day().day);
    await expect(
      f.dialog.getByLabel(f.ar ? "الدور" : "Booking position", { exact: true }),
    ).toHaveCount(0);
    const bookings: { body: any; key?: string }[] = [];
    await page.route("**/api/v1/staff/appointments", (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      bookings.push({
        body: route.request().postDataJSON(),
        key: route.request().headers()["idempotency-key"],
      });
      return route.fulfill({
        json: {
          data: {
            ...bookings[0].body,
            id: "complaint-booking",
            bookingDay: bookings[0].body.day,
            bookingOrder: bookings[0].body.bookingOrder || 3,
            startAt: "",
            status: "scheduled",
            version: 1,
          },
        },
      });
    });
    await f.dialog
      .getByRole("button", { name: f.ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(f.dialog).toHaveCount(0);
    expect(bookings).toHaveLength(1);
    expect(bookings[0].key).toBeTruthy();
    expect(bookings[0].body).toMatchObject({
      patientId: f.patient.id,
      chiefComplaint: complaintText,
    });
    for (const field of [
      "observations",
      "arrivedAt",
      "attendance",
      "appointmentId",
      "slotAt",
    ])
      expect(bookings[0].body).not.toHaveProperty(field);
    expect(f.mutations).toEqual([]);
  });
}

// This test verifies command selection and that the desk renders the resulting
// server projections. Backend tests separately prove attendance/list semantics.
for (const mode of ["arrival", "booking"] as const) {
  test(`${mode} save issues one correct command and refreshes its corresponding desk list`, async ({
    page,
  }) => {
    const f = await selectedPatient(page, "ar"),
      writes: { path: string; body: any; key?: string }[] = [];
    await openSection(f.dialog.locator(".registration-intake-details"));
    await f.dialog
      .getByLabel("الشكوى الرئيسية", { exact: true })
      .fill("شكوى اصطناعية للتحقق");
    let booked: any;
    await page.route("**/api/v1/staff/appointments?**", (route) =>
      route.fulfill({
        json: { data: booked ? [booked] : [] },
        headers: { "X-Has-More": "false" },
      }),
    );
    for (const resource of ["visits", "appointments"]) {
      await page.route(`**/api/v1/staff/${resource}`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const body = route.request().postDataJSON();
        writes.push({
          path: new URL(route.request().url()).pathname,
          body,
          key: route.request().headers()["idempotency-key"],
        });
        let saved: any = { ...body, patientName: f.patient.name, version: 1 };
        if (resource === "visits") {
          saved = {
            ...saved,
            id: "workflow-visit",
            visitId: "workflow-visit",
            kind: "visit",
            status: "waiting",
            arrivedAt: f.day().serverNow,
            operatingDay: f.day().day,
            queueOrder: 2,
          };
          f.setDay({
            ...f.day(),
            rows: [...f.day().rows, saved],
            counts: { ...f.day().counts, waiting: 2 },
          });
        } else {
          saved = booked = {
            ...saved,
            id: "workflow-booking",
            status: "confirmed",
            bookingDay: body.day,
            bookingOrder: body.bookingOrder || 3,
            startAt: "",
          };
        }
        return route.fulfill({ json: { data: saved } });
      });
    }
    if (mode === "booking") {
      await f.dialog
        .getByRole("button", { name: "حجز زيارة", exact: true })
        .click();
      const date = f.dialog.getByLabel("التاريخ", { exact: true });
      await date.fill((await date.getAttribute("min"))!);
    } else {
      await openSection(f.dialog.locator(".registration-intake-details"));
      await f.dialog.getByLabel("الوزن", { exact: true }).fill("14");
      await f.dialog.getByLabel("درجة الحرارة", { exact: true }).fill("37");
      await f.dialog.getByLabel("الطول", { exact: true }).fill("96");
    }
    await f.dialog.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(f.dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe(
      `/api/v1/staff/${mode === "arrival" ? "visits" : "appointments"}`,
    );
    expect(writes[0].key).toBeTruthy();
    expect(writes[0].body).toMatchObject({
      patientId: f.patient.id,
      chiefComplaint: "شكوى اصطناعية للتحقق",
    });
    const queue = page.locator(".reception-queue-panel tbody"),
      bookings = page.locator(".reception-booking-panel tbody");
    if (mode === "arrival") {
      expect(writes[0].body.observations).toMatchObject({
        weight: { value: 14, unit: "kg" },
        temperature: { value: 37, unit: "°C" },
        height: { value: 96, unit: "cm", posture: "standing" },
      });
      await expect(
        queue.locator(".reception-child").filter({ hasText: f.patient.name }),
      ).toHaveCount(1);
      await expect(
        bookings.getByRole("row").filter({ hasText: f.patient.name }),
      ).toHaveCount(0);
    } else {
      expect(writes[0].body).not.toHaveProperty("observations");
      await expect(
        bookings.getByRole("row").filter({ hasText: f.patient.name }),
      ).toHaveCount(1);
      await expect(
        queue.locator(".reception-child").filter({ hasText: f.patient.name }),
      ).toHaveCount(0);
      expect(f.day().counts.waiting).toBe(1);
    }
    expect(f.mutations).toEqual([]);
  });
}

for (const width of [1440, 390]) {
  test(`Arabic ${width}px new-patient contacts start open with accessible add/remove controls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 1024 : 844 });
    await registrationDesignFixture(page);
    const search = page.locator(".reception-patient-search");
    await search
      .getByRole("combobox")
      .fill("Synthetic new patient visual check");
    await search
      .getByRole("option", { name: "تسجيل مريض جديد", exact: true })
      .click();
    const dialog = page.getByRole("dialog"),
      contacts = dialog.locator(".registration-contact-details");
    await expect(
      dialog.getByRole("heading", {
        name: "بيانات المريض الجديد",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      dialog.locator("#registration-new-patient-fields > legend"),
    ).toHaveCount(0);
    await expect(contacts).toHaveAttribute("open", "");
    for (const name of ["الاسم 1", "الهاتف 1", "صلة القرابة 1", "العنوان 1"])
      await expect(contacts.getByLabel(name, { exact: true })).toBeVisible();
    await expect(
      contacts.getByRole("button", { name: "حذف جهة اتصال 1", exact: true }),
    ).toBeVisible();
    await expect(
      contacts.getByRole("button", { name: "إضافة جهة اتصال", exact: true }),
    ).toBeVisible();
    await dialog.screenshot({
      path: test.info().outputPath(`new-patient-${width}.png`),
    });
    await contacts.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`contacts-${width}.png`),
      fullPage: true,
    });
  });

  test(`Arabic ${width}px selected patient combined intake remains reachable in arrival and booking`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 1024 : 844 });
    const f = await selectedPatient(page, "ar"),
      complaint = f.dialog.locator(".registration-intake-details"),
      measurements = f.dialog.locator(".registration-intake-details");
    await f.dialog.screenshot({
      path: test.info().outputPath(`selected-patient-${width}.png`),
    });
    await openSection(complaint);
    await f.dialog
      .getByLabel("الشكوى الرئيسية", { exact: true })
      .fill("شكوى اصطناعية للمعاينة");
    await openSection(measurements);
    const posture = f.dialog.getByLabel("وضع قياس الطول", { exact: true });
    await posture.scrollIntoViewIfNeeded();
    await expect(posture).toBeInViewport();
    expect(
      await f.dialog
        .locator(".modal-content")
        .evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: test.info().outputPath(`arrival-sections-${width}.png`),
      fullPage: true,
    });
    await f.dialog
      .getByRole("button", { name: "حجز زيارة", exact: true })
      .click();
    await openSection(complaint);
    await complaint.scrollIntoViewIfNeeded();
    await expect(
      f.dialog.getByLabel("الشكوى الرئيسية", { exact: true }),
    ).toHaveValue("شكوى اصطناعية للمعاينة");
    await expect(
      measurements.locator('input[type="number"], select'),
    ).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath(`booking-complaint-${width}.png`),
      fullPage: true,
    });
  });
}

test("editing a booking preserves its saved complaint while retaining the notes draft until saving", async ({
  page,
}) => {
  const f = await registrationDesignFixture(page, {
      lang: "ar",
      extraPermissions: ["visits.intake", "visits.intake.create"],
    }),
    appointment = {
      id: "prefill-appointment",
      patientId: f.patient.id,
      patientName: f.patient.name,
      startAt: "2026-10-13T10:30:00Z",
      status: "confirmed",
      visitType: "exam",
      priority: "normal",
      source: "staff",
      notes: "",
      doctorNote: "ملاحظة أصلية للطبيب",
      version: 3,
      chiefComplaint: "شكوى محفوظة مع الحجز",
    };
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({
      json: { data: [appointment] },
      headers: { "X-Has-More": "false" },
    }),
  );
  await page.reload();
  const bookingRow = page
    .locator(".reception-booking-panel tbody tr")
    .filter({ hasText: f.patient.name });
  const openEdit = async () => {
    await bookingRow.locator(".reception-action-menu > summary").click();
    await page
      .locator(".reception-action-menu-items")
      .getByRole("button", { name: "تعديل الزيارة", exact: true })
      .click();
  };
  await openEdit();
  const dialog = page.getByRole("dialog"),
    input = dialog.getByLabel("ملاحظات", { exact: true });
  await expect(dialog.locator(".registration-intake-details")).toHaveCount(0);
  await expect(
    dialog.getByLabel("سبب تعديل الحجز", { exact: true }),
  ).toHaveCount(0);
  await expect(input).toBeDisabled();
  await dialog.getByRole("button", { name: "تعديل", exact: true }).click();
  await input.fill("تحديث ملاحظات الحجز");
  await expect(dialog.getByLabel("ملاحظة للطبيب", { exact: true })).toHaveValue(
    "ملاحظة أصلية للطبيب",
  );
  await dialog
    .getByLabel("ملاحظة للطبيب", { exact: true })
    .fill("مسودة ملاحظة للطبيب");
  await dialog.press("Escape");
  await openEdit();
  await expect(input).toHaveValue("تحديث ملاحظات الحجز");
  await expect(dialog.getByLabel("ملاحظة للطبيب", { exact: true })).toHaveValue(
    "مسودة ملاحظة للطبيب",
  );
  await expect(input).toBeDisabled();
  await dialog.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog.getByLabel("ملاحظة للطبيب", { exact: true }).fill("");
  const writes: { method: string; body: any; key?: string }[] = [];
  await page.route(
    "**/api/v1/staff/appointments/prefill-appointment",
    (route) => {
      const req = route.request();
      if (req.method() !== "PUT") return route.fallback();
      writes.push({
        method: req.method(),
        body: req.postDataJSON(),
        key: req.headers()["idempotency-key"],
      });
      return route.fulfill({
        json: { data: { ...appointment, ...writes[0].body, version: 4 } },
      });
    },
  );
  await dialog.locator(".registration-save").click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("PUT");
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].body).toMatchObject({
    notes: "تحديث ملاحظات الحجز",
    doctorNote: "",
    version: 3,
  });
  expect(writes[0].body).not.toHaveProperty("observations");
  expect(writes[0].body).not.toHaveProperty("chiefComplaint");
  expect(writes[0].body).not.toHaveProperty("reason");
  expect(f.mutations).toEqual([]);
});
