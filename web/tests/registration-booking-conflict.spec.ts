import { test, expect } from "@playwright/test";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  for (const future of [false, true]) {
    test(`${lang} existing ${future ? "future" : "today"} booking notice contains only the requested two lines`, async ({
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
                status: "scheduled",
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
      const note = dialog.getByLabel(ar ? "ملاحظة للطبيب" : "Note to doctor", {
        exact: true,
      });
      await note.fill("Keep this note");
      const save = dialog.getByRole("button", {
        name: ar ? "حفظ" : "Save",
        exact: true,
      });
      await save.click();
      const conflict = dialog.getByRole("region", {
        name: ar ? "الحجز القائم للمريض" : "Existing patient booking",
      });
      const displayedDate = ar
        ? bookingDay.replaceAll("-", "/")
        : future
          ? "15/10/2026"
          : "13/10/2026";
      const heading = ar
        ? `يوجد حجز قائم للمريض بتاريخ ${displayedDate}.`
        : `This patient has an existing booking on ${displayedDate}.`;
      const instruction = ar
        ? "راجع الحجز القائم من قائمة الحجوزات أولاً وعدّله أو ألغِه أو قم بتسجيل الحضور منه بدلاً من إنشاء زيارة مستقلة."
        : "Review the existing booking in the booking list first, then edit it, cancel it or record attendance from it instead of creating a separate visit.";
      await expect(conflict).toHaveText(heading + instruction);
      await expect(conflict.getByRole("button")).toHaveCount(0);
      await expect(conflict.locator("p")).toHaveCount(1);
      await expect(note).toHaveValue("Keep this note");
      await save.click();
      await expect(conflict).toHaveText(heading + instruction);
      await expect(page.locator('.toast[role="alert"]')).toHaveCount(0);
      expect(writes).toHaveLength(1);
    });
  }
}
