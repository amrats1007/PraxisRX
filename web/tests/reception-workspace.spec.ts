import { test, expect } from "@playwright/test";
import { receptionFixture } from "./helpers/reception-fixture";
test.use({ serviceWorkers: "block" });
test("assistant has one header and app strip without sidebar", async ({
  page,
}) => {
  await receptionFixture(page, {
    permissions: [
      "queue.read",
      "appointments.manage",
      "tasks.manage",
      "patients.read",
      "chat.use",
    ],
  });
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.locator(".system-header")).toHaveCount(1);
  await expect(page.locator(".reception-app-strip")).toBeVisible();
  await expect(
    page.locator(".sidebar,.mobile-overlay,.menu-button"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Today's queue", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Appointments", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Booking review", exact: true }),
  ).toHaveCount(0);
});
test("queue only never requests appointments", async ({ page }) => {
  const f = await receptionFixture(page, { permissions: ["queue.read"] });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  expect(
    f.requests.filter((path) =>
      /\/(appointments|patients|dashboard|workflow-settings)(\?|$)/.test(path),
    ),
  ).toEqual([]);
  expect(
    f.requests.filter((path) =>
      /reception\/day.*(payment|preparation)=/.test(path),
    ),
  ).toEqual([]);
});
test("booking only never requests reception day", async ({ page }) => {
  const f = await receptionFixture(page, {
    permissions: ["appointments.manage"],
  });
  await expect(page.getByText("Little Adam", { exact: true })).toBeVisible();
  expect(
    f.requests.filter((path) =>
      /reception\/day|\/(patients|dashboard|workflow-settings)(\?|$)/.test(
        path,
      ),
    ),
  ).toEqual([]);
});
test("intake payment and result only accounts retain their work entry", async ({
  page,
}) => {
  for (const permission of [
    "visits.intake",
    "payments.record",
    "payments.verify",
    "results.capture",
    "refunds.request",
  ]) {
    const f = await receptionFixture(page, { permissions: [permission] });
    await expect(page.locator(".reception-app-strip")).toBeVisible();
    await expect(page).toHaveURL(
      /\/staff\/reception(?:\?section=(intake|payments|results))?$/,
    );
    expect(
      f.requests.filter((path) =>
        /\/(appointments|patients|dashboard|workflow-settings)(\?|$)/.test(
          path,
        ),
      ),
    ).toEqual([]);
    if (permission === "refunds.request") {
      expect(
        f.requests.filter((path) => /reception\/(day|preferences)/.test(path)),
      ).toEqual([]);
      await page.getByRole("button", { name: "Refunds", exact: true }).click();
      await expect(
        page.getByText("Request refund", { exact: true }).first(),
      ).toBeVisible();
    }
  }
});
test("legacy assistant links preserve child context", async ({ page }) => {
  await receptionFixture(page, {
    permissions: ["queue.read", "patients.read", "chat.use"],
    path: "/staff/queue",
  });
  await page.getByText("Little Nour", { exact: true }).click();
  await page
    .locator(".reception-app-strip")
    .getByRole("button", { name: "Patient files", exact: true })
    .click();
  await expect(page).toHaveURL(/\/staff\/patient-file$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(
    page.getByRole("button", { name: "Little Nour", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".reception-selection")).toContainText(
    "Little Nour",
  );
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain("p1");
});
test("doctor guardian and administration keep current shell", async ({
  page,
}) => {
  for (const profile of [
    {
      role: "doctor",
      portal: "staff",
      permissions: ["clinical.read", "patients.read"],
      path: "/staff",
    },
    { role: "", portal: "guardian", permissions: [], path: "/guardian" },
    {
      role: "admin",
      portal: "staff",
      permissions: ["users.manage"],
      path: "/staff",
    },
  ]) {
    await receptionFixture(page, profile);
    await expect(page.locator(".reception-app-strip")).toHaveCount(0);
    if (profile.role !== "admin")
      await expect(page.locator(".sidebar")).toBeVisible();
    else await expect(page.locator(".administration-home")).toBeVisible();
  }
});
test("booking browser date and operating day survive live room refresh", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage", "clinical.read"],
  });
  await page.getByLabel("Appointment date", { exact: true }).fill("2026-10-14");
  await expect
    .poll(() =>
      f.requests.some((path) => path.includes("appointments?day=2026-10-14")),
    )
    .toBe(true);
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBeGreaterThan(0);
  const before = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  f.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBeGreaterThan(before);
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("2026-10-14");
  await expect(page).toHaveURL(/\/staff\/reception$/);
  await expect(page.locator(".reception-operating-day")).toContainText(
    "2026-10-13",
  );
});
test("filters reset page and name sort does not reorder work", async ({
  page,
}) => {
  const f = await receptionFixture(page, { permissions: ["queue.read"] });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  f.setDay({ ...f.day(), hasMore: true });
  f.pushEvent("reception.queue.changed");
  await page
    .getByRole("button", { name: "Next queue page", exact: true })
    .click();
  await expect
    .poll(() => f.requests.some((path) => path.includes("offset=200")))
    .toBe(true);
  await page
    .getByRole("combobox", { name: "Queue sort", exact: true })
    .selectOption("name");
  await expect
    .poll(() =>
      f.requests.some(
        (path) => path.includes("sort=name") && !path.includes("offset=200"),
      ),
    )
    .toBe(true);
  expect(f.mutations).toEqual([]);
});

test("server midnight refreshes once and retains occupied room", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T20:59:00Z") });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  const near = {
    ...f.day(),
    serverNow: "2026-10-13T20:59:59Z",
    nextDayAt: "2026-10-13T21:00:00Z",
  };
  f.setDay(near);
  const initial = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  f.pushEvent("reception.queue.changed");
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBe(initial + 1);
  await expect(page.locator(".reception-operating-day")).toContainText(
    "2026-10-13",
  );
  f.setDay({
    ...near,
    day: "2026-10-14",
    serverNow: "2026-10-13T21:00:01Z",
    nextDayAt: "2026-10-14T21:00:00Z",
    room: { ...near.rows[0], patientName: "Room child", status: "in_room" },
  });
  await page.clock.runFor(1100);
  await expect(page.locator(".reception-operating-day")).toContainText(
    "2026-10-14",
  );
  expect(
    f.requests.filter((path) => path.includes("reception/day")).length,
  ).toBe(initial + 2);
  await expect(page.locator(".reception-room")).toContainText("Room child");
  await expect(
    page.getByRole("heading", { name: "Waiting from a previous day" }),
  ).toBeVisible();
});
test("wake refresh coalesces visibility and focus without changing appointment date", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "appointments.manage"],
  });
  await expect(page.getByText("Little Nour", { exact: true })).toBeVisible();
  await page.getByLabel("Appointment date", { exact: true }).fill("2026-10-14");
  const before = f.requests.filter((path) =>
    path.includes("reception/day"),
  ).length;
  await page.clock.runFor(31000);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(
      () => f.requests.filter((path) => path.includes("reception/day")).length,
    )
    .toBe(before + 1);
  await expect(
    page.getByLabel("Appointment date", { exact: true }),
  ).toHaveValue("2026-10-14");
});

test("task registry and messaging only accounts default to their real work", async ({
  page,
}) => {
  for (const profile of [
    { permissions: ["tasks.manage"], path: "assistant-tasks" },
    { permissions: ["patients.read"], path: "patient-file" },
    { permissions: ["chat.use"], path: "family-messages" },
  ]) {
    const f = await receptionFixture(page, {
      permissions: profile.permissions,
    });
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
    await expect(page.locator(".reception-app-strip")).toBeVisible();
    expect(
      f.requests.filter((path) =>
        /reception\/(day|preferences)|\/(appointments|dashboard|workflow-settings|users|guardians)(\?|$)/.test(
          path,
        ),
      ),
    ).toEqual([]);
    if (profile.path !== "patient-file")
      expect(
        f.requests.filter((path) => /\/patients(\?|$)/.test(path)),
      ).toEqual([]);
    await page
      .getByRole("button", { name: "Workspace home", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/staff/${profile.path}$`));
  }
});
