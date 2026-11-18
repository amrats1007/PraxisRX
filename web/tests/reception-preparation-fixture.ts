import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
export const row = {
  id: "visit-a",
  kind: "visit",
  visitId: "visit-a",
  patientId: "source-child",
  patientNumber: "2468",
  canonicalPatientId: "canonical-child",
  canonicalPatientNumber: "1234",
  patientName: "Maya Synthetic",
  dob: "2020-01-01",
  version: 3,
  status: "waiting",
  slotAt: "2030-01-14T09:00:00Z",
  arrivedAt: "2030-01-14T09:00:00Z",
  operatingDay: "2030-01-14",
  queueOrder: 1,
  visitType: "exam",
  priority: "normal",
  source: "staff",
  notes: "",
  readiness: {
    paymentStatus: "outstanding",
    settled: false,
    hasPendingTransfer: true,
    preparationStatus: "not_started",
    payment: {
      chargeId: "charge-a",
      adjustedMinor: 2500,
      allocatedMinor: 0,
      outstandingMinor: 2500,
      settled: false,
    },
  },
};
export async function preparationFixture(
  page: Page,
  permissions = [
    "queue.read",
    "visits.intake",
    "visits.intake.create",
    "visits.manage",
    "results.capture",
    "payments.record",
  ],
  results: boolean | "clinical" = false,
) {
  const calls: { path: string; method: string; body: any; key: string }[] = [];
  let current: any = structuredClone(row);
  let chiefComplaint = "";
  let observations: Record<string, any> = {};
  await page.route("http://preparation.praxisrx.invalid/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: '<html><body><div id="root"></div></body></html>',
      });
    calls.push({
      path,
      method: req.method(),
      body: req.postData() ? req.postDataJSON() : undefined,
      key: req.headers()["idempotency-key"],
    });
    let data: any = [];
    if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    if (path.endsWith("/preferences"))
      data = {
        version: 1,
        layout: "queue",
        queueShare: 60,
        columns: ["name", "priority"],
        density: "comfortable",
        views: [],
      };
    if (path.endsWith("/day"))
      data = {
        day: "2030-01-14",
        serverNow: "2030-01-14T10:00:00Z",
        nextDayAt: "2030-01-14T22:00:00Z",
        rows: [current],
        counts: {
          waiting: 1,
          expected: 0,
          inRoom: 0,
          postConsultation: 0,
          previous: 0,
        },
        hasMore: false,
      };
    if (path.endsWith("/preparation"))
      data = {
        visit: current,
        intake: {
          version: current.version,
          chiefComplaint,
          observations,
          requirements: ["chiefComplaint"],
          fields: [
            { key: "weight", nameEn: "Weight", nameAr: "الوزن", unit: "kg" },
          ],
          observationHistory: [],
        },
        payment: current.readiness.payment,
      };
    if (path.endsWith("/observations")) {
      const body = req.postDataJSON();
      chiefComplaint = body.chiefComplaint;
      observations = body.observations;
      current = {
        ...current,
        version: current.version + 1,
        readiness: {
          ...current.readiness,
          preparationStatus: chiefComplaint ? "complete" : "incomplete",
        },
      };
      data = current;
    }
    if (path.endsWith("/room-entry"))
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: "visit_payment_incomplete",
            message: "Visit payment is incomplete",
          },
        },
      });
    if (path.endsWith("/register")) data = { status: "open", id: "register-a" };
    if (path.endsWith("/financial-summary")) data = {};
    return route.fulfill({ json: { data } });
  });
  await page.goto("http://preparation.praxisrx.invalid");
  await page.evaluate(() => {
    let n = 0;
    window.crypto.randomUUID ||= (() => "synthetic-prep-" + ++n) as any;
  });
  const code = buildSync({
    stdin: {
      contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {ReceptionDesk} from './src/reception-desk';import {Results,Clinical} from './src/clinical';import {AppContext} from './src/ui';import {ApplicationAccessProvider} from './src/application-access';import {dictionary} from './src/i18n';import {sanitizeReceptionDrafts} from './src/reception-state';const drafts={current:{}};function Fixture(){const [actor,setActor]=useState({id:'synthetic',portal:'staff',permissions:${JSON.stringify(permissions)}}),[refresh,setRefresh]=useState(0),[lang,setLang]=useState('en'),[workflow,setWorkflow]=useState({patientId:'source-child',patientName:'Maya Synthetic',visitId:'visit-a'});window.preparationLanguage=setLang;window.preparationRefresh=()=>setRefresh(x=>x+1);window.preparationPermissions=p=>{const a={...actor,permissions:p};sanitizeReceptionDrafts(drafts,a);setActor(a)};return <AppContext.Provider value={{actor,lang,t:k=>dictionary[lang][k]||k,online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},workflowContext:workflow,updateWorkflowContext:setWorkflow,changed:()=>setRefresh(x=>x+1),notify:(message,error)=>{(window.notifications||=[]).push({message,error:!!error})}}}><ApplicationAccessProvider><button onClick={()=>{const a={...actor,permissions:['queue.read']};sanitizeReceptionDrafts(drafts,a);setActor(a)}}>Revoke work</button>${results === "clinical" ? "<Clinical/>" : results ? "<Results/>" : '<ReceptionDesk clinic={{visitTypes:[{id:"exam",nameEn:"Examination",nameAr:"كشف",enabled:true,priceMinor:2500}],vitalFields:[{key:"weight",nameEn:"Weight",nameAr:"الوزن",unit:"kg"}]}}/>'}</ApplicationAccessProvider></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);window.preparationDrafts=drafts;`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    write: false,
  }).outputFiles[0].text;
  await page.addScriptTag({ content: code });
  return calls;
}
