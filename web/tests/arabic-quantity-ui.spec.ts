import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const) {
  test(`${lang} age stays consistent in waiting, booking, search, registration and patient file`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-16T09:00:00Z") });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, {
      lang,
      permissions: [
        "patients.read",
        "patients.register",
        "queue.read",
        "appointments.manage",
      ],
    });
    const patient = {
      id: "p1",
      patientNumber: "1234",
      name: lang === "ar" ? "طفل لاختبار العمر" : "Age test patient",
      dob: "2026-10-01",
      gender: "male",
      phone: "01000000001",
      version: 1,
    };
    const age = lang === "ar" ? "15 يوم" : "15 days";
    f.setDay({
      ...f.day(),
      day: "2026-10-16",
      serverNow: "2026-10-16T09:00:00Z",
      nextDayAt: "2026-10-16T21:00:00Z",
      rows: f
        .day()
        .rows.map((row: any) => ({
          ...row,
          dob: patient.dob,
          patientName: patient.name,
          operatingDay: "2026-10-16",
        })),
    });
    await page.route("**/api/v1/staff/patients?**", (route) =>
      route.fulfill({ json: { data: [patient] } }),
    );
    await page.route("**/api/v1/staff/patients/p1", (route) =>
      route.fulfill({ json: { data: patient } }),
    );
    await page.route("**/api/v1/staff/appointments?**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "quantity-booking",
              patientId: patient.id,
              patientNumber: patient.patientNumber,
              patientName: patient.name,
              dob: patient.dob,
              startAt: "2026-10-16T10:00:00Z",
              bookingDay: "2026-10-16",
              bookingOrder: 1,
              status: "scheduled",
              visitType: "exam",
              priority: "normal",
              version: 1,
            },
          ],
        },
      }),
    );
    await page.goto("/staff/reception");
    await expect(
      page.locator(".reception-queue-panel .reception-row-identity"),
    ).toHaveText(age);
    await expect(
      page.locator(".reception-booking-panel .reception-row-identity"),
    ).toHaveText(age);

    const topSearch = page.locator(".reception-patient-search");
    await topSearch.getByRole("combobox").fill(patient.name);
    const option = topSearch
      .getByRole("option")
      .filter({ hasText: patient.name });
    await expect(option.locator('[data-field="age"]')).toContainText(age);
    await option.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(".registration-patient-details")).toContainText(
      age,
    );
    await expect(dialog).not.toContainText("15 أيام");
    await dialog.locator(".modal-close").click();

    await page.goto("/staff/patient-file");
    await page.getByRole("combobox").fill(patient.name);
    await page.getByRole("option").filter({ hasText: patient.name }).click();
    await expect(page.locator(".reception-file-identity")).toContainText(age);
    await expect(page.locator(".reception-file-identity")).not.toContainText(
      "15 أيام",
    );
    expect(f.mutations).toEqual([]);
  });
}
