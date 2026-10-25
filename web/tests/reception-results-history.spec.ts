import { test, expect, type Page } from "@playwright/test";
import { preparationFixture } from "./reception-preparation-fixture";
import { readFile, readdir } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit result capture lists only orders from earlier visits`, async ({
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
    );
    await page.evaluate((language) => {
      (window as any).preparationLanguage(language);
      (window as any).preparationRefresh();
    }, lang);
    const doctor = page.getByRole("tab", {
      name: lang === "ar" ? /فحوصات الطبيب/ : /Doctor-ordered tests/,
    });
    await expect(doctor.locator(".visit-results-count")).toHaveText("2");
    for (const name of ["Previous CBC", "Older visit glucose"])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
    for (const name of [
      "Current pending test",
      "Current saved test",
      "Unlinked glucose",
    ])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(0);
    f.orders.splice(
      0,
      f.orders.length,
      ...f.orders.filter((order) => order.visitId === "visit-a"),
    );
    await page.evaluate(() => (window as any).preparationRefresh());
    await expect(doctor.locator(".visit-results-count")).toHaveText("0");
    await expect(
      page.getByText(
        lang === "ar"
          ? "لا توجد فحوصات مطلوبة من زيارات سابقة."
          : "No test orders from previous visits.",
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
  const order = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Previous CBC", exact: true }),
  });
  await order
    .getByLabel("Received result", { exact: true })
    .fill("Draft Hb 12");
  await order.getByLabel("Result document", { exact: true }).setInputFiles({
    name: "unsaved-report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 unsaved"),
  });
  await order.locator("summary").first().click();
  await expect(
    order.getByLabel("Received result", { exact: true }),
  ).toBeHidden();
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
  await order.locator("summary").first().click();
  await expect(
    order.getByLabel("Received result", { exact: true }),
  ).toHaveValue("Draft Hb 12");
  expect(
    await order
      .getByLabel("Result document", { exact: true })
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
    Object.assign(external[0], {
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
      if (path.endsWith("/attachments/old-file"))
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
  return {
    orders,
    reads,
    writes,
    failNextUpload: () => {
      uploadFailures = 1;
    },
  };
}

test("previous visit orders retain their original identity through capture and upload retry", async ({
  page,
}) => {
  const { reads, writes, failNextUpload } = await resultsFixture(page);
  const order = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Previous CBC", exact: true }),
  });
  await expect(order).toBeVisible();
  await expect(
    order.getByText("Previous visit", { exact: true }),
  ).toBeVisible();
  expect(
    reads.every(
      (url) =>
        url.searchParams.get("patientId") === "source-child" &&
        !url.searchParams.has("visitId"),
    ),
  ).toBe(true);
  await order.getByLabel("Received result", { exact: true }).fill("Hb 12 g/dL");
  await order
    .getByRole("button", { name: "Save received result", exact: true })
    .click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/result")).length)
    .toBe(1);
  expect(writes.find((x) => x.path.endsWith("/result"))!.body).toEqual({
    version: 4,
    result: { text: "Hb 12 g/dL" },
  });
  failNextUpload();
  await order.getByLabel("Result document", { exact: true }).setInputFiles({
    name: "cbc.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 synthetic CBC"),
  });
  await order
    .getByRole("button", { name: "Upload result document", exact: true })
    .click();
  await order
    .getByRole("button", { name: "Retry same upload", exact: true })
    .click();
  await expect
    .poll(() => writes.filter((x) => x.path.endsWith("/attachments")).length)
    .toBe(2);
  const uploads = writes.filter((x) => x.path.endsWith("/attachments"));
  expect(uploads[0].key).toBeTruthy();
  expect(uploads[1].key).toBe(uploads[0].key);
  for (const upload of uploads) {
    expect(upload.body).toContain('name="patientId"\r\n\r\nmerged-child');
    expect(upload.body).toContain('name="testOrderId"\r\n\r\nold-order');
    expect(upload.body).not.toContain("visit-a");
  }
  expect(writes.filter((x) => x.path.endsWith("/result"))).toHaveLength(1);
});

test("external result creation permits document upload and keeps earlier external reports visible", async ({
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
      name: "Previous external ultrasound",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Capture external result", exact: true })
    .click();
  await page
    .getByLabel("Test name", { exact: true })
    .fill("Outside laboratory report");
  await page
    .getByLabel("Provider", { exact: true })
    .fill("External laboratory");
  await page
    .getByLabel("Result text (optional for document)", { exact: true })
    .fill("External result text");
  await page
    .getByRole("button", { name: "Save external result", exact: true })
    .click();
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", {
      name: "Outside laboratory report",
      exact: true,
    }),
  });
  await card.locator("summary").first().click();
  await card.getByLabel("Result document", { exact: true }).setInputFiles({
    name: "outside.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 external"),
  });
  await card
    .getByRole("button", { name: "Upload result document", exact: true })
    .click();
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

test("results readers can inspect patient history without capture or upload controls", async ({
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
      name: "Previous external ultrasound",
      exact: true,
    }),
  ).toBeVisible();
  await dialog.getByRole("article").locator("summary").first().click();
  await expect(
    dialog.getByRole("button", {
      name: /Save received result|Capture external result|Upload result document|Correct external result/,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: /View \/ download original document/ }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("upload recovery retains the previous visit order and rejects another order's document", async ({
  page,
}) => {
  const { writes } = await resultsFixture(page);
  await page.route("**/api/v1/staff/attachments?**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "wrong-document",
            patientId: "merged-child",
            uploadedBy: "synthetic",
            testOrderId: "another-order",
          },
          {
            id: "original-document",
            patientId: "merged-child",
            uploadedBy: "synthetic",
            testOrderId: "old-order",
          },
        ],
      },
    }),
  );
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Previous CBC", exact: true }),
  });
  await expect(card).toBeVisible();
  await page.evaluate(() => {
    (window as any).preparationDrafts.current["test-upload:old-order"].versions[
      "reviewRequired:result.upload"
    ] = true;
    (window as any).preparationRefresh();
  });
  const id = card.getByRole("textbox", {
    name: "Existing record ID",
    exact: true,
  });
  await id.fill("wrong-document");
  await card
    .getByRole("button", { name: "Check existing record", exact: true })
    .click();
  await expect(
    card.getByText(
      /Existing record does not match the original operation context/,
    ),
  ).toBeVisible();
  await expect(
    card.getByRole("button", {
      name: "Use checked existing record",
      exact: true,
    }),
  ).toHaveCount(0);
  await id.fill("original-document");
  await card
    .getByRole("button", { name: "Check existing record", exact: true })
    .click();
  await card
    .getByRole("button", { name: "Use checked existing record", exact: true })
    .click();
  await expect(
    card.getByLabel("Result document", { exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("Arabic result history and capture fields fit desktop and phone dialogs", async ({
  page,
}, testInfo) => {
  await resultsFixture(page, ["*"], true);
  const assets = new URL("../dist/assets/", import.meta.url);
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
    await dialog.getByRole("tab", { name: /نتائج خارجية/ }).click();
    await dialog
      .getByRole("button", { name: "تسجيل نتيجة خارجية", exact: true })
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
