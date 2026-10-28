import { test, expect, type Page } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function administration(page: Page, path: string, permissions: string[]) {
  await serveRegistrationBuild(page);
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
    else if (url.pathname.endsWith("/application-access"))
      data = openApplicationStates(permissions);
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
        diagnoses: [{ label: "Test diagnosis", stage: "saved", count: 2 }],
        doctorWorkload: [
          { actorName: "Test doctor", finishedVisits: 3, savedRecords: 3 },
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
  await expect(
    page.locator(".administration-home, .administration-application"),
  ).toBeVisible({ timeout: 15000 });
  return { reads, readURLs, writes };
}

test("retired payment review returns to administration without financial requests", async ({
  page,
}) => {
  const { reads } = await administration(page, "payments", [
    "refunds.approve",
    "patients.read",
    "payments.record",
  ]);
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-home")).toBeVisible();
  expect(
    reads.some((path) =>
      /\/(payments|refunds|charges|patients|transfer-reports|register|workflow-settings|visits)$/.test(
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

test("a refund-only manager has no remaining administration applications", async ({
  page,
}) => {
  const { reads } = await administration(page, "refunds", ["refunds.approve"]);
  await expect(page).toHaveURL(/\/staff\/admin$/);
  await expect(page.locator(".administration-tool")).toHaveCount(0);
  await expect(
    page.getByText(
      "This account has no available administrative tasks. Contact the clinic administrator.",
    ),
  ).toBeVisible();
  expect(
    reads.some((path) =>
      /\/(refunds|patients|payments|charges|transfer-reports|register|workflow-settings)$/.test(
        path,
      ),
    ),
  ).toBe(false);
});

for (const [path, heading, exported] of [
  ["report-visits", "Visits", "appointments"],
  ["report-queue", "Queue and room occupancy", "queue"],
  ["report-clinical", "Saved diagnoses", "diagnoses"],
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
    await expect(
      page.getByRole("heading", {
        name: "Charges and advance credits",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.locator(
        'select[name="report"] option:is([value="financial"], [value="payments"], [value="charges"], [value="refunds"], [value="outstanding"], [value="allocations"], [value="inventory"], [value="stock-movements"], [value="stock-flow"], [value="discrepancies"])',
      ),
    ).toHaveCount(0);
    if (path !== "report-clinical")
      await expect(
        page.getByRole("heading", { name: "Saved diagnoses", exact: true }),
      ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Inventory unit flow", exact: true }),
    ).toHaveCount(0);
  });
}
