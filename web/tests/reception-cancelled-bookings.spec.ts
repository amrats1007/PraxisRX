import { expect, test, type Page } from "@playwright/test";
import {
  cancelledMenu,
  confirmRestore,
} from "./helpers/reception-restore-confirmation";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function fixture(
  page: Page,
  { lang = "ar", ledger = false, writable = true, uncertain = false } = {},
) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    permissions: writable ? ["*"] : ["appointments.read"],
    lang,
  });
  const records = ["scheduled", "scheduled", "cancelled", "cancelled"].map(
    (status, index) => ({
      id: `booking-${index}`,
      patientId: `child-${index}`,
      patientName: [
        "First Child",
        "Second Child",
        "Cancelled Child",
        "Without Notes",
      ][index],
      patientNumber: `${index + 1}`,
      bookingDay: "2026-10-13",
      bookingOrder: index + 1,
      createdAt: "2026-10-12T09:00:00Z",
      status,
      version: 2,
      notes: index === 2 ? "ملاحظة الحجز" : "",
      cancelledReason: status === "cancelled" ? "تعذر الحضور" : "",
      gender: "female",
      phone: "01012345678",
      paymentMode: "later",
      visitType: "exam",
      source: "phone",
      priority: "normal",
    }),
  );
  const restores: { body: any; key?: string }[] = [];
  const requests: URLSearchParams[] = [];
  await page.route("**/api/v1/staff/appointments?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    return route.fulfill({
      json: {
        data:
          params.get("countsOnly") === "true"
            ? Object.fromEntries(
                ["scheduled", "cancelled"].map((status) => [
                  status,
                  records.filter(
                    (r) =>
                      r.status === status && r.bookingDay === params.get("day"),
                  ).length,
                ]),
              )
            : records.filter(
                (r) =>
                  r.status === (params.get("status") || "scheduled") &&
                  r.bookingDay === params.get("day"),
              ),
      },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.route(
    "**/api/v1/staff/appointments/booking-2/restore",
    (route) => {
      restores.push({
        body: route.request().postDataJSON(),
        key: route.request().headers()["idempotency-key"],
      });
      records[2] = {
        ...records[2],
        status: "scheduled",
        bookingOrder: 3,
        version: 3,
      };
      if (uncertain && restores.length === 1)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "temporarily_unavailable",
              message: "Outcome not confirmed",
            },
          },
        });
      return route.fulfill({ json: { data: records[2] } });
    },
  );
  if (ledger) f.setPreferences({ ...f.preferences(), layout: "stacked" });
  await page.reload();
  const panel = page.locator(".reception-booking-panel");
  await panel
    .getByRole("button", {
      name: lang === "ar" ? /ملغى$/ : /Cancelled$/,
      exact: true,
    })
    .click();
  await expect
    .poll(() =>
      requests
        .filter((p) => !p.has("countsOnly"))
        .at(-1)
        ?.get("status"),
    )
    .toBe("cancelled");
  await expect(panel.locator("tbody tr")).toHaveCount(2);
  await expect(panel.locator("h2 .reception-panel-count")).toHaveCount(0);
  await expect(panel.locator('[data-status="scheduled"] b')).toHaveText("2");
  await expect(panel.locator('[data-status="cancelled"] b')).toHaveText("2");
  return { panel, records, restores };
}

for (const [lang, width, ledger] of [
  ["ar", 1440, false],
  ["en", 390, false],
  ["ar", 1440, true],
] as const) {
  test(`${lang} ${width} ${ledger ? "ledger" : "compact"} cancelled bookings retain notes and restore original booking`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page, { lang, ledger });
    const row = f.panel
      .locator("tbody tr")
      .filter({ hasText: "Cancelled Child" });
    const notes = row.locator(".reception-row-notes");
    await expect(notes.locator(".reception-visit-notes")).toHaveText(
      "ملاحظة الحجز",
    );
    await expect(notes.locator(".reception-visit-cancellation")).toHaveText(
      "تعذر الحضور",
    );
    expect(
      await notes.evaluate(
        (el) =>
          !!(
            el
              .querySelector(".reception-visit-notes")!
              .compareDocumentPosition(
                el.querySelector(".reception-visit-cancellation")!,
              ) & Node.DOCUMENT_POSITION_FOLLOWING
          ),
      ),
    ).toBe(true);
    const menu = await cancelledMenu(page, row, lang === "ar");
    await menu.press("Escape");
    await expect(row.locator(".reception-reorder-grip")).toHaveCount(0);
    await expect(
      f.panel
        .locator("tbody tr")
        .filter({ hasText: "Without Notes" })
        .locator(".reception-visit-cancellation"),
    ).toBeVisible();
    const restore = row.getByRole("button", {
      name:
        lang === "ar"
          ? "إرجاع إلى آخر دور بالحجز"
          : "Restore to end of booking list",
      exact: true,
    });
    await confirmRestore(page, restore, f.restores, lang === "ar", true);
    await expect(f.panel.locator("tbody tr")).toHaveCount(1);
    await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText(
      "3",
    );
    await expect(f.panel.locator('[data-status="cancelled"] b')).toHaveText(
      "1",
    );
    expect(f.restores).toHaveLength(1);
    expect(f.restores[0].body).toEqual({ version: 2 });
    expect(f.restores[0].key).toBeTruthy();
    await f.panel
      .locator(".reception-booking-statuses")
      .getByRole("button", {
        name: lang === "ar" ? /حجز$/ : /Booked$/,
        exact: true,
      })
      .click();
    const restored = f.panel
      .locator("tbody tr")
      .filter({ hasText: "Cancelled Child" });
    await expect(restored.locator(".reception-rank")).toHaveText("3");
    await expect(restored.locator(".reception-visit-cancellation")).toHaveCount(
      0,
    );
    await expect(restored.locator(".reception-visit-notes")).toHaveText(
      "ملاحظة الحجز",
    );
  });
}

test("booking readers see reasons without restore authority", async ({
  page,
}) => {
  const f = await fixture(page, { writable: false });
  await expect(f.panel.locator(".reception-visit-cancellation")).toHaveCount(2);
  await expect(
    f.panel.getByRole("button", {
      name: "إرجاع إلى آخر دور بالحجز",
      exact: true,
    }),
  ).toHaveCount(0);
  const row = f.panel
    .locator("tbody tr")
    .filter({ hasText: "Cancelled Child" });
  await row.locator('summary[aria-label="مزيد من الإجراءات"]').click();
  await expect(
    page
      .getByRole("group", { name: "مزيد من الإجراءات", exact: true })
      .locator("button:enabled"),
  ).toHaveCount(0);
});

test("cancelled booking menu edits metadata without restoring the booking", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en" });
  const edits: any[] = [];
  await page.route("**/api/v1/staff/appointments/booking-2", (route) => {
    const body = route.request().postDataJSON();
    edits.push(body);
    f.records[2] = { ...f.records[2], notes: body.notes, version: 3 };
    return route.fulfill({ json: { data: f.records[2] } });
  });
  const row = f.panel
    .locator("tbody tr")
    .filter({ hasText: "Cancelled Child" });
  const menu = await cancelledMenu(page, row, false);
  await menu.getByRole("button", { name: "Edit visit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit visit", exact: true });
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog
    .getByLabel("Notes", { exact: true })
    .fill("Corrected while cancelled");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row.locator(".reception-visit-notes")).toHaveText(
    "Corrected while cancelled",
  );
  await expect(row.locator(".reception-visit-cancellation")).toHaveText(
    "تعذر الحضور",
  );
  expect(edits).toHaveLength(1);
  expect(f.records[2].status).toBe("cancelled");
  expect(f.restores).toHaveLength(0);
});

test("booking status totals include unloaded pages and follow the selected date", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const f = await fixture(page);
  const records = Array.from({ length: 27 }, (_, index) => ({
    ...f.records[0],
    id: `paged-${index}`,
    patientName: `Paged patient ${index + 1}`,
    bookingOrder: index + 1,
    status: index < 24 ? "scheduled" : "cancelled",
  }));
  await page.route("**/api/v1/staff/appointments?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const matching = records.filter(
      (row) => row.bookingDay === params.get("day"),
    );
    const filtered = matching.filter(
      (row) => row.status === params.get("status"),
    );
    const offset = Number(params.get("offset") || 0);
    return route.fulfill({
      json: {
        data:
          params.get("countsOnly") === "true"
            ? {
                scheduled: matching.filter((row) => row.status === "scheduled")
                  .length,
                cancelled: matching.filter((row) => row.status === "cancelled")
                  .length,
              }
            : filtered.slice(offset, offset + 2),
      },
      headers: {
        "X-Page-Limit": "2",
        "X-Has-More": String(offset + 2 < filtered.length),
      },
    });
  });
  await page.reload();
  await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText("24");
  await expect(f.panel.locator('[data-status="cancelled"] b')).toHaveText("3");
  await expect(f.panel.locator("tbody tr")).toHaveCount(2);
  await f.panel.locator(".reception-pagination button").last().click();
  await expect(f.panel.locator("tbody tr").first()).toContainText(
    "Paged patient 3",
  );
  await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText("24");
  await expect(f.panel.locator('[data-status="cancelled"] b')).toHaveText("3");
  await f.panel
    .locator("header")
    .screenshot({ path: test.info().outputPath("booking-status-counts.png") });
  await f.panel.getByLabel("تاريخ الحجز", { exact: true }).fill("2026-10-14");
  await expect(f.panel.locator('[data-status="scheduled"] b')).toHaveText("0");
  await expect(f.panel.locator('[data-status="cancelled"] b')).toHaveText("0");
  await expect(f.panel.locator("tbody tr")).toHaveCount(0);
});

test("uncertain booking restore retries the original key and version", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "en", uncertain: true });
  const row = f.panel
    .locator("tbody tr")
    .filter({ hasText: "Cancelled Child" });
  await row
    .getByRole("button", {
      name: "Restore to end of booking list",
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm restore", exact: true })
    .click();
  await row
    .getByRole("button", { name: "Retry same request", exact: true })
    .click();
  await expect(f.panel.locator("tbody tr")).toHaveCount(1);
  expect(f.restores).toHaveLength(2);
  expect(f.restores[1]).toEqual(f.restores[0]);
});

test("booking date and status controls stay centered beside the title at the minimum split width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await fixture(page);
  const separator = page.getByRole("separator");
  const box = (await separator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 25);
  await page.mouse.down();
  await page.mouse.move(8, box.y + 25, { steps: 8 });
  await page.mouse.up();
  const geometry = await f.panel.evaluate((el) => {
    const header = el.querySelector("header")!.getBoundingClientRect();
    const input = el
      .querySelector(".reception-booking-header-controls")!
      .getBoundingClientRect();
    const title = el.querySelector("header h2")!.getBoundingClientRect();
    const actions = el
      .querySelector(".reception-panel-header-actions")!
      .getBoundingClientRect();
    return {
      header: header.toJSON(),
      input: input.toJSON(),
      title: title.toJSON(),
      actions: actions.toJSON(),
    };
  });
  await f.panel.locator("header").screenshot({
    path: "../.local/cancelled-bookings-20261019/booking-header-min-width.png",
  });
  expect(geometry.header.width).toBeGreaterThanOrEqual(638);
  expect(geometry.input.x + geometry.input.width / 2).toBeCloseTo(
    geometry.header.x + geometry.header.width / 2,
    0,
  );
  expect(geometry.input.y + geometry.input.height / 2).toBeCloseTo(
    geometry.title.y + geometry.title.height / 2,
    0,
  );
  expect(geometry.input.x).toBeGreaterThanOrEqual(geometry.actions.right);
  expect(geometry.input.right).toBeLessThanOrEqual(geometry.title.x);
  expect(geometry.title.height).toBeLessThan(40);
});
