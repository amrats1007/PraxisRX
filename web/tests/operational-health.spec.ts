import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{OperationalHealth}from'./src/administration/operational-health';import{AppContext}from'./src/shared/ui';import{setCSRF}from'./src/shared/api';
const config=window.operationalFixture;setCSRF('test');function Fixture(){const[ack,setAck]=useState(false);const unknown={state:'unknown',code:'not_measured'};const readiness={storage:{volumeProtection:unknown,serviceIdentity:unknown,environmentQualification:unknown},local:unknown,siteCopy:{...unknown,siteLossSurvival:unknown},cloud:{state:'disabled'},rpo:{...unknown,targetSeconds:900},rto:{...unknown,targetSeconds:7200}};const incident={code:'backup_failed',severity:'critical',ownerRole:'clinic-administrator',firstSeen:new Date().toISOString(),occurrences:3,escalatesAfterSeconds:3600,...(ack?{acknowledgedAt:new Date().toISOString(),acknowledgedBy:'operator',assigneeId:'operator'}:{})};return <AppContext.Provider value={{lang:config.lang,t:k=>k,actor:{id:'operator',portal:'staff',permissions:['*']},online:true,notify:()=>{},changed:()=>{}}}><OperationalHealth readiness={readiness} incidents={[incident]} reload={()=>setAck(true)} stale={false}/></AppContext.Provider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

for (const lang of ["ar", "en"] as const) {
  test(`${lang} acknowledgement records the observed occurrence without clearing the operational fault`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const sent: unknown[] = [];
    await page.route("https://operations.praxisrx.invalid/**", (route) => {
      if (route.request().url().includes("/api/v1/")) {
        sent.push(route.request().postDataJSON());
        return route.fulfill({ json: { data: { acknowledged: true } } });
      }
      return route.fulfill({
        contentType: "text/html",
        body: "<div id='root'></div>",
      });
    });
    await page.goto("https://operations.praxisrx.invalid/");
    await page.evaluate(
      (value) => ((window as any).operationalFixture = { lang: value }),
      lang,
    );
    await page.addScriptTag({ content: script });
    await expect(
      page.getByText(ar ? "قياس زمن التعافي RTO" : "Measured RTO", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(ar ? "غير معروف" : "Unknown", { exact: true }).first(),
    ).toBeVisible();
    const action = page.getByRole("button", {
      name: ar
        ? "أتولى متابعة هذه الحالة"
        : "Take Responsibility for Follow-Up",
      exact: true,
    });
    await action.click();
    await expect(
      page.getByText(
        ar
          ? "تم الإقرار بالمتابعة؛ ما زال السبب قائمًا."
          : "Follow-up acknowledged; the cause remains active.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(action).toHaveCount(0);
    expect(sent).toEqual([{ occurrences: 3 }]);
    await expect(page.getByText("operator", { exact: true })).toBeVisible();
  });
}
