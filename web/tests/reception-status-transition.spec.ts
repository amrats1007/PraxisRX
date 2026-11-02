import { expect, test, type Locator, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

type ListKind = "queue" | "booking";
type Result = { rows: Record<string, any>[]; error?: string };

async function statusFixture(page: Page, lang: "ar" | "en", width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-10-13T09:00:00Z"));
  await serveRegistrationBuild(page);
  const fixture = await receptionFixture(page, { permissions: ["*"], lang });
  const day = fixture.day();
  const visit = day.rows[0];
  const queue = new Map<string, Result>();
  for (const [status, prefix, count] of [
    ["waiting", "Waiting", 6],
    ["in_room", "In room", 2],
    ["post_consultation", "Consulted", 3],
    ["cancelled", "Cancelled visit", 0],
  ] as const)
    queue.set(status, {
      rows: Array.from({ length: count }, (_, index) => ({
        ...visit,
        id: `visit:${status}-${index}`,
        visitId: `${status}-${index}`,
        appointmentId: undefined,
        patientId: `patient-${status}-${index}`,
        canonicalPatientId: `patient-${status}-${index}`,
        patientName: `${prefix} patient ${index + 1}`,
        status,
        queueOrder: index + 1,
      })),
    });
  const booking = new Map<string, Result>();
  for (const [status, prefix, count] of [
    ["scheduled", "Scheduled", 5],
    ["cancelled", "Cancelled", 1],
  ] as const)
    booking.set(status, {
      rows: Array.from({ length: count }, (_, index) => ({
        id: `booking-${status}-${index}`,
        patientId: `booked-patient-${status}-${index}`,
        patientName: `${prefix} booking ${index + 1}`,
        bookingDay: day.day,
        bookingOrder: index + 1,
        status,
        version: 1,
        visitType: "exam",
        priority: "normal",
        source: "staff",
        cancelledReason: status === "cancelled" ? "Synthetic cancellation" : "",
      })),
    });
  const holds = new Map<
    string,
    { started: () => void; released: Promise<void>; release: () => void }
  >();
  await page.route(
    /\/api\/v1\/staff\/(?:reception\/day|appointments)\?/,
    async (route) => {
      const url = new URL(route.request().url());
      const kind: ListKind = url.pathname.endsWith("/reception/day")
        ? "queue"
        : "booking";
      if (url.searchParams.get("countsOnly") === "true") {
        await route.fulfill({
          json: { data: { scheduled: 5, cancelled: 1 } },
        });
        return;
      }
      const status =
        url.searchParams.get("status") ||
        (kind === "queue" ? "waiting" : "scheduled");
      const hold = holds.get(`${kind}:${status}`);
      hold?.started();
      if (hold) await hold.released;
      const result = (kind === "queue" ? queue : booking).get(status)!;
      if (result.error) {
        await route.fulfill({
          status: 503,
          json: {
            error: { code: "temporarily_unavailable", message: result.error },
          },
        });
        return;
      }
      await route.fulfill({
        json: {
          data:
            kind === "queue"
              ? {
                  ...day,
                  rows: result.rows,
                  counts: {
                    ...day.counts,
                    waiting: 6,
                    inRoom: 2,
                    postConsultation: 3,
                    cancelled: 0,
                  },
                  room: null,
                  hasMore: false,
                }
              : result.rows,
        },
        headers: { "X-Has-More": "false", "X-Page-Limit": "50" },
      });
    },
  );
  await page.reload();
  const queuePanel = page.locator(".reception-queue-panel");
  const bookingPanel = page.locator(".reception-booking-panel");
  await expect(queuePanel.locator("tbody tr")).toHaveCount(6, {
    timeout: 15000,
  });
  await expect(bookingPanel.locator("tbody tr")).toHaveCount(5, {
    timeout: 15000,
  });
  await page.evaluate(() => document.fonts.ready);
  return {
    ...fixture,
    queuePanel,
    bookingPanel,
    queue,
    booking,
    hold: (kind: ListKind, status: string) => {
      let started!: () => void;
      let release!: () => void;
      const pending = new Promise<void>((resolve) => (started = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      holds.set(`${kind}:${status}`, { started, released, release });
      return { pending, release };
    },
  };
}

async function expectPendingListPreserved(
  panel: Locator,
  previousName: string,
  previousHeight: number,
) {
  // Read after multiple paints so an intermediate empty/loading frame is exposed.
  await panel.page().evaluate(async () => {
    for (let frame = 0; frame < 3; frame++)
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
  });
  await expect(panel.locator("table")).toBeVisible();
  await expect(panel.getByText(previousName, { exact: true })).toBeVisible();
  expect((await panel.boundingBox())!.height).toBeGreaterThanOrEqual(
    previousHeight - 1,
  );
}

for (const lang of ["en", "ar"] as const)
  for (const width of [1440, 390])
    test(`${lang} ${width}px queue and booking status changes retain their displayed lists until ready`, async ({
      page,
    }) => {
      const fixture = await statusFixture(page, lang, width);
      const { queuePanel, bookingPanel } = fixture;
      const queueHeight = (await queuePanel.boundingBox())!.height;
      const queueRequest = fixture.hold("queue", "in_room");
      try {
        await queuePanel
          .locator('.reception-queue-counts button[data-status="in_room"]')
          .click();
        await queueRequest.pending;
        await expectPendingListPreserved(
          queuePanel,
          "Waiting patient 1",
          queueHeight,
        );
      } finally {
        queueRequest.release();
      }
      await expect(queuePanel.locator("tbody tr")).toHaveCount(2, {
        timeout: 15000,
      });
      await expect(queuePanel).toContainText("In room patient 1");
      await expect(queuePanel).not.toContainText("Waiting patient 1");
      await expect(
        queuePanel.locator('button[data-status="in_room"]'),
      ).toHaveAttribute("aria-pressed", "true");

      const bookingHeight = (await bookingPanel.boundingBox())!.height;
      const bookingRequest = fixture.hold("booking", "cancelled");
      try {
        await bookingPanel
          .locator(
            '.reception-booking-statuses button[data-status="cancelled"]',
          )
          .click();
        await bookingRequest.pending;
        await expectPendingListPreserved(
          bookingPanel,
          "Scheduled booking 1",
          bookingHeight,
        );
      } finally {
        bookingRequest.release();
      }
      await expect(bookingPanel.locator("tbody tr")).toHaveCount(1, {
        timeout: 15000,
      });
      await expect(bookingPanel).toContainText("Cancelled booking 1");
      await expect(bookingPanel).not.toContainText("Scheduled booking 1");
      await expect(
        bookingPanel.locator('button[data-status="cancelled"]'),
      ).toHaveAttribute("aria-pressed", "true");
      expect(fixture.mutations).toEqual([]);
    });

test("rapid status switches commit the latest selection when earlier responses finish later", async ({
  page,
}) => {
  const fixture = await statusFixture(page, "en", 1440);
  const { queuePanel, bookingPanel } = fixture;
  const roomRequest = fixture.hold("queue", "in_room");
  const consultedRequest = fixture.hold("queue", "post_consultation");
  try {
    await queuePanel.locator('button[data-status="in_room"]').click();
    await roomRequest.pending;
    await queuePanel.locator('button[data-status="post_consultation"]').click();
    await consultedRequest.pending;
    await expect(queuePanel.locator("table")).toBeVisible();
    await expect(queuePanel).toContainText("Waiting patient 1");
    consultedRequest.release();
    await expect(queuePanel).toContainText("Consulted patient 1");
    await expect(
      queuePanel.locator('button[data-status="post_consultation"]'),
    ).toHaveAttribute("aria-pressed", "true");
    const olderResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith("/reception/day") &&
        url.searchParams.get("status") === "in_room"
      );
    });
    roomRequest.release();
    await (await olderResponse).finished();
    await expectPendingListPreserved(
      queuePanel,
      "Consulted patient 1",
      (await queuePanel.boundingBox())!.height,
    );
    await expect(queuePanel).not.toContainText("In room patient 1");
  } finally {
    roomRequest.release();
    consultedRequest.release();
  }

  // Returning to the already displayed chip must also supersede a pending tab.
  const cancelledRequest = fixture.hold("booking", "cancelled");
  try {
    await bookingPanel.locator('button[data-status="cancelled"]').click();
    await cancelledRequest.pending;
    await bookingPanel.locator('button[data-status="scheduled"]').click();
    await expect(bookingPanel).toContainText("Scheduled booking 1");
    const olderResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname.endsWith("/appointments") &&
        url.searchParams.get("status") === "cancelled" &&
        url.searchParams.get("countsOnly") !== "true"
      );
    });
    cancelledRequest.release();
    await (await olderResponse).finished();
    await expectPendingListPreserved(
      bookingPanel,
      "Scheduled booking 1",
      (await bookingPanel.boundingBox())!.height,
    );
    await expect(bookingPanel).not.toContainText("Cancelled booking 1");
    await expect(
      bookingPanel.locator('button[data-status="scheduled"]'),
    ).toHaveAttribute("aria-pressed", "true");
  } finally {
    cancelledRequest.release();
  }
  expect(fixture.mutations).toEqual([]);
});

test("empty and failed status results settle explicitly and a failed list remains retryable", async ({
  page,
}) => {
  const fixture = await statusFixture(page, "en", 1440);
  const { queuePanel, bookingPanel } = fixture;
  const emptyRequest = fixture.hold("queue", "cancelled");
  try {
    const height = (await queuePanel.boundingBox())!.height;
    await queuePanel.locator('button[data-status="cancelled"]').click();
    await emptyRequest.pending;
    await expectPendingListPreserved(queuePanel, "Waiting patient 1", height);
  } finally {
    emptyRequest.release();
  }
  await expect(queuePanel.locator("tbody tr")).toHaveCount(0);
  await expect(queuePanel.locator(".reception-empty")).toBeVisible();
  await expect(
    queuePanel.locator('button[data-status="cancelled"]'),
  ).toHaveAttribute("aria-pressed", "true");

  const cancelledRows = fixture.booking.get("cancelled")!.rows;
  fixture.booking.set("cancelled", {
    rows: [],
    error: "Synthetic booking status unavailable",
  });
  const failedRequest = fixture.hold("booking", "cancelled");
  try {
    const height = (await bookingPanel.boundingBox())!.height;
    await bookingPanel.locator('button[data-status="cancelled"]').click();
    await failedRequest.pending;
    await expectPendingListPreserved(
      bookingPanel,
      "Scheduled booking 1",
      height,
    );
  } finally {
    failedRequest.release();
  }
  await expect(bookingPanel.getByRole("alert")).toContainText(
    "Synthetic booking status unavailable",
  );
  await expect(bookingPanel.locator("table")).toHaveCount(0);
  await expect(
    bookingPanel.locator('button[data-status="cancelled"]'),
  ).toHaveAttribute("aria-pressed", "true");
  fixture.booking.set("cancelled", { rows: cancelledRows });
  await bookingPanel
    .getByRole("button", { name: "Retry", exact: true })
    .click();
  await expect(bookingPanel).toContainText("Cancelled booking 1");
  await expect(bookingPanel.getByRole("alert")).toHaveCount(0);
  expect(fixture.mutations).toEqual([]);
});
