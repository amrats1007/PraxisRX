import { buildSync as buildTaskLabelFixture } from "esbuild";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { preparationFixture, row } from "./reception-preparation-fixture";
import { openReceptionFilters } from "./helpers/reception-fixture";

test("preparation displays numeric patient references without requiring registry access", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await expect(dialog.locator(".reception-dialog-identity bdi")).toHaveText(
    "2468",
  );
  const identifiers = dialog.locator("details").filter({
    has: page.locator("summary", { hasText: "Current patient identifier" }),
  });
  await identifiers.locator("summary").click();
  await expect(identifiers.locator("bdi")).toHaveText(["2468", "1234"]);
  expect(calls.some((call) => call.path.includes("/staff/patients"))).toBe(
    false,
  );
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("row preparation allows partial save then completion", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.locator(".reception-preparation-registration"),
  ).toHaveAttribute("open", "");
  await expect(dialog.getByLabel("Visit type", { exact: true })).toBeVisible();
  await expect(
    dialog.getByLabel("Queue position", { exact: true }),
  ).toBeVisible();
  const footer = dialog.locator(".reception-preparation-footer");
  await expect(
    footer.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveAttribute("form", "reception-intake-visit-a");
  await expect(
    dialog
      .locator(".registration-intake-details")
      .getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.locator("details").filter({
      has: page.locator("summary", { hasText: "Register and cash receipt" }),
    }),
  ).not.toHaveAttribute("open", "");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Synthetic cough");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect(
    dialog.getByText("Preparation complete", { exact: true }),
  ).toBeVisible();
  expect(
    calls.some(
      (x) => x.path === "/api/v1/staff/reception/visits/visit-a/preparation",
    ),
  ).toBeTruthy();
  expect(
    calls.some(
      (x) => x.path.includes("/patients") || x.path.includes("/records"),
    ),
  ).toBeFalsy();
  await dialog.getByRole("button", { name: "Enter room", exact: true }).click();
  await expect(
    dialog.getByText("Visit payment is incomplete", { exact: true }),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
});
test("preparation footer preserves pending-command and revoked-access guards", async ({
  page,
}) => {
  await preparationFixture(page);
  let finish: (() => Promise<void>) | undefined;
  let submissions = 0;
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    submissions++;
    finish = () => route.fulfill({ json: { data: { ...row, version: 4 } } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Owned partial intake");
  const save = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "Save intake", exact: true });
  await save.click();
  await expect.poll(() => submissions).toBe(1);
  await expect(save).toBeDisabled();
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read"]),
  );
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  await finish!();
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read", "visits.intake"]),
  );
  await expect(
    dialog.getByText(
      "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  expect(submissions).toBe(1);
});

test("read-only preparation has no footer write action", async ({ page }) => {
  await preparationFixture(page, ["queue.read", "clinical.read"]);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.locator(".reception-preparation-footer button"),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
});

test("unverified transfer is not paid", async ({ page }) => {
  await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Payment outstanding", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog
      .locator(".reception-counts")
      .getByText("Transfer awaiting verification", { exact: true }),
  ).toBeVisible();
});

test("live intake keeps edited version and other section drafts", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Local draft");
  await dialog
    .getByRole("combobox", { name: "Payment treatment", exact: true })
    .selectOption("cash");
  await dialog
    .getByLabel("Receipt reference", { exact: true })
    .fill("Keep financial draft");
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: { ...row, version: 9 },
            intake: {
              version: 9,
              chiefComplaint: "Server update",
              observations: {},
              requirements: ["chiefComplaint"],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    dialog
      .locator("section")
      .filter({
        has: page.getByRole("heading", { name: "Complaint and measurements" }),
      })
      .getByRole("alert")
      .filter({ hasText: "Record changed." }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Local draft");
  await dialog
    .getByLabel("Correction reason", { exact: true })
    .fill("Review concurrent correction");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((x) => x.path.endsWith("/observations")).length)
    .toBe(1);
  expect(
    calls.find((x) => x.path.endsWith("/observations"))?.body.version,
  ).toBe(3);
  await expect(
    dialog.getByLabel("Receipt reference", { exact: true }),
  ).toHaveValue("Keep financial draft");
});
test("cash request lost replays identical key body after reopening", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let count = 0;
  const cash: any[] = [];
  await page.route("**/api/v1/staff/payments/cash", async (route) => {
    cash.push({
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    if (++count === 1) return route.abort("failed");
    return route.fulfill({ json: { data: { id: "receipt-a" } } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Payment treatment", exact: true })
    .selectOption("cash");
  const cashForm = dialog.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record cash receipt",
      exact: true,
    }),
  });
  await cashForm.getByLabel("Amount (EGP)").fill("25");
  await cashForm.getByLabel("Receipt reference").fill("original");
  await cashForm.getByRole("button", { name: "Record cash receipt" }).click();
  await expect(
    dialog.getByRole("button", { name: "Retry same request" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Retry same request" })
    .click();
  await expect.poll(() => cash.length).toBe(2);
  expect(cash[1]).toEqual(cash[0]);
  expect(cash[0].body.visitId).toBe("visit-a");
});
test("permission revocation purges confirmed financial bodies and keeps recovery marker", async ({
  page,
}) => {
  await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Payment treatment", exact: true })
    .selectOption("cash");
  const form = page
    .getByRole("dialog")
    .locator("form")
    .filter({
      has: page.getByRole("button", {
        name: "Record cash receipt",
        exact: true,
      }),
    });
  await form.getByLabel("Amount (EGP)").fill("25");
  await form.getByLabel("Receipt reference").fill("private-receipt");
  await form.getByRole("button", { name: "Record cash receipt" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).preparationDrafts.current["preparation:visit-a"]
            .attempts["payment.record"]?.status,
      ),
    )
    .toBe("confirmed");
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read"]),
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify((window as any).preparationDrafts.current),
    ),
  ).not.toContain("private-receipt");
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read", "payments.record"]),
  );
  await expect(
    page
      .getByRole("dialog")
      .getByText(
        "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed.",
      ),
  ).toBeVisible();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Record cash receipt" }),
  ).toHaveCount(0);
});

test("booking cash keeps confirmed receipt when advance link fails", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["payments.record", "appointments.manage"],
    "payments",
  );
  const cash: any[] = [],
    holds: any[] = [];
  await page.route("**/api/v1/staff/payments/cash", (route) => {
    cash.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { id: "intended-receipt" } } });
  });
  await page.route("**/api/v1/staff/payments?*", (route) =>
    route.fulfill({
      json: {
        data: [
          { id: "old-receipt", amountMinor: 1000 },
          { id: "intended-receipt", amountMinor: 2500 },
        ],
      },
    }),
  );
  await page.route("**/api/v1/staff/payments/*/allocations", (route) =>
    route.fulfill({
      json: { data: { unallocatedMinor: 2500, allocations: [] } },
    }),
  );
  await page.route(
    "**/api/v1/staff/appointments/appointment-a/advance-payments",
    (route) => {
      holds.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      return holds.length === 1
        ? route.fulfill({
            status: 409,
            json: {
              error: {
                code: "conflict",
                message: "Reservation temporarily unavailable",
              },
            },
          })
        : route.fulfill({
            json: { data: { id: "held", state: "held", version: 1 } },
          });
    },
  );
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Record cash receipt" }) });
  await form.getByLabel("Amount (EGP)").fill("25");
  await form.getByLabel("Receipt reference").fill("For this booking");
  await form.getByRole("button", { name: "Record cash receipt" }).click();
  await expect(
    page.getByText("Receipt saved; reserve its credit for this booking.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reserve booking advance" }).click();
  await expect(
    page.getByText("Reservation temporarily unavailable"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reserve booking advance" }).click();
  await expect.poll(() => holds.length).toBe(2);
  expect(cash).toHaveLength(1);
  expect(cash[0].visitId).toBeUndefined();
  expect(holds[0].body.paymentId).toBe("intended-receipt");
  expect(holds[1]).toEqual(holds[0]);
});

test("optional external result never blocks server room entry and unavailable fee stays explicit", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let unavailable = true;
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: {
              ...row,
              readiness: unavailable
                ? {
                    paymentStatus: "unavailable",
                    reason: "consultation_charge_missing",
                    hasPendingTransfer: false,
                    preparationStatus: "complete",
                  }
                : {
                    paymentStatus: "settled",
                    settled: true,
                    hasPendingTransfer: true,
                    preparationStatus: "complete",
                  },
            },
          },
        },
      }),
  );
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await expect(
    page.getByText(
      "Financial readiness unavailable — financial review required",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Visit fee settled", { exact: true }),
  ).toHaveCount(0);
  unavailable = false;
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByText("Visit fee settled", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".reception-counts")
      .getByText("Transfer awaiting verification", { exact: true }),
  ).toBeVisible();
  await page.route("**/api/v1/staff/visits/visit-a/room-entry", (route) => {
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    return route.fulfill({
      json: { data: { ...row, status: "in_room", version: 4 } },
    });
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Enter room", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/room-entry")).length)
    .toBe(1);
  expect(
    calls.some(
      (c) =>
        c.method === "POST" && /external|test-orders|attachments/.test(c.path),
    ),
  ).toBeFalsy();
});
test("queue urgency and display sorting never submit queue mutations", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let current = [
    {
      ...row,
      id: "first",
      visitId: "first",
      patientName: "First manual",
      priority: "normal",
      queueOrder: 1,
    },
    {
      ...row,
      id: "urgent",
      visitId: "urgent",
      patientName: "Urgent manual",
      priority: "urgent",
      queueOrder: 2,
    },
  ];
  await page.route("**/api/v1/staff/reception/day?*", (route) =>
    route.fulfill({
      json: {
        data: {
          day: "2030-01-14",
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows: current,
          counts: {
            waiting: current.length,
            expected: 0,
            inRoom: 0,
            previous: 0,
          },
        },
      },
    }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(page.locator("tbody tr").first()).toContainText("First manual");
  await expect(page.locator("tbody tr").nth(1)).toContainText("Urgent");
  current.push({
    ...row,
    id: "later",
    visitId: "later",
    patientName: "Later arrival",
    queueOrder: 3,
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(page.locator("tbody tr").last()).toContainText("Later arrival");
  await openReceptionFilters(page, "queue");
  await page.getByLabel("Queue sort").selectOption("name");
  await page.locator(".reception-queue-search-filters > summary").click();
  await page.getByLabel("Queue priority").selectOption("urgent");
  expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
});
test("mobile preparation internal scroll focus Escape and bilingual themes", async ({
  page,
}) => {
  await preparationFixture(page);
  const css = readdirSync(resolve("dist/assets")).find((n) =>
    n.endsWith(".css"),
  )!;
  await page.addStyleTag({
    content: readFileSync(resolve("dist/assets", css), "utf8"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const target = resolve(
    "../.superpowers/sdd/2026-10-13-reception-02-preparation/screenshots",
  );
  mkdirSync(target, { recursive: true });
  for (const lang of ["en", "ar"]) {
    await page.evaluate((l) => {
      (window as any).preparationLanguage(l);
      document.documentElement.lang = l;
      document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
    }, lang);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await page
        .getByRole("button", { name: "Maya Synthetic", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect
        .poll(() =>
          dialog
            .locator(".modal-content")
            .evaluate((el) => el.scrollHeight > el.clientHeight),
        )
        .toBeTruthy();
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBeTruthy();
      await page.screenshot({
        path: resolve(
          target,
          "preparation-mobile-" + lang + "-" + theme + ".png",
        ),
      });
      await dialog
        .locator(".modal-content")
        .evaluate((el) => (el.scrollTop = el.scrollHeight));
      await page.screenshot({
        path: resolve(
          target,
          "preparation-mobile-" + lang + "-" + theme + "-bottom.png",
        ),
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Maya Synthetic", exact: true }),
      ).toBeFocused();
    }
  }
});
test("measurement definitions and saved provenance remain pinned during live updates", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["visits.intake"]);
  let unit = "mg/L";
  const observation = {
    value: 7,
    unit: "mg/L",
    measuredAt: "2026-10-01T09:30:27Z",
    source: "lab",
  };
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: row,
            intake: {
              version: 3,
              chiefComplaint: "Original",
              observations: { marker: observation },
              requirements: ["marker"],
              fields: [
                {
                  key: "marker",
                  nameEn: "Custom marker",
                  nameAr: "مؤشر مخصص",
                  unit,
                },
              ],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByLabel("Chief complaint", { exact: true })
    .fill("Updated complaint");
  unit = "g/L";
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByLabel("Custom marker · mg/L", { exact: true }),
  ).toHaveValue("7");
  await page
    .getByLabel("Correction reason", { exact: true })
    .fill("Complaint correction only");
  await page.getByRole("button", { name: "Save intake", exact: true }).click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/observations")).length)
    .toBe(1);
  expect(
    calls.find((c) => c.path.endsWith("/observations"))?.body.observations
      .marker,
  ).toEqual(observation);
  expect(calls.some((c) => c.path.includes("workflow-settings"))).toBeFalsy();
});
test("preparation retains explicit manual queue and room-exit commands", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").locator(".reception-preparation-queue"),
  ).toHaveAttribute("open", "");
  await page
    .getByRole("dialog")
    .getByLabel("Queue position", { exact: true })
    .fill("2");
  await page
    .getByLabel("Queue change reason", { exact: true })
    .fill("Keep family sequence");
  await page
    .getByRole("button", { name: "Save queue order", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/queue")).length)
    .toBe(1);
  expect(calls.find((c) => c.path.endsWith("/queue"))?.body).toEqual({
    version: 3,
    queueOrder: 2,
    reason: "Keep family sequence",
  });
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: { data: { visit: { ...row, status: "in_room", version: 4 } } },
      }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await page.getByRole("button", { name: "Exit room", exact: true }).click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/room-exit")).length)
    .toBe(1);
  expect(calls.find((c) => c.path.endsWith("/room-exit"))?.body.version).toBe(
    4,
  );
});
test("registration priority and carry-forward refresh preserve dirty intake and never auto-reorder", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let current: any = {
    ...row,
    operatingDay: "2030-01-13",
    queueOrder: 2,
    source: "Legacy clinic source",
  };
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: current,
            intake: {
              version: current.version,
              chiefComplaint: "",
              observations: {},
              requirements: ["chiefComplaint"],
              fields: [],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/registration", (route) => {
    const body = route.request().postDataJSON();
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body,
      key: route.request().headers()["idempotency-key"],
    });
    current = { ...current, priority: body.priority, version: 4 };
    return route.fulfill({ json: { data: current } });
  });
  await page.route("**/api/v1/staff/visits/visit-a/carry-forward", (route) => {
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    current = {
      ...current,
      version: 5,
      operatingDay: "2030-01-14",
      queueOrder: 3,
    };
    return route.fulfill({ json: { data: current } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByLabel("Chief complaint", { exact: true })
    .fill("Keep original intake");
  await expect(
    page.getByRole("dialog").locator(".reception-preparation-registration"),
  ).toHaveAttribute("open", "");
  const source = page.getByRole("dialog").getByRole("combobox", {
    name: "Source",
    exact: true,
  });
  await expect(source).toHaveValue("Legacy clinic source");
  await expect(source.locator('option[value="staff"]')).toHaveText("Reception");
  await page
    .getByRole("dialog")
    .getByLabel("Priority", { exact: true })
    .selectOption("urgent");
  await page.getByLabel("Registration change reason").fill("Clinical urgency");
  await page
    .getByRole("button", { name: "Save registration", exact: true })
    .click();
  await expect(
    page.getByText("Urgent — queue order retained", { exact: true }),
  ).toBeVisible();
  expect(calls.find((c) => c.path.endsWith("/registration"))?.body.source).toBe(
    "Legacy clinic source",
  );
  await expect(source).toHaveValue("Legacy clinic source");
  await expect(page.getByLabel("Chief complaint", { exact: true })).toHaveValue(
    "Keep original intake",
  );
  await page
    .getByText("Carry forward a waiting visit", { exact: true })
    .click();
  await page.getByLabel("Carry-forward reason").fill("Returned today");
  await page
    .getByRole("button", { name: "Carry waiting visit to today" })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/carry-forward")).length)
    .toBe(1);
  expect(
    calls.find((c) => c.path.endsWith("/carry-forward"))?.body.version,
  ).toBe(4);
  expect(
    await page.evaluate(
      () =>
        (window as any).preparationDrafts.current["preparation:visit-a"]
          .versions.intake,
    ),
  ).toBe(3);
  await page.keyboard.press("Escape");
  await openReceptionFilters(page, "queue");
  await page.getByLabel("Queue sort").selectOption("arrival");
  expect(
    calls.filter((c) => c.path.endsWith("/queue") && c.method === "POST"),
  ).toHaveLength(0);
});

test("fix1 partial booking receipts continue only after exact successful hold", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["payments.record", "appointments.manage"],
    "payments",
  );
  const cash: any[] = [],
    holds: any[] = [];
  let held = 0;
  await page.route("**/api/v1/staff/appointments?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "appointment-a",
            patientId: "source-child",
            appointmentFunding: {
              status: held === 2500 ? "covered" : held ? "partial" : "unfunded",
              outstandingMinor: 2500 - held,
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/staff/payments/cash", (route) => {
    cash.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ json: { data: { id: "receipt-" + cash.length } } });
  });
  await page.route("**/api/v1/staff/payments/*/allocations", (route) =>
    route.fulfill({
      json: { data: { unallocatedMinor: 2500, allocations: [] } },
    }),
  );
  await page.route(
    "**/api/v1/staff/appointments/appointment-a/advance-payments",
    (route) => {
      const body = route.request().postDataJSON();
      holds.push({ key: route.request().headers()["idempotency-key"], body });
      if (holds.length === 1) return route.abort("failed");
      held += body.amountMinor;
      return route.fulfill({
        json: {
          data: {
            id: "hold-" + holds.length,
            appointmentId: "appointment-a",
            paymentId: body.paymentId,
            amountMinor: body.amountMinor,
            state: "held",
            version: 1,
          },
        },
      });
    },
  );
  await page.route(
    "**/api/v1/staff/appointments/appointment-a/advance-payments?*",
    (route) => {
      const h = holds.at(-1)!;
      return route.fulfill({
        json: {
          data: [
            {
              id: "hold-" + holds.length,
              patientId: "source-child",
              paymentPatientId: "source-child",
              paymentVisitId: "",
              visitId: "",
              appointmentId: "appointment-a",
              paymentId: h.body.paymentId,
              amountMinor: h.body.amountMinor,
              state: "held",
              version: 1,
              appointmentStatus: "scheduled",
              appointmentVersion: 1,
            },
          ],
        },
      });
    },
  );
  for (const [index, amount] of ["10", "15"].entries()) {
    const form = page.locator("form").filter({
      has: page.getByRole("button", {
        name: "Record cash receipt",
        exact: true,
      }),
    });
    await form.getByLabel("Amount (EGP)").fill(amount);
    await form.getByLabel("Receipt reference").fill("booking part " + index);
    await form
      .getByRole("button", { name: "Record cash receipt", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reserve booking advance", exact: true })
      .click();
    if (index === 0) {
      await expect(
        page.getByRole("button", {
          name: "Start another cash receipt",
          exact: true,
        }),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: "Retry same request", exact: true })
        .click();
      await expect(
        page.getByText("Partial booking advance reserved", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", {
          name: "Start another cash receipt",
          exact: true,
        })
        .click();
    }
  }
  await expect(
    page.getByText("Advance covers this booking", { exact: true }),
  ).toBeVisible();
  expect(cash).toHaveLength(2);
  expect(holds).toHaveLength(3);
  expect(holds[1]).toEqual(holds[0]);
  expect(cash[0].key).not.toBe(cash[1].key);
  expect(holds.map((h) => h.body.paymentId)).toEqual([
    "receipt-1",
    "receipt-1",
    "receipt-2",
  ]);
  expect(cash.map((c) => c.body.visitId)).toEqual([undefined, undefined]);
  expect(holds.map((h) => h.body.amountMinor)).toEqual([1000, 1000, 1500]);
  await expect(
    page.getByRole("button", {
      name: "Start another cash receipt",
      exact: true,
    }),
  ).toHaveCount(0);
  const drafts = await page.evaluate(
    () => (window as any).preparationDrafts.current,
  );
  expect(
    drafts["booking-pay:receipt:receipt-1"].attempts["payment.record"].result
      .id,
  ).toBe("receipt-1");
});

for (const status of ["pending", "uncertain", "confirmed"]) {
  test(`fix1 cash recovery explicitly adopts exact existing receipt after ${status} sanitation`, async ({
    page,
  }) => {
    await preparationFixture(
      page,
      ["payments.record", "appointments.manage"],
      "payments",
    );
    let original = true;
    await page.route("**/api/v1/staff/payments?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "known",
              patientId: original ? "source-child" : "canonical-child",
              visitId: null,
              method: "cash",
              amountMinor: 1000,
              reference: "audited",
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/payments/known/allocations", (route) =>
      route.fulfill({
        json: {
          data: { paymentId: "known", unallocatedMinor: 1000, allocations: [] },
        },
      }),
    );
    await page.evaluate((status) => {
      const d = (window as any).preparationDrafts.current["booking-pay"];
      d.attempts["payment.record"] = {
        path: "/staff/payments/cash",
        method: "POST",
        body: { reference: "revoked-secret" },
        result: { id: "known" },
        status,
        idempotencyKey: "revoked-key",
      };
      (window as any).preparationPermissions(["appointments.manage"]);
    }, status);
    expect(
      await page.evaluate(() =>
        JSON.stringify((window as any).preparationDrafts.current),
      ),
    ).not.toMatch(/revoked-secret|revoked-key/);
    await page.evaluate(() =>
      (window as any).preparationPermissions([
        "payments.record",
        "appointments.manage",
      ]),
    );
    await expect(
      page.getByRole("button", { name: "Record cash receipt", exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Existing record ID", { exact: true }).fill("known");
    original = false;
    await page
      .getByRole("button", { name: "Check existing record", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Adopt checked existing record",
        exact: true,
      }),
    ).toHaveCount(0);
    original = true;
    await page
      .getByRole("button", { name: "Check existing record", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Adopt checked existing record",
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel("Existing record ID", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: "Reserve booking advance",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as any).preparationDrafts.current["booking-pay"].versions[
            "reviewRequired:payment.record"
          ],
      ),
    ).toBeUndefined();
    await page.getByLabel("Allocation amount", { exact: true }).fill("5");
    await expect(
      page.getByRole("button", {
        name: "Adopt checked existing record",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Allocation amount", { exact: true }),
    ).toHaveValue("5");
  });
}

for (const [stage, key, id] of [
  ["register.manage", "booking-pay:register", "register-a"],
  ["transfer.report", "booking-pay", "report-a"],
  ["payment.verify", "booking-pay:verify:report-a", "report-a"],
  ["refund.request", "booking-pay", "refund-a"],
  ["payment.allocate", "booking-pay:allocate:known", "held-a"],
]) {
  test(`fix1 financial ${stage} adopts exact existing operation`, async ({
    page,
  }) => {
    const perms = [
      "payments.record",
      "payments.verify",
      "refunds.request",
      "appointments.manage",
    ];
    await preparationFixture(page, perms, "payments");
    await page.route("**/api/v1/staff/payments?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "known",
              patientId: "source-child",
              visitId: null,
              method: "cash",
              amountMinor: 1000,
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/payments/known/allocations", (route) =>
      route.fulfill({
        json: {
          data: { paymentId: "known", unallocatedMinor: 1000, allocations: [] },
        },
      }),
    );
    await page.route("**/api/v1/staff/transfer-reports?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "report-a",
              patientId: "source-child",
              appointmentId: "appointment-a",
              visitId: null,
              reference: "linked",
              status: "verified",
              paymentId: "known",
              version: 2,
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/refunds?*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "refund-a",
              patientId: "source-child",
              paymentId: "known",
              status: "requested",
              version: 1,
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/staff/register/register-a", (route) =>
      route.fulfill({
        json: {
          data: {
            id: "register-a",
            openedBy: "synthetic",
            openedAt: "2030-01-01T08:00:00Z",
            closedBy: "synthetic",
            closedAt: "2030-01-01T18:00:00Z",
            countedMinor: 1000,
            reason: "shift",
          },
        },
      }),
    );
    await page.route(
      "**/api/v1/staff/appointments/appointment-a/advance-payments?*",
      (route) =>
        route.fulfill({
          json: {
            data: [
              {
                id: "held-a",
                patientId: "source-child",
                paymentPatientId: "source-child",
                paymentVisitId: "",
                visitId: "",
                appointmentId: "appointment-a",
                paymentId: "known",
                amountMinor: 1000,
                state: "held",
                version: 1,
              },
            ],
          },
        }),
    );
    await page.evaluate(() => (window as any).preparationRefresh());
    if (stage === "payment.allocate")
      await page
        .getByRole("button", { name: "Select for allocation", exact: true })
        .click();
    await page.evaluate(
      ({ stage, key }) => {
        const drafts = (window as any).preparationDrafts.current;
        drafts[key] ||= {
          key,
          context: {
            patientId: "source-child",
            appointmentId: "appointment-a",
          },
          sections: {},
          attempts: {},
          versions: {},
          completedStages: [],
        };
        drafts[key].attempts[stage] = {
          status: "confirmed",
          path: "/private",
          method: "POST",
          body: { reference: "revoked-finance" },
          result: { id: "lost" },
          idempotencyKey: "revoked-key",
        };
        (window as any).preparationPermissions(["appointments.manage"]);
      },
      { stage, key },
    );
    await page.evaluate(
      (perms) => (window as any).preparationPermissions(perms),
      perms,
    );
    if (
      stage === "transfer.report" &&
      !(await page
        .getByLabel("Existing record ID", { exact: true })
        .isVisible())
    )
      await page.getByText("Report transfer", { exact: true }).click();
    if (stage === "refund.request")
      await page.getByText("Request refund", { exact: true }).click();
    await page.getByLabel("Existing record ID", { exact: true }).fill(id);
    await page
      .getByRole("button", { name: "Check existing record", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Adopt checked existing record",
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel("Existing record ID", { exact: true }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        ({ stage, key }) =>
          (window as any).preparationDrafts.current[key].versions[
            "reviewRequired:" + stage
          ],
        { stage, key },
      ),
    ).toBeUndefined();
  });
}

test("fix1 delayed receipt recovery cannot publish checked data after authority replacement", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["payments.record", "appointments.manage"],
    "payments",
  );
  await page.evaluate(() => {
    const d = (window as any).preparationDrafts.current["booking-pay"];
    d.attempts["payment.record"] = {
      status: "uncertain",
      path: "/private",
      method: "POST",
      body: {},
      idempotencyKey: "revoked-key",
    };
    (window as any).preparationPermissions(["appointments.manage"]);
  });
  await page.evaluate(() =>
    (window as any).preparationPermissions([
      "payments.record",
      "appointments.manage",
    ]),
  );
  let release!: () => void, started!: () => void;
  const entered = new Promise<void>((r) => (started = r)),
    resume = new Promise<void>((r) => (release = r));
  await page.route("**/api/v1/staff/payments?*", async (route) => {
    started();
    await resume;
    return route.fulfill({
      json: {
        data: [
          {
            id: "known",
            patientId: "source-child",
            visitId: null,
            method: "cash",
            amountMinor: 1000,
            reference: "private-checked-row",
          },
        ],
      },
    });
  });
  await page.getByLabel("Existing record ID", { exact: true }).fill("known");
  await page
    .getByRole("button", { name: "Check existing record", exact: true })
    .click();
  await entered;
  await page.evaluate(() =>
    (window as any).preparationPermissions(["appointments.manage"]),
  );
  await page.evaluate(() =>
    (window as any).preparationPermissions([
      "payments.record",
      "appointments.manage",
    ]),
  );
  release();
  await expect(
    page.getByLabel("Existing record ID", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("button", {
      name: "Adopt checked existing record",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.locator("pre").filter({ hasText: "private-checked-row" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as any).preparationDrafts.current["booking-pay"].versions[
          "reviewRequired:payment.record"
        ],
    ),
  ).toBe(1);
});

test("fix1 current visit cash remains available when both original booking and visit IDs are supplied", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["payments.record", "appointments.manage"],
    "payments",
    "visit-a",
  );
  const posts: any[] = [];
  await page.route("**/api/v1/staff/payments/cash", (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { id: "visit-receipt" } } });
  });
  const form = page.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record cash receipt",
      exact: true,
    }),
  });
  await form.getByLabel("Amount (EGP)").fill("10");
  await form
    .getByRole("button", { name: "Record cash receipt", exact: true })
    .click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].visitId).toBe("visit-a");
  await expect(
    page.getByRole("button", { name: "Record cash receipt", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reserve booking advance", exact: true }),
  ).toHaveCount(0);
});

for (const change of ["none", "proof", "authority", "context"]) {
  test(`fix1 writer-only deliberate next receipt rechecks owned current hold ${change}`, async ({
    page,
  }) => {
    const calls = await preparationFixture(
      page,
      ["payments.record"],
      "payments",
    );
    const cash: any[] = [],
      holds: any[] = [];
    let proofVersion = 1;
    let paused = false,
      release!: () => void,
      entered!: () => void;
    const pending = new Promise<void>((r) => (entered = r)),
      resume = new Promise<void>((r) => (release = r));
    await page.route("**/api/v1/staff/payments/cash", (route) => {
      cash.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      return route.fulfill({ json: { data: { id: "owned-" + cash.length } } });
    });
    await page.route("**/api/v1/staff/payments/*/allocations", (route) =>
      route.fulfill({
        json: {
          data: {
            paymentId: "owned-1",
            unallocatedMinor: 1000,
            allocations: [],
          },
        },
      }),
    );
    await page.route(
      "**/api/v1/staff/appointments/appointment-a/advance-payments",
      (route) => {
        holds.push({
          key: route.request().headers()["idempotency-key"],
          body: route.request().postDataJSON(),
        });
        if (holds.length === 1) return route.abort("failed");
        return route.fulfill({
          json: {
            data: {
              id: "owned-hold",
              appointmentId: "appointment-a",
              paymentId: "owned-1",
              amountMinor: 1000,
              state: "held",
              version: 1,
            },
          },
        });
      },
    );
    await page.route(
      "**/api/v1/staff/appointments/appointment-a/advance-payments?*",
      async (route) => {
        if (paused) {
          entered();
          await resume;
        }
        return route.fulfill({
          json: {
            data: [
              {
                id: "owned-hold",
                patientId: "source-child",
                paymentPatientId: "source-child",
                paymentVisitId: "",
                visitId: "",
                appointmentId: "appointment-a",
                paymentId: "owned-1",
                amountMinor: 1000,
                state: "held",
                version: proofVersion,
                appointmentStatus: "scheduled",
                appointmentVersion: proofVersion,
              },
            ],
          },
        });
      },
    );
    const form = page.locator("form").filter({
      has: page.getByRole("button", {
        name: "Record cash receipt",
        exact: true,
      }),
    });
    await form.getByLabel("Amount (EGP)").fill("10");
    await form
      .getByRole("button", { name: "Record cash receipt", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reserve booking advance", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Start another cash receipt",
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Retry same request", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Start another cash receipt",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Remaining booking coverage is unavailable with your current access. Record only money actually received; authorized staff must review coverage.",
        { exact: true },
      ),
    ).toBeVisible();
    if (change === "proof") proofVersion = 2;
    if (change === "authority" || change === "context") paused = true;
    await page
      .getByRole("button", { name: "Start another cash receipt", exact: true })
      .click();
    if (change === "authority") {
      await pending;
      await page.evaluate(() =>
        (window as any).preparationPermissions(["queue.read"]),
      );
      release();
      await page.evaluate(() =>
        (window as any).preparationPermissions(["payments.record"]),
      );
      await expect(
        page.getByRole("button", { name: "Record cash receipt", exact: true }),
      ).toHaveCount(0);
    } else if (change === "context") {
      await pending;
      await page.evaluate(() =>
        (window as any).preparationPaymentContext({
          patientId: "source-child",
          appointmentId: "appointment-b",
          visitId: "",
        }),
      );
      release();
      await expect(
        page.getByRole("button", { name: "Record cash receipt", exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () =>
            (window as any).preparationDrafts.current[
              "booking-pay:receipt:owned-1"
            ],
        ),
      ).toBeUndefined();
    } else if (change === "proof") {
      await expect(
        page.getByText(
          "Advance changed; review the current audited operation before another receipt.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Record cash receipt", exact: true }),
      ).toHaveCount(0);
    } else {
      await expect(
        page.getByRole("button", { name: "Record cash receipt", exact: true }),
      ).toBeVisible();
      await form.getByLabel("Amount (EGP)").fill("5");
      await form
        .getByRole("button", { name: "Record cash receipt", exact: true })
        .click();
      await expect.poll(() => cash.length).toBe(2);
      expect(cash[1].key).not.toBe(cash[0].key);
      expect(
        await page.evaluate(
          () =>
            (window as any).preparationDrafts.current[
              "booking-pay:receipt:owned-1"
            ].attempts["payment.record"].result.id,
        ),
      ).toBe("owned-1");
    }
    expect(holds[1]).toEqual(holds[0]);
    expect(
      calls.some((c) => c.path === "/api/v1/staff/appointments"),
    ).toBeFalsy();
    await expect(
      page.getByText("Advance covers this booking", { exact: true }),
    ).toHaveCount(0);
  });
}

for (const change of [
  "covered",
  "missing",
  "failure",
  "read-lost",
  "read-gained",
  "read-path",
]) {
  test(`fix2 pending next receipt retains prior cash when current funding changes ${change}`, async ({
    page,
  }) => {
    await preparationFixture(
      page,
      change === "read-gained"
        ? ["payments.record"]
        : ["payments.record", "appointments.manage"],
      "payments",
    );
    let fundingState = "partial",
      paused = false;
    let release!: () => void, entered!: () => void;
    const pending = new Promise<void>((r) => (entered = r)),
      resume = new Promise<void>((r) => (release = r));
    let cashCount = 0,
      fundingReads = 0;
    await page.route("**/api/v1/staff/appointments?*", (route) => {
      fundingReads++;
      if (fundingState === "failure")
        return route.fulfill({
          status: 403,
          json: {
            error: {
              code: "forbidden",
              message: "Current booking funding denied",
            },
          },
        });
      return route.fulfill({
        json: {
          data:
            fundingState === "missing"
              ? []
              : [
                  {
                    id: "appointment-a",
                    patientId: "source-child",
                    appointmentFunding: {
                      status: fundingState,
                      outstandingMinor: fundingState === "covered" ? 0 : 1500,
                    },
                  },
                ],
        },
      });
    });
    await page.route("**/api/v1/staff/payments/cash", (route) => {
      cashCount++;
      return route.fulfill({ json: { data: { id: "race-receipt" } } });
    });
    await page.route("**/api/v1/staff/payments/*/allocations", (route) =>
      route.fulfill({
        json: { data: { unallocatedMinor: 1000, allocations: [] } },
      }),
    );
    const hold = {
      id: "race-hold",
      appointmentId: "appointment-a",
      paymentId: "race-receipt",
      amountMinor: 1000,
      state: "held",
      version: 1,
    };
    await page.route(
      "**/api/v1/staff/appointments/appointment-a/advance-payments",
      (route) => route.fulfill({ json: { data: hold } }),
    );
    await page.route(
      "**/api/v1/staff/appointments/appointment-a/advance-payments?*",
      async (route) => {
        if (paused) {
          entered();
          await resume;
        }
        return route.fulfill({
          json: {
            data: [
              {
                ...hold,
                patientId: "source-child",
                paymentPatientId: "source-child",
                paymentVisitId: "",
                visitId: "",
                appointmentStatus: "scheduled",
                appointmentVersion: 1,
              },
            ],
          },
        });
      },
    );
    const cashForm = page.locator("form").filter({
      has: page.getByRole("button", {
        name: "Record cash receipt",
        exact: true,
      }),
    });
    await cashForm.getByLabel("Amount (EGP)").fill("10");
    await cashForm
      .getByRole("button", { name: "Record cash receipt", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Reserve booking advance", exact: true })
      .click();
    const next = page.getByRole("button", {
      name: "Start another cash receipt",
      exact: true,
    });
    await expect(next).toBeVisible();
    const prior = await page.evaluate(
      () =>
        (window as any).preparationDrafts.current["booking-pay"].attempts[
          "payment.record"
        ],
    );
    paused = true;
    await next.click();
    await pending;
    paused = false; // Pause only the clicked reread; resource refreshes can finish.
    const readsBefore = fundingReads;
    const refreshed =
      change === "read-lost"
        ? null
        : page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                "/api/v1/staff/appointments" &&
              (change !== "read-path" ||
                new URL(response.url()).searchParams.get("patientId") ===
                  "other-source"),
          );
    if (change === "read-path")
      await page.evaluate(() =>
        (window as any).preparationPaymentContext({
          patientId: "other-source",
          appointmentId: "appointment-a",
          visitId: "",
        }),
      );
    else if (change === "read-lost")
      await page.evaluate(() =>
        (window as any).preparationPermissions(["payments.record"]),
      );
    else if (change === "read-gained")
      await page.evaluate(() =>
        (window as any).preparationPermissions([
          "payments.record",
          "appointments.manage",
        ]),
      );
    else {
      fundingState = change;
      await page.evaluate(() => (window as any).preparationRefresh());
    }
    if (change !== "read-lost")
      await expect.poll(() => fundingReads).toBeGreaterThan(readsBefore);
    if (change === "covered")
      await expect(
        page.getByText("Advance covers this booking", { exact: true }),
      ).toBeVisible();
    if (change === "covered" || change === "missing")
      await expect(next).toHaveCount(0);
    if (refreshed) await refreshed;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    if (change === "read-lost")
      await expect(
        page.getByText(
          "Remaining booking coverage is unavailable with your current access. Record only money actually received; authorized staff must review coverage.",
          { exact: true },
        ),
      ).toBeVisible();
    const originalProofResponse =
      change === "read-path"
        ? page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname.endsWith("/advance-payments") &&
              new URL(response.url()).searchParams.get("patientId") ===
                "source-child",
          )
        : null;
    release();
    // Wait for a terminal handler outcome, then assert the cash and draft behavior.
    if (originalProofResponse) {
      await originalProofResponse;
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(next).toHaveCount(0);
    } else if (change === "read-lost" || change === "read-gained")
      await expect(next).toBeEnabled();
    else
      await expect
        .poll(
          async () =>
            (await page
              .getByRole("button", { name: "Record cash receipt", exact: true })
              .count()) > 0 ||
            (await page
              .getByText(
                "Booking coverage changed or is unavailable; review current coverage before another receipt.",
                { exact: true },
              )
              .count()) > 0,
        )
        .toBeTruthy();
    await expect(
      page.getByRole("button", { name: "Record cash receipt", exact: true }),
    ).toHaveCount(0);
    const retained = await page.evaluate(() => ({
      attempt: (window as any).preparationDrafts.current["booking-pay"]
        .attempts["payment.record"],
      archive: (window as any).preparationDrafts.current[
        "booking-pay:receipt:race-receipt"
      ],
      hold: (window as any).preparationDrafts.current[
        "booking-pay:allocate:race-receipt"
      ].attempts["payment.allocate"],
    }));
    expect(retained.attempt).toEqual(prior);
    expect(retained.archive).toBeUndefined();
    expect(retained.hold.status).toBe("confirmed");
    expect(retained.hold.result).toEqual(hold);
    expect(cashCount).toBe(1);
  });
}

test("fix3 unresolved funding replacement retains receipt until a new deliberate click", async ({
  page,
}) => {
  await preparationFixture(
    page,
    ["payments.record", "appointments.manage"],
    "payments",
  );
  let pauseProof = false,
    pauseFunding = false,
    fundingResolved = true;
  let proofEntered!: () => void,
    proofRelease!: () => void,
    fundingEntered!: () => void,
    fundingRelease!: () => void;
  const proofPending = new Promise<void>((resolve) => (proofEntered = resolve)),
    proofResume = new Promise<void>((resolve) => (proofRelease = resolve));
  const fundingPending = new Promise<void>(
      (resolve) => (fundingEntered = resolve),
    ),
    fundingResume = new Promise<void>((resolve) => (fundingRelease = resolve));
  const cash: any[] = [];
  await page.route("**/api/v1/staff/appointments?*", async (route) => {
    if (pauseFunding) {
      fundingResolved = false;
      fundingEntered();
      await fundingResume;
      fundingResolved = true;
    }
    return route.fulfill({
      json: {
        data: [
          {
            id: "appointment-a",
            patientId: "source-child",
            appointmentFunding: { status: "partial", outstandingMinor: 1500 },
          },
        ],
      },
    });
  });
  await page.route("**/api/v1/staff/payments/cash", (route) => {
    cash.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    return route.fulfill({
      json: { data: { id: "pending-receipt-" + cash.length } },
    });
  });
  await page.route("**/api/v1/staff/payments/*/allocations", (route) =>
    route.fulfill({
      json: { data: { unallocatedMinor: 1000, allocations: [] } },
    }),
  );
  const hold = {
    id: "pending-hold",
    appointmentId: "appointment-a",
    paymentId: "pending-receipt-1",
    amountMinor: 1000,
    state: "held",
    version: 1,
  };
  await page.route(
    "**/api/v1/staff/appointments/appointment-a/advance-payments",
    (route) => route.fulfill({ json: { data: hold } }),
  );
  await page.route(
    "**/api/v1/staff/appointments/appointment-a/advance-payments?*",
    async (route) => {
      if (pauseProof) {
        proofEntered();
        await proofResume;
      }
      return route.fulfill({
        json: {
          data: [
            {
              ...hold,
              patientId: "source-child",
              paymentPatientId: "source-child",
              paymentVisitId: "",
              visitId: "",
              appointmentStatus: "scheduled",
              appointmentVersion: 1,
            },
          ],
        },
      });
    },
  );
  const record = page.getByRole("button", {
    name: "Record cash receipt",
    exact: true,
  });
  const form = page.locator("form").filter({ has: record });
  await form.getByLabel("Amount (EGP)").fill("10");
  await record.click();
  await page
    .getByRole("button", { name: "Reserve booking advance", exact: true })
    .click();
  const next = page.getByRole("button", {
    name: "Start another cash receipt",
    exact: true,
  });
  await expect(next).toBeVisible();
  const prior = await page.evaluate(() => ({
    receipt: (window as any).preparationDrafts.current["booking-pay"].attempts[
      "payment.record"
    ],
    hold: (window as any).preparationDrafts.current[
      "booking-pay:allocate:pending-receipt-1"
    ].attempts["payment.allocate"],
  }));
  pauseProof = true;
  await next.click();
  await proofPending;
  pauseProof = false;
  pauseFunding = true;
  await page.evaluate(() => (window as any).preparationRefresh());
  await fundingPending;
  // Keep the prior funding displayed while the relevant replacement is unresolved.
  await expect(
    page.getByText("Partial booking advance reserved", { exact: true }),
  ).toBeVisible();
  proofRelease();
  await expect
    .poll(
      async () =>
        (await record.count()) > 0 ||
        (await page
          .getByText(
            "Booking coverage changed or is unavailable; review current coverage before another receipt.",
            { exact: true },
          )
          .count()) > 0,
    )
    .toBeTruthy();
  expect(fundingResolved).toBeFalsy();
  await expect(record).toHaveCount(0);
  await expect(next).toHaveCount(0);
  const retained = await page.evaluate(() => ({
    receipt: (window as any).preparationDrafts.current["booking-pay"].attempts[
      "payment.record"
    ],
    hold: (window as any).preparationDrafts.current[
      "booking-pay:allocate:pending-receipt-1"
    ].attempts["payment.allocate"],
    archive: (window as any).preparationDrafts.current[
      "booking-pay:receipt:pending-receipt-1"
    ],
  }));
  expect(retained.receipt).toEqual(prior.receipt);
  expect(retained.hold).toEqual(prior.hold);
  expect(retained.archive).toBeUndefined();
  expect(cash).toHaveLength(1);
  const refreshed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/staff/appointments",
  );
  pauseFunding = false;
  fundingRelease();
  await refreshed;
  await expect(next).toBeVisible();
  await expect(next).toBeEnabled();
  await expect(record).toHaveCount(0); // No queued continuation after positive funding resolves.
  expect(
    await page.evaluate(
      () =>
        (window as any).preparationDrafts.current[
          "booking-pay:receipt:pending-receipt-1"
        ],
    ),
  ).toBeUndefined();
  await next.click();
  await expect(record).toBeVisible();
  await form.getByLabel("Amount (EGP)").fill("5");
  await record.click();
  await expect.poll(() => cash.length).toBe(2);
  expect(cash[1].key).not.toBe(cash[0].key);
  const archived = await page.evaluate(
    () =>
      (window as any).preparationDrafts.current[
        "booking-pay:receipt:pending-receipt-1"
      ],
  );
  expect(archived.attempts["payment.record"]).toEqual(prior.receipt);
  expect(archived.attempts["payment.allocate"]).toEqual(prior.hold);
});

test("known room-exit version rejection requires explicit reviewed retry without editable fields", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 4;
  const exits: { key: string; body: any }[] = [];
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: { data: { visit: { ...row, status: "in_room", version } } },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/room-exit", (route) => {
    exits.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    if (exits.length === 1) {
      version = 5;
      return route.fulfill({
        status: 409,
        json: {
          error: { code: "conflict", message: "Record version changed" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: { id: "visit-a", status: "post_consultation", version: 6 },
      },
    });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page.getByRole("button", { name: "Exit room", exact: true }).click();
  await expect.poll(() => exits.length).toBe(1);
  await page.evaluate(() => (window as any).preparationRefresh());
  const review = page.getByRole("button", {
    name: "Use reviewed current version",
    exact: true,
  });
  await expect(review).toBeVisible();
  expect(exits).toHaveLength(1);
  await review.click();
  await page.getByRole("button", { name: "Exit room", exact: true }).click();
  await expect.poll(() => exits.length).toBe(2);
  expect(exits[0].body).toEqual({ version: 4 });
  expect(exits[1].body).toEqual({ version: 5 });
  expect(exits[1].key).not.toBe(exits[0].key);
});

test("confirmed intake shows saved measurements after an asynchronous current-version refresh", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 3,
    complaint = "";
  let observations: any = {};
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    async (route) => {
      if (version === 4)
        await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fulfill({
        json: {
          data: {
            visit: { ...row, version },
            intake: {
              patientId: "source-child",
              version,
              chiefComplaint: complaint,
              observations,
              requirements: ["chiefComplaint", "weight"],
              fields: [
                {
                  key: "weight",
                  nameAr: "الوزن",
                  nameEn: "Weight",
                  unit: "kg",
                },
              ],
            },
          },
        },
      });
    },
  );
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    const body = route.request().postDataJSON();
    observations = body.observations;
    complaint = body.chiefComplaint;
    version = 4;
    return route.fulfill({ json: { data: { ...row, version } } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Reviewed synthetic cough");
  await dialog.getByLabel("Weight · kg", { exact: true }).fill("17.5");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect.poll(() => version).toBe(4);
  await expect(dialog.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "17.5",
  );
  await expect(
    dialog.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Reviewed synthetic cough");
});

test("shared task completion has readable Arabic and English labels for general and vaccine work", async ({
  page,
}) => {
  for (const lang of ["ar", "en"]) {
    await page.setContent(
      `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
    );
    const code = buildTaskLabelFixture({
      stdin: {
        contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {TaskCompletion} from './src/clinical';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';const lang=${JSON.stringify(lang)};createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor:{id:'synthetic',portal:'staff',permissions:['tasks.manage']},online:true,refresh:0,changed:()=>{},notify:()=>{}}}><TaskCompletion task={{id:'synthetic-general',kind:'check',version:1}} stock={{}}/><TaskCompletion task={{id:'synthetic-vaccine',kind:'vaccination',version:1,body:{doseAmount:0,doseUnit:'ml',quantity:0}}} stock={{containers:[]}}/></AppContext.Provider>);`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      loader: { ".css": "empty" },
    }).outputFiles[0].text;
    await page.addScriptTag({ content: code });
    await expect(
      page.getByLabel(lang === "ar" ? "توثيق التنفيذ" : "Completion record", {
        exact: true,
      }),
    ).toHaveCount(2);
    for (const label of lang === "ar"
      ? [
          "العبوة",
          "موضع الإعطاء",
          "طريقة الإعطاء",
          "كمية الجرعة المعطاة",
          "وحدة الجرعة المعطاة",
        ]
      : [
          "Container",
          "Site",
          "Route",
          "Administered dose amount",
          "Administered dose unit",
        ])
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("ï؟½");
    await expect(page.locator("body")).not.toContainText("�");
  }
});
