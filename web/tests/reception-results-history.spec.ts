import { test, expect, type Page } from "@playwright/test";
import { preparationFixture } from "./reception-preparation-fixture";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit result capture lists this visit's orders with earlier pending orders`, async ({
    page,
  }) => {
    const f = await resultsFixture(page);
    f.orders.push(
      {
        ...f.orders[0],
        id: "older-order",
        visitId: "older-visit",
        name: "Older visit glucose",
      },
      {
        ...f.orders[0],
        id: "current-order",
        visitId: "visit-a",
        name: "Current pending test",
      },
      {
        ...f.orders[0],
        id: "current-result",
        visitId: "visit-a",
        name: "Current saved test",
        status: "resulted",
        result: JSON.stringify({ text: "Current result text" }),
      },
      {
        ...f.orders[0],
        id: "current-cancelled",
        visitId: "visit-a",
        name: "Current cancelled test",
        status: "cancelled",
      },
    );
    await page.evaluate((language) => {
      (window as any).preparationLanguage(language);
      (window as any).preparationRefresh();
    }, lang);
    const doctor = page.getByRole("tab", {
      name: lang === "ar" ? /فحوصات الطبيب/ : /Doctor-ordered tests/,
    });
    await expect(doctor.locator(".visit-results-count")).toHaveText("4");
    const groups = page.locator("[data-result-visit-id]");
    await expect(groups.first()).toHaveAttribute(
      "data-result-visit-id",
      "visit-a",
    );
    const open = async (visitId: string) => {
      const details = page
        .locator(`[data-result-visit-id="${visitId}"] .visit-result-details`)
        .first();
      if (
        !(await details.evaluate((node) => (node as HTMLDetailsElement).open))
      )
        await details.locator("> summary").click();
    };
    for (const visitId of ["visit-a", "previous-visit", "older-visit"])
      await open(visitId);
    for (const name of [
      "Previous CBC",
      "Older visit glucose",
      "Current pending test",
      "Current saved test",
    ])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    for (const name of ["Current cancelled test", "Unlinked glucose"])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(0);
    f.orders.splice(
      0,
      f.orders.length,
      ...f.orders.filter((order) => order.visitId === "visit-a"),
    );
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(doctor.locator(".visit-results-count")).toHaveText("2");
    await expect(groups).toHaveCount(1);
    f.orders.splice(0, f.orders.length);
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(doctor.locator(".visit-results-count")).toHaveText("0");
    await expect(
      page.getByText(
        lang === "ar"
          ? "لا توجد فحوصات مطلوبة في هذه الزيارة أو بانتظار النتيجة من زيارات سابقة."
          : "No tests were ordered in this visit or are awaiting results from earlier visits.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} external visit results exclude previous and unlinked reports and count only this visit`, async ({
    page,
  }) => {
    const f = await resultsFixture(page);
    await page.evaluate((language) => {
      (window as any).preparationLanguage(language);
      (window as any).preparationRefresh();
    }, lang);
    const tab = page.getByRole("tab", {
      name: lang === "ar" ? /فحوصات خارجية/ : /External test results/,
    });
    await expect(tab.locator(".visit-results-count")).toHaveText("1");
    await tab.click();
    const panel = page.getByRole("tabpanel", {
      name: lang === "ar" ? /فحوصات خارجية/ : /External test results/,
    });
    await expect(panel.locator(".external-result-card h4")).toHaveText(
      (lang === "ar" ? "الفحص: " : "Test: ") + "Current external blood test",
    );
    await expect(panel).not.toContainText("Previous external ultrasound");
    await expect(panel).not.toContainText("Unlinked external report");
    expect(
      f.reads
        .filter((url) => url.pathname.endsWith("/external-results"))
        .every((url) => url.searchParams.get("visitId") === "visit-a"),
    ).toBe(true);
    f.external.splice(
      0,
      f.external.length,
      ...f.external.filter((result) => result.visitId !== "visit-a"),
    );
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(tab.locator(".visit-results-count")).toHaveText("0");
    await expect(panel.locator(".external-result-card")).toHaveCount(0);
    await expect(
      panel.getByText(
        lang === "ar"
          ? "لم تُسجل نتائج فحوصات خارجية لهذه الزيارة."
          : "No external test results have been recorded for this visit.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(f.writes).toEqual([]);
  });

test("switching result tabs and folding an order preserves unsaved text and the selected report", async ({
  page,
}) => {
  const { writes } = await resultsFixture(page);
  const doctorTab = page.getByRole("tab", { name: /Doctor-ordered tests/ });
  const externalTab = page.getByRole("tab", { name: /External test results/ });
  await expect(doctorTab).toHaveAttribute("aria-selected", "true");
  const order = page.locator('[data-order-id="old-order"]');
  await order.getByLabel("Result", { exact: true }).fill("Draft Hb 12");
  await order.locator('input[type="file"]').setInputFiles({
    name: "unsaved-report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 unsaved"),
  });
  await page.locator('[data-result-visit-id="previous-visit"] summary').click();
  await expect(order.getByLabel("Result", { exact: true })).toBeHidden();
  await externalTab.click();
  await expect(doctorTab).toHaveAttribute("aria-selected", "false");
  await page
    .getByRole("button", { name: "Capture external result", exact: true })
    .click();
  await page
    .getByLabel("Test name", { exact: true })
    .fill("Draft external test");
  await externalTab.focus();
  await externalTab.press("ArrowLeft");
  await expect(doctorTab).toBeFocused();
  await page.locator('[data-result-visit-id="previous-visit"] summary').click();
  await expect(order.getByLabel("Result", { exact: true })).toHaveValue(
    "Draft Hb 12",
  );
  expect(
    await order
      .locator('input[type="file"]')
      .evaluate((node: HTMLInputElement) => node.files?.[0]?.name),
  ).toBe("unsaved-report.pdf");
  await externalTab.click();
  await expect(page.getByLabel("Test name", { exact: true })).toHaveValue(
    "Draft external test",
  );
  expect(writes).toEqual([]);
});

async function resultsFixture(
  page: Page,
  permissions: string[] = ["*"],
  visual = false,
) {
  await preparationFixture(page, permissions);
  const orders = [
    {
      id: "old-order",
      patientId: "merged-child",
      visitId: "previous-visit",
      name: "Previous CBC",
      status: "ordered",
      version: 4,
      createdAt: "2029-12-10T08:00:00Z",
      visitDate: "2029-12-10T08:00:00Z",
      instructions: "Original doctor request",
      result: "{}",
    },
    {
      id: "unlinked-order",
      patientId: "source-child",
      name: "Unlinked glucose",
      status: "ordered",
      version: 2,
      createdAt: "2029-12-09T08:00:00Z",
      result: "{}",
    },
  ];
  const external: any[] = [
    {
      id: "old-external",
      patientId: "merged-child",
      visitId: "previous-visit",
      name: "Previous external ultrasound",
      category: "imaging",
      testDate: "2029-12-10",
      status: "captured",
      recordId: "old-record",
      recordVersion: 1,
      version: 1,
      result: { text: "Original external report" },
      attachmentIds: ["old-file"],
    },
  ];
  external.push(
    {
      ...external[0],
      id: "current-external",
      patientId: "source-child",
      visitId: "visit-a",
      name: "Current external blood test",
      recordId: "current-record",
      attachmentIds: ["current-file"],
    },
    {
      ...external[0],
      id: "unlinked-external",
      visitId: undefined,
      name: "Unlinked external report",
      recordId: "unlinked-record",
      attachmentIds: [],
    },
  );
  if (visual) {
    Object.assign(orders[0], {
      name: "صورة دم كاملة CBC",
      createdAt: "2026-10-18T08:00:00Z",
      instructions: "",
    });
    Object.assign(orders[1], {
      visitId: "earlier-visit",
      name: "تحليل بول كامل",
      status: "resulted",
      createdAt: "2026-10-18T08:00:00Z",
    });
    orders.push({
      ...orders[1],
      id: "reviewed-order",
      name: "فيتامين د",
      status: "resulted",
      createdAt: "2026-10-12T08:00:00Z",
    });
    Object.assign(external[1], {
      name: "أشعة على الصدر",
      testDate: "2026-10-16",
      provider: "مركز الأشعة",
    });
  }
  const reads: URL[] = [];
  const writes: { path: string; body: any; key: string }[] = [];
  let uploadFailures = 0;
  await page.route("**/api/v1/staff/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (req.method() === "GET") {
      if (path.endsWith("/test-orders") || path.endsWith("/external-results")) {
        reads.push(url);
        const rows = path.endsWith("/test-orders") ? orders : external;
        return route.fulfill({
          json: {
            data: rows.filter(
              (x) =>
                !url.searchParams.has("visitId") ||
                x.visitId === url.searchParams.get("visitId"),
            ),
          },
        });
      }
      const order = orders.find((x) => path.endsWith("/test-orders/" + x.id));
      if (order) return route.fulfill({ json: { data: order } });
      const result = external.find((x) =>
        path.endsWith("/external-results/" + x.id),
      );
      if (result) return route.fulfill({ json: { data: result } });
      if (path.endsWith("/attachments"))
        return route.fulfill({ json: { data: [] } });
      if (
        path.endsWith("/attachments/old-file") ||
        path.endsWith("/attachments/current-file")
      )
        return route.fulfill({
          contentType: "application/pdf",
          body: "%PDF-1.4 synthetic",
        });
      return route.fallback();
    }
    if (path.endsWith("/attachments")) {
      writes.push({
        path,
        body: req.postDataBuffer()!.toString(),
        key: req.headers()["idempotency-key"],
      });
      if (uploadFailures-- > 0) return route.abort("failed");
      // Like the server, a report uploaded to an order marks it resulted
      // without changing its result text.
      const upload = writes.at(-1)!.body;
      const uploadedOrder = orders.find((x) =>
        upload.includes('name="testOrderId"' + "\r\n\r\n" + x.id + "\r\n"),
      );
      if (uploadedOrder && uploadedOrder.status === "ordered")
        Object.assign(uploadedOrder, {
          status: "resulted",
          resultVisitId: /name="resultVisitId"\r\n\r\n([^\r]+)/.exec(
            upload,
          )?.[1],
          version: uploadedOrder.version + 1,
        });
      if (writes.at(-1)!.body.includes("new-external"))
        external.at(-1).attachmentIds.push("new-file");
      return route.fulfill({ json: { data: { id: "new-file" } } });
    }
    const body = req.postDataJSON();
    writes.push({ path, body, key: req.headers()["idempotency-key"] });
    if (path.endsWith("/external-results")) {
      const result = {
        ...body,
        id: "new-external",
        status: "captured",
        version: 1,
        recordId: "new-record",
        recordVersion: 1,
        attachmentIds: [],
      };
      external.push(result);
      return route.fulfill({ json: { data: result } });
    }
    const order = orders.find((x) =>
      path.endsWith("/test-orders/" + x.id + "/result"),
    );
    if (order) {
      Object.assign(order, {
        result: JSON.stringify(body.result),
        resultVisitId: body.resultVisitId,
        status: "resulted",
        version: order.version + 1,
      });
      return route.fulfill({ json: { data: order } });
    }
    return route.fallback();
  });
  const queue = page.locator(".reception-queue-panel");
  await queue
    .locator("details.reception-action-menu > summary")
    .first()
    .click();
  await page.getByRole("button", { name: "Test results", exact: true }).click();
  await page.locator('[data-result-visit-id="previous-visit"] summary').click();
  return {
    orders,
    external,
    reads,
    writes,
    failNextUpload: () => {
      uploadFailures = 1;
    },
  };
}

test("an empty result save is announced only as a toast", async ({ page }) => {
  const { writes } = await resultsFixture(page);
  const order = page.locator('[data-order-id="old-order"]');
  await expect(order).toBeVisible();
  await order.getByRole("button", { name: "Save", exact: true }).click();
  const message = "Enter the test result or upload at least one attachment.";
  await expect
    .poll(() => page.evaluate(() => (window as any).notifications || []))
    .toContainEqual({ message, error: true });
  await expect(order.getByText(message, { exact: true })).toHaveCount(0);
  await expect(order.getByRole("alert")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("an attachment-only result save locks the form as a saved result", async ({
  page,
}) => {
  const { orders, writes } = await resultsFixture(page);
  orders[0].result = "";
  await page.evaluate(() => (window as any).preparationRefresh());
  const order = page.locator('[data-order-id="old-order"]');
  await order.locator('input[type="file"]').setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 report only"),
  });
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/attachments")).length)
    .toBe(1);
  await expect(
    order.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await expect(
    order.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await expect(order.locator(".clinical-test-result-form")).toHaveAttribute(
    "data-edit-locked",
    "true",
  );
  expect(writes.filter((x) => x.path.endsWith("/result"))).toEqual([]);
});

test("previous visit orders retain their original identity through combined capture and upload retry", async ({
  page,
}) => {
  const { reads, writes, failNextUpload } = await resultsFixture(page);
  const order = page.locator('[data-order-id="old-order"]');
  await expect(order).toBeVisible();
  expect(
    reads.every(
      (url) =>
        url.searchParams.get("patientId") === "source-child" &&
        (url.pathname.endsWith("/external-results")
          ? url.searchParams.get("visitId") === "visit-a"
          : !url.searchParams.has("visitId")),
    ),
  ).toBe(true);
  await order.getByLabel("Result", { exact: true }).fill("Hb 12 g/dL");
  await order.locator('input[type="file"]').setInputFiles({
    name: "cbc.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 synthetic CBC"),
  });
  failNextUpload();
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/attachments")).length)
    .toBe(1);
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/attachments")).length)
    .toBe(2);
  const captures = writes.filter((x) => x.path.endsWith("/result"));
  expect(captures).toHaveLength(1);
  expect(captures[0].body).toEqual({
    version: 4,
    result: { text: "Hb 12 g/dL" },
    resultVisitId: "visit-a",
  });
  const uploads = writes.filter((x) => x.path.endsWith("/attachments"));
  expect(uploads[0].key).toBeTruthy();
  expect(uploads[1].key).toBe(uploads[0].key);
  for (const upload of uploads) {
    expect(upload.body).toContain('name="patientId"\r\n\r\nmerged-child');
    expect(upload.body).toContain('name="testOrderId"\r\n\r\nold-order');
    expect(upload.body).toContain('name="resultVisitId"\r\n\r\nvisit-a');
    expect(upload.body).not.toContain('name="visitId"');
  }
  await expect(order).toBeVisible();
});

test("external result creation permits document upload and keeps only this visit's external reports visible", async ({
  page,
}) => {
  const { writes } = await resultsFixture(page, [
    "queue.read",
    "results.create",
    "attachments.upload",
  ]);
  await page.getByRole("tab", { name: /External test results/ }).click();
  await expect(
    page.getByRole("heading", {
      name: "Test: Current external blood test",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Previous external ultrasound", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Capture external result", exact: true })
    .click();
  await page
    .getByLabel("Test name", { exact: true })
    .fill("Outside laboratory report");
  await page
    .getByLabel("Provider", { exact: true })
    .fill("External laboratory");
  await page.getByLabel("Result", { exact: true }).fill("External result text");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", {
      name: "Test: Outside laboratory report",
      exact: true,
    }),
  });
  await card.locator("summary").first().click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[type="file"]').setInputFiles({
    name: "outside.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 external"),
  });
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/attachments")).length)
    .toBe(1);
  const upload = writes.find((x) => x.path.endsWith("/attachments"))!;
  expect(upload.body).toContain('name="externalResultId"\r\n\r\nnew-external');
  expect(upload.body).toContain('name="patientId"\r\n\r\nsource-child');
  expect(
    writes.find((x) => x.path.endsWith("/external-results"))!.body,
  ).toMatchObject({
    patientId: "source-child",
    visitId: "visit-a",
    provider: "External laboratory",
    result: { text: "External result text" },
  });
  expect(writes.some((x) => x.path.endsWith("/review"))).toBe(false);
});

test("results readers can inspect pending orders and this visit's external results without capture or upload controls", async ({
  page,
}) => {
  const { writes } = await resultsFixture(page, ["queue.read", "results.read"]);
  const dialog = page.getByRole("dialog", {
    name: "Test results",
    exact: true,
  });
  await expect(
    dialog.getByRole("heading", { name: "Previous CBC", exact: true }),
  ).toBeVisible();
  await dialog.getByRole("tab", { name: /External test results/ }).click();
  await expect(
    dialog.getByRole("heading", {
      name: "Test: Current external blood test",
      exact: true,
    }),
  ).toBeVisible();
  await dialog.getByRole("article").locator("summary").first().click();
  await expect(
    dialog.getByRole("button", {
      name: /Save$|Capture external result|Upload result document|Correct external result/,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Preview", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Download", exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("Arabic result history and capture fields fit desktop and phone dialogs", async ({
  page,
}, testInfo) => {
  await resultsFixture(page, ["*"], true);
  const assets = process.env.PRAXISRX_E2E_BUILD_DIR
    ? pathToFileURL(resolve(process.env.PRAXISRX_E2E_BUILD_DIR, "assets") + "/")
    : new URL("../dist/assets/", import.meta.url);
  const css = (await readdir(assets)).find(
    (name) => name.startsWith("index-") && name.endsWith(".css"),
  )!;
  await page.route("**/assets/**", async (route) =>
    route.fulfill({
      body: await readFile(
        new URL(
          new URL(route.request().url()).pathname.split("/").at(-1)!,
          assets,
        ),
      ),
    }),
  );
  await page.addStyleTag({
    content: await readFile(new URL(css, assets), "utf8"),
  });
  await page.evaluate(() => {
    (window as any).preparationLanguage("ar");
    document.documentElement.dir = "rtl";
    document.documentElement.lang = "ar";
  });
  const dialog = page.getByRole("dialog", {
    name: "نتائج الفحوصات",
    exact: true,
  });
  await expect(
    dialog.getByRole("heading", { name: "صورة دم كاملة CBC", exact: true }),
  ).toBeVisible();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const width of [1120, 430, 390]) {
    await page.setViewportSize({ width, height: width > 650 ? 1400 : 1600 });
    const bounds = await dialog.evaluate((node) => ({
      width: node.clientWidth,
      scroll: node.scrollWidth,
    }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
    await page.screenshot({
      path: testInfo.outputPath(`results-history-ar-${width}.png`),
    });
    await dialog.getByRole("tab", { name: /فحوصات خارجية/ }).click();
    await dialog
      .getByRole("button", { name: "تسجيل نتيجة", exact: true })
      .click();
    await expect(dialog.getByLabel("اسم الفحص", { exact: true })).toBeVisible();
    const externalBounds = await dialog.evaluate((node) => ({
      width: node.clientWidth,
      scroll: node.scrollWidth,
    }));
    expect(externalBounds.scroll).toBeLessThanOrEqual(externalBounds.width + 1);
    await page.screenshot({
      path: testInfo.outputPath(`results-external-ar-${width}.png`),
    });
    await dialog.getByRole("button", { name: "إلغاء", exact: true }).click();
    await dialog.getByRole("tab", { name: /فحوصات الطبيب/ }).click();
  }
  expect(errors).toEqual([]);
});
