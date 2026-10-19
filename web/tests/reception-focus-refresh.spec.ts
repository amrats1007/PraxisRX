import { expect, test, type Page } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block", baseURL: "http://127.0.0.1:8080" });

async function fixture(page: Page, lang = "ar") {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await serveRegistrationBuild(page);
  const f = await receptionFixture(page, { permissions: ["*"], lang });
  const states = openApplicationStates(["*"]);
  let reads = 0;
  let status = 200;
  let release = () => {};
  let held: Promise<void> | null = null;
  await page.route("**/api/v1/staff/application-access", async (route) => {
    reads++;
    if (held) await held;
    await route.fulfill(
      status === 200
        ? { json: { data: states } }
        : {
            status,
            json: {
              error: {
                code: "temporarily_unavailable",
                message: "Application state unavailable",
              },
            },
          },
    );
  });
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "booked-child",
            patientId: "booked-patient",
            patientName: "Booked Child",
            bookingDay: f.day().day,
            bookingOrder: 1,
            status: "scheduled",
            version: 2,
            visitType: "exam",
            priority: "normal",
            source: "phone",
          },
        ],
      },
    }),
  );
  const cancelled = {
    ...f.day().rows[0],
    id: "visit:cancelled-visit",
    visitId: "cancelled-visit",
    patientName: "Cancelled Child",
    status: "cancelled",
    version: 2,
    cancellationReason: "تعذر الحضور",
  };
  f.setDay({
    ...f.day(),
    rows: [cancelled],
    counts: { ...f.day().counts, waiting: 0, cancelled: 1 },
  });
  await page.reload();
  await page
    .locator('.reception-queue-counts button[data-status="cancelled"]')
    .click();
  const buttons = {
    patient: page.locator(".reception-heading-actions > button"),
    arrival: page.locator(".reception-appointment-attendance button"),
    restore: page.locator(".reception-visit-restore button"),
  };
  for (const button of Object.values(buttons))
    await expect(button).toBeEnabled();
  return {
    buttons,
    states,
    mutations: f.mutations,
    pushEvent: f.pushEvent,
    reads: () => reads,
    fail: () => {
      status = 503;
    },
    succeed: () => {
      status = 200;
    },
    hold: () => {
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    release: () => {
      release();
      held = null;
    },
  };
}

async function snapshot(page: Page) {
  return page.evaluate(() =>
    [
      ".reception-heading-actions > button",
      ".reception-appointment-attendance button",
      ".reception-visit-restore button",
    ].map((selector) => {
      const button = document.querySelector<HTMLButtonElement>(selector)!;
      const rect = button.getBoundingClientRect();
      return {
        html: button.innerHTML,
        label: button.getAttribute("aria-label"),
        disabled: button.disabled,
        opacity: getComputedStyle(button).opacity,
        width: rect.width,
        height: rect.height,
      };
    }),
  );
}

for (const lang of ["ar", "en"]) {
  test(`${lang} focus revalidation keeps reception action labels, icons and appearance stable`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    const before = await snapshot(page);
    const reads = f.reads();
    f.hold();
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(f.reads).toBeGreaterThan(reads);
    expect(await snapshot(page)).toEqual(before);
    for (const button of Object.values(f.buttons))
      await expect(button).toBeEnabled();
    f.release();
    await expect.poll(() => snapshot(page)).toEqual(before);
    expect(f.mutations).toHaveLength(0);
  });
}

test("focus still applies a confirmed remote close to reception actions", async ({
  page,
}) => {
  const f = await fixture(page);
  for (const state of f.states) {
    state.closed = true;
    state.version++;
  }
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  for (const button of Object.values(f.buttons))
    await expect(button).toBeDisabled();
  expect(f.mutations).toHaveLength(0);
});

test("failed validation blocks actions throughout a delayed retry until fresh state is confirmed", async ({
  page,
}) => {
  const f = await fixture(page);
  f.fail();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  for (const button of Object.values(f.buttons))
    await expect(button).toBeDisabled();
  f.succeed();
  f.hold();
  const reads = f.reads();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(f.reads).toBeGreaterThan(reads);
  for (const button of Object.values(f.buttons))
    await expect(button).toBeDisabled();
  f.release();
  for (const button of Object.values(f.buttons))
    await expect(button).toBeEnabled();
  expect(f.mutations).toHaveLength(0);
});

test("a known closure invalidation blocks immediately while its state is checked", async ({
  page,
}) => {
  const f = await fixture(page);
  f.hold();
  const reads = f.reads();
  await page.evaluate(() =>
    window.dispatchEvent(new Event("praxisrx-application-closed")),
  );
  await expect.poll(f.reads).toBeGreaterThan(reads);
  for (const button of Object.values(f.buttons))
    await expect(button).toBeDisabled();
  f.release();
  for (const button of Object.values(f.buttons))
    await expect(button).toBeEnabled();
});

test("a live application change requires fresh confirmation before actions resume", async ({
  page,
}) => {
  const f = await fixture(page);
  f.hold();
  const reads = f.reads();
  f.pushEvent("application.close");
  await expect.poll(f.reads).toBeGreaterThan(reads);
  for (const button of Object.values(f.buttons))
    await expect(button).toBeDisabled();
  f.release();
  for (const button of Object.values(f.buttons))
    await expect(button).toBeEnabled();
});
