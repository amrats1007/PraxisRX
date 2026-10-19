import { expect, test } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

for (const action of [
  "visit.room_entry",
  "visit.cancel",
  "visit.arrive",
  "appointment.cancel",
]) {
  test(`${action} refreshes both list positions without reload or focus`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
    await serveRegistrationBuild(page);
    const f = await receptionFixture(page, { permissions: ["*"], lang: "ar" });
    const waiting = [1, 2, 3].map((rank) => ({
      ...f.day().rows[0],
      id: `visit:v${rank}`,
      visitId: `v${rank}`,
      patientId: `p${rank}`,
      patientName: `مريض ${rank}`,
      queueOrder: rank,
      version: 1,
    }));
    f.setDay({
      ...f.day(),
      rows: waiting,
      counts: { ...f.day().counts, waiting: 3 },
    });
    let bookings = [1, 2, 3].map((rank) => ({
      id: `a${rank}`,
      patientId: `p${rank}`,
      patientName: `حجز ${rank}`,
      bookingDay: f.day().day,
      bookingOrder: rank,
      status: "scheduled",
      version: 1,
      visitType: "exam",
    }));
    await page.route("**/api/v1/staff/appointments?**", (route) =>
      route.fulfill({
        json: { data: bookings },
        headers: { "X-Has-More": "false" },
      }),
    );
    await page.reload();
    const queue = page.locator(".reception-queue-panel .reception-rank");
    const booked = page.locator(".reception-booking-panel .reception-rank");
    await expect(queue).toHaveText(["1", "2", "3"]);
    await expect(booked).toHaveText(["1", "2", "3"]);
    await expect.poll(f.connectionCount).toBeGreaterThan(0);
    const queueChanges =
      action.startsWith("visit.") && action !== "visit.arrive";
    if (queueChanges) {
      f.setDay({
        ...f.day(),
        rows: waiting
          .slice(1)
          .map((row, i) => ({ ...row, queueOrder: i + 1, version: 2 })),
        counts: { ...f.day().counts, waiting: 2 },
      });
    }
    const bookingChanges =
      action === "appointment.cancel" ||
      action === "visit.arrive" ||
      action === "visit.cancel";
    if (bookingChanges)
      bookings = bookings
        .slice(1)
        .map((row, i) => ({ ...row, bookingOrder: i + 1, version: 2 }));
    f.pushEvent(action);
    await expect(queue).toHaveText(queueChanges ? ["1", "2"] : ["1", "2", "3"]);
    await expect(booked).toHaveText(
      bookingChanges ? ["1", "2"] : ["1", "2", "3"],
    );
    if (queueChanges)
      await expect(
        page.locator(".reception-queue-panel .reception-child").first(),
      ).toContainText("مريض 2");
    if (bookingChanges)
      await expect(
        page.locator(".reception-booking-panel .reception-child").first(),
      ).toContainText("حجز 2");
    expect(f.mutations).toHaveLength(0);
  });
}
