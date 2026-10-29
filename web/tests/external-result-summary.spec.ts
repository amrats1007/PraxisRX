import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ExternalResultCard}from'./src/external-result-form';import{AppContext}from'./src/ui';import{ApplicationAccessProvider}from'./src/application-access';import{Toast}from'./src/toast';import{dictionary}from'./src/i18n';import{setLanguage}from'./src/api';
const lang=document.documentElement.lang;setLanguage(lang);function Fixture(){const[toast,setToast]=useState(null);return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'reader',portal:'staff',permissions:['clinical.read']},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:(message,error=false)=>setToast({message,error}),changed:()=>{}}}><ApplicationAccessProvider><main className="clinical-investigations"><section className="clinical-investigation-section"><div className="clinical-investigation-results clinical-external-results visit-test-groups"><ExternalResultCard id="external" clinical/></div></section></main>{toast&&<Toast {...toast} onClose={()=>setToast(null)}/>}</ApplicationAccessProvider></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
  "toast.css",
  "result-attachment.css",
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
) {
  const reads: string[] = [],
    writes: string[] = [];
  await page.route(
    "https://external-summary.praxisrx.invalid/**",
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div></body></html>`,
        });
      if (request.method() !== "GET") writes.push(path);
      if (path.endsWith("/application-access"))
        return route.fulfill({
          json: { data: openApplicationStates(["clinical.read"]) },
        });
      if (path.endsWith("/external-results/external"))
        return route.fulfill({
          json: {
            data: {
              id: "external",
              patientId: "original-patient",
              patientNumber: "2058",
              name: "External blood count",
              category: "laboratory",
              testDate: "2026-10-20",
              source: "Outside report",
              provider: "External laboratory",
              status: "captured",
              recordId: "external-record",
              result: {
                text: "Recorded result first line.\nSecond line of the result.",
              },
              version: 1,
              recordVersion: 1,
              restricted: false,
              attachmentIds: attachments ? ["image-file", "pdf-file"] : [],
            },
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
  return { reads, writes };
}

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
      await expect(summary.locator(".visit-result-symbol")).toHaveText(">");
      await expect(summary.locator(".visit-result-icon")).toHaveCount(0);
      for (const text of [
        "External blood count",
        "Outside report",
        "External laboratory",
        "20/10/2026",
        "Recorded result first line.",
        "2",
      ])
        await expect(summary).toContainText(text);
      await expect(card.locator(".clinical-result-text")).not.toBeVisible();
      await summary.focus();
      await summary.press("Enter");
      await expect(card.locator(".clinical-result-text")).toHaveText(
        "Recorded result first line.\nSecond line of the result.",
      );
      await expect(card.locator(".external-result-data")).toContainText("2058");
      await expect(card.locator(".external-result-data")).toContainText(
        ar ? "معمل" : "Laboratory",
      );
      await expect(card.locator(".external-result-attachments li")).toHaveCount(
        2,
      );
      const view = card
        .locator(".external-result-attachments li")
        .first()
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true });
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
        .getByRole("button", { name: ar ? "عرض" : "View", exact: true })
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

test("a text-only external result has no attachment controls", async ({
  page,
}) => {
  const f = await fixture(page, "en", false);
  const card = page.locator(".external-result-card");
  await card.locator("summary").click();
  await expect(card.locator(".clinical-result-text")).toBeVisible();
  await expect(card.locator(".external-result-attachments")).toHaveCount(0);
  expect(f.reads).toEqual([]);
});

test("a denied attachment preview reports one toast and keeps the result available", async ({
  page,
}) => {
  await fixture(page, "en", true, true);
  const card = page.locator(".external-result-card");
  await card.locator("summary").click();
  const view = card
    .locator(".external-result-attachments li")
    .first()
    .getByRole("button", { name: "View", exact: true });
  await view.click();
  await expect(page.locator(".toast")).toHaveText(/Attachment access denied/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(view).toBeEnabled();
  await expect(card.locator(".clinical-result-text")).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
});
