import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {VisitPayments} from './src/visit-payments';
import {AppContext} from './src/ui';
import {dictionary} from './src/i18n';
const drafts={current:{}};
const original={id:'original-instapay',type:'instapay',label:'Original InstaPay',account:'clinic@instapay',enabled:true};
const wallet={id:'current-wallet',type:'wallet',label:'Current wallet',account:'01000000001',enabled:true};
function Fixture(){
  const [open,setOpen]=useState(true),[refresh,setRefresh]=useState(0),[changedConfig,setChangedConfig]=useState(false);
  const channels=changedConfig?(document.body.dataset.config==='disabled'?[{...original,enabled:false},wallet]:[wallet]):[original,wallet];
  const context={lang:'en',t:k=>dictionary.en[k]||k,actor:{id:'reception-owner',portal:'staff',permissions:['payments.record']},online:true,refresh,epochs:{},accessRevision:0,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>setRefresh(x=>x+1),notify:()=>{}};
  return <AppContext.Provider value={context}>
    <button onClick={()=>{setOpen(false);setChangedConfig(true)}}>Close and update payment preferences</button>
    <button onClick={()=>setOpen(true)}>Reopen payment preparation</button>
    {open&&<VisitPayments patientId="child-a" visitId="visit-a" draftKey="transfer-replay" clinic={{paymentChannels:channels}} preferredMethod={changedConfig?'later':'transfer'} preferredTransferType={changedConfig?'wallet':'instapay'} collapseAdministration/>}
  </AppContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

for (const config of ["disabled", "removed"]) {
  test(`unresolved transfer replays its original channel after that channel is ${config} and payment preferences change`, async ({
    page,
  }) => {
    const writes: { path: string; key: string; body: any }[] = [];
    await page.route(
      "https://transfer-replay.praxisrx.invalid/**",
      async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        if (!path.startsWith("/api/"))
          return route.fulfill({
            contentType: "text/html",
            body: `<html><body data-config="${config}"><div id="root"></div></body></html>`,
          });
        if (request.method() !== "GET") {
          writes.push({
            path,
            key: request.headers()["idempotency-key"],
            body: request.postDataJSON(),
          });
          if (writes.length === 1) return route.abort("failed");
          return route.fulfill({
            json: { data: { id: "report-a", status: "pending", version: 1 } },
          });
        }
        return route.fulfill({
          json: {
            data: path.endsWith("/register")
              ? { id: "register-a", status: "open" }
              : [],
          },
        });
      },
    );
    await page.goto("https://transfer-replay.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const report = page.locator("details").filter({
      has: page.locator("summary", { hasText: /^Report transfer$/ }),
    });
    await report.getByLabel("Amount (EGP)", { exact: true }).fill("25");
    await report
      .getByLabel("Payment channel", { exact: true })
      .selectOption("original-instapay");
    await report
      .getByLabel("Transfer reference", { exact: true })
      .fill("original-reference");
    await report
      .getByLabel("Transfer time", { exact: true })
      .fill("2030-01-15T11:00");
    await report
      .getByRole("button", { name: "Submit for verification", exact: true })
      .click();
    await expect(
      report.getByRole("button", { name: "Retry same request" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Close and update payment preferences" })
      .click();
    await page
      .getByRole("button", { name: "Reopen payment preparation" })
      .click();
    await expect(report).toHaveAttribute("open", "");
    const channel = report.getByLabel("Payment channel", { exact: true });
    await expect(channel).toBeDisabled();
    await expect(channel).toHaveValue("original-instapay");
    await expect(
      channel.locator('option[value="original-instapay"]'),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Record cash receipt", exact: true }),
    ).toHaveCount(0);
    await report.getByRole("button", { name: "Retry same request" }).click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0].key).toBeTruthy();
    expect(writes[0].body).toMatchObject({
      patientId: "child-a",
      visitId: "visit-a",
      channelId: "original-instapay",
      amountMinor: 2500,
      reference: "original-reference",
    });
    expect(
      writes.every((write) => write.path.endsWith("/transfer-reports")),
    ).toBe(true);
  });
}
