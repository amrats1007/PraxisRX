import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function administration(page: Page, path: string, permissions: string[]) {
  await page.addInitScript(() =>
    localStorage.setItem("praxisrx-language", "en"),
  );
  const reads: string[] = [];
  const readURLs: string[] = [];
  const writes: { path: string; body: any }[] = [];
  await page.routeWebSocket("**/api/v1/staff/events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET") {
      reads.push(url.pathname);
      readURLs.push(url.pathname + url.search);
    } else writes.push({ path: url.pathname, body: request.postDataJSON() });
    let data: unknown = [];
    if (url.pathname.endsWith("/setup"))
      data = { required: false, development: true };
    else if (url.pathname.endsWith("/public/clinic"))
      data = { clinic: { nameEn: "Test clinic" }, policies: [] };
    else if (url.pathname.endsWith("/auth/me"))
      data = {
        actor: {
          id: "manager",
          name: "Manager",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (url.pathname.endsWith("/patients"))
      data = [{ id: "child", name: "Test child" }];
    else if (url.pathname.endsWith("/stock"))
      data = {
        products: [
          { id: "product", name: "Clinic vaccine", unit: "dose", balance: 5 },
        ],
        lots: [
          {
            id: "lot",
            productId: "product",
            lotNumber: "LOT-1",
            balance: 5,
            expiresAt: "2028-01-01T00:00:00Z",
            version: 1,
          },
        ],
        containers: [
          {
            id: "container",
            productId: "product",
            lotId: "lot",
            balance: 5,
            version: 1,
            usableUntil: "2028-01-01T00:00:00Z",
          },
        ],
        discrepancies: [
          {
            id: "difference",
            quantity: 1,
            reason: "Count mismatch",
            status: "unresolved",
          },
        ],
      };
    else if (url.pathname.endsWith("/stock/movements"))
      data = [
        {
          id: "movement",
          productId: "product",
          lotId: "lot",
          containerId: "container",
          kind: "receipt",
          quantity: 5,
          reason: "Received delivery",
          createdAt: "2026-10-13T08:00:00Z",
        },
      ];
    else if (url.pathname.endsWith("/reports"))
      data = {
        visits: 4,
        noShows: 1,
        roomMinutes: 30,
        receiptsMinor: 10000,
        refundsMinor: 2000,
        netMinor: 8000,
        queue: {
          enteredCount: 4,
          completedCount: 3,
          waitingCount: 1,
          averageWaitMinutes: 5,
        },
        financial: {
          netAllocatedMinor: 5000,
          unallocatedMinor: 3000,
          outstandingMinor: 2000,
          accountBalanceMinor: -1000,
        },
        diagnoses: [{ label: "Test diagnosis", stage: "signed", count: 2 }],
        doctorWorkload: [
          { actorName: "Test doctor", finalizedVisits: 3, signedRecords: 3 },
        ],
        vaccinations: {
          byProduct: [
            { productName: "Clinic vaccine", administrations: 1, units: 1 },
          ],
          historyEntries: 1,
        },
        stockFlow: [
          {
            productName: "Clinic vaccine",
            unit: "dose",
            receipts: 5,
            used: 1,
            wasted: 0,
            adjusted: 0,
          },
        ],
        inventory: [
          { name: "Clinic vaccine", unit: "dose", totalBalance: 4, balance: 4 },
        ],
      };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/staff/admin/" + path);
  return { reads, readURLs, writes };
}

test("payment review requests only its financial resource", async ({
  page,
}) => {
  const { reads, readURLs } = await administration(page, "payments", [
    "refunds.approve",
    "patients.read",
    "payments.record",
  ]);
  await expect(
    page.getByRole("heading", { name: "Settled payments", exact: true }),
  ).toBeVisible();
  await expect.poll(() => reads).toContain("/api/v1/staff/payments");
  await page
    .getByRole("combobox", { name: "Patient", exact: true })
    .selectOption("child");
  await expect
    .poll(() => readURLs)
    .toContain("/api/v1/staff/payments?patientId=child");
  expect(
    reads.some((path) =>
      /\/(refunds|charges|transfer-reports|register|workflow-settings|visits)$/.test(
        path,
      ),
    ),
  ).toBe(false);
  await expect(
    page.getByRole("heading", { name: "Refund requests", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Cash receipt", exact: true }),
  ).toHaveCount(0);
});

test("refund-only manager does not load patient or payment selectors", async ({
  page,
}) => {
  const { reads } = await administration(page, "refunds", ["refunds.approve"]);
  await expect(
    page.getByRole("heading", { name: "Refund requests", exact: true }),
  ).toBeVisible();
  await expect.poll(() => reads).toContain("/api/v1/staff/refunds");
  expect(
    reads.some((path) =>
      /\/(patients|payments|charges|transfer-reports|register|workflow-settings)$/.test(
        path,
      ),
    ),
  ).toBe(false);
});

test("container management excludes reconciliation and waste actions", async ({
  page,
}) => {
  await administration(page, "containers", ["stock.manage"]);
  await expect(
    page.getByRole("heading", { name: "Containers", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "container", exact: true }).click();
  await expect(page.locator('select[name="action"] option')).toHaveText([
    "—",
    "Open",
    "Quarantine",
    "Release",
  ]);
  await expect(
    page.getByRole("heading", { name: "Add product", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Recorded discrepancies", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('input[name="quantity"]')).toHaveCount(0);
});

test("receipt management shows existing lots without product or container tools", async ({
  page,
}) => {
  const { reads } = await administration(page, "stock-receipts", [
    "stock.manage",
  ]);
  await expect(
    page.getByRole("heading", { name: "Receive stock", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("LOT-1", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Add product", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Containers", exact: true }),
  ).toHaveCount(0);
  expect(reads).not.toContain("/api/v1/staff/stock/movements");
});

test("stock reconciliation provides adjustment and discrepancy resolution only", async ({
  page,
}) => {
  await administration(page, "stock-reconciliation", ["stock.manage"]);
  await expect(
    page.getByRole("heading", { name: "Recorded discrepancies", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "container", exact: true }).click();
  await expect(page.locator('select[name="action"] option')).toHaveText([
    "—",
    "Count adjustment",
  ]);
  await expect(
    page.getByRole("heading", { name: "Receive stock", exact: true }),
  ).toHaveCount(0);
});

test("stock movements show the ledger and submit waste to the existing container endpoint", async ({
  page,
}) => {
  const { reads, writes } = await administration(page, "stock-movements", [
    "stock.manage",
  ]);
  await expect(
    page.getByText("Received delivery", { exact: true }),
  ).toBeVisible();
  expect(reads).toContain("/api/v1/staff/stock/movements");
  await page.getByRole("button", { name: "container", exact: true }).click();
  await page.locator('select[name="action"]').selectOption("waste");
  await page.locator('input[name="quantity"]').fill("1");
  await page.locator('input[name="reason"]').fill("Broken container");
  await page
    .locator("form")
    .filter({ has: page.locator('select[name="action"]') })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect
    .poll(() => writes)
    .toContainEqual({
      path: "/api/v1/staff/stock/containers/container/waste",
      body: { version: 1, quantity: 1, reason: "Broken container" },
    });
});

for (const [path, heading, exported] of [
  ["report-visits", "Visits", "appointments"],
  ["report-queue", "Queue and room occupancy", "queue"],
  ["report-finance", "Charges and advance credits", "financial"],
  ["report-clinical", "Signed diagnoses", "diagnoses"],
  ["report-stock", "Inventory unit flow", "inventory"],
]) {
  test(`${path} shows its report and supported export options only`, async ({
    page,
  }) => {
    await administration(page, path, ["reports.read"]);
    await expect(
      page.getByText(heading, { exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.locator(`select[name="report"] option[value="${exported}"]`),
    ).toHaveCount(1);
    if (path !== "report-finance")
      await expect(
        page.getByRole("heading", {
          name: "Charges and advance credits",
          exact: true,
        }),
      ).toHaveCount(0);
    if (path !== "report-clinical")
      await expect(
        page.getByRole("heading", { name: "Signed diagnoses", exact: true }),
      ).toHaveCount(0);
    if (path !== "report-stock")
      await expect(
        page.getByRole("heading", { name: "Inventory unit flow", exact: true }),
      ).toHaveCount(0);
  });
}
