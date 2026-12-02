import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
async function fixture(
  page: Page,
  lang = "ar",
  reports = true,
  many = false,
  options: {
    role?: "admin" | "doctor";
    applicationLevels?: Record<string, number>;
  } = {},
) {
  const role = options.role || "admin";
  await serveRegistrationBuild(page);
  await page.clock.setFixedTime(new Date("2026-10-21T09:00:00Z"));
  await page.addInitScript(
    (v) => localStorage.setItem("praxisrx-language", v),
    lang,
  );
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/staff/events", (route) => {
    socket = route;
  });
  const requests: string[] = [],
    writes: string[] = [];
  const permissions = [
    "clinical.read",
    "patients.read",
    ...(reports ? ["reports.read"] : []),
  ];
  const visits = Array.from({ length: many ? 27 : 3 }, (_, i) => ({
    id: "v" + i,
    scopeId: "a" + i,
    patientId: "p" + i,
    patientName: ["نور أحمد", "آدم محمد", "ليلى محمود"][i % 3],
    patientNumber: String(100 + i),
    arrivedAt: "2026-10-21T09:00:00Z",
    visitType: i % 3 === 1 ? "review" : "exam",
    status: "post_consultation",
    priority: "normal",
    source: "walk-in",
    feeKnown: true,
    feeMinor: 20000,
    paidMinor: i % 3 === 1 ? 0 : 20000,
    unpaidMinor: i % 3 === 1 ? 20000 : 0,
    refundedMinor: i % 3 === 2 ? 5000 : 0,
    netMinor: i % 3 === 1 ? 0 : i % 3 === 2 ? 15000 : 20000,
    paymentBasis: "registration",
    paymentStatus: i % 3 === 1 ? "unpaid" : "paid",
    paymentMethod: i % 3 === 1 ? "later" : "cash",
  }));
  const refunds = [
    {
      id: "r",
      scopeId: "a2",
      visitId: "v2",
      patientName: "ليلى محمود",
      patientNumber: "102",
      amountMinor: 5000,
      method: "cash",
      reason: "استرداد جزئي للزيارة",
      actorName: "موظف الاستقبال",
      occurredAt: "2026-10-21T10:00:00Z",
      source: "registration",
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.replace("/api/v1", "");
    requests.push(path + url.search);
    if (route.request().method() !== "GET") writes.push(path);
    if (path === "/staff/reports/collections/export")
      return route.fulfill({
        status: 200,
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: "fixture-workbook",
      });
    let data: any = [];
    if (path === "/setup") data = { required: false, development: true };
    else if (path === "/public/clinic")
      data = {
        clinic: {
          nameAr: "عيادة توضيحية",
          nameEn: "Synthetic clinic",
          visitTypes: [
            { id: "exam", nameAr: "كشف جديد", nameEn: "Consultation" },
            { id: "review", nameAr: "متابعة", nameEn: "Review" },
          ],
        },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "doctor",
          name: "Doctor",
          portal: "staff",
          workspaceRole: role,
          ...(options.applicationLevels
            ? { applicationLevels: options.applicationLevels }
            : {}),
          permissions,
          mustChangePassword: false,
        },
        csrf: "fixture",
      };
    else if (path === "/staff/application-access")
      data = openApplicationStates(permissions);
    else if (path === "/staff/dashboard")
      data = { counts: {}, queue: [], rooms: [] };
    else if (path === "/staff/reports/collections")
      data = {
        from: url.searchParams.get("from"),
        to: url.searchParams.get("to"),
        asOf: "2026-10-21T10:01:00Z",
        visits,
        refunds,
        movements: [
          {
            ...refunds[0],
            amountMinor: -5000,
            kind: "refund",
            paymentMethod: "cash",
          },
        ],
        movementSummary: {
          receiptsMinor: 0,
          refundsMinor: 5000,
          netMinor: -5000,
          registrationRefundsMinor: 5000,
        },
      };
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data }),
    });
  });
  await page.goto(role === "admin" ? "/staff/admin" : "/staff/dashboard");
  return {
    requests,
    writes,
    visits,
    connected: () => !!socket,
    pushEvent: (action: string) =>
      socket?.send(JSON.stringify({ action, resource: "collections" })),
  };
}
for (const lang of ["ar", "en"]) {
  test(`${lang} collections moves from doctor cards to administration and preserves old links`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, true, false, {
      role: "doctor",
      applicationLevels: { clinical: 1, patients: 1, "report-finance": 1 },
    });
    const name = lang === "ar" ? "التحصيل والزيارات" : "Collections and Visits";
    await expect(page.locator(".doctor-app-cards")).toBeVisible();
    await expect(
      page
        .locator(".doctor-app-cards")
        .getByRole("button", { name, exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", {
        name:
          lang === "ar" ? "فتح مساحة الإدارة" : "Open Administration Workspace",
        exact: true,
      })
      .click();
    const card = page.locator(
      '.administration-home [data-application-id="collections"]',
    );
    await expect(card).toBeVisible();
    await card.click();
    await expect(page).toHaveURL(/\/staff\/admin\/collections$/);
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(
      1,
    );
    await expect(page.getByTestId("collections-net")).toContainText("350");
    await page.reload();
    await expect(page.getByTestId("collections-net")).toContainText("350");
    await page.goto("/staff/collections");
    await expect(page).toHaveURL(/\/staff\/admin\/collections$/);
    await expect(page.getByTestId("collections-net")).toContainText("350");
    expect(f.writes).toEqual([]);
  });
  test(`${lang} administration collections app shows snapshot and drills into unpaid and refunds`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await page
      .locator('.administration-home [data-application-id="collections"]')
      .click();
    await expect(page).toHaveURL(/\/staff\/admin\/collections$/);
    await expect(page.getByTestId("collections-net")).toContainText("350");
    const typeFilter = page.locator(".collections-types").getByRole("button", {
      name: lang === "ar" ? "كشف" : "Examination",
      exact: true,
    });
    await typeFilter.click();
    await expect(typeFilter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".collections-visit-row")).toHaveCount(2);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "مسح الفلاتر" : "Clear Filters",
        exact: true,
      })
      .click();
    await expect(typeFilter).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".collections-visit-row")).toHaveCount(3);
    await page
      .getByRole("tab", { name: lang === "ar" ? /غير المدفوع/ : /Unpaid/ })
      .click();
    await expect(page.locator(".collections-visit-row")).toHaveCount(1);
    await expect(page.locator(".collections-visit-row")).toContainText(
      "آدم محمد",
    );
    await page
      .getByRole("tab", { name: lang === "ar" ? /الاستردادات/ : /Refunds/ })
      .click();
    await expect(page.locator(".collections-refund-row")).toContainText(
      "استرداد جزئي للزيارة",
    );
    await expect(page.locator(".collections-refund-row")).toContainText(
      "موظف الاستقبال",
    );
    await page
      .getByRole("tab", {
        name: lang === "ar" ? /تفاصيل الزيارات/ : /Visit Details/,
      })
      .click();
    await page.locator(".collections-visit-row button").first().click();
    await expect(page.getByRole("dialog")).toContainText("نور أحمد");
    await expect(page.getByRole("dialog")).toContainText(
      lang === "ar" ? "التسجيل في الاستقبال" : "Reception Registration",
    );
    expect(f.writes).toHaveLength(0);
    expect(f.requests.some((p) => p.includes("/records"))).toBe(false);
  });
}
test("collections filters affect totals and exports cover all matching rows rather than one page", async ({
  page,
}) => {
  const f = await fixture(page, "ar", true, true);
  await page
    .locator('.administration-home [data-application-id="collections"]')
    .click();
  await expect(page.locator(".collections-visit-row")).toHaveCount(12);
  await page.getByRole("searchbox", { name: "البحث في التقرير" }).fill("آدم");
  await expect(page.locator(".collections-visit-row")).toHaveCount(9);
  await expect(page.getByTestId("collections-net")).toContainText("0");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "تصدير Excel", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  expect(
    f.requests.some(
      (p) => p.includes("collections/export") && p.includes("search="),
    ),
  ).toBe(true);
});
test("date presets and invalid periods never silently load another range", async ({
  page,
}) => {
  const f = await fixture(page);
  await page
    .locator('.administration-home [data-application-id="collections"]')
    .click();
  await page.getByRole("button", { name: "آخر 7 أيام", exact: true }).click();
  await expect
    .poll(() =>
      f.requests.some(
        (p) => p.includes("from=2026-10-15") && p.includes("to=2026-10-21"),
      ),
    )
    .toBe(true);
  await page.getByLabel("من", { exact: true }).fill("2026/10/22");
  await page.getByRole("button", { name: "تطبيق الفترة", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("الفترة");
});
test("doctor without reports permission cannot enter the report", async ({
  page,
}) => {
  const f = await fixture(page, "ar", false, false, { role: "doctor" });
  await expect(
    page.getByRole("button", { name: "التحصيل والزيارات", exact: true }),
  ).toHaveCount(0);
  await page.goto("/staff/collections");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  await page.goto("/staff/admin/collections");
  await expect(page).toHaveURL(/\/staff\/dashboard$/);
  expect(
    f.requests.some((p) => p.startsWith("/staff/reports/collections")),
  ).toBe(false);
});
test("administrator without reports permission cannot open collections", async ({
  page,
}) => {
  const f = await fixture(page, "en", false);
  await expect(page.locator(".administration-home")).toBeVisible();
  await expect(
    page.locator('.administration-home [data-application-id="collections"]'),
  ).toHaveCount(0);
  await page.goto("/staff/admin/collections");
  await expect(page).toHaveURL(/\/staff\/admin$/);
  expect(
    f.requests.some((path) => path.startsWith("/staff/reports/collections")),
  ).toBe(false);
});

for (const lang of ["ar", "en"])
  for (const width of [320, 390, 1440])
    test(`${lang} collections stays readable at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await fixture(page, lang);
      await page
        .locator('.administration-home [data-application-id="collections"]')
        .click();
      await expect(page.getByTestId("collections-net")).toBeVisible();
      const actions = await page.locator(".collections-actions").boundingBox();
      const period = await page.locator(".collections-period").boundingBox();
      expect(actions!.y + actions!.height).toBeLessThanOrEqual(period!.y);
      for (const input of await page
        .locator(
          '.collections-dates input:not([type="hidden"]):not(.numeric-date-native-picker)',
        )
        .all()) {
        const field = await input.boundingBox();
        const label = await input.locator("..").boundingBox();
        expect(field!.x).toBeGreaterThanOrEqual(label!.x - 1);
        expect(field!.x + field!.width).toBeLessThanOrEqual(
          label!.x + label!.width + 1,
        );
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`collections-${lang}-${width}.png`),
        fullPage: true,
      });
    });

test("print includes all matching rows and uses the active movement totals", async ({
  page,
}) => {
  await fixture(page, "en", true, true);
  await page
    .locator('.administration-home [data-application-id="collections"]')
    .click();
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print Report", exact: true }).click();
  const popup = await opened;
  await expect(popup.locator("tbody tr")).toHaveCount(27);
  await popup.close();
  await page.getByRole("tab", { name: /Collection Movements/ }).click();
  const movementPopup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print Report", exact: true }).click();
  const movements = await movementPopup;
  await expect(movements.locator(".summary")).toContainText(
    "Net Period Movements",
  );
  await expect(movements.locator(".summary")).not.toContainText("3,150");
  await expect(movements.locator("tbody tr")).toHaveCount(1);
});

test("Arabic file-number search and live identity changes match report filters", async ({
  page,
}) => {
  const f = await fixture(page);
  await page
    .locator('.administration-home [data-application-id="collections"]')
    .click();
  const search = page.getByRole("searchbox", { name: "البحث في التقرير" });
  await search.fill("١٠١");
  await expect(page.locator(".collections-visit-row")).toHaveCount(1);
  await expect(page.locator(".collections-visit-row")).toContainText(
    "آدم محمد",
  );
  await search.fill("ليلي");
  await expect(page.locator(".collections-visit-row")).toHaveCount(0);
  await search.clear();
  await expect.poll(f.connected).toBe(true);
  f.visits[0].patientName = "اسم معدل";
  f.pushEvent("reception.identity.changed");
  await expect(page.locator(".collections-visit-row").first()).toContainText(
    "اسم معدل",
  );
});

test("paid drill-down includes a partial payment and agrees with the Excel filter", async ({
  page,
}) => {
  const f = await fixture(page, "en");
  Object.assign(f.visits[0], {
    paidMinor: 5000,
    unpaidMinor: 15000,
    netMinor: 5000,
    paymentStatus: "partial",
  });
  await page
    .locator('.administration-home [data-application-id="collections"]')
    .click();
  await page.getByRole("tab", { name: /^Paid/ }).click();
  await expect(page.locator(".collections-visit-row")).toHaveCount(2);
  await expect(page.locator(".collections-visit-row").first()).toContainText(
    "نور أحمد",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Excel", exact: true }).click();
  await download;
  expect(
    f.requests.some(
      (p) => p.includes("collections/export") && p.includes("payment=paid"),
    ),
  ).toBe(true);
});
