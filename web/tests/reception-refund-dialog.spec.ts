import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, extname } from "node:path";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang = "ar",
  paid = true,
  permissions = ["*"],
  settings: { abortFirst?: boolean; visual?: boolean } = {},
) {
  const calls: { path: string; body: any; key?: string }[] = [];
  let refundable = paid ? 10000 : 0;
  let snapshot = "review-1";
  const committed = new Set<string>();
  const recorded: any[] = [];
  const base = {
    patientId: "p",
    canonicalPatientId: "p",
    patientName: "مريض الاختبار",
    patientNumber: "17",
    dob: "2020-01-01",
    visitType: "exam",
    priority: "normal",
    paymentMode: paid ? "cash" : "later",
    version: 1,
    operatingDay: "2030-01-14",
    slotAt: "2030-01-14T09:00:00Z",
    source: "staff",
    notes: "",
  };
  const rows = ["waiting", "in_room", "post_consultation", "cancelled"].map(
    (status) => ({
      ...base,
      id: status,
      visitId: status,
      appointmentId: `a-${status}`,
      kind: "visit",
      status,
    }),
  );
  const bookings = ["scheduled", "cancelled"].map((status) => ({
    ...base,
    id: `b-${status}`,
    status,
  }));
  await page.route("https://refunds.praxisrx.invalid/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
      });
    let data: any = [];
    if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    if (path.endsWith("/appointments")) data = bookings;
    if (path.endsWith("/refund-options"))
      data = {
        ...base,
        appointmentId: "a-waiting",
        visitId: "waiting",
        status: "waiting",
        priority: "urgent",
        source: "phone",
        feeMinor: 10000,
        refundedMinor: 10000 - refundable,
        refundableMinor: refundable,
        snapshot,
        refunds: recorded,
      };
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      calls.push({ path, body, key: req.headers()["idempotency-key"] });
      const key = req.headers()["idempotency-key"];
      if (!committed.has(key)) {
        committed.add(key);
        refundable -= body.amountMinor;
        snapshot = "review-2";
        recorded.push({
          id: "refund-" + committed.size,
          kind: body.kind,
          amountMinor: body.amountMinor,
          reason: body.reason,
        });
      }
      if (settings.abortFirst && calls.length === 1)
        return route.abort("failed");
      data = {
        id: "refund-1",
        status: "executed",
        amountMinor: body.amountMinor,
      };
    }
    return route.fulfill({ json: { data } });
  });
  const buildDir = process.env.PRAXISRX_E2E_BUILD_DIR || resolve("dist");
  if (settings.visual)
    await page.route("**/assets/**", (route) =>
      route.fulfill({
        body: readFileSync(
          resolve(buildDir, new URL(route.request().url()).pathname.slice(1)),
        ),
        contentType:
          extname(route.request().url()) === ".woff2"
            ? "font/woff2"
            : "application/octet-stream",
      }),
    );
  await page.goto("https://refunds.praxisrx.invalid");
  // The build splits CSS per chunk: load the entry styles the app always has,
  // then the reception chunk that styles this dialog, as the desk page does.
  if (settings.visual) {
    const assets = resolve(buildDir, "assets");
    const entry = readFileSync(resolve(buildDir, "index.html"), "utf8").match(
      /assets\/([^"]+\.css)/,
    )![1];
    const dialog = readdirSync(assets).find(
      (name) =>
        name.endsWith(".css") &&
        readFileSync(resolve(assets, name), "utf8").includes(
          "#reception-refund-dialog",
        ),
    )!;
    for (const name of [entry, dialog])
      await page.addStyleTag({
        content: readFileSync(resolve(assets, name), "utf8"),
      });
  }
  const script = buildSync({
    stdin: {
      contents: `
import React,{useRef,useState} from 'react'; import {createRoot} from 'react-dom/client';
import {QueuePanel} from './src/reception-queue'; import {AppointmentsPanel} from './src/reception-appointments'; import {ReceptionRefundDialog} from './src/reception-refund-dialog'; import {AppContext} from './src/ui'; import {ApplicationAccessProvider} from './src/application-access'; import {dictionary} from './src/i18n';
const rows=${JSON.stringify(rows)}, clinic={visitTypes:[{id:'exam',nameAr:'كشف جديد',nameEn:'New consultation'}]};
function Fixture(){const [selected,setSelected]=useState(null),[actor,setActor]=useState({id:'s',portal:'staff',permissions:${JSON.stringify(permissions)}}),drafts=useRef({});window.refundPermissions=p=>setActor({...actor,permissions:p});return <AppContext.Provider value={{actor,lang:${JSON.stringify(lang)},t:k=>dictionary[${JSON.stringify(lang)}][k]||k,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},changed:()=>{},notify:()=>{}}}><ApplicationAccessProvider><section data-queue><QueuePanel day={{day:'2030-01-14',serverNow:'2030-01-14T10:00:00Z',nextDayAt:'2030-01-14T22:00:00Z',rows,counts:{waiting:1,inRoom:1,postConsultation:1,cancelled:1},hasMore:false}} onAction={(row,action)=>{if(action==='refund')setSelected(row)}}/></section><section data-booking><AppointmentsPanel clinic={clinic} day="2030-01-14" onSelect={()=>{}}/></section>{selected&&<ReceptionRefundDialog row={selected} clinic={clinic} onClose={()=>setSelected(null)} onSaved={()=>{}}/>}</ApplicationAccessProvider></AppContext.Provider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    platform: "browser",
    loader: { ".css": "empty" },
  }).outputFiles[0].text;
  await page.addScriptTag({ content: script });
  await expect(page.locator("[data-booking] tbody tr")).toHaveCount(2);
  return calls;
}

for (const lang of ["ar", "en"]) {
  test(`${lang} paid refunds precede cancellation for all six list states`, async ({
    page,
  }) => {
    await fixture(page, lang);
    for (const row of await page.locator("tbody tr").all()) {
      await row.locator("details > summary").click();
      const menu = page.locator(".reception-action-menu-items:visible");
      const labels = await menu.getByRole("button").allTextContents();
      const refund = lang === "ar" ? "استرداد" : "Refund",
        cancel = lang === "ar" ? "إلغاء الزيارة" : "Cancel Visit";
      expect(labels.indexOf(refund)).toBeGreaterThanOrEqual(0);
      if (labels.includes(cancel))
        expect(labels.indexOf(refund)).toBe(labels.indexOf(cancel) - 1);
      await expect(
        menu.getByRole("button", { name: refund, exact: true }),
      ).toBeEnabled();
      await row.locator("details > summary").click();
    }
  });
}

test("refund dialog keeps fee and payment read only and records partial then remaining full", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page
    .locator("[data-queue] tbody tr")
    .first()
    .locator("summary")
    .click();
  await page.getByRole("button", { name: "استرداد", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "استرداد", exact: true });
  await expect(dialog.locator("dt")).toHaveText([
    "نوع الزيارة",
    "أولوية الزيارة",
    "سعر الكشف",
    "طريقة الدفع",
    "المسترد سابقًا",
    "المتاح للاسترداد",
  ]);
  await expect(dialog.locator("[data-refund-priority] dd")).toHaveText("عاجلة");
  await expect(dialog.locator("[data-refund-source]")).toHaveCount(0);
  await expect(dialog.locator("[data-refund-fee]")).toContainText("100");
  await expect(dialog.locator("[data-refund-payment]")).toContainText("كاش");
  await expect(
    dialog.locator(
      '[name="feeMinor"], [name="paymentMode"], [name="transferType"]',
    ),
  ).toHaveCount(0);
  await dialog.getByLabel("نوع الاسترداد").selectOption("partial");
  const amount = dialog.getByLabel("مبلغ الاسترداد بالجنيه");
  await amount.fill("100");
  await dialog.getByLabel("السبب", { exact: true }).fill("استرداد جزئي");
  await dialog
    .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
    .click();
  // The whole available amount is a full refund, never a partial one.
  await expect
    .poll(() => amount.evaluate((input: HTMLInputElement) => input.validationMessage))
    .toContain("يجب أن يكون مبلغ الاسترداد الجزئي أقل من المتاح للاسترداد");
  expect(calls).toHaveLength(0);
  await amount.fill("30");
  await expect
    .poll(() => amount.evaluate((input: HTMLInputElement) => input.validationMessage))
    .toBe("");
  await dialog
    .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
    .click();
  await expect(
    dialog.getByRole("status").filter({ hasText: "تم تسجيل الاسترداد" }),
  ).toBeAttached();
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toEqual({
    kind: "partial",
    amountMinor: 3000,
    reason: "استرداد جزئي",
    snapshot: "review-1",
  });
  await expect(dialog.locator(".callout")).toHaveCount(0);
  const history = dialog.locator(".reception-refund-history");
  await expect(history.locator("h3")).toHaveText("الاسترداد السابق");
  await expect(history.locator(".reception-refund-entry dt")).toHaveText([
    "المبلغ:",
    "نوع الاسترداد:",
    "السبب:",
  ]);
  await expect(history.locator(".reception-refund-entry")).toContainText(
    "استرداد جزئي",
  );
  await dialog.getByRole("button", { name: "استرداد آخر" }).click();
  await dialog.getByLabel("السبب", { exact: true }).fill("استرداد المتبقي");
  await dialog
    .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
    .click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].body.amountMinor).toBe(7000);
  expect(calls[1].key).not.toBe(calls[0].key);
});

test("unpaid rows and request-only staff cannot execute refunds", async ({
  page,
}) => {
  await fixture(page, "en", false);
  await page
    .locator("[data-queue] tbody tr")
    .first()
    .locator("summary")
    .click();
  await expect(
    page.getByRole("button", { name: "Refund", exact: true }),
  ).toBeDisabled();
  await page
    .locator("[data-queue] tbody tr")
    .first()
    .locator("summary")
    .click();
  await page.evaluate(() =>
    (window as any).refundPermissions([
      "queue.read",
      "appointments.read",
      "refunds.request",
    ]),
  );
  await expect(
    page.locator("[data-queue] details.reception-action-menu"),
  ).toHaveCount(0);
});

test("cancelled booking refund opens its own read-only dialog and executes directly", async ({
  page,
}) => {
  const calls = await fixture(page);
  await page
    .locator("[data-booking] tbody tr")
    .last()
    .locator("summary")
    .click();
  await page.getByRole("button", { name: "استرداد", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "استرداد", exact: true });
  await dialog
    .getByLabel("السبب", { exact: true })
    .fill("استرداد الحجز الملغى");
  await dialog
    .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
    .click();
  await expect(
    dialog.getByRole("status").filter({ hasText: "تم تسجيل الاسترداد" }),
  ).toBeAttached();
  expect(calls[0].path).toBe(
    "/api/v1/staff/reception/appointments/b-cancelled/refunds",
  );
  expect(calls[0].body.kind).toBe("full");
});

test("uncertain committed refund reopens and retries the same request even with zero balance", async ({
  page,
}) => {
  const calls = await fixture(page, "ar", true, ["*"], { abortFirst: true });
  await page
    .locator("[data-queue] tbody tr")
    .first()
    .locator("summary")
    .click();
  await page.getByRole("button", { name: "استرداد", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "استرداد", exact: true });
  await dialog.getByLabel("السبب", { exact: true }).fill("استرداد كامل");
  await dialog
    .getByRole("button", { name: "تسجيل الاسترداد", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "إعادة المحاولة بنفس الطلب" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "إغلاق", exact: true }).click();
  await page
    .locator("[data-queue] tbody tr")
    .first()
    .locator("summary")
    .click();
  await page.getByRole("button", { name: "استرداد", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "استرداد", exact: true });
  await dialog
    .getByRole("button", { name: "إعادة المحاولة بنفس الطلب" })
    .click();
  await expect(
    dialog.getByRole("status").filter({ hasText: "تم تسجيل الاسترداد" }),
  ).toBeAttached();
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
});

for (const [lang, width] of [
  ["ar", 1440],
  ["ar", 390],
  ["en", 390],
] as const) {
  test(`${lang} refund dialog fits ${width}px with real application styles`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, lang, true, ["*"], { visual: true });
    await page
      .locator("[data-queue] tbody tr")
      .first()
      .locator("summary")
      .click();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "استرداد" : "Refund",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog", {
      name: lang === "ar" ? "استرداد" : "Refund",
      exact: true,
    });
    await dialog
      .getByLabel(lang === "ar" ? "نوع الاسترداد" : "Refund Type")
      .selectOption("partial");
    await dialog
      .getByLabel(
        lang === "ar" ? "مبلغ الاسترداد بالجنيه" : "Refund Amount (EGP)",
      )
      .fill("30");
    const bounds = await dialog.boundingBox();
    await expect(dialog.locator("[data-refund-priority] dd")).toHaveText(
      lang === "ar" ? "عاجلة" : "Urgent",
    );
    await expect(dialog.locator("[data-refund-source]")).toHaveCount(0);
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
    const reason = await dialog
      .getByLabel(lang === "ar" ? "السبب" : "Reason", { exact: true })
      .boundingBox();
    expect(reason!.width).toBeGreaterThan(bounds!.width * 0.8);
    await expect(
      dialog.getByRole("button", {
        name: lang === "ar" ? "تسجيل الاسترداد" : "Record Refund",
        exact: true,
      }),
    ).toBeInViewport();
    await page.screenshot({
      path: testInfo.outputPath(`refund-${lang}-${width}.png`),
    });
  });
}
