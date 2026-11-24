import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

for (const lang of ["ar", "en"] as const) {
  test(`${lang} doctor and reception previews have identical content and geometry except full-list links`, async ({
    page,
  }) => {
    const f = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff/dashboard",
    });
    const snapshot = f.day();
    const waiting = {
      ...snapshot.rows[0],
      status: "waiting",
      dob: "2020-05-17",
      dobEstimated: true,
      gender: "female",
      address: "Recorded patient address",
    };
    const room = {
      ...waiting,
      id: "room-preview",
      visitId: "room-preview",
      status: "in_room",
      priority: "urgent",
    };
    f.setDay({
      ...snapshot,
      rows: [waiting],
      rooms: [room],
      counts: { ...snapshot.counts, waiting: 1, inRoom: 1 },
    });
    await page.route("**/api/v1/staff/dashboard", (route) =>
      route.fulfill({
        json: {
          data: {
            ...snapshot,
            queue: [waiting],
            rooms: [room],
            counts: { waiting: 1, inRoom: 1 },
          },
        },
      }),
    );
    let role = "assistant";
    await page.route("**/api/v1/staff/auth/me", (route) =>
      route.fulfill({
        json: {
          data: {
            actor: {
              id: "preview-user",
              portal: "staff",
              workspaceRole: role,
              name: "Synthetic user",
              permissions: ["*"],
            },
            csrf: "fixture",
          },
        },
      }),
    );
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      const views = [];
      for (const workspace of ["assistant", "doctor"]) {
        role = workspace;
        await page.goto("/staff/dashboard");
        const panels = page.locator(".reception-home-panels");
        await expect(
          panels.locator(".reception-home-waiting tbody tr"),
        ).toHaveCount(1);
        await expect(
          panels.locator(".reception-home-bookings tbody tr"),
        ).toHaveCount(1);
        await page.evaluate(() => document.fonts.ready);
        views.push(
          await panels.locator(".reception-home-panel").evaluateAll((panels) =>
            panels.map((panel) => {
              const origin = panel.getBoundingClientRect();
              return Array.from(
                panel.querySelectorAll(
                  "header,h2,.reception-home-room-patient,.reception-home-room-badges,.reception-pill,table,th,td,.patient-name-label",
                ),
              ).map((element) => {
                const style = getComputedStyle(element),
                  box = element.getBoundingClientRect();
                return {
                  text: element.textContent?.replace(/\s+/g, " ").trim(),
                  font: style.fontSize,
                  weight: style.fontWeight,
                  color: style.color,
                  background: style.backgroundColor,
                  padding: style.padding,
                  x: Math.round(box.x - origin.x),
                  y: Math.round(box.y - origin.y),
                  width: Math.round(box.width),
                  height: Math.round(box.height),
                };
              });
            }),
          ),
        );
        // Reception has two full-list links; the doctor has only the booking
        // day calendar.
        await expect(panels.locator("button")).toHaveCount(
          workspace === "doctor" ? 1 : 2,
        );
        await expect(
          panels.locator(".reception-home-bookings .numeric-date-control"),
        ).toHaveCount(workspace === "doctor" ? 1 : 0);
        await panels.screenshot({
          path: test
            .info()
            .outputPath(`${lang}-${width}-${workspace}-previews.png`),
        });
      }
      expect(views[1]).toHaveLength(views[0].length);
      for (const [panelIndex, reference] of views[0].entries()) {
        const actual = views[1][panelIndex];
        expect(actual).toHaveLength(reference.length);
        for (const [
          index,
          { x, y, width, height, ...appearance },
        ] of reference.entries()) {
          const {
            x: actualX,
            y: actualY,
            width: actualWidth,
            height: actualHeight,
            ...actualAppearance
          } = actual[index];
          expect(actualAppearance).toEqual(appearance);
          expect(
            Math.max(
              Math.abs(x - actualX),
              Math.abs(y - actualY),
              Math.abs(width - actualWidth),
              Math.abs(height - actualHeight),
            ),
          ).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(f.mutations).toHaveLength(0);
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`reception home ${lang} shows all six waiting visits and bookings below the full-width room`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1050 });
    const fixture = await receptionFixture(page, {
      permissions: ["*"],
      lang,
      path: "/staff",
    });
    const rows = Array.from({ length: 6 }, (_, index) => ({
      ...fixture.day().rows[0],
      id: `waiting-${index}`,
      visitId: `waiting-${index}`,
      patientName: `Waiting patient ${index + 1}`,
      queueOrder: index + 1,
    }));
    fixture.setDay({
      ...fixture.day(),
      rows,
      counts: { ...fixture.day().counts, waiting: 6, expected: 6, inRoom: 1 },
      rooms: [
        {
          ...rows[0],
          visitId: "room-patient",
          patientName: "Room patient",
          status: "in_room",
        },
      ],
    });
    const bookingQueries: string[] = [];
    await page.route(/\/api\/v1\/staff\/appointments\?/, (route) => {
      bookingQueries.push(route.request().url());
      const counts =
        new URL(route.request().url()).searchParams.get("countsOnly") ===
        "true";
      return route.fulfill({
        json: {
          data: counts
            ? { scheduled: 6, cancelled: 0 }
            : rows.map((row, index) => ({
                ...row,
                id: `booking-${index}`,
                visitId: null,
                arrivedAt: null,
                patientName: `Booked patient ${index + 1}`,
                bookingOrder: index + 1,
                bookingDay: fixture.day().day,
                startAt: "2026-10-13T09:00:00Z",
                status: "scheduled",
              })),
        },
      });
    });
    await page.reload();
    const waiting = page.locator(".reception-home-waiting");
    const bookings = page.locator(".reception-home-bookings");
    const room = page.locator(".reception-home-room");
    await expect(waiting.locator("tbody tr")).toHaveCount(6);
    await expect(bookings.locator("tbody tr")).toHaveCount(6);
    await expect(waiting.locator("tbody .patient-name-text")).toHaveText(
      rows.map((row) => row.patientName),
    );
    await expect(bookings.locator("tbody .patient-name-text")).toHaveText(
      [1, 2, 3, 4, 5, 6].map((index) => `Booked patient ${index}`),
    );
    await expect(waiting.locator(".reception-home-panel-count")).toHaveText(
      "6",
    );
    await expect(bookings.locator(".reception-home-panel-count")).toHaveText(
      "6",
    );
    await expect(room).toContainText("Room patient");
    const roomBox = (await room.boundingBox())!;
    const waitingBox = (await waiting.boundingBox())!;
    const bookingBox = (await bookings.boundingBox())!;
    const parentBox = (await page
      .locator(".reception-home-panels")
      .boundingBox())!;
    expect(Math.abs(roomBox.width - parentBox.width)).toBeLessThan(2);
    expect(roomBox.y + roomBox.height).toBeLessThan(waitingBox.y);
    expect(Math.abs(waitingBox.y - bookingBox.y)).toBeLessThan(2);
    expect(Math.abs(waitingBox.width - bookingBox.width)).toBeLessThan(2);
    await page.screenshot({
      path: test.info().outputPath(`home-three-sections-${lang}-desktop.png`),
      fullPage: true,
    });
    expect(
      fixture.requests.some(
        (path) => path.includes("reception/day?") && path.includes("limit=200"),
      ),
    ).toBe(true);
    expect(
      bookingQueries.some(
        (path) =>
          path.includes("appointments?") &&
          path.includes("limit=200") &&
          path.includes("sort=queue") &&
          path.includes("day=2026-10-13"),
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 390, height: 900 });
    const mobileRoom = (await room.boundingBox())!;
    const mobileWaiting = (await waiting.boundingBox())!;
    const mobileBookings = (await bookings.boundingBox())!;
    expect(mobileRoom.y + mobileRoom.height).toBeLessThan(mobileWaiting.y);
    expect(mobileWaiting.y + mobileWaiting.height).toBeLessThan(
      mobileBookings.y,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`home-three-sections-${lang}-phone.png`),
      fullPage: true,
    });
    await bookings
      .getByRole("button", {
        name:
          lang === "ar"
            ? "عرض قائمة الحجز كاملة"
            : "View the Full Booking List",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/staff\/reception$/);
    expect(fixture.mutations).toHaveLength(0);
  });
}

test("booking-only reception home shows bookings without reading the waiting list or room", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
    permissions: ["appointments.read"],
    path: "/staff",
  });
  await expect(page.locator(".reception-home-bookings")).toContainText(
    "Little Adam",
  );
  await expect(
    page.locator(".reception-home-waiting, .reception-home-room"),
  ).toHaveCount(0);
  expect(fixture.requests.some((path) => path.includes("reception/day"))).toBe(
    false,
  );
  expect(fixture.mutations).toHaveLength(0);
});

test("queue-only reception home does not read appointment data", async ({
  page,
}) => {
  const fixture = await receptionFixture(page, {
    permissions: ["queue.read"],
    path: "/staff",
  });
  await expect(page.locator(".reception-home-waiting")).toContainText(
    "Little Nour",
  );
  await expect(page.locator(".reception-home-bookings")).toHaveCount(0);
  expect(fixture.requests.some((path) => path.includes("/appointments?"))).toBe(
    false,
  );
});
