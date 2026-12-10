import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { numericDate } from "../src/clinic-settings/clinic-date";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ClinicalInvestigations}from'./src/clinical/clinical-investigations';import{AppContext,useResource}from'./src/shared/ui';import{ApplicationScope}from'./src/access/application-access';import{dictionary}from'./src/shared/i18n';import{setLanguage}from'./src/shared/api';setLanguage(document.documentElement.lang);
function Results(){const orders=useResource('/staff/test-orders?patientId=p');window.reloadTestOrders=orders.reload;return <ApplicationScope id="results"><ClinicalInvestigations patientId="p" visitId="current" orders={orders} visits={window.testVisits||[{id:'older',arrivedAt:'2026-10-18T08:00:00Z'},{id:'cancelled',createdAt:'2026-10-15T08:00:00Z'}]}/></ApplicationScope>}
function Fixture(){const lang=document.documentElement.lang;const[refresh,setRefresh]=useState(0),[toast,setToast]=useState('');return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'doctor',portal:'staff',permissions:window.testPermissions,applicationLevels:window.testApplicationLevels},online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:message=>setToast(message),changed:()=>setRefresh(x=>x+1)}}><Results/>{toast&&<div className="toast" role="alert">{toast}</div>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
  "clinical/clinical-investigations.css",
  "investigations/visit-results.css",
  "shared/modal.css",
  // Defines the safe-area variables the phone dialog height depends on.
  "touch/touch-shell.css",
  "shared/action-button.css",
  "investigations/result-attachment.css",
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
    emptySavedResult?: boolean;
    externalResult?: boolean;
    visits?: any[];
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
      id: "guardian-reported",
      guardianReportedResult: "Synthetic result reported from home",
      guardianResultAttachments: [
        {
          id: "guardian-file",
          name: "home-report.pdf",
          mediaType: "application/pdf",
          size: 12,
        },
      ],
      visitId: "recent",
      visitDate: "2026-10-20T08:00:00Z",
      name: "Guardian reported test",
    },
    {
      ...base,
      id: "saved",
      visitId: "recent",
      visitDate: "2026-10-20T08:00:00Z",
      name: "Saved test",
      status: "resulted",
      result: { text: access.emptySavedResult ? "" : "Recorded Result" },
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
      guardianReportedResult: "Synthetic result for the current visit",
    },
    { ...base, id: "unlinked", name: "Unlinked test" },
  ];
  const writes: { path: string; key?: string; body: any }[] = [];
  const external = {
    id: "external-header",
    patientId: "p",
    visitId: "older",
    name: "External report",
    category: "lab",
    status: "captured",
    testDate: "2026-10-29",
    provider: "Outside laboratory",
    source: "Original report",
    result: { text: "Recorded external result" },
    version: 1,
    attachmentIds: [],
  };
  let failOrderRead = false;
  let savedFileRemoved = false;
  await page.route(
    "https://clinical-groups.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="root"></div><script>window.testPermissions=${JSON.stringify(permissions)};window.testApplicationLevels=${JSON.stringify(access.levels)};window.testVisits=${JSON.stringify(access.visits)}</script></body></html>`,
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
      if (
        req.method() === "GET" &&
        access.externalResult &&
        path.includes("/external-results")
      ) {
        return route.fulfill({
          json: {
            data: path.endsWith("/external-results") ? [external] : external,
          },
        });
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
              data: savedFileRemoved
                ? []
                : [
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
      if (path.endsWith("/external-results/external-header/correct")) {
        Object.assign(external, {
          result: body.result,
          version: external.version + 1,
        });
        return route.fulfill({ json: { data: external } });
      }
      if (path.endsWith("/attachments/saved-image/remove")) {
        savedFileRemoved = true;
        orders.find((order) => order.id === "saved").version += 1;
        return route.fulfill({
          json: { data: { id: "saved-image", removed: true } },
        });
      }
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
  test(`${lang} ordered results use the booked visit day instead of next-day attendance`, async ({
    page,
  }) => {
    const f = await fixture(page, lang, true, false, undefined, {
      visits: [
        {
          id: "older",
          bookingDay: "2026-10-17",
          arrivedAt: "2026-10-18T00:15:00+03:00",
        },
        {
          id: "recent",
          bookingDay: "2026-10-19",
          arrivedAt: "2026-10-20T00:15:00+03:00",
        },
      ],
    });
    const results = page.getByRole("region", {
      name: lang === "ar" ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
      exact: true,
    });
    for (const [id, day] of [
      ["older", numericDate("2026-10-17", lang)],
      ["recent", numericDate("2026-10-19", lang)],
    ])
      await expect(
        results
          .locator(`[data-result-visit-id="${id}"] .visit-result-name > h4`)
          .first(),
      ).toHaveText(`${lang === "ar" ? "زيارة" : "Visit"} ${day}`);
    expect(f.writes).toEqual([]);
  });

for (const lang of ["ar", "en"])
  for (const width of [390, 1440])
    test(`${lang} ${width}px external result edit appears in the expanded heading and keeps the result open`, async ({
      page,
    }) => {
      const ar = lang === "ar";
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, lang, false, false, undefined, {
        externalResult: true,
      });
      const card = page.locator(".external-result-card");
      const details = card.locator("details").first();
      const heading = details.locator(":scope > summary");
      const edit = heading.getByRole("button", {
        name: ar ? "تعديل" : "Edit",
        exact: true,
        includeHidden: true,
      });
      await expect(card).toBeVisible();
      await expect(edit).toHaveCount(1);
      await expect(edit).toBeHidden();
      // A closed card keeps no room for Edit, so only the open height is stable.
      await heading.locator("h4").click();
      await expect(edit).toBeVisible();
      const openHeight = (await heading.boundingBox())!.height;
      await expect(
        card
          .locator(".visit-result-content")
          .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
      ).toHaveCount(0);
      await edit.focus();
      await page.keyboard.press("Enter");
      await expect(details).toHaveAttribute("open", "");
      await expect(
        card.getByLabel(ar ? "النتيجة" : "Result", { exact: true }),
      ).toBeEditable();
      await expect(
        heading.getByRole("button", {
          name: ar ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        card.locator(".visit-result-content .form-actions"),
      ).toHaveCount(0);
      expect(
        Math.abs((await heading.boundingBox())!.height - openHeight),
      ).toBeLessThanOrEqual(1);
      if (width < 700)
        expect(
          (await heading.locator(".visit-result-name").boundingBox())!.width,
        ).toBeGreaterThan(200);
      await card.screenshot({
        path: test
          .info()
          .outputPath(`external-header-editing-${lang}-${width}.png`),
      });
      await heading
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(details).toHaveAttribute("open", "");
      await expect(edit).toBeVisible();
      await card.screenshot({
        path: test.info().outputPath(`external-header-${lang}-${width}.png`),
      });
      await heading.locator("h4").click();
      await expect(edit).toBeHidden();
      expect(f.writes).toEqual([]);
      await heading.locator("h4").click();
      await edit.click();
      await card
        .getByLabel(ar ? "النتيجة" : "Result", { exact: true })
        .fill("Updated external result");
      await heading
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(edit).toBeVisible();
      await expect(details).toHaveAttribute("open", "");
      await expect(card.locator(".clinical-result-text")).toHaveText(
        "Updated external result",
      );
      expect(f.writes).toEqual([
        expect.objectContaining({
          path: "/api/v1/staff/external-results/external-header/correct",
          body: {
            version: 1,
            result: { text: "Updated external result" },
            attachmentIds: [],
          },
        }),
      ]);
    });

for (const lang of ["ar", "en"])
  test(`${lang} doctor results group by original visits and keep saved and cancelled history`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    const section = page.getByRole("region", {
      name: lang === "ar" ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
      exact: true,
    });
    const groups = section.locator("[data-result-visit-id]");
    await expect(groups).toHaveCount(3);
    const expectedDates =
      lang === "ar"
        ? ["2026/10/20", "2026/10/18", "2026/10/15"]
        : ["20/10/2026", "18/10/2026", "15/10/2026"];
    for (const [index, date] of expectedDates.entries()) {
      await expect(groups.nth(index).locator("summary")).toContainText(date);
      await expect(groups.nth(index).locator("details")).not.toHaveAttribute(
        "open",
      );
    }
    await expect(groups.first().locator("summary")).toContainText("3");
    const counts = groups.first().locator(".visit-test-result-counts");
    await expect(counts.locator('[data-result-state="recorded"]')).toHaveText(
      lang === "ar" ? "2 نتيجة مسجلة" : "2 Recorded Results",
    );
    await expect(counts.locator('[data-result-state="pending"]')).toHaveText(
      lang === "ar" ? "1 بانتظار النتيجة" : "1 Awaiting Result",
    );
    await groups.first().locator("summary").click();
    await expect(groups.first()).toContainText("Recorded Result");
    await expect(
      groups.first().locator(".clinical-ordered-test-meta"),
    ).toHaveCount(3);
    await expect(
      groups.first().locator(".clinical-ordered-test-meta"),
    ).not.toContainText([expectedDates[0], expectedDates[0], expectedDates[0]]);
    await expect(
      section.getByRole("heading", { name: "Unlinked test", exact: true }),
    ).toHaveCount(0);
    await expect(
      section.getByRole("heading", { name: "Current request", exact: true }),
    ).toHaveCount(0);
    const currentRequests = page.getByRole("region", {
      name: lang === "ar" ? "طلبات فحوصات الزيارة" : "Visit Test Requests",
    });
    await expect(currentRequests).toContainText("Current request");
    await expect(currentRequests).toContainText(
      "Synthetic result for the current visit",
    );
    // The guardian's result reads as a recorded result: no editor, no actions.
    const reported = groups
      .first()
      .locator('[data-order-id="guardian-reported"]');
    await expect(
      reported.locator(".clinical-ordered-test-preview > strong"),
    ).toHaveText(lang === "ar" ? "النتيجة" : "Result");
    await expect(
      reported.getByText("Synthetic result reported from home"),
    ).toBeVisible();
    await expect(reported.getByText("home-report.pdf")).toBeVisible();
    await expect(
      reported.locator("[data-guardian-reported-status]"),
    ).toHaveText(
      lang === "ar"
        ? "الحالة:نتيجة أرسلها ولي الأمر"
        : "Status:Result Reported by Guardian",
    );
    await expect(
      groups
        .first()
        .locator('[data-order-id="pending"] [data-guardian-reported-status]'),
    ).toHaveCount(0);
    // A detail that wraps to a new line starts without a "·" or a gap: every
    // separator sits outside its detail, in the row's gap, and the row clips.
    await page.setViewportSize({ width: 390, height: 1000 });
    const wrapped = await reported
      .locator(".clinical-ordered-test-meta")
      .evaluate((row) => {
        const box = row.getBoundingClientRect();
        const rtl = getComputedStyle(row).direction === "rtl";
        const items = [...row.children].slice(1) as HTMLElement[];
        return {
          clipped: getComputedStyle(row).overflowX === "clip",
          separators: items.map(
            (item) => getComputedStyle(item, "::before").position,
          ),
          lineStarts: items.filter((item) => {
            const r = item.getBoundingClientRect();
            return Math.abs(rtl ? box.right - r.right : r.left - box.left) < 1;
          }).length,
        };
      });
    expect(wrapped.clipped).toBe(true);
    expect(new Set(wrapped.separators)).toEqual(new Set(["absolute"]));
    expect(wrapped.lineStarts).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1280, height: 1000 });
    await expect(reported.getByRole("textbox")).toHaveCount(0);
    await expect(reported.locator("input[type=file]")).toHaveCount(0);
    await expect(
      reported.getByRole("button", {
        name: lang === "ar" ? /حفظ|تعديل/ : /Save|Edit/,
      }),
    ).toHaveCount(0);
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
    // Chosen files stay queued in the picker until the result is saved.
    expect(
      await pending
        .locator("input[type=file]")
        .evaluate((input: HTMLInputElement) =>
          [...(input.files || [])].map((file) => file.name),
        ),
    ).toEqual(["retained.pdf"]);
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

for (const lang of ["ar", "en"])
  test(`${lang} ordered results include this visit's results recorded at reception`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    f.orders.push({
      patientId: "p",
      id: "current-resulted",
      visitId: "current",
      visitDate: "2026-10-29T08:00:00Z",
      name: "Reception recorded test",
      category: "lab",
      instructions: "Original notes",
      createdAt: "2026-10-29T10:00:00Z",
      version: 2,
      status: "resulted",
      resultVisitId: "current",
      result: { text: "Reception result text" },
    });
    await page.evaluate(() => (window as any).reloadTestOrders());
    const section = page.getByRole("region", {
      name: lang === "ar" ? "نتائج الفحوصات المطلوبة" : "Ordered Test Results",
      exact: true,
    });
    const groups = section.locator("[data-result-visit-id]");
    await expect(groups).toHaveCount(4);
    await expect(groups.first()).toHaveAttribute(
      "data-result-visit-id",
      "current",
    );
    await groups.first().locator("summary").click();
    await expect(
      groups.first().locator('[data-order-id="current-resulted"]'),
    ).toContainText("Reception result text");
    await expect(
      section.getByRole("heading", { name: "Current request", exact: true }),
    ).toHaveCount(0);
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
  // The form shows the uncertain outcome beside the inputs as well as in a toast.
  await expect(pending.getByRole("alert")).toContainText(
    "the request outcome could not be confirmed",
  );
  await expect(group.locator("summary")).toContainText("20/10/2026");
  await expect(pending.locator("textarea[name=text]")).toHaveValue(
    "New result",
  );
  await group.locator("summary").click();
  await group.locator("summary").click();
  await pending.getByRole("button", { name: "Save", exact: true }).click();
  // The saved result shows beside the guardian's reported result.
  await expect(
    pending
      .locator(".clinical-ordered-test-preview")
      .filter({ hasText: "New result" }),
  ).toBeVisible();
  expect(f.writes.filter((w) => w.path.endsWith("/result"))).toHaveLength(1);
  const uploads = f.writes.filter((w) => w.path.endsWith("/attachments"));
  expect(uploads).toHaveLength(2);
  expect(uploads[0].key).toBe(uploads[1].key);
  await expect(group).toBeVisible();
});

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} ${width}px saved test switches between preview and result editing with attachments`, async ({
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
      await expect(saved.locator('input[type="file"]')).toBeHidden();
      await expect(saved.locator('[name="reason"]')).toHaveCount(0);
      const attachments = saved.locator(".clinical-saved-test-attachments");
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
      // The result and its attachments stack at every width.
      expect(attachmentBox!.y).toBeGreaterThanOrEqual(
        resultBox!.y + resultBox!.height,
      );
      const label = await saved
        .locator(".clinical-ordered-test-preview > strong")
        .boundingBox();
      const resultText = await saved
        .locator(".clinical-result-text")
        .boundingBox();
      expect(label!.y + label!.height).toBeLessThanOrEqual(resultText!.y);
      const attachmentLabel = await attachments
        .locator(":scope > strong")
        .boundingBox();
      const attachmentField = await attachments
        .locator(".clinical-saved-test-attachment-content")
        .boundingBox();
      expect(attachmentLabel!.y + attachmentLabel!.height).toBeLessThanOrEqual(
        attachmentField!.y,
      );
      await saved
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      const result = saved.getByLabel(ar ? "النتيجة" : "Result", {
        exact: true,
      });
      const files = saved.locator('input[type="file"]');
      await expect(
        saved.locator(".clinical-ordered-test-preview"),
      ).toBeHidden();
      await expect(result).toHaveValue("Recorded Result");
      await expect(files).toBeVisible();
      await expect(files).toBeEnabled();
      await expect(saved.locator('[name="reason"]')).toHaveCount(0);
      await result.fill("Discard this correction");
      await files.setInputFiles({
        name: "discard.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 discarded"),
      });
      await saved
        .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
        .click();
      await expect(saved.locator(".clinical-ordered-test-preview")).toHaveText(
        /Recorded Result/,
      );
      await expect(files).toBeHidden();
      expect(f.writes).toHaveLength(0);
      await saved
        .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
        .click();
      await expect(result).toHaveValue("Recorded Result");
      await expect(files).toHaveValue("");
      await result.fill("Corrected saved result");
      await files.setInputFiles({
        name: "correction.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 correction"),
      });
      const editor = saved.locator(".clinical-test-result-form");
      const layout = saved.locator(".clinical-saved-test-layout");
      expect((await editor.boundingBox())!.width).toBeCloseTo(
        (await layout.boundingBox())!.width,
        0,
      );
      await expect(attachments).toContainText("saved-report.png");
      await saved.screenshot({
        path: test.info().outputPath(`edit-saved-result-${lang}-${width}.png`),
      });
      await saved
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(
        saved.locator(".clinical-ordered-test-preview"),
      ).toContainText("Corrected saved result");
      await expect(files).toBeHidden();
      await expect(attachments).toContainText("saved-report.png");
      expect(f.writes).toHaveLength(2);
      expect(f.writes[0].body).toEqual({
        version: 1,
        result: { text: "Corrected saved result" },
        resultVisitId: "current",
      });
      expect(f.writes[1].path).toBe("/api/v1/staff/attachments");
      expect(f.writes[1].body).toContain('filename="correction.pdf"');
      expect(f.writes[1].body).not.toContain("discard.pdf");
      await saved.screenshot({
        path: test.info().outputPath(`saved-result-${lang}-${width}.png`),
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });

test("saved test attachments can be removed only during editing and cancellation restores them", async ({
  page,
}) => {
  const f = await fixture(
    page,
    "en",
    false,
    false,
    [
      "clinical.read",
      "results.create",
      "results.capture",
      "attachments.upload",
      "attachments.delete",
    ],
    { savedAttachments: true },
  );
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  const saved = group.locator('[data-order-id="saved"]');
  const remove = saved.getByRole("button", {
    name: "Delete Attachment",
    exact: true,
  });
  await expect(remove).toHaveCount(0);
  await saved.getByRole("button", { name: "Edit", exact: true }).click();
  await remove.click();
  await expect(
    saved.locator(".clinical-saved-test-attachments"),
  ).not.toContainText("saved-report.png");
  await saved.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(saved.locator(".clinical-saved-test-attachments")).toContainText(
    "saved-report.png",
  );
  expect(f.writes).toHaveLength(0);
  await saved.getByRole("button", { name: "Edit", exact: true }).click();
  await remove.click();
  await saved.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saved.locator(".clinical-saved-test-attachments")).toHaveCount(
    0,
  );
  await expect(
    saved.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  expect(f.writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/attachments/saved-image/remove",
    "/api/v1/staff/test-orders/saved/result",
  ]);
  expect(f.writes[0].body).toEqual({ patientId: "p", testOrderId: "saved" });
  expect(f.writes[1].body.version).toBe(2);
});

// A result needs text or at least one report, so the only report of a
// text-less result cannot be removed by saving.
test("removing the only report from a text-less result is refused before any write", async ({
  page,
}) => {
  const f = await fixture(
    page,
    "en",
    false,
    false,
    [
      "clinical.read",
      "results.create",
      "results.capture",
      "attachments.upload",
      "attachments.delete",
    ],
    { savedAttachments: true, emptySavedResult: true },
  );
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  const saved = group.locator('[data-order-id="saved"]');
  await saved.getByRole("button", { name: "Edit", exact: true }).click();
  await saved
    .getByRole("button", { name: "Delete Attachment", exact: true })
    .click();
  await saved.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toHaveText(
    "Enter the test result or upload at least one attachment.",
  );
  await saved.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(saved).toContainText("saved-report.png");
  expect(f.writes).toEqual([]);
});

test("a text-only requested test result hides the empty attachments field", async ({
  page,
}) => {
  await fixture(page, "en");
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  const saved = group.locator('[data-order-id="saved"]');
  await expect(saved.locator(".clinical-ordered-test-preview")).toContainText(
    "Recorded Result",
  );
  await expect(saved.locator(".clinical-saved-test-attachments")).toHaveCount(
    0,
  );
});

test("an attachment-only requested test result hides the empty result field", async ({
  page,
}) => {
  await fixture(page, "en", false, false, undefined, {
    savedAttachments: true,
    emptySavedResult: true,
  });
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  const saved = group.locator('[data-order-id="saved"]');
  await expect(saved.locator(".clinical-ordered-test-preview")).toHaveCount(0);
  await expect(saved.locator(".clinical-saved-test-attachments")).toContainText(
    "saved-report.png",
  );
});

test("read only clinicians can expand visit results without editing controls", async ({
  page,
}) => {
  await fixture(page, "en", true);
  const group = page.locator('[data-result-visit-id="recent"]');
  await group.locator("summary").click();
  await expect(group).toContainText("Recorded Result");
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
      name: ar ? "طلبات فحوصات الزيارة" : "Visit Test Requests",
      exact: true,
    });
    const row = current.locator('[data-order-id="current-order"]');
    await expect(row.locator(".clinical-current-test-meta dt")).toHaveText(
      ar ? ["الفئة:", "ملاحظات:"] : ["Category:", "Notes:"],
    );
    await expect(row).not.toContainText(ar ? "الفحص:" : "Test:");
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
  await expect(row.getByRole("alert")).toContainText("Request changed");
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
  await expect(page.locator(".toast")).toContainText("Deletion failed");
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
    await expect(
      row.getByRole("alert").filter({ hasText: "Request changed" }),
    ).toBeVisible();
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
