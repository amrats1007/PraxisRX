import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  for (const role of ["assistant", "doctor"]) {
    test(`${role} home ${lang} paginates every waiting patient and booking independently`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      const fixture = await receptionFixture(page, {
        permissions: ["*"],
        lang,
        role,
        path: "/staff/dashboard",
      });
      let total = 23;
      let day = fixture.day().day;
      const rows = Array.from({ length: 23 }, (_, index) => ({
        ...fixture.day().rows[0],
        id: `visit-${index + 1}`,
        patientName: `Patient ${index + 1}`,
        queueOrder: index + 1,
        bookingOrder: index + 1,
      }));
      // A smaller server page proves that patients beyond the first API response
      // remain reachable, independently of the ten-row display page.
      const respond = async (
        route: import("@playwright/test").Route,
        booking: boolean,
      ) => {
        const url = new URL(route.request().url());
        const offset = Number(url.searchParams.get("offset") || 0);
        const more = offset + 12 < total;
        const selected = rows.slice(offset, Math.min(total, offset + 12));
        await route.fulfill({
          headers: { "X-Has-More": String(more), "X-Page-Limit": "12" },
          json: {
            data: booking
              ? url.searchParams.get("countsOnly") === "true"
                ? { scheduled: total }
                : selected.map((row) => ({
                    ...row,
                    status: "scheduled",
                    startAt: `${day}T09:00:00Z`,
                  }))
              : {
                  ...fixture.day(),
                  day,
                  serverNow: `${day}T09:00:00Z`,
                  nextDayAt: `${day}T21:00:00Z`,
                  rows: selected,
                  counts: { ...fixture.day().counts, waiting: total },
                  hasMore: more,
                },
          },
        });
      };
      await page.route("**/api/v1/staff/reception/day?**", (route) =>
        respond(route, false),
      );
      await page.route("**/api/v1/staff/appointments?**", (route) =>
        respond(route, true),
      );
      await page.reload();
      const waiting = page.locator(".reception-home-waiting");
      const bookings = page.locator(".reception-home-bookings");
      for (const panel of [waiting, bookings]) {
        await expect(panel.locator("tbody tr")).toHaveCount(10);
        await expect(panel.locator(".reception-home-panel-count")).toHaveText(
          "23",
        );
        await expect(panel.locator("nav button").first()).toBeDisabled();
      }
      await waiting.locator("nav button").last().click();
      await expect(waiting.locator("tbody .patient-name-text")).toHaveText(
        Array.from({ length: 10 }, (_, i) => `Patient ${i + 11}`),
      );
      await expect(
        bookings.locator("tbody .patient-name-text").first(),
      ).toHaveText("Patient 1");
      for (const panel of [waiting, bookings]) {
        if (panel === bookings)
          await panel.locator("nav button").last().click();
        await panel.locator("nav button").last().click();
        await expect(panel.locator("tbody .patient-name-text")).toHaveText([
          "Patient 21",
          "Patient 22",
          "Patient 23",
        ]);
        await expect(panel.locator("nav button").last()).toBeDisabled();
        await expect(
          panel.locator("tbody .reception-home-queue-order"),
        ).toHaveText(["21", "22", "23"]);
      }
      // Background queue changes must clamp a page that no longer exists.
      total = 12;
      fixture.pushEvent("appointment.cancel");
      for (const panel of [waiting, bookings]) {
        await expect(panel.locator("tbody .patient-name-text")).toHaveText([
          "Patient 11",
          "Patient 12",
        ]);
        await expect(panel.locator("nav button").last()).toBeDisabled();
        await panel.locator("nav button").first().click();
        await expect(panel.locator("tbody tr")).toHaveCount(10);
        await expect(
          panel.locator("tbody .patient-name-text").first(),
        ).toHaveText("Patient 1");
        await panel.locator("nav button").last().click();
        await expect(panel.locator("tbody tr")).toHaveCount(2);
      }
      // A new clinic day starts both lists at their first page.
      day = "2026-10-14";
      fixture.pushEvent("workday_rollover");
      for (const panel of [waiting, bookings]) {
        await expect(panel.locator("tbody tr")).toHaveCount(10);
        await expect(
          panel.locator("tbody .patient-name-text").first(),
        ).toHaveText("Patient 1");
        await expect(panel.locator("nav button").first()).toBeDisabled();
      }
      await page.setViewportSize({ width: 390, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`${role}-${lang}-pagination-mobile.png`),
        fullPage: true,
      });
      total = 0;
      fixture.pushEvent("appointment.cancel");
      for (const panel of [waiting, bookings]) {
        await expect(panel.locator("tbody tr")).toHaveCount(0);
        await expect(panel.locator("[data-empty-state]").first()).toBeVisible();
        await expect(panel.locator("nav")).toHaveCount(0);
      }
      expect(fixture.mutations).toHaveLength(0);
    });
  }
