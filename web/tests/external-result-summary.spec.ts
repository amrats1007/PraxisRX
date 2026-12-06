import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ExternalResultCard}from'./src/investigations/external-result-form';import{AppContext,useResource}from'./src/shared/ui';import{Toast}from'./src/shared/toast';import{dictionary}from'./src/shared/i18n';import{setLanguage}from'./src/shared/api';
const lang=document.documentElement.lang;setLanguage(lang);function Results(){const results=useResource('/staff/external-results?patientId=original-patient');return <>{(results.data||[]).map(result=><ExternalResultCard key={result.id} id={result.id} clinical={document.body.dataset.clinical!=='false'}/>)}</>}function Fixture(){const[toast,setToast]=useState(null);const[refresh,setRefresh]=useState(0);const permissions=JSON.parse(document.body.dataset.permissions);return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'reader',portal:'staff',permissions},online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:(message,error=false)=>setToast({message,error}),changed:()=>setRefresh(v=>v+1)}}><div className={document.body.dataset.modal==="true"?"app-modal":undefined} id={document.body.dataset.modal==="true"?"reception-preparation-dialog":undefined}><main className="clinical-investigations"><section className="clinical-investigation-section"><div className="clinical-investigation-results clinical-external-results visit-test-groups"><Results/></div></section></main></div>{toast&&<Toast {...toast} onClose={()=>setToast(null)}/>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
  "shared/action-button.css",
  "shared/toast.css",
  "investigations/result-attachment.css",
  "reception/reception-dialogs.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
  "base64",
);
// A complete one-page PDF, including offsets and cross-reference table.
const pdf = (() => {
  const content = "BT /F1 20 Tf 24 100 Td (External report) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(document.length);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const start = document.length;
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  document += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  document += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(document);
})();
async function fixture(
  page: Page,
  lang: "ar" | "en",
  attachments = true,
  denied = false,
  editable: boolean | string[] = false,
  failure: "upload" | "upload-rejected" | "correction" | "" = "",
  presentation: {
    clinical?: boolean;
    status?: string;
    text?: string | null;
    modal?: boolean;
  } = {},
) {
  const reads: string[] = [],
    writes: string[] = [];
  const permissions = Array.isArray(editable)
    ? editable
    : editable
      ? ["clinical.read", "results.capture", "attachments.upload"]
      : ["clinical.read"];
  const corrections: any[] = [];
  const uploads: string[] = [];
  const uploadKeys: string[] = [];
  let updated = false;
  const removed = new Set<string>();
  const removals: { path: string; body: any }[] = [];
  const resultRecord = (corrected = false) => ({
    id: corrected ? "corrected" : "external",
    sourceId: corrected ? "external" : undefined,
    patientId: "original-patient",
    patientNumber: "2058",
    name: "External blood count",
    category: "laboratory",
    testDate: "2026-10-20",
    source: "Outside report",
    provider: "External laboratory",
    status:
      !corrected && updated ? "superseded" : presentation.status || "captured",
    recordId: corrected ? "corrected-record" : "external-record",
    result:
      presentation.text === null
        ? {}
        : {
            text: corrected
              ? corrections.at(-1).result.text
              : (presentation.text ??
                "Recorded result first line.\nSecond line of the result."),
          },
    version: !corrected && updated ? 2 : 1,
    recordVersion: 1,
    restricted: false,
    attachmentIds: (corrected
      ? uploads.length
        ? ["new-file"]
        : []
      : !updated && uploads.length
        ? ["new-file"]
        : attachments
          ? ["image-file", "pdf-file"]
          : []
    ).filter((id) => !removed.has(id)),
  });
  await page.route(
    "https://external-summary.praxisrx.invalid/**",
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${styles}</style></head><body data-clinical="${presentation.clinical !== false}" data-modal="${presentation.modal === true}" data-permissions='${JSON.stringify(permissions)}'><div id="root"></div></body></html>`,
        });
      if (request.method() !== "GET") writes.push(path);
      if (path.endsWith("/application-access"))
        return route.fulfill({
          json: { data: openApplicationStates(permissions) },
        });
      if (path.endsWith("/correct")) {
        corrections.push(request.postDataJSON());
        if (failure === "correction" && corrections.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: { code: "invalid_input", message: "Result rejected" },
            },
          });
        updated = true;
      }
      if (path.endsWith("/remove")) {
        removals.push({ path, body: request.postDataJSON() });
        removed.add(path.split("/").at(-2)!);
        return route.fulfill({ json: { data: { removed: true } } });
      }
      if (path.endsWith("/attachments")) {
        if (request.method() === "POST") {
          uploads.push(request.postDataBuffer()!.toString());
          uploadKeys.push(request.headers()["idempotency-key"]);
          if (failure === "upload-rejected")
            return route.fulfill({
              status: 400,
              json: {
                error: { code: "invalid_input", message: "Report rejected" },
              },
            });
          if (failure === "upload" && uploads.length === 1)
            return route.fulfill({
              status: 503,
              json: {
                error: { code: "unavailable", message: "Upload interrupted" },
              },
            });
          return route.fulfill({ json: { data: { id: "new-file" } } });
        }
        return route.fulfill({
          json: {
            data: [
              {
                id: "image-file",
                patientId: "original-patient",
                name: "blood-count.png",
              },
              {
                id: "pdf-file",
                patientId: "original-patient",
                name: "blood-count.pdf",
              },
              {
                id: "unrelated",
                patientId: "original-patient",
                name: "unrelated.pdf",
              },
              {
                id: "new-file",
                patientId: "original-patient",
                name: "new-report.png",
              },
            ],
          },
        });
      }
      if (path.endsWith("/external-results"))
        return route.fulfill({
          json: {
            data: updated
              ? [resultRecord(true), resultRecord()]
              : [resultRecord()],
          },
        });
      if (path.includes("/external-results/"))
        return route.fulfill({
          json: {
            data: resultRecord(
              path.endsWith("/correct") || path.endsWith("/corrected"),
            ),
          },
        });
      if (path.includes("/attachments/")) {
        reads.push(path);
        if (denied)
          return route.fulfill({
            status: 403,
            json: {
              error: { code: "forbidden", message: "Attachment access denied" },
            },
          });
        return route.fulfill({
          contentType: path.endsWith("image-file")
            ? "image/png"
            : "application/pdf",
          body: path.endsWith("image-file") ? image : pdf,
          headers: {
            "Content-Disposition": "attachment; filename=original-report",
          },
        });
      }
      throw new Error(`Unexpected request ${path}`);
    },
  );
  await page.goto("https://external-summary.praxisrx.invalid/");
  await page.addScriptTag({ content: script });
  return { reads, writes, corrections, uploads, uploadKeys, removals };
}

for (const lang of ["ar", "en"] as const)
  for (const status of ["captured", "superseded"] as const)
    test(`${lang} full external result localizes ${status} status`, async ({
      page,
    }) => {
      const f = await fixture(page, lang, false, false, false, "", {
        clinical: false,
        status,
      });
      const label =
        status === "captured"
          ? lang === "ar"
            ? "نتيجة محفوظة"
            : "Saved Result"
          : lang === "ar"
            ? "نتيجة سابقة لها تصحيح"
            : "Previous Result with a Correction";
      const card = page.locator("article.card");
      await expect(card).toContainText(label);
      await expect(card).not.toContainText(status);
      expect(f.writes).toEqual([]);
    });

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} ${width}px saved external result is a summary strip with all details and viewable attachments`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 950 });
      const f = await fixture(page, lang),
        ar = lang === "ar";
      const card = page.locator(".external-result-card"),
        summary = card.locator("summary");
      await expect(summary).toBeVisible();
      await expect(card.locator("details")).not.toHaveAttribute("open");
      await expect(summary.locator(".visit-result-symbol")).toHaveText(
        ar ? "<" : ">",
      );
      await expect(summary.locator(".visit-result-status")).toHaveCount(0);
      await expect(summary.locator(".visit-result-icon")).toHaveCount(0);
      for (const text of [
        "External blood count",
        "Outside report",
        "External laboratory",
        "20/10/2026",
      ])
        await expect(summary).toContainText(text);
      await expect(summary).not.toContainText("Recorded result first line.");
      await expect(card.locator(".clinical-result-text")).not.toBeVisible();
      await summary.focus();
      await summary.press("Enter");
      await expect(card.locator(".clinical-result-text")).toHaveText(
        "Recorded result first line.\nSecond line of the result.",
      );
      await expect(card.locator(".external-result-data")).toHaveCount(0);
      await expect(card.locator(".external-result-attachments")).toContainText(
        "blood-count.png",
      );
      await expect(
        card.locator(".external-result-attachments"),
      ).not.toContainText("unrelated.pdf");
      await expect(card.locator(".external-result-attachments li")).toHaveCount(
        2,
      );
      const view = card
        .locator(".external-result-attachments li")
        .first()
        .getByRole("button", { name: ar ? "معاينة" : "Preview", exact: true });
      await view.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("img")).toBeVisible();
      await expect(dialog.getByRole("img")).toHaveAttribute("src", /^blob:/);
      await expect
        .poll(() =>
          dialog
            .getByRole("img")
            .evaluate((node: HTMLImageElement) => node.naturalWidth),
        )
        .toBe(1);
      await dialog
        .getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(view).toBeFocused();
      await card
        .locator(".external-result-attachments li")
        .last()
        .getByRole("button", { name: ar ? "معاينة" : "Preview", exact: true })
        .click();
      await expect(dialog.locator("iframe")).toHaveAttribute("src", /^blob:/);
      if (width === 1440 && lang === "ar")
        await dialog.screenshot({
          path: test.info().outputPath("pdf-preview.png"),
        });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      expect(f.reads).toHaveLength(2);
      expect(f.writes).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await card.screenshot({
        path: test.info().outputPath(`external-result-${lang}-${width}.png`),
      });
    });

for (const lang of ["ar", "en"] as const)
  test(`${lang} reception results dialog shows the saved result once until editing`, async ({
    page,
  }) => {
    await fixture(page, lang, true, false, true, "", { modal: true });
    const card = page.locator(".external-result-card").first();
    await card.locator("summary").click();
    const preview = card.locator(".clinical-ordered-test-preview");
    const editor = card.locator('textarea[name="text"]');
    await expect(preview).toBeVisible();
    await expect(editor).toBeHidden();
    await expect(card.locator('input[type="file"]')).toBeHidden();
    await card
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await expect(editor).toBeVisible();
    await expect(preview).toBeHidden();
    const label = (await card
      .locator('.field:has(> textarea[name="text"]) > span')
      .boundingBox())!;
    const field = (await editor.boundingBox())!;
    expect(label.y + label.height).toBeLessThanOrEqual(field.y + 1);
  });

test("a saved result shown alone takes half the row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await fixture(page, "en", false);
  const text = page.locator(".external-result-card").first();
  await text.locator("summary").click();
  const layout = (await text
    .locator(".clinical-saved-test-layout")
    .boundingBox())!;
  const preview = (await text
    .locator(".clinical-ordered-test-preview")
    .boundingBox())!;
  expect(preview.width).toBeLessThan(layout.width * 0.55);
});

test("each saved attachment is its own strip", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await fixture(page, "en", true);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  const items = card.locator(".external-result-attachments li");
  await expect(items).toHaveCount(2);
  for (const item of await items.all())
    await expect(item).not.toHaveCSS("border-top-width", "0px");
  await expect(
    card.locator(".clinical-saved-test-attachment-content"),
  ).toHaveCSS("border-top-width", "0px");
});

test("a text-only external result has no attachment controls", async ({
  page,
}) => {
  const f = await fixture(page, "en", false);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await expect(card.locator(".clinical-result-text")).toBeVisible();
  await expect(card.locator(".external-result-attachments")).toHaveCount(0);
  await expect(
    card.locator(".external-result-attachments").getByRole("button"),
  ).toHaveCount(0);
  expect(f.reads).toEqual([]);
});

test("an attachment-only external result shows no empty result field", async ({
  page,
}) => {
  await fixture(page, "en", true, false, false, "", { text: null });
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await expect(card.locator(".clinical-ordered-test-preview")).toHaveCount(0);
  await expect(card.locator(".clinical-result-text")).toHaveCount(0);
  await expect(card.locator(".external-result-attachments")).toContainText(
    "blood-count.png",
  );
  await expect(card.locator(".external-result-attachments li")).toHaveCount(2);
});

test("external attachment deletion is staged during editing and saved against its exact source", async ({
  page,
}) => {
  const f = await fixture(page, "ar", true, false, [
    "clinical.read",
    "results.capture",
    "attachments.upload",
    "attachments.delete",
  ]);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  const remove = card
    .getByRole("button", { name: "حذف المرفق", exact: true })
    .first();
  await expect(remove).toHaveCount(0);
  await card.getByRole("button", { name: "تعديل", exact: true }).click();
  await remove.click();
  await expect(card.locator(".external-result-attachments")).not.toContainText(
    "blood-count.png",
  );
  await card.getByRole("button", { name: "إلغاء", exact: true }).click();
  await expect(card.locator(".external-result-attachments")).toContainText(
    "blood-count.png",
  );
  expect(f.writes).toEqual([]);
  await card.getByRole("button", { name: "تعديل", exact: true }).click();
  await remove.click();
  await card.screenshot({
    path: test.info().outputPath("external-attachment-delete-edit.png"),
  });
  await card.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => f.corrections.length).toBe(1);
  expect(f.removals).toEqual([
    {
      path: "/api/v1/staff/attachments/image-file/remove",
      body: { patientId: "original-patient", externalResultId: "external" },
    },
  ]);
  expect(f.corrections[0].version).toBe(2);
});

test("a rejected correction keeps the post-removal version when its text is changed and retried", async ({
  page,
}) => {
  const f = await fixture(
    page,
    "en",
    true,
    false,
    [
      "clinical.read",
      "results.capture",
      "attachments.upload",
      "attachments.delete",
    ],
    "correction",
  );
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card
    .getByRole("button", { name: "Delete Attachment", exact: true })
    .first()
    .click();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Result rejected");
  await card
    .getByLabel("Result", { exact: true })
    .fill("Accepted after removal");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.corrections.length).toBe(2);
  expect(f.removals).toHaveLength(1);
  expect(f.corrections.map((correction) => correction.version)).toEqual([2, 2]);
});

test("create-level result staff can attach a report without correcting its text", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, [
    "clinical.read",
    "results.create",
    "attachments.upload",
  ]);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(card.getByLabel("Result", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await card.locator('input[type="file"]').setInputFiles({
    name: "new-report.png",
    mimeType: "image/png",
    buffer: image,
  });
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.uploads.length).toBe(1);
  expect(f.corrections).toEqual([]);
  expect(f.uploads[0]).toContain('name="externalResultId"\r\n\r\nexternal');
  await expect(card.locator(".external-result-attachments")).toContainText(
    "new-report.png",
  );
});

test("upload-only staff can cancel a report that the server rejected", async ({
  page,
}) => {
  const f = await fixture(
    page,
    "en",
    false,
    false,
    ["clinical.read", "results.create", "attachments.upload"],
    "upload-rejected",
  );
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.locator('input[type="file"]').setInputFiles({
    name: "rejected.png",
    mimeType: "image/png",
    buffer: image,
  });
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Report rejected");
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  expect(f.corrections).toEqual([]);
});

test("an interrupted external attachment save retries its original upload without another result version", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, true, "upload");
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.getByLabel("Result", { exact: true }).fill("Updated report");
  await card.locator('input[type="file"]').setInputFiles({
    name: "new-report.png",
    mimeType: "image/png",
    buffer: image,
  });
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Upload interrupted");
  await expect(
    card.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeDisabled();
  await expect(card.getByLabel("Result", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.locator(".clinical-result-text")).toHaveText(
    "Updated report",
  );
  expect(f.corrections).toHaveLength(1);
  expect(f.uploads).toHaveLength(2);
  expect(f.uploadKeys[0]).toBeTruthy();
  expect(f.uploadKeys[1]).toBe(f.uploadKeys[0]);
  expect(
    f.uploads.every((body) =>
      body.includes('name="externalResultId"\r\n\r\ncorrected'),
    ),
  ).toBe(true);
});

test("a rejected external result can be corrected and saved again", async ({
  page,
}) => {
  const f = await fixture(page, "en", false, false, true, "correction");
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await card.getByLabel("Result", { exact: true }).fill("Rejected text");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Result rejected");
  await card.getByLabel("Result", { exact: true }).fill("Accepted text");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.locator(".clinical-result-text")).toHaveText(
    "Accepted text",
  );
  expect(f.corrections).toHaveLength(2);
});

test("a denied attachment preview reports one toast and keeps the result available", async ({
  page,
}) => {
  await fixture(page, "en", true, true);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  const view = card
    .locator(".external-result-attachments li")
    .first()
    .getByRole("button", { name: "Preview", exact: true });
  await view.click();
  await expect(page.locator(".toast")).toHaveText(/Attachment access denied/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(view).toBeEnabled();
  await expect(card.locator(".clinical-result-text")).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
});

test("editing an external result saves only its result fields and attaches reports to the new version", async ({
  page,
}) => {
  const f = await fixture(page, "ar", true, false, true);
  const card = page.locator(".external-result-card").first();
  await card.locator("summary").click();
  await expect(card.getByLabel("النتيجة", { exact: true })).toBeHidden();
  await card.getByRole("button", { name: "تعديل", exact: true }).click();
  await expect(
    card.locator(
      'input[name="name"], select[name="category"], input[name="reason"]',
    ),
  ).toHaveCount(0);
  await card.getByLabel("النتيجة", { exact: true }).fill("نتيجة معدلة");
  await card.locator('input[type="file"]').setInputFiles({
    name: "new-report.png",
    mimeType: "image/png",
    buffer: image,
  });
  await card.screenshot({
    path: test.info().outputPath("external-result-edit-ar.png"),
  });
  await card.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(card.locator(".clinical-result-text")).toHaveText("نتيجة معدلة");
  expect(f.corrections).toHaveLength(1);
  expect(f.corrections[0]).toMatchObject({
    version: 1,
    result: { text: "نتيجة معدلة" },
  });
  expect(f.uploads).toHaveLength(1);
  expect(f.uploads[0]).toContain('name="externalResultId"\r\n\r\ncorrected');
  expect(f.uploads[0]).not.toContain('name="testOrderId"');
  await expect(card.locator(".external-result-attachments")).toContainText(
    "new-report.png",
  );
  await expect(page.locator(".external-result-card")).toHaveCount(2);
  const original = page.locator(".external-result-card").last();
  await expect(original.locator(".clinical-result-text")).toHaveText(
    "Recorded result first line.\nSecond line of the result.",
  );
  await expect(original.locator(".visit-result-status")).toContainText(
    "نتيجة سابقة لها تصحيح",
  );
});
