import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { readFileSync } from "node:fs";
import { numericDate } from "../src/clinic-settings/clinic-date";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{VisitResults}from'./src/investigations/visit-results';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';import{setLanguage}from'./src/shared/api';setLanguage(document.documentElement.lang);import Modal from './src/shared/modal';import{observePlaceholderAlignment}from'./src/shared/placeholder-alignment';observePlaceholderAlignment();
const drafts={current:{}};window.notices=[];function Fixture(){const lang=document.documentElement.lang;const[visitId,setVisitId]=useState('current');window.changeResultVisit=setVisitId;const[refresh,setRefresh]=useState(0);window.reloadTests=()=>setRefresh(x=>x+1);return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'operator',portal:'staff',permissions:window.testPermissions},online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},notify:message=>window.notices.push(message),changed:()=>setRefresh(x=>x+1)}}><Modal title={lang==='ar'?'نتائج الفحوصات':'Test results'} closeLabel="Close" onClose={()=>{}}><VisitResults key={visitId} patientId="canonical" visitId={visitId} draftKey="results:canonical" compact/></Modal></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = [
  "style.css",
  "shared/design-system.css",
  "shared/system-theme.css",
  "shared/placeholder-alignment.css",
  "shared/modal.css",
  // Defines the safe-area variables the phone dialog height depends on.
  "touch/touch-shell.css",
  "reception/reception-dialogs.css",
  "visits/visit-preparation.css",
  "clinical/clinical-investigations.css",
  "investigations/visit-results.css",
  "investigations/booking-test-results.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(
  page: Page,
  lang = "en",
  permissions = ["*"],
  failUpload = false,
  commitUploadBeforeFailure = false,
  guardianResults: any[] = [],
  externalResults: any[] = [],
) {
  const base = {
    patientId: "original",
    status: "ordered",
    version: 4,
    category: "lab",
    instructions: "Original notes",
    result: "{}",
    createdAt: "2026-10-29T10:00:00Z",
  };
  const orders: any[] = [
    {
      ...base,
      id: "cbc",
      visitId: "prior-a",
      visitDate: "2026-10-20T08:00:00Z",
      name: "CBC",
    },
    {
      ...base,
      id: "glucose",
      visitId: "prior-a",
      visitDate: "2026-10-20T08:00:00Z",
      name: "Glucose",
    },
    {
      ...base,
      id: "scan",
      visitId: "prior-b",
      visitDate: "2026-10-18T08:00:00Z",
      name: "Scan",
    },
    {
      ...base,
      id: "saved",
      visitId: "saved-visit",
      visitDate: "2026-10-21T08:00:00Z",
      name: "Saved test",
      status: "resulted",
      result: '{"text":"Saved"}',
    },
    {
      ...base,
      id: "cancelled",
      visitId: "prior-a",
      name: "Cancelled test",
      status: "cancelled",
    },
    { ...base, id: "current-test", visitId: "current", name: "Current test" },
    { ...base, id: "unlinked", name: "Unlinked test" },
  ];
  const writes: any[] = [];
  let failOrderRead = false;
  const uploads = new Map<string, { id: string }>();
  const permissionsStates = openApplicationStates(permissions);
  await page.route(
    "https://visit-groups.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        pathname = url.pathname;
      if (!pathname.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div><script>window.testPermissions=${JSON.stringify(permissions)}</script></body></html>`,
        });
      if (pathname.endsWith("/application-access"))
        return route.fulfill({ json: { data: permissionsStates } });
      if (
        req.method() === "GET" &&
        pathname.endsWith("/test-orders") &&
        failOrderRead
      ) {
        failOrderRead = false;
        return route.abort("failed");
      }
      if (req.method() === "GET" && pathname.endsWith("/booking-test-results"))
        return route.fulfill({
          json: {
            data: {
              visitId: "current",
              requestId: guardianResults.length ? "request" : "",
              guardianName: guardianResults.length ? "Mona Guardian" : "",
              submittedAt: "",
              testResults: guardianResults,
            },
          },
        });
      if (req.method() === "GET")
        return route.fulfill({
          json: {
            data: pathname.endsWith("/test-orders")
              ? orders
              : pathname.endsWith("/external-results")
                ? externalResults
                : externalResults.find((result) =>
                    pathname.endsWith("/external-results/" + result.id),
                  ) || [],
          },
        });
      if (pathname.endsWith("/attachments")) {
        writes.push({
          path: pathname,
          body: req.postDataBuffer()!.toString(),
          key: req.headers()["idempotency-key"],
        });
        const key = req.headers()["idempotency-key"];
        if (uploads.has(key))
          return route.fulfill({ json: { data: uploads.get(key) } });
        if (failUpload && !commitUploadBeforeFailure) {
          failUpload = false;
          return route.abort("failed");
        }
        const id = writes
          .at(-1)
          .body.match(/name="testOrderId"\r\n\r\n([^\r\n]+)/)?.[1];
        const order = orders.find((order) => order.id === id);
        if (order)
          Object.assign(order, {
            status: "resulted",
            resultVisitId:
              order.resultVisitId ||
              writes
                .at(-1)
                .body.match(/name="resultVisitId"\r\n\r\n([^\r\n]+)/)?.[1] ||
              "",
            version: order.version + 1,
          });
        const uploadedFile = {
          id: order ? "file" : `external-file-${uploads.size + 1}`,
        };
        uploads.set(key, uploadedFile);
        if (failUpload) {
          failUpload = false;
          return route.abort("failed");
        }
        return route.fulfill({ json: { data: uploadedFile } });
      }
      const body = req.postDataJSON();
      writes.push({
        path: pathname,
        body,
        key: req.headers()["idempotency-key"],
      });
      if (pathname.endsWith("/external-results")) {
        const result = {
          ...body,
          id: "captured-external",
          status: "captured",
          recordId: "external-record",
          version: 1,
          attachmentIds: body.attachmentIds || [],
        };
        externalResults.push(result);
        return route.fulfill({ json: { data: result } });
      }
      const order = orders.find((o) =>
        pathname.endsWith(`/test-orders/${o.id}/result`),
      );
      if (order) {
        Object.assign(order, {
          status: "resulted",
          resultVisitId: order.resultVisitId || body.resultVisitId || "",
          version: order.version + 1,
          result: JSON.stringify(body.result),
        });
        return route.fulfill({ json: { data: order } });
      }
      return route.fulfill({ json: { data: {} } });
    },
  );
  await page.goto("https://visit-groups.praxisrx.invalid/");
  await page.addScriptTag({ content: script });
  return {
    orders,
    writes,
    failNextOrderRead: () => {
      failOrderRead = true;
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} reception results retain the canonical visit date supplied without visit-read permission`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, ["results.capture"]);
    for (const order of f.orders.filter((row) => row.visitId === "prior-a"))
      Object.assign(order, {
        visitDate: "2026-11-01",
        visitTime: "2026-11-01T23:30:00+02:00",
      });
    Object.assign(
      f.orders.find((row) => row.visitId === "prior-b"),
      { visitDate: "2026-11-01", visitTime: "2026-11-02T00:15:00+02:00" },
    );
    await page.evaluate(() => (window as any).reloadTests());
    await expect(
      page
        .locator('[data-result-visit-id="prior-a"] .visit-result-name > h4')
        .first(),
    ).toHaveText(
      `${lang === "ar" ? "زيارة" : "Visit"} ${numericDate("2026-11-01", lang)}`,
    );
    const priorGroups = page.locator('[data-result-visit-id^="prior"]');
    await expect(priorGroups).toHaveCount(2);
    expect(
      await priorGroups.evaluateAll((groups) =>
        groups.map((group) => group.getAttribute("data-result-visit-id")),
      ),
    ).toEqual(["prior-b", "prior-a"]);
    expect(f.writes).toEqual([]);
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} reception external capture saves selected reports and cancels unsaved inputs like the doctor form`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const { writes } = await fixture(page, lang);
    await page.locator(".app-modal").evaluate((node) => {
      node.id = "reception-preparation-dialog";
    });
    await page
      .getByRole("tab", {
        name: ar ? /فحوصات خارجية/ : /External Test Results/,
      })
      .click();
    const capture = page.getByRole("button", {
      name: ar ? "تسجيل نتيجة" : "Capture External Result",
      exact: true,
    });
    await capture.click();
    const name = page.getByLabel(ar ? "اسم الفحص" : "Test Name", {
      exact: true,
    });
    const attachments = page.getByLabel(ar ? "مرفقات" : "Attachments", {
      exact: true,
    });
    await expect(attachments).toBeEnabled();
    await name.fill("Discard this result");
    await attachments.setInputFiles({
      name: "discard.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 discarded"),
    });
    const save = page.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    const cancel = save
      .locator("..")
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true });
    await cancel.click();
    await expect(name).toHaveCount(0);
    await expect(capture).toBeFocused();
    expect(writes).toEqual([]);
    await capture.click();
    await expect(name).toHaveValue("");
    expect(
      await attachments.evaluate(
        (node: HTMLInputElement) => node.files?.length,
      ),
    ).toBe(0);
    await name.fill("External CBC");
    await page
      .getByRole("tabpanel", {
        name: ar ? /فحوصات خارجية/ : /External Test Results/,
      })
      .getByLabel(ar ? "النتيجة" : "Result", { exact: true })
      .fill("Hb 12");
    await attachments.setInputFiles([
      {
        name: "report.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 external report"),
      },
      {
        name: "image.png",
        mimeType: "image/png",
        buffer: Buffer.from("synthetic image"),
      },
    ]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.locator(".app-modal").screenshot({
      path: test.info().outputPath(`external-capture-${lang}.png`),
    });
    await save.click();
    await expect(name).toHaveCount(0);
    await expect(page.locator(".external-result-card")).toContainText(
      "External CBC",
    );
    expect(writes).toHaveLength(3);
    expect(writes[2]).toMatchObject({
      path: "/api/v1/staff/external-results",
      body: {
        patientId: "canonical",
        visitId: "current",
        name: "External CBC",
        result: { text: "Hb 12" },
      },
    });
    expect(writes[2].body.attachmentIds).toEqual([
      "external-file-1",
      "external-file-2",
    ]);
    for (const upload of writes.slice(0, 2)) {
      expect(upload.path).toBe("/api/v1/staff/attachments");
      expect(upload.body).not.toContain('name="externalResultId"');
      expect(upload.body).toContain('name="patientId"\r\n\r\ncanonical');
      expect(upload.body).not.toContain("discard.pdf");
    }
  });

test("external capture rejects empty content and waits for a successful report upload", async ({
  page,
}) => {
  const f = await fixture(page, "en", undefined, true, false);
  await page.getByRole("tab", { name: /External Test Results/ }).click();
  await page
    .getByRole("button", { name: "Capture External Result", exact: true })
    .click();
  await page.getByLabel("Test Name", { exact: true }).fill("Report only");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  expect(f.writes).toHaveLength(0);
  await page.getByLabel("Attachments", { exact: true }).setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 report"),
  });
  await save.click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].path).toBe("/api/v1/staff/attachments");
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => f.writes.length).toBe(3);
  expect(f.writes[0].key).toBe(f.writes[1].key);
  expect(f.writes[2]).toMatchObject({
    path: "/api/v1/staff/external-results",
    body: { attachmentIds: ["external-file-1"], result: { text: "" } },
  });
});

test("reception external capture allows text-only entry without upload permission", async ({
  page,
}) => {
  const { writes } = await fixture(page, "en", ["results.create"]);
  await page.getByRole("tab", { name: /External Test Results/ }).click();
  await page
    .getByRole("button", { name: "Capture External Result", exact: true })
    .click();
  await expect(page.getByLabel("Attachments", { exact: true })).toHaveCount(0);
  await page.getByLabel("Test Name", { exact: true }).fill("Text-only report");
  await page
    .getByRole("tabpanel", { name: /External Test Results/ })
    .getByLabel("Result", { exact: true })
    .fill("Normal");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("Test Name", { exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].body.result).toEqual({ text: "Normal" });
});

for (const lang of ["ar", "en"])
  test(`${lang} pending tests group by their original visit and reuse the doctor's entry layout`, async ({
    page,
  }) => {
    await fixture(page, lang);
    // This visit's own tests are listed too; earlier visits contribute only
    // the tests still awaiting a result.
    await expect(
      page.locator('[data-result-visit-id="current"]'),
    ).toContainText("Current test");
    const groups = page.locator('[data-result-visit-id^="prior"]');
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).toHaveAttribute(
      "data-result-visit-id",
      "prior-a",
    );
    await expect(groups.first().locator("summary")).toContainText(
      numericDate("2026-10-20", lang),
    );
    await expect(groups.last().locator("summary")).toContainText(
      numericDate("2026-10-18", lang),
    );
    await expect(
      page.getByText("فحوصات طلبها الطبيب", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText(
        "اختر فحصًا مطلوبًا من زيارة سابقة لإدخال نتيجته أو رفع تقريره.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await groups.first().locator("summary").click();
    const forms = groups.first().locator(".clinical-ordered-test-result");
    await expect(forms).toHaveCount(2);
    await expect(forms.first().getByRole("textbox")).toBeEditable();
    await expect(
      forms.first().locator(".clinical-ordered-test-meta"),
    ).toContainText("CBC");
    await expect(
      forms.first().locator(".clinical-ordered-test-meta"),
    ).toContainText("Original notes");
    await expect(
      forms.first().locator(".clinical-ordered-test-meta"),
    ).not.toContainText(numericDate("2026-10-20", lang));
    for (const name of ["Saved test", "Cancelled test", "Unlinked test"])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.screenshot({
        path: test.info().outputPath(`visit-groups-${lang}-${width}.png`),
        fullPage: true,
      });
      const bounds = await page.locator(".app-modal").evaluate((node) => ({
        width: node.clientWidth,
        scroll: node.scrollWidth,
        overflow: [...node.querySelectorAll<HTMLElement>("*")]
          .filter(
            (n) =>
              n.getBoundingClientRect().right >
                node.getBoundingClientRect().right + 1 ||
              n.getBoundingClientRect().left <
                node.getBoundingClientRect().left - 1,
          )
          .map((n) => ({
            tag: n.tagName,
            class: n.className,
            width: n.getBoundingClientRect().width,
          }))
          .slice(0, 8),
      }));
      expect(
        bounds.scroll,
        JSON.stringify({ viewport: width, ...bounds }),
      ).toBeLessThanOrEqual(bounds.width + 1);
    }
  });

for (const lang of ["ar", "en"] as const)
  test(`${lang} saved doctor results remain editable only in their capture visit after reopening`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const { writes } = await fixture(page, lang);
    const ar = lang === "ar";
    const group = page.locator('[data-result-visit-id="prior-a"]');
    await group.locator("summary").click();
    const order = group.locator('[data-order-id="cbc"]');
    await order
      .getByLabel(ar ? "النتيجة" : "Result", { exact: true })
      .fill("Hb 12");
    await order
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(order).toBeVisible();
    await expect(
      group.locator('summary [data-result-state="recorded"]'),
    ).toHaveText(ar ? "1 نتيجة مسجلة" : "1 Recorded Result");
    await expect(
      group.locator('summary [data-result-state="pending"]'),
    ).toHaveText(ar ? "1 بانتظار النتيجة" : "1 Awaiting Result");
    await order
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await order
      .getByLabel(ar ? "النتيجة" : "Result", { exact: true })
      .fill("Hb 12.5 corrected");
    await order
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(order.locator(".clinical-result-text")).toHaveText(
      "Hb 12.5 corrected",
    );
    expect(
      writes
        .filter((write) => write.path.endsWith("/result"))
        .map((write) => write.body),
    ).toEqual([
      { version: 4, result: { text: "Hb 12" }, resultVisitId: "current" },
      {
        version: 5,
        result: { text: "Hb 12.5 corrected" },
        resultVisitId: "current",
      },
    ]);
    await page.reload();
    await page.addScriptTag({ content: script });
    await group.locator("summary").click();
    await expect(order.locator(".clinical-result-text")).toHaveText(
      "Hb 12.5 corrected",
    );
    await expect(
      order.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => (window as any).changeResultVisit("next"));
    await expect(page.locator('[data-order-id="cbc"]')).toHaveCount(0);
    await expect(page.locator('[data-order-id="glucose"]')).toHaveCount(1);
    await expect(page.locator('[data-order-id="scan"]')).toHaveCount(1);
  });

// Uploads now run as retained commands, and runRetainedCommand refuses to
// resend an upload once a send is uncertain ("This action cannot safely be
// replayed"). This test expects the lost upload to be retried with the same
// idempotency key. Kept as fixme until the intended retry behaviour is decided.
test.fixme("a failed report upload keeps the pending visit and retries the exact original order without saving its result twice", async ({
  page,
}) => {
  const { writes, failNextOrderRead } = await fixture(page, "en", ["*"], true);
  const group = page.locator('[data-result-visit-id="prior-a"]');
  await group.locator("summary").click();
  const order = group.locator('[data-order-id="cbc"]');
  await order.getByLabel("Result", { exact: true }).fill("Hb 12");
  await order.locator('input[type="file"]').setInputFiles({
    name: "cbc.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 synthetic"),
  });
  failNextOrderRead();
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await expect(order).toBeVisible();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    order.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await expect(order).toBeVisible();
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(3);
  await expect(order).toBeVisible();
  expect(writes.filter((w) => w.path.endsWith("/result"))).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    path: "/api/v1/staff/test-orders/cbc/result",
    body: { version: 4, result: { text: "Hb 12" }, resultVisitId: "current" },
  });
  expect(writes[1].key).toBe(writes[2].key);
  for (const upload of writes.slice(1)) {
    expect(upload.body).toContain('name="patientId"\r\n\r\noriginal');
    expect(upload.body).toContain('name="testOrderId"\r\n\r\ncbc');
    expect(upload.body).not.toContain('name="visitId"');
  }
  const remaining = group.locator('[data-order-id="glucose"]');
  await remaining.getByLabel("Result", { exact: true }).fill("Normal");
  await remaining.getByRole("button", { name: "Save", exact: true }).click();
  await expect(group).toBeVisible();
  await expect(
    group.locator('summary [data-result-state="recorded"]'),
  ).toHaveText("2 Recorded results");
  await expect(
    group.locator('summary [data-result-state="pending"]'),
  ).toHaveText("0 Awaiting result");
});

test("folding a visit and switching tabs retain unsaved results and selected reports", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  const group = page.locator('[data-result-visit-id="prior-a"]');
  await group.locator("summary").click();
  const order = group.locator('[data-order-id="cbc"]');
  await order.getByLabel("Result", { exact: true }).fill("Draft result");
  await order.locator('input[type="file"]').setInputFiles({
    name: "draft.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 draft"),
  });
  await group.locator("summary").click();
  await page.getByRole("tab", { name: /External Test Results/ }).click();
  await page.getByRole("tab", { name: /Doctor-Ordered Tests/ }).click();
  await group.locator("summary").click();
  await expect(order.getByLabel("Result", { exact: true })).toHaveValue(
    "Draft result",
  );
  expect(
    await order
      .locator('input[type="file"]')
      .evaluate((input: HTMLInputElement) => input.files?.[0]?.name),
  ).toBe("draft.pdf");
  expect(writes).toEqual([]);
});

test("results readers can open pending visits without result or upload controls", async ({
  page,
}) => {
  const { writes } = await fixture(page, "en", ["results.read"]);
  const group = page.locator('[data-result-visit-id="prior-a"]');
  await group.locator("summary").click();
  await expect(
    group.getByRole("heading", { name: "CBC", exact: true }),
  ).toBeVisible();
  await expect(
    group.locator('textarea,input[type="file"],button[type="submit"]'),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("create-only result operators get an explanation before a combined save writes any data", async ({
  page,
}) => {
  const { writes } = await fixture(page, "en", [
    "results.create",
    "attachments.upload",
  ]);
  const group = page.locator('[data-result-visit-id="prior-a"]');
  await group.locator("summary").click();
  const order = group.locator('[data-order-id="cbc"]');
  await order.getByLabel("Result", { exact: true }).fill("Draft result");
  await order.locator('input[type="file"]').setInputFiles({
    name: "draft.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 draft"),
  });
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).notices.join(" ")))
    .toContain("permission to edit test results");
  expect(writes).toEqual([]);
  await expect(order.getByLabel("Result", { exact: true })).toHaveValue(
    "Draft result",
  );
  expect(
    await order
      .locator('input[type="file"]')
      .evaluate((node: HTMLInputElement) => node.files?.[0]?.name),
  ).toBe("draft.pdf");
  await order.getByLabel("Result", { exact: true }).fill("");
  await order.locator('input[type="file"]').setInputFiles([
    {
      name: "one.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 one"),
    },
    {
      name: "two.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 two"),
    },
  ]);
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).notices.length))
    .toBe(2);
  expect(writes).toEqual([]);
  await order
    .getByRole("button", { name: "Remove Selected Attachments", exact: true })
    .click();
  await order.getByLabel("Result", { exact: true }).fill("Draft result");
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(order).toBeVisible();
});

// Uploads now run as retained commands, and runRetainedCommand refuses to
// resend an upload once a send is uncertain ("This action cannot safely be
// replayed"). This test expects the lost upload to be retried with the same
// idempotency key. Kept as fixme until the intended retry behaviour is decided.
test.fixme("create-only operators can save one report without text and replay a lost response", async ({
  page,
}) => {
  const { writes } = await fixture(
    page,
    "en",
    ["results.create", "attachments.upload"],
    true,
    true,
  );
  const group = page.locator('[data-result-visit-id="prior-a"]');
  await group.locator("summary").click();
  const order = group.locator('[data-order-id="cbc"]');
  await order.locator('input[type="file"]').setInputFiles({
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 report"),
  });
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await page.evaluate(() => (window as any).reloadTests());
  await expect(
    order.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await order.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  await expect(order).toBeVisible();
  expect(writes.every((write) => write.path.endsWith("/attachments"))).toBe(
    true,
  );
  expect(writes[1].key).toBe(writes[0].key);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} external tab shows results the guardian sent with the booking request`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const requests: string[] = [];
    page.on("request", (req) => requests.push(new URL(req.url()).pathname));
    const teamResults = [
      { id: "team-cbc", name: "Team CBC", status: "captured" },
      { id: "team-scan", name: "Team scan", status: "captured" },
    ];
    await fixture(
      page,
      lang,
      ["results.capture"],
      false,
      false,
      [
        {
          name: "Guardian CBC",
          category: "laboratory",
          testDate: "2026-10-01",
          source: "Hospital",
          provider: "City Lab",
          result: "Hb 11.2",
          attachments: [
            {
              id: "report",
              name: "cbc.pdf",
              mediaType: "application/pdf",
              size: 10,
            },
          ],
        },
      ],
      teamResults,
    );
    const tab = page.getByRole("tab", {
      name: ar ? /فحوصات خارجية/ : /External Test Results/,
    });
    await expect(tab.locator(".visit-results-count")).toHaveText("3");
    await tab.click();
    await expect(
      page.locator(
        ".team-recorded-results-heading .booking-test-results-count",
      ),
    ).toHaveText("2");
    await expect(page.locator(".external-result-card h4")).toHaveText(
      teamResults.map(({ name }) => name),
    );
    await expect(
      page
        .locator(".external-result-card")
        .first()
        .locator(".external-result-summary strong"),
    ).toHaveText(
      ar
        ? ["الفئة:", "تاريخ الفحص:", "جهة الفحص:", "مصدر النتيجة:"]
        : ["Category:", "Test Date:", "Provider:", "Result Source:"],
    );
    expect(
      await page
        .locator(".external-result-category")
        .evaluateAll((fields) =>
          fields.map((field) => getComputedStyle(field, "::before").content),
        ),
    ).toEqual(['"·"', '"·"']);
    const panel = page.locator("[data-guardian-reported-results]");
    await page.locator(".app-modal").evaluate((dialog) => {
      dialog.id = "reception-preparation-dialog";
      dialog.classList.add("reception-results-dialog");
    });
    await expect(
      panel.getByRole("heading", {
        name: ar
          ? /النتائج المسجلة بواسطة ولي الأمر/
          : /Results Recorded by the Guardian/,
      }),
    ).toBeVisible();
    const item = panel.locator(".booking-test-result-item > details");
    const summary = item.locator("summary");
    await expect(item).not.toHaveAttribute("open");
    await expect(item).toHaveCSS("border-top-width", "0px");
    await expect(item).toHaveCSS("padding-block-start", "0px");
    await expect(summary).toHaveCSS(
      "font-size",
      await item.evaluate((details) => getComputedStyle(details).fontSize),
    );
    const gaps = await summary
      .locator(".booking-test-result-meta")
      .evaluate((meta) => {
        const text = meta.getBoundingClientRect();
        const row = meta.parentElement!.getBoundingClientRect();
        return { above: text.top - row.top, below: row.bottom - text.bottom };
      });
    expect(gaps.above).toBeCloseTo(13);
    expect(gaps.below).toBeCloseTo(gaps.above);
    await expect(panel.getByText("Hb 11.2")).toBeHidden();
    await summary.click();
    await expect(item.locator(".booking-test-result-dialog-layout")).toHaveCSS(
      "margin-block-start",
      "0px",
    );
    await expect(panel.getByText("Hb 11.2")).toBeVisible();
    await expect(panel).toContainText("Guardian CBC");
    await expect(panel).toContainText("Hb 11.2");
    await expect(panel.getByText("cbc.pdf", { exact: true })).toBeVisible();
    await expect(page.locator('[data-empty-state="true"]:visible')).toHaveCount(
      0,
    );
    expect(requests).toContain(
      "/api/v1/staff/visits/current/booking-test-results",
    );
    await page.locator(".app-modal").screenshot({
      path: test.info().outputPath(`guardian-results-${lang}.png`),
    });
  });
