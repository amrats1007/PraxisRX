import { expect, test, type Page } from "@playwright/test";
import {
  cancelledMenu,
  confirmRestore,
} from "./helpers/reception-restore-confirmation";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function cancelledFixture(
  page: Page,
  {
    lang = "ar",
    ledger = false,
    writable = true,
    uncertain = false,
  }: {
    lang?: "ar" | "en";
    ledger?: boolean;
    writable?: boolean;
    uncertain?: boolean;
  } = {},
) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, {
    permissions: writable ? ["*"] : ["queue.read"],
    lang,
  });
  const template = f.day().rows[0];
  const records = ["waiting", "waiting", "cancelled", "cancelled"].map(
    (status, index) => ({
      ...template,
      id: `visit:visit-${index}`,
      visitId: `visit-${index}`,
      patientId: `child-${index}`,
      canonicalPatientId: `child-${index}`,
      patientNumber: `${index + 1}`,
      patientName: [
        "First Child",
        "Second Child",
        "Cancelled Child",
        "Without Notes",
      ][index],
      appointmentId: undefined,
      registrationOrigin: "direct",
      status,
      queueOrder: index + 1,
      gender: "female",
      phone: "01012345678",
      paymentMode: "later",
      version: 2,
      notes: index === 2 ? "ملاحظة الزيارة" : "",
      cancellationReason: status === "cancelled" ? "غياب المريض" : undefined,
    }),
  );
  const requests: URLSearchParams[] = [];
  const restores: { body: any; key?: string }[] = [];
  await page.route("**/api/v1/staff/reception/day?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    const status = params.get("status");
    await route.fulfill({
      json: {
        data: {
          ...f.day(),
          rows: records.filter(
            (row) => !status || status === "all" || row.status === status,
          ),
          counts: {
            expected: 0,
            waiting: records.filter((row) => row.status === "waiting").length,
            inRoom: 0,
            postConsultation: 0,
            cancelled: records.filter((row) => row.status === "cancelled")
              .length,
            previous: 0,
          },
        },
      },
    });
  });
  await page.route("**/api/v1/staff/visits/visit-2/restore", async (route) => {
    restores.push({
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    records[2] = {
      ...records[2],
      status: "waiting",
      queueOrder: 3,
      version: 3,
    };
    if (uncertain && restores.length === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "temporarily_unavailable",
            message: "The command outcome could not be confirmed",
          },
        },
      });
    await route.fulfill({ json: { data: records[2] } });
  });
  if (ledger) f.setPreferences({ ...f.preferences(), layout: "stacked" });
  await page.reload();
  const queue = page.locator(".reception-queue-panel");
  const tab = queue.locator('button[data-status="cancelled"]');
  await expect(tab).toContainText(lang === "ar" ? "ملغى" : "Cancelled");
  await expect(tab.locator("b")).toHaveText("2");
  await tab.click();
  await expect.poll(() => requests.at(-1)?.get("status")).toBe("cancelled");
  await expect(queue.locator("tbody tr")).toHaveCount(2);
  return { queue, tab, restores, records, requests };
}

for (const [lang, width, ledger] of [
  ["ar", 1440, false],
  ["en", 390, false],
  ["ar", 1440, true],
  ["ar", 390, true],
] as const) {
  test(`${lang} ${width} ${ledger ? "ledger" : "compact"} cancelled visits show reason after notes and restore original visit at tail`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await cancelledFixture(page, { lang, ledger });
    const row = f.queue
      .locator("tbody tr")
      .filter({ hasText: "Cancelled Child" });
    const notes = row.locator(".reception-row-notes");
    await expect(notes.locator(".reception-visit-notes")).toHaveText(
      "ملاحظة الزيارة",
    );
    await expect(notes.locator(".reception-visit-cancellation")).toHaveText(
      "غياب المريض",
    );
    const geometry = await notes.evaluate((el) => {
      const note = el.querySelector(".reception-visit-notes")!;
      const reason = el.querySelector(".reception-visit-cancellation")!;
      const primary = el
        .closest("tr")!
        .querySelector(".reception-child-heading")!;
      return {
        ordered: !!(
          note.compareDocumentPosition(reason) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
        note: note.getBoundingClientRect().toJSON(),
        reason: reason.getBoundingClientRect().toJSON(),
        primary: primary.getBoundingClientRect().toJSON(),
      };
    });
    expect(geometry.ordered).toBe(true);
    expect(geometry.reason.y).toBeCloseTo(geometry.note.y, 0);
    expect(geometry.note.y).toBeGreaterThanOrEqual(geometry.primary.bottom);
    const without = f.queue
      .locator("tbody tr")
      .filter({ hasText: "Without Notes" });
    await expect(without.locator(".reception-visit-notes")).toHaveCount(0);
    await expect(
      without.locator(".reception-visit-cancellation"),
    ).toBeVisible();
    const menu = await cancelledMenu(page, row, lang === "ar");
    await menu.press("Escape");
    if (lang === "ar" && width === 1440)
      await page.screenshot({
        path: `../.local/cancelled-visits-20261019/cancelled-${ledger ? "ledger" : "compact"}.png`,
        fullPage: true,
      });
    const restore = row.getByRole("button", {
      name: lang === "ar" ? "إرجاع إلى آخر دور" : "Restore to end of queue",
      exact: true,
    });
    await confirmRestore(page, restore, f.restores, lang === "ar", false);
    await expect(f.queue.locator("tbody tr")).toHaveCount(1);
    expect(f.restores).toHaveLength(1);
    expect(f.restores[0].body).toEqual({ version: 2 });
    expect(f.restores[0].key).toBeTruthy();
    await expect(f.tab.locator("b")).toHaveText("1");
    await f.queue.locator('button[data-status="waiting"]').click();
    await expect(f.queue.locator("tbody tr")).toHaveCount(3);
    const restored = f.queue.locator("tbody tr").last();
    await expect(restored).toContainText("Cancelled Child");
    await expect(restored.locator(".reception-rank")).toHaveText("3");
    await expect(restored.locator(".reception-visit-cancellation")).toHaveCount(
      0,
    );
    await expect(restored.locator(".reception-visit-notes")).toHaveText(
      "ملاحظة الزيارة",
    );
    if (lang === "ar" && width === 1440)
      await page.screenshot({
        path: `../.local/cancelled-visits-20261019/${ledger ? "ledger" : "compact"}.png`,
        fullPage: true,
      });
  });
}

test("cancelled visit retry retains the original command key and version after an uncertain response", async ({
  page,
}) => {
  const f = await cancelledFixture(page, { lang: "en", uncertain: true });
  const row = f.queue
    .locator("tbody tr")
    .filter({ hasText: "Cancelled Child" });
  await row
    .getByRole("button", { name: "Restore to end of queue", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm restore", exact: true })
    .click();
  await row
    .getByRole("button", { name: "Retry same request", exact: true })
    .click();
  await expect(f.queue.locator("tbody tr")).toHaveCount(1);
  expect(f.restores).toHaveLength(2);
  expect(f.restores[1]).toEqual(f.restores[0]);
});

test("queue readers can inspect cancellation reasons without a restore action", async ({
  page,
}) => {
  const f = await cancelledFixture(page, { lang: "en", writable: false });
  await expect(f.queue.locator(".reception-visit-cancellation")).toHaveCount(2);
  await expect(
    f.queue.getByRole("button", {
      name: "Restore to end of queue",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(f.restores).toHaveLength(0);
});

test("cancelled visit menu edits metadata without restoring the visit", async ({
  page,
}) => {
  const f = await cancelledFixture(page, { lang: "en" });
  const edits: any[] = [];
  await page.route(
    "**/api/v1/staff/reception/visits/visit-2/preparation",
    (route) =>
      route.fulfill({
        json: { data: { visit: f.records[2], registrationEditable: true } },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-2/registration", (route) => {
    const body = route.request().postDataJSON();
    edits.push(body);
    f.records[2] = { ...f.records[2], notes: body.notes, version: 3 };
    return route.fulfill({ json: { data: f.records[2] } });
  });
  const row = f.queue
    .locator("tbody tr")
    .filter({ hasText: "Cancelled Child" });
  const menu = await cancelledMenu(page, row, false);
  await expect(
    menu.getByRole("button", {
      name: "Complaint and measurements",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    menu.getByRole("button", { name: "Test results", exact: true }),
  ).toBeDisabled();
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
    "غياب المريض",
  );
  expect(edits).toHaveLength(1);
  expect(f.records[2].status).toBe("cancelled");
  expect(f.restores).toHaveLength(0);
});

for (const [lang, width] of [
  ["ar", 390],
  ["en", 1440],
] as const)
  test(`${lang} cancelled visit after room entry saves its payment method and closes without restoring`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const ar = lang === "ar";
    const f = await cancelledFixture(page, { lang });
    const writes: { body: any; key?: string }[] = [];
    await page.route(
      "**/api/v1/staff/reception/visits/visit-2/preparation",
      (route) =>
        route.fulfill({
          json: { data: { visit: f.records[2], registrationEditable: false } },
        }),
    );
    await page.route(
      "**/api/v1/staff/visits/visit-2/payment-choice",
      (route) => {
        const body = route.request().postDataJSON();
        writes.push({
          body,
          key: route.request().headers()["idempotency-key"],
        });
        f.records[2] = { ...f.records[2], ...body, version: 3 };
        return route.fulfill({ json: { data: f.records[2] } });
      },
    );
    const row = f.queue
      .locator("tbody tr")
      .filter({ hasText: "Cancelled Child" });
    const open = async () => {
      const menu = await cancelledMenu(page, row, ar);
      await menu
        .getByRole("button", {
          name: ar ? "تعديل الزيارة" : "Edit visit",
          exact: true,
        })
        .click();
      return page.getByRole("dialog", {
        name: ar ? "تعديل الزيارة" : "Edit visit",
        exact: true,
      });
    };
    let dialog = await open();
    await expect(
      dialog.locator("[name=visitType],[name=priority],[name=notes]"),
    ).toHaveCount(0);
    await dialog
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await dialog.locator("[name=paymentMode]").selectOption("transfer");
    await dialog.locator("[name=transferType]").selectOption("wallet");
    await dialog
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toEqual({
      version: 2,
      paymentMode: "transfer",
      transferType: "wallet",
    });
    expect(writes[0].key).toBeTruthy();
    expect(f.records[2].status).toBe("cancelled");
    expect(f.restores).toHaveLength(0);
    await expect(row.locator(".reception-visit-cancellation")).toHaveText(
      "غياب المريض",
    );
    dialog = await open();
    await expect(dialog.locator("[name=paymentMode]")).toHaveValue("transfer");
    await expect(dialog.locator("[name=transferType]")).toHaveValue("wallet");
    await expect(dialog.locator("[name=paymentMode]")).toBeDisabled();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await dialog.screenshot({
      path: test.info().outputPath(`cancelled-payment-${lang}.png`),
    });
  });
