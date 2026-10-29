import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ClinicalInvestigations}from'./src/clinical-investigations';import{AppContext,useResource}from'./src/ui';import{ApplicationAccessProvider,ApplicationScope}from'./src/application-access';import{dictionary}from'./src/i18n';
function Results(){const orders=useResource('/staff/test-orders?patientId=p');window.reloadTestOrders=orders.reload;return <ApplicationScope id="results"><ClinicalInvestigations patientId="p" visitId="current" orders={orders} visits={[{id:'older',arrivedAt:'2026-10-18T08:00:00Z'},{id:'cancelled',createdAt:'2026-10-15T08:00:00Z'}]}/></ApplicationScope>}
function Fixture(){const lang=document.documentElement.lang;const[refresh,setRefresh]=useState(0),[toast,setToast]=useState('');return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'doctor',portal:'staff',permissions:window.testPermissions,applicationLevels:window.testApplicationLevels},online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:message=>setToast(message),changed:()=>setRefresh(x=>x+1)}}><ApplicationAccessProvider><Results/></ApplicationAccessProvider>{toast&&<div className="toast" role="alert">{toast}</div>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = [
  "style.css",
  "design-system.css",
  "clinical-investigations.css",
  "visit-results.css",
  "modal.css",
  "action-button.css",
  "result-attachment.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(
  page: Page,
  lang = "en",
  readOnly = false,
  failUpload = false,
  requestPermissions?: string[],
  access: {
    levels?: Record<string, number>;
    closedResults?: boolean;
    closedClinical?: boolean;
    savedAttachments?: boolean;
  } = {},
) {
  const permissions =
    requestPermissions ||
    (readOnly
      ? ["clinical.read"]
      : [
          "clinical.read",
          "results.create",
          "results.capture",
          "attachments.upload",
        ]);
  const base = {
    patientId: "p",
    status: "ordered",
    version: 1,
    category: "lab",
    instructions: "Original notes",
    createdAt: "2026-10-29T10:00:00Z",
    result: null,
  };
  const orders: any[] = [
    { ...base, id: "older-order", visitId: "older", name: "Older test" },
    {
      ...base,
      id: "pending",
      visitId: "recent",
      visitDate: "2026-10-20T08:00:00Z",
      name: "Pending test",
    },
    {
      ...base,
      id: "saved",
      visitId: "recent",
      visitDate: "2026-10-20T08:00:00Z",
      name: "Saved test",
      status: "resulted",
      result: { text: "Recorded result" },
    },
    {
      ...base,
      id: "cancelled-order",
      visitId: "cancelled",
      name: "Cancelled test",
      status: "cancelled",
    },
    {
      ...base,
      id: "current-order",
      visitId: "current",
      name: "Current request",
    },
    { ...base, id: "unlinked", name: "Unlinked test" },
  ];
  const writes: { path: string; key?: string; body: any }[] = [];
  let failOrderRead = false;
  await page.route(
    "https://clinical-groups.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div><script>window.testPermissions=${JSON.stringify(permissions)};window.testApplicationLevels=${JSON.stringify(access.levels)}</script></body></html>`,
        });
      if (path.endsWith("/application-access"))
        return route.fulfill({
          json: {
            data: openApplicationStates(permissions).map((state) => ({
              ...state,
              closed:
                state.id === "results"
                  ? !!access.closedResults
                  : state.id === "clinical"
                    ? !!access.closedClinical
                    : state.closed,
            })),
          },
        });
      if (path.endsWith("/clinical-master-data"))
        return route.fulfill({
          json: {
            data: {
              value: {
                investigations: [
                  {
                    id: "new-scan",
                    nameAr: "أشعة جديدة",
                    nameEn: "New scan",
                    category: "imaging",
                    enabled: true,
                  },
                ],
              },
            },
          },
        });
      if (
        req.method() === "GET" &&
        path.endsWith("/test-orders") &&
        failOrderRead
      ) {
        failOrderRead = false;
        return route.abort("failed");
      }
      if (req.method() === "GET")
        if (
          access.savedAttachments &&
          path.endsWith("/attachments/saved-image")
        )
          return route.fulfill({
            contentType: "image/png",
            body: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
              "base64",
            ),
          });
        else if (
          access.savedAttachments &&
          path.endsWith("/attachments") &&
          new URL(req.url()).searchParams.get("testOrderId") === "saved"
        )
          return route.fulfill({
            json: {
              data: [
                {
                  id: "saved-image",
                  name: "saved-report.png",
                  patientId: "p",
                  testOrderId: "saved",
                },
              ],
            },
          });
        else
          return route.fulfill({
            json: { data: path.endsWith("/test-orders") ? orders : [] },
          });
      const body = path.endsWith("/attachments")
        ? req.postDataBuffer()!.toString()
        : req.postDataJSON();
      writes.push({ path, key: req.headers()["idempotency-key"], body });
      if (/\/(update|cancel)$/.test(path)) {
        const order = orders.find((o) =>
          path.includes(`/test-orders/${o.id}/`),
        );
        if (
          !order ||
          order.version !== body.version ||
          order.status !== "ordered"
        )
          return route.fulfill({
            status: 409,
            json: { error: { code: "conflict", message: "Request changed" } },
          });
        if (path.endsWith("/cancel"))
          Object.assign(order, {
            status: "cancelled",
            version: order.version + 1,
          });
        else
          Object.assign(order, {
            name: body.name,
            category: body.category,
            instructions: body.instructions,
            version: order.version + 1,
          });
        return route.fulfill({ json: { data: order } });
      }
      if (path.endsWith("/attachments")) {
        if (failUpload) {
          failUpload = false;
          return route.abort("failed");
        }
        return route.fulfill({ json: { data: { id: "report" } } });
      }
      const order = orders.find((o) =>
        path.endsWith(`/test-orders/${o.id}/result`),
      );
      Object.assign(order, {
        status: "resulted",
        result: body.result,
        version: order.version + 1,
      });
      return route.fulfill({ json: { data: order } });
    },
  );
  await page.goto("https://clinical-groups.praxisrx.invalid/");
  await page.addScriptTag({ content: script });
  return {
    writes,
    orders,
    failNextOrderRead: () => {
      failOrderRead = true;
    },
  };
}

for (const lang of ["ar", "en"])
  test(`${lang} doctor results group by original visits and keep saved and cancelled history`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    const section = page.getByRole("region", {
      name: lang === "ar" ? "نتائج الفحوصات المطلوبة" : "Ordered test results",
      exact: true,
    });
    const groups = section.locator("[data-result-visit-id]");
    await expect(groups).toHaveCount(3);
    for (const [index, date] of [
      "20/10/2026",
      "18/10/2026",
      "15/10/2026",
    ].entries()) {
      await expect(groups.nth(index).locator("summary")).toContainText(date);
      await expect(groups.nth(index).locator("details")).not.toHaveAttribute(
        "open",
      );
    }
    await expect(groups.first().locator("summary")).toContainText("2");
    await groups.first().locator("summary").click();
    await expect(groups.first()).toContainText("Recorded result");
    await expect(
      groups.first().locator(".clinical-ordered-test-meta"),
    ).toHaveCount(2);
    await expect(
      groups.first().locator(".clinical-ordered-test-meta"),
    ).not.toContainText(["20/10/2026", "20/10/2026"]);
    await expect(
      section.getByRole("heading", { name: "Unlinked test", exact: true }),
    ).toHaveCount(0);
    await expect(
      section.getByRole("heading", { name: "Current request", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", {
        name: lang === "ar" ? "طلبات فحوصات الزيارة" : "Visit test requests",
      }),
    ).toContainText("Current request");
    const pending = groups.first().locator('[data-order-id="pending"]');
    await pending.getByRole("textbox").fill("Unsent result");
    await pending.locator("input[type=file]").setInputFiles({
      name: "retained.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 retained"),
    });
    await groups.first().locator("summary").press("Enter");
    await expect(pending.getByRole("textbox")).toBeHidden();
    await groups.first().locator("summary").press("Enter");
    await expect(pending.getByRole("textbox")).toHaveValue("Unsent result");
    await expect(pending).toContainText("retained.pdf");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await section.screenshot({
        path: test.info().outputPath(`clinical-visits-${lang}-${width}.png`),
      });
    }
    expect(f.writes).toEqual([]);
  });

test("doctor visit groups retain text and files across a partial save and keep completed results", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, true);
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  const pending = group.locator('[data-order-id="pending"]');
  await pending.getByRole("textbox").fill("New result");
  await pending.locator("input[type=file]").setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 report"),
  });
  await pending.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(pending.getByRole("alert")).toHaveCount(0);
  await expect(group.locator("summary")).toContainText("20/10/2026");
  await expect(pending.locator("textarea[name=text]")).toHaveValue(
    "New result",
  );
  await group.locator("summary").click();
  await group.locator("summary").click();
  await pending.getByRole("button", { name: "Save", exact: true }).click();
  await expect(pending.locator(".clinical-ordered-test-preview")).toContainText(
    "New result",
  );
  expect(f.writes.filter((w) => w.path.endsWith("/result"))).toHaveLength(1);
  const uploads = f.writes.filter((w) => w.path.endsWith("/attachments"));
  expect(uploads).toHaveLength(2);
  expect(uploads[0].key).toBe(uploads[1].key);
  await expect(group).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} ${width}px saved test shows attachments beside the result with preview and no upload or correction reason`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, lang, false, false, undefined, {
        savedAttachments: true,
      });
      const ar = lang === "ar",
        group = page.locator('[data-result-visit-id="recent"]');
      await group.locator("summary").click();
      const saved = group.locator('[data-order-id="saved"]');
      await expect(saved.locator('input[type="file"]')).toHaveCount(0);
      await expect(saved.locator('[name="reason"]')).toHaveCount(0);
      const attachments = saved.getByRole("region", {
        name: ar ? "مرفقات الفحص" : "Test attachments",
        exact: true,
      });
      await expect(attachments).toContainText("saved-report.png");
      const preview = attachments.getByRole("button", {
        name: ar ? "معاينة" : "Preview",
        exact: true,
      });
      await preview.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("img")).toBeVisible();
      await expect
        .poll(() =>
          dialog
            .getByRole("img")
            .evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBe(1);
      await dialog
        .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
        .click();
      await expect(preview).toBeFocused();
      const downloading = page.waitForEvent("download");
      await attachments
        .getByRole("button", { name: ar ? "تنزيل" : "Download", exact: true })
        .click();
      expect((await downloading).suggestedFilename()).toBe("saved-report.png");
      const resultBox = await saved
        .locator(".clinical-ordered-test-preview")
        .boundingBox();
      const attachmentBox = await attachments.boundingBox();
      if (width === 1440)
        expect(Math.abs(resultBox!.y - attachmentBox!.y)).toBeLessThanOrEqual(
          1,
        );
      else
        expect(attachmentBox!.y).toBeGreaterThanOrEqual(
          resultBox!.y + resultBox!.height,
        );
      const label = await saved
        .locator(".clinical-ordered-test-preview > strong")
        .boundingBox();
      const resultText = await saved
        .locator(".clinical-result-text")
        .boundingBox();
      expect(
        Math.abs(
          label!.y + label!.height / 2 - resultText!.y - resultText!.height / 2,
        ),
      ).toBeLessThanOrEqual(1);
      await saved
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await expect(
        saved.locator('input[type="file"],[name="reason"]'),
      ).toHaveCount(0);
      await saved
        .getByLabel(ar ? "النتيجة" : "Result", { exact: true })
        .fill("Corrected saved result");
      await saved
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(
        saved.locator(".clinical-ordered-test-preview"),
      ).toContainText("Corrected saved result");
      expect(f.writes).toHaveLength(1);
      expect(f.writes[0].body).toEqual({
        version: 1,
        result: { text: "Corrected saved result" },
      });
      await saved.screenshot({
        path: test.info().outputPath(`saved-result-${lang}-${width}.png`),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });

test("read only clinicians can expand visit results without editing controls", async ({
  page,
}) => {
  await fixture(page, "en", true);
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  await expect(group).toContainText("Recorded result");
  await expect(group.locator("form,input[type=file]")).toHaveCount(0);
});

for (const lang of ["ar", "en"])
  test(`${lang} visit test requests can be edited, cancelled without saving, and deleted immediately`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, lang, false, false, [
      "clinical.read",
      "clinical.write",
      "clinical.delete",
    ]);
    const current = page.getByRole("region", {
      name: ar ? "طلبات فحوصات الزيارة" : "Visit test requests",
      exact: true,
    });
    const row = current.locator('[data-order-id="current-order"]');
    await row
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const name = row.getByRole("combobox");
    await expect(name).toHaveValue("Current request");
    await expect(
      row.getByLabel(ar ? "ملاحظات" : "Notes", { exact: true }),
    ).toHaveValue("Original notes");
    await name.fill("Discard this edit");
    await row
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    expect(f.writes).toEqual([]);
    await row
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(name).toHaveValue("Current request");
    await name.fill(ar ? "أشعة" : "scan");
    await page
      .getByRole("option", {
        name: ar ? "أشعة جديدة" : "New scan",
        exact: false,
      })
      .click();
    await row
      .getByLabel(ar ? "ملاحظات" : "Notes", { exact: true })
      .fill("Updated request notes");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await row.screenshot({
        path: test.info().outputPath(`request-edit-${lang}-${width}.png`),
      });
    }
    await row
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(row.getByRole("combobox")).toHaveCount(0);
    await expect(row).toContainText(ar ? "أشعة جديدة" : "New scan");
    await expect(row).toContainText("Updated request notes");
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0]).toMatchObject({
      path: "/api/v1/staff/test-orders/current-order/update",
      body: {
        version: 1,
        name: ar ? "أشعة جديدة" : "New scan",
        category: "imaging",
        instructions: "Updated request notes",
      },
    });
    expect(f.writes[0].body).not.toHaveProperty("patientId");
    expect(f.writes[0].body).not.toHaveProperty("visitId");
    await row
      .getByRole("button", { name: ar ? "حذف" : "Delete", exact: true })
      .click();
    await expect(row).toHaveCount(0);
    await expect(
      page.getByLabel(ar ? "سبب حذف الطلب" : "Deletion reason", {
        exact: true,
      }),
    ).toHaveCount(0);
    expect(f.writes).toHaveLength(2);
    expect(f.writes[1]).toMatchObject({
      path: "/api/v1/staff/test-orders/current-order/cancel",
      body: { version: 2 },
    });
    expect(f.writes[1].body).not.toHaveProperty("reason");
    expect(f.orders.find((o) => o.id === "current-order")).toMatchObject({
      patientId: "p",
      visitId: "current",
      status: "cancelled",
    });
    expect(f.orders.find((o) => o.id === "pending")).toMatchObject({
      visitId: "recent",
      status: "ordered",
      version: 1,
    });
  });

for (const permission of [
  "clinical.read",
  "clinical.create",
  "clinical.write",
  "clinical.delete",
  "results.capture",
])
  test(`${permission} controls only its permitted visit test request actions`, async ({
    page,
  }) => {
    await fixture(page, "en", false, false, ["clinical.read", permission]);
    const row = page.locator('[data-order-id="current-order"]');
    await expect(
      row.getByRole("button", { name: "Edit", exact: true }),
    ).toHaveCount(permission === "clinical.write" ? 1 : 0);
    await expect(
      row.getByRole("button", { name: "Delete", exact: true }),
    ).toHaveCount(permission === "clinical.delete" ? 1 : 0);
  });

test("a conflicting request edit keeps the draft until the user reopens the latest version", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, [
    "clinical.read",
    "clinical.write",
  ]);
  const row = page.locator('[data-order-id="current-order"]');
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await row.getByLabel("Notes", { exact: true }).fill("Retained draft");
  Object.assign(
    f.orders.find((o) => o.id === "current-order"),
    { version: 2, instructions: "Another saved edit" },
  );
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(row.getByRole("alert")).toHaveCount(0);
  await expect(row.getByLabel("Notes", { exact: true })).toHaveValue(
    "Retained draft",
  );
  expect(f.orders.find((o) => o.id === "current-order").instructions).toBe(
    "Another saved edit",
  );
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(row.getByLabel("Notes", { exact: true })).toHaveValue(
    "Another saved edit",
  );
  await row.getByLabel("Notes", { exact: true }).fill("Reviewed latest edit");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row.getByRole("combobox")).toHaveCount(0);
  expect(f.writes[1].body).toMatchObject({
    version: 2,
    category: "lab",
    instructions: "Reviewed latest edit",
  });
});

for (const closedResults of [false, true])
  test(`request mutations use clinical access independently of lower results access (closed=${closedResults})`, async ({
    page,
  }) => {
    const f = await fixture(
      page,
      "en",
      false,
      false,
      ["clinical.read", "clinical.write", "clinical.delete"],
      { levels: { clinical: 5, results: 1 }, closedResults },
    );
    const row = page.locator('[data-order-id="current-order"]');
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(row.getByRole("combobox")).toBeEditable();
    await row
      .getByLabel("Notes", { exact: true })
      .fill("Clinical edit with read-only results access");
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row.getByRole("combobox")).toHaveCount(0);
    await row.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(row).toHaveCount(0);
    expect(f.writes).toHaveLength(2);
  });

test("immediate request deletion retains a failed request and prevents duplicate clicks", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, [
    "clinical.read",
    "clinical.delete",
  ]);
  const row = page.locator('[data-order-id="current-order"]');
  const calls: any[] = [];
  let finish: (() => void) | undefined;
  await page.route(
    "**/api/v1/staff/test-orders/current-order/cancel",
    async (route) => {
      calls.push(route.request().postDataJSON());
      if (calls.length === 1)
        return route.fulfill({
          status: 500,
          json: { error: { code: "failed", message: "Deletion failed" } },
        });
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      const order = f.orders.find((item) => item.id === "current-order");
      Object.assign(order, { status: "cancelled", version: 2 });
      await route.fulfill({ json: { data: order } });
    },
  );
  const remove = row.getByRole("button", { name: "Delete", exact: true });
  await remove.click();
  await expect(page.locator(".toast")).toHaveText("Deletion failed");
  await expect(row.getByRole("alert")).toHaveCount(0);
  await expect(remove).toBeEnabled();
  await expect(row.locator("form")).toHaveCount(0);
  await remove.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect.poll(() => calls.length).toBe(2);
  await expect(remove).toBeDisabled();
  finish!();
  await expect(row).toHaveCount(0);
  expect(calls).toEqual([{ version: 1 }, { version: 1 }]);
});

for (const status of ["resulted", "cancelled"])
  test(`a concurrent ${status} request retains the failed edit until cancellation`, async ({
    page,
  }) => {
    const f = await fixture(page, "en", false, false, [
      "clinical.read",
      "clinical.write",
      "clinical.delete",
    ]);
    const row = page.locator('[data-order-id="current-order"]');
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await row
      .getByLabel("Notes", { exact: true })
      .fill("Retained notes after status conflict");
    Object.assign(
      f.orders.find((order) => order.id === "current-order"),
      {
        status,
        version: 2,
        result: status === "resulted" ? { text: "Newly saved result" } : null,
      },
    );
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row.getByRole("alert")).toBeVisible();
    await expect(row.getByLabel("Notes", { exact: true })).toHaveValue(
      "Retained notes after status conflict",
    );
    await expect(
      row.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
    await row.getByRole("button", { name: "Cancel", exact: true }).click();
    if (status === "cancelled") await expect(row).toHaveCount(0);
    else await expect(row.getByRole("button")).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
  });

test("a failed refresh keeps an open request edit until a fresh read succeeds", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, [
    "clinical.read",
    "clinical.write",
  ]);
  const row = page.locator('[data-order-id="current-order"]');
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await row
    .getByLabel("Notes", { exact: true })
    .fill("Retained during read failure");
  f.failNextOrderRead();
  await page.evaluate(() => (window as any).reloadTestOrders());
  await expect(
    row.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(row.getByLabel("Notes", { exact: true })).toHaveValue(
    "Retained during read failure",
  );
  await page.evaluate(() => (window as any).reloadTestOrders());
  await expect(
    row.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await expect(row.getByLabel("Notes", { exact: true })).toHaveValue(
    "Retained during read failure",
  );
  expect(f.writes).toEqual([]);
});
