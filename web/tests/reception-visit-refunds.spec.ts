import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{VisitRefunds}from'./src/finance/visit-refunds';import Modal from'./src/shared/modal';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';import{sanitizeReceptionDrafts}from'./src/reception/reception-state';const drafts={current:{}};function Fixture(){const[open,setOpen]=useState(true),[refresh,setRefresh]=useState(0),[lang,setLang]=useState('en'),[preview,setPreview]=useState(false),[actor,setActor]=useState({id:'owner',portal:'staff',permissions:['refunds.request']});window.refundDrafts=drafts;window.refundLanguage=setLang;window.refundPreview=()=>setPreview(true);window.refundPermissions=p=>{const next={...actor,permissions:p};sanitizeReceptionDrafts(drafts,next);setActor(next)};return <AppContext.Provider value={{actor,lang,t:k=>dictionary[lang][k]||k,online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},changed:()=>setRefresh(x=>x+1),notify:()=>{}}}><button onClick={()=>setOpen(false)}>Close refund</button><button onClick={()=>setOpen(true)}>Reopen refund</button><button onClick={()=>setRefresh(x=>x+1)}>Refresh refund</button>{open&&(preview?<Modal id="reception-preparation-dialog" title={lang==='ar'?'استرداد':'Refund'} closeLabel={lang==='ar'?'إغلاق':'Close'} onClose={()=>setOpen(false)}><VisitRefunds patientId="child-a" visitId="visit-a" draftKey="visit-refund"/></Modal>:<VisitRefunds patientId="child-a" visitId="visit-a" draftKey="visit-refund"/>)}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  alias: sourceAliases,
  write: false,
  format: "iife",
  loader: { ".css": "empty" },
}).outputFiles[0].text;

const available = {
  visitId: "visit-a",
  patientId: "child-a",
  feeMinor: 10000,
  paidMinor: 9000,
  refundableMinor: 7000,
  payments: [
    {
      paymentId: "cash-a",
      method: "cash",
      reference: "Desk",
      paidMinor: 5000,
      refundableMinor: 3000,
    },
    {
      paymentId: "transfer-a",
      method: "transfer",
      reference: "Bank",
      paidMinor: 4000,
      refundableMinor: 4000,
    },
  ],
};
async function fixture(
  page: Page,
  settings: { abortFirst?: boolean; zero?: boolean; error?: boolean } = {},
) {
  let options = structuredClone(available);
  if (settings.zero) options.refundableMinor = 0;
  const writes: { path: string; body: any; key: string }[] = [];
  await page.route(
    "https://visit-refund.praxisrx.invalid/**",
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: '<html><body><div id="root"></div></body></html>',
        });
      if (path.endsWith("/application-access"))
        return route.fulfill({
          json: { data: openApplicationStates(["refunds.request"]) },
        });
      if (request.method() !== "GET") {
        writes.push({
          path,
          body: request.postDataJSON(),
          key: request.headers()["idempotency-key"],
        });
        if (settings.abortFirst && writes.length === 1)
          return route.abort("failed");
        return route.fulfill({
          json: {
            data: {
              id: "group-a",
              visitId: "visit-a",
              patientId: "child-a",
              amountMinor: writes[0].body.amountMinor,
              status: "requested",
              requests: [
                {
                  id: "refund-a",
                  paymentId: "cash-a",
                  visitId: "visit-a",
                  amountMinor: writes[0].body.amountMinor,
                  version: 1,
                },
              ],
            },
          },
        });
      }
      if (path.endsWith("/refund-options"))
        return settings.error
          ? route.fulfill({
              status: 503,
              json: {
                error: {
                  code: "unavailable",
                  message: "Refund balance unavailable",
                },
              },
            })
          : route.fulfill({ json: { data: options } });
      return route.fulfill({ json: { data: [] } });
    },
  );
  await page.goto("https://visit-refund.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return {
    writes,
    changeOptions: (next: typeof available) => {
      options = structuredClone(next);
    },
  };
}

test("full visit refund shows fee and actual remaining paid total then submits one atomic request", async ({
  page,
}) => {
  const f = await fixture(page);
  await expect(page.getByText("Visit Fee", { exact: true })).toBeVisible();
  await expect(page.locator("[data-refund-fee]")).toContainText("100");
  await expect(page.locator("[data-refund-available]")).toContainText("70");
  await expect(page.getByLabel("Refund Type", { exact: true })).toHaveValue(
    "full",
  );
  await expect(
    page.getByLabel("Refund Amount (EGP)", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Original Payment", { exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toEqual([]);
  await page
    .getByRole("button", { name: "Submit Refund Request", exact: true })
    .click();
  expect(f.writes).toEqual([]);
  await page.getByLabel("Reason", { exact: true }).fill("Visit Cancelled");
  await page
    .getByRole("button", { name: "Submit Refund Request", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/visits/visit-a/refund-requests",
    body: { kind: "full", amountMinor: 7000, reason: "Visit Cancelled" },
  });
  expect(f.writes[0].key).toBeTruthy();
});

test("partial visit refund requires a positive amount within available paid money", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByLabel("Refund Type", { exact: true }).selectOption("partial");
  const amount = page.getByLabel("Refund Amount (EGP)", { exact: true });
  await expect(amount).toHaveAttribute("max", "70");
  await page.getByLabel("Reason", { exact: true }).fill("Partial Refund");
  for (const invalid of ["0", "70.01"]) {
    await amount.fill(invalid);
    await page
      .getByRole("button", { name: "Submit Refund Request", exact: true })
      .click();
    expect(f.writes).toEqual([]);
  }
  await amount.fill("12.34");
  await page
    .getByRole("button", { name: "Submit Refund Request", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body).toEqual({
    kind: "partial",
    amountMinor: 1234,
    reason: "Partial Refund",
  });
});

for (const state of ["zero", "error"] as const)
  test(`${state} refund balance cannot create a refund`, async ({ page }) => {
    const f = await fixture(page, { [state]: true });
    await expect(
      page.getByRole("button", { name: "Submit Refund Request", exact: true }),
    ).toBeDisabled();
    if (state === "error")
      await expect(page.getByRole("alert")).toContainText(
        "Refund balance unavailable",
      );
    expect(f.writes).toEqual([]);
  });

test("uncertain visit refund replays its original group request and amount after close and balance change", async ({
  page,
}) => {
  const f = await fixture(page, { abortFirst: true });
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Original refund intent");
  await page
    .getByRole("button", { name: "Submit Refund Request", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close refund", exact: true }).click();
  f.changeOptions({ ...available, refundableMinor: 0 });
  await page
    .getByRole("button", { name: "Reopen refund", exact: true })
    .click();
  await expect(page.getByLabel("Reason", { exact: true })).toHaveValue(
    "Original refund intent",
  );
  await expect(page.getByLabel("Refund Type", { exact: true })).toBeDisabled();
  await page
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1]).toEqual(f.writes[0]);
});

test("legacy uncertain receipt refund retains its old form, path, amount and idempotency key", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Close refund", exact: true }).click();
  await page.evaluate(() => {
    const drafts = (window as any).refundDrafts.current;
    drafts["visit-refund"] = {
      key: "visit-refund",
      context: { patientId: "child-a", visitId: "visit-a" },
      sections: {
        refundRequest: {
          paymentId: "cash-a",
          amount: "12",
          reason: "Legacy intent",
        },
      },
      versions: {},
      completedStages: [],
      attempts: {
        "refund.request": {
          status: "uncertain",
          path: "/staff/refunds",
          method: "POST",
          body: {
            paymentId: "cash-a",
            amountMinor: 1200,
            reason: "Legacy intent",
          },
          idempotencyKey: "legacy-refund-key",
        },
      },
    };
  });
  await page
    .getByRole("button", { name: "Reopen refund", exact: true })
    .click();
  await expect(page.getByLabel("Refund Type", { exact: true })).toHaveCount(0);
  await expect(
    page.getByLabel("Original Payment", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toEqual({
    path: "/api/v1/staff/refunds",
    key: "legacy-refund-key",
    body: { paymentId: "cash-a", amountMinor: 1200, reason: "Legacy intent" },
  });
});

test("revoked uncertain group refund requires scoped adoption without recapturing a request", async ({
  page,
}) => {
  const f = await fixture(page, { abortFirst: true });
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Original group intent");
  await page
    .getByRole("button", { name: "Submit Refund Request", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => (window as any).refundPermissions(["queue.read"]));
  await expect(page.getByLabel("Refund Type", { exact: true })).toHaveCount(0);
  await page.evaluate(() =>
    (window as any).refundPermissions(["refunds.request"]),
  );
  await expect(
    page.getByLabel("Existing Record ID", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Submit Refund Request", exact: true }),
  ).toHaveCount(0);
  await page.route(
    "**/api/v1/staff/visits/visit-a/refund-requests?**",
    (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "group-a",
              visitId: "visit-a",
              patientId: "child-a",
              amountMinor: 7000,
              status: "requested",
              version: 1,
              requests: [
                {
                  id: "refund-a",
                  paymentId: "cash-a",
                  visitId: "visit-a",
                  amountMinor: 3000,
                  version: 1,
                },
                {
                  id: "refund-b",
                  paymentId: "transfer-a",
                  visitId: "visit-a",
                  amountMinor: 4000,
                  version: 1,
                },
              ],
            },
          ],
        },
      }),
  );
  await page.getByLabel("Existing Record ID", { exact: true }).fill("group-a");
  await page
    .getByRole("button", { name: "Check Existing Record", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use Checked Existing Record", exact: true })
    .click();
  await expect(
    page.getByLabel("Existing Record ID", { exact: true }),
  ).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(
    await page.evaluate(
      () =>
        (window as any).refundDrafts.current["visit-refund:visit-refund"]
          .versions["reviewRequired:refund.request"],
    ),
  ).toBeUndefined();
});

test("Arabic full and partial refund previews retain exact choices and create no commands", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  const f = await fixture(page);
  const styles = [
    "style.css",
    "shared/modal.css",
    "reception/reception.css",
    "reception/reception-dialogs.css",
  ]
    .map((file) => readFileSync(resolve("src", file), "utf8"))
    .join("\n");
  const fonts = [400, 700]
    .flatMap((weight) =>
      ["arabic", "latin"].map(
        (subset) =>
          `@font-face{font-family:'Noto Sans Arabic';font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(resolve("node_modules/@fontsource/noto-sans-arabic/files", `noto-sans-arabic-${subset}-${weight}-normal.woff2`)).toString("base64")}) format('woff2');}`,
      ),
    )
    .join("\n");
  await page.addStyleTag({ content: fonts + styles });
  await page.evaluate(() => {
    (window as any).refundLanguage("ar");
    (window as any).refundPreview();
    document.documentElement.dir = "rtl";
    document.documentElement.lang = "ar";
  });
  const modal = page.getByRole("dialog", { name: "استرداد", exact: true });
  await expect(modal.getByText("رسوم الكشف", { exact: true })).toBeVisible();
  await expect(
    modal.getByRole("option", { name: "استرداد كلي", exact: true }),
  ).toHaveCount(1);
  await modal
    .getByLabel("السبب", { exact: true })
    .fill("إلغاء الزيارة بناءً على طلب ولي الأمر");
  await page.evaluate(() => document.fonts.ready);
  const output = resolve("../.local/visit-refunds-20261016/previews");
  mkdirSync(output, { recursive: true });
  await modal.screenshot({ path: resolve(output, "refund-full-ar.png") });
  await modal
    .getByLabel("نوع الاسترداد", { exact: true })
    .selectOption("partial");
  await modal.getByLabel("مبلغ الاسترداد بالجنيه", { exact: true }).fill("25");
  await modal.screenshot({ path: resolve(output, "refund-partial-ar.png") });
  expect(f.writes).toEqual([]);
});
