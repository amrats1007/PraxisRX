import { test, expect } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  for (const [future, registered] of [
    [false, false],
    [true, false],
    [false, true],
  ] as const) {
    test(`${lang} existing ${future ? "future" : "today"} ${registered ? "registered visit" : "booking"} conflict is announced as a toast`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
      const f = await registrationDesignFixture(page, { lang });
      const ar = lang === "ar";
      const bookingDay = future ? "2026-10-15" : "2026-10-13";
      await page.route("**/api/v1/staff/appointments?**", (route) =>
        route.fulfill({
          json: {
            data: [
              {
                id: "existing-booking",
                patientId: f.patient.id,
                bookingDay,
                status: registered ? "arrived" : "scheduled",
                ...(registered ? { arrivedAt: "2026-10-13T08:30:00Z" } : {}),
                visitType: "exam",
                priority: "normal",
                version: 3,
              },
            ],
          },
          headers: { "X-Has-More": "false" },
        }),
      );
      const writes: any[] = [];
      await page.route("**/api/v1/staff/visits", (route) => {
        writes.push(route.request().postDataJSON());
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: future
                ? "patient_booking_pending"
                : "patient_booking_same_day",
              message: "Unclear booking conflict",
            },
          },
        });
      });
      const search = page.locator(".reception-patient-search");
      await search.getByRole("combobox").fill("Nour");
      await search
        .getByRole("option")
        .filter({ hasText: f.patient.name })
        .click();
      const dialog = page.getByRole("dialog");
      const note = dialog.getByLabel(ar ? "ملاحظة للطبيب" : "Note to Doctor", {
        exact: true,
      });
      await note.fill("Keep this note");
      const save = dialog.getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      });
      await save.click();
      const displayedDate = ar
        ? bookingDay.replaceAll("-", "/")
        : future
          ? "15/10/2026"
          : "13/10/2026";
      const message = registered
        ? ar
          ? `للمريض زيارة مسجلة في قائمة الانتظار بتاريخ ${displayedDate}. راجع الزيارة من قائمة الانتظار بدلاً من إنشاء زيارة جديدة.`
          : `This patient has a visit registered in the waiting list on ${displayedDate}. Review it in the waiting list instead of creating a new visit.`
        : ar
          ? `يوجد حجز قائم للمريض بتاريخ ${displayedDate}. راجع الحجز القائم من قائمة الحجوزات أولاً وعدّله أو ألغِه أو قم بتسجيل الحضور منه بدلاً من إنشاء زيارة مستقلة.`
          : `This patient has an existing booking on ${displayedDate}. Review the existing booking in the booking list first, then edit it, cancel it or record attendance from it instead of creating a separate visit.`;
      const toast = page.locator('.toast[role="alert"]');
      await expect(toast).toHaveText(message);
      await expect(
        dialog.locator(".registration-booking-notice"),
      ).toHaveCount(0);
      await expect(note).toHaveValue("Keep this note");
      await save.click();
      await expect(toast.first()).toHaveText(message);
      expect(writes).toHaveLength(1);
    });
  }
  test(`${lang} same-day conflict with a closed visit says it left the waiting list`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await registrationDesignFixture(page, { lang });
    const ar = lang === "ar";
    await page.route("**/api/v1/staff/appointments?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "closed-visit-booking",
              patientId: f.patient.id,
              bookingDay: "2026-10-13",
              status: "arrived",
              arrivedAt: "2026-10-13T07:30:00Z",
              visitClosed: 1,
              visitType: "exam",
              priority: "normal",
              version: 4,
            },
            {
              id: "later-booking",
              patientId: f.patient.id,
              bookingDay: "2026-10-15",
              status: "scheduled",
              visitType: "exam",
              priority: "normal",
              version: 1,
            },
          ],
        },
        headers: { "X-Has-More": "false" },
      }),
    );
    await page.route("**/api/v1/staff/visits", (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: "patient_booking_same_day", message: "x" } },
      }),
    );
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("Nour");
    await search
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(page.locator('.toast[role="alert"]')).toHaveText(
      ar
        ? "للمريض زيارة بتاريخ 2026/10/13 أُغلقت ولم تعد في قائمة الانتظار، ولا يُسمح بحجز آخر للمريض في نفس اليوم. اختر تاريخاً آخر."
        : "This patient already had a visit on 13/10/2026. It is closed and no longer in the waiting list, and another booking on the same day is not allowed. Choose another date.",
    );
  });
  test(`${lang} walk-in rejected for an active visit shows only the server reason`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    const f = await registrationDesignFixture(page, { lang });
    const ar = lang === "ar";
    const message = ar
      ? "للمريض زيارة أخرى مفتوحة في الانتظار أو داخل غرفة الفحص؛ راجعها في قائمة الانتظار أولاً"
      : "This patient already has another open visit waiting or in the exam room; review it in the waiting list first";
    await page.route("**/api/v1/staff/visits", (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: "patient_already_arrived", message } },
      }),
    );
    const search = page.locator(".reception-patient-search");
    await search.getByRole("combobox").fill("Nour");
    await search
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(page.locator('.toast[role="alert"]')).toHaveText(message);
  });
}
