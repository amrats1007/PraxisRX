import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

test.use({ serviceWorkers: "block" });
const rootKey = "registration:new";
const allocationKey = rootKey + ":allocate:receipt-a";
const registerKey = rootKey + ":register";
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RegistrationDialog} from './src/registration/registration-dialog';
import {AppContext} from './src/shared/ui';
import {dictionary} from './src/shared/i18n';
const key=document.body.dataset.preselected==='true'?'registration:patient:child-a':'registration:new',childKey=key+':allocate:receipt-a';
const preselectedPatient=document.body.dataset.preselected==='true'?{id:'child-a',name:'Synthetic child',dob:'2020-01-01',phone:'01000000001'}:undefined;
const attempt=(path,body,result,status='confirmed')=>({path,method:'POST',body,result,status,idempotencyKey:path+'-original-key'});
const hold={id:'hold-a',patientId:'child-a',paymentPatientId:'child-a',paymentId:'receipt-a',appointmentId:'appointment-a',paymentVisitId:'',visitId:'',state:'held',amountMinor:2500,version:1,appointmentStatus:'scheduled',appointmentVersion:1};
const drafts={current:{
  [key]:{key,context:{patientId:'child-a',patientName:'Synthetic child',appointmentId:'appointment-a'},completedStages:['appointment.book','payment.record'],versions:{},sections:{booking:{visitType:'exam',startAt:'2030-01-15T09:00:00Z',paymentMode:'cash'}},attempts:{
    'appointment.book':attempt('/staff/appointments',{patientId:'child-a',visitType:'exam',priority:'normal',startAt:'2030-01-15T09:00:00Z'},{id:'appointment-a',version:1}),
    'payment.record':attempt('/staff/payments/cash',{patientId:'child-a',amountMinor:2500},{id:'receipt-a',patientId:'child-a',amountMinor:2500})
  }},
  [childKey]:{key:childKey,context:{patientId:'child-a',appointmentId:'appointment-a'},completedStages:[],versions:{},sections:{allocation:{amount:'25',reason:'Original booking advance'}},attempts:{'payment.allocate':attempt('/staff/appointments/appointment-a/advance-payments',{paymentId:'receipt-a',amountMinor:2500},hold,document.body.dataset.scenario==='uncertain'?'uncertain':'confirmed')}},
  [key+':register']:{key:key+':register',context:{},completedStages:['register.manage'],versions:{},sections:{},attempts:{'register.manage':attempt('/staff/register/open',{openingMinor:0},{id:'register-a',status:'open'})}},
  'registration:newer:register':{key:'registration:newer:register',context:{patientId:'unrelated-child'},completedStages:[],versions:{},sections:{},attempts:{}}
}};
if(document.body.dataset.inline==='true'){
  delete drafts.current[key].attempts['payment.record'];
  drafts.current[key].completedStages=['appointment.book'];
}
window.cleanupDrafts=drafts;
function Fixture(){
  const [open,setOpen]=useState(true),[pending,setPending]=useState(false),[refresh,setRefresh]=useState(0),[saved,setSaved]=useState(null);
  const context={lang:'en',t:k=>dictionary.en[k]||k,actor:{id:'reception-owner',portal:'staff',permissions:['*']},online:true,refresh,epochs:{},accessRevision:0,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:pending,changed:()=>setRefresh(x=>x+1),notify:()=>{}};
  return <AppContext.Provider value={context}>
    <button onClick={()=>setPending(true)}>Begin access refresh</button>
    <button onClick={()=>setOpen(true)}>Reopen registration</button>
    <output aria-label="Saved context">{saved?JSON.stringify(saved):''}</output>
    {open&&<RegistrationDialog patient={preselectedPatient} clinic={{visitTypes:[{id:'exam',nameEn:'Examination',enabled:true,priceMinor:2500}]}} initialMode="booking" onClose={()=>setOpen(false)} onSaved={value=>{setSaved(value);setOpen(false)}}/>}
  </AppContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(
  page: Page,
  scenario: "uncertain" | "confirmed",
  inline = false,
  preselected = false,
) {
  const writes: string[] = [];
  await page.route(
    "https://create-cleanup.praxisrx.invalid/**",
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html><body data-scenario="${scenario}" data-inline="${inline}" data-preselected="${preselected}"><div id="root"></div></body></html>`,
        });
      if (request.method() !== "GET")
        writes.push(request.method() + " " + path);
      let data: any = [];
      if (path.endsWith("/holidays/availability"))
        return route.fulfill({
          json: {
            data: allAllowedHolidayAvailability(
              new URL(request.url()),
              "2026-10-23",
            ),
          },
        });
      if (path.endsWith("/patients/child-a"))
        data = {
          id: "child-a",
          name: "Synthetic child",
          dob: "2020-01-01",
          phone: "01000000001",
          version: 1,
        };
      const otherPatient = {
        id: "child-b",
        name: "Second synthetic child",
        dob: "2023-02-02",
        phone: "01000000002",
        version: 1,
      };
      if (path.endsWith("/patients")) data = [otherPatient];
      if (path.endsWith("/patients/child-b")) data = otherPatient;
      if (path.endsWith("/register"))
        data = { id: "register-a", status: "open" };
      if (path.endsWith("/allocations"))
        data = {
          paymentId: "receipt-a",
          unallocatedMinor: 2500,
          allocations: [],
        };
      if (path.endsWith("/appointments"))
        data = [
          {
            id: "appointment-a",
            appointmentFunding: { outstandingMinor: 2500 },
          },
        ];
      if (path.endsWith("/payments"))
        data = [
          {
            id: "receipt-a",
            patientId: "child-a",
            amountMinor: 2500,
            method: "cash",
          },
        ];
      if (path.endsWith("/advance-payments"))
        data = [
          {
            id: "hold-a",
            patientId: "child-a",
            paymentPatientId: "child-a",
            paymentId: "receipt-a",
            appointmentId: "appointment-a",
            state: "held",
            amountMinor: 2500,
            version: 1,
            appointmentStatus: "scheduled",
            appointmentVersion: 1,
          },
        ];
      return route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://create-cleanup.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  await expect(page.getByRole("dialog")).toBeVisible();
  return writes;
}

test("Done retains the booking and receipt context required to replay an unresolved child allocation", async ({
  page,
}) => {
  const writes = await fixture(page, "uncertain");
  await expect(
    page.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  const before = await page.evaluate(() =>
    JSON.parse(JSON.stringify((window as any).cleanupDrafts.current)),
  );
  const done = page.getByRole("button", { name: "Done", exact: true });
  if (await done.isEnabled()) await done.click();
  const after = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(after[rootKey]).toEqual(before[rootKey]);
  expect(after[allocationKey]).toEqual(before[allocationKey]);
  if (!(await page.getByRole("dialog").isVisible()))
    await page
      .getByRole("button", { name: "Reopen registration", exact: true })
      .click();
  await expect(
    page.getByRole("heading", { name: "Synthetic child", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("access refresh disables Done without publishing context or deleting the registered draft", async ({
  page,
}) => {
  const writes = await fixture(page, "confirmed");
  await page
    .getByRole("button", { name: "Begin access refresh", exact: true })
    .evaluate((button: HTMLButtonElement) => button.click());
  const done = page.getByRole("button", { name: "Done", exact: true });
  await expect.soft(done).toBeDisabled();
  await done.evaluate((button: HTMLButtonElement) => button.click());
  await expect
    .soft(page.getByLabel("Saved context", { exact: true }))
    .toBeEmpty();
  const retained = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(retained[rootKey]?.context).toMatchObject({
    patientId: "child-a",
    appointmentId: "appointment-a",
  });
  expect(retained[allocationKey]).toBeDefined();
  expect(writes).toEqual([]);
});

test("clean completion removes the root and completed child drafts together while retaining a different registration", async ({
  page,
}) => {
  const writes = await fixture(page, "confirmed");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByLabel("Saved context", { exact: true })).toContainText(
    '"appointmentId":"appointment-a"',
  );
  const remaining = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(remaining[rootKey]).toBeUndefined();
  expect(remaining[allocationKey]).toBeUndefined();
  expect(remaining[registerKey]).toBeUndefined();
  expect(remaining["registration:newer:register"]?.context.patientId).toBe(
    "unrelated-child",
  );
  expect(writes).toEqual([]);
});

test("inline another registration cannot discard an unresolved child payment allocation", async ({
  page,
}) => {
  const writes = await fixture(page, "uncertain", true);
  await expect(
    page.getByRole("heading", { name: "Synthetic child", exact: true }),
  ).toBeVisible();
  const before = await page.evaluate(() =>
    structuredClone((window as any).cleanupDrafts.current),
  );
  await expect(
    page.getByRole("button", {
      name: "Register Another Visit / Booking",
      exact: true,
    }),
  ).toHaveCount(0);
  const after = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(after[rootKey]).toEqual(before[rootKey]);
  expect(after[allocationKey]).toEqual(before[allocationKey]);
  expect(after[allocationKey].attempts["payment.allocate"].status).toBe(
    "uncertain",
  );
  expect(after["registration:newer:register"]).toEqual(
    before["registration:newer:register"],
  );
  expect(writes).toEqual([]);
});

test("inline another registration clears the resolved identity and child drafts while retaining a different registration", async ({
  page,
}) => {
  const writes = await fixture(page, "confirmed", true);
  await page
    .getByRole("button", {
      name: "Register Another Visit / Booking",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".reception-registration-identity")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel("Saved context", { exact: true })).toBeEmpty();
  const remaining = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(remaining[rootKey].context).toEqual({});
  expect(remaining[rootKey].attempts).toEqual({});
  expect(remaining[rootKey].completedStages).toEqual([]);
  expect(remaining[rootKey].sections).toEqual({});
  expect(remaining[allocationKey]).toBeUndefined();
  expect(remaining[registerKey]).toBeUndefined();
  expect(remaining["registration:newer:register"]?.context.patientId).toBe(
    "unrelated-child",
  );
  expect(writes).toEqual([]);
});

test("inline another registration rechecks child payment state changed since the last render", async ({
  page,
}) => {
  const writes = await fixture(page, "confirmed", true);
  await page.waitForLoadState("networkidle");
  const another = page.getByRole("button", {
    name: "Register Another Visit / Booking",
    exact: true,
  });
  await expect(another).toBeVisible();
  const before = await page.evaluate((allocation) => {
    const drafts = (window as any).cleanupDrafts.current;
    drafts[allocation].attempts["payment.allocate"].status = "uncertain";
    return structuredClone(drafts);
  }, allocationKey);
  await another.click();
  await expect(page.locator(".reception-registration-identity")).toBeVisible();
  const after = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(after[rootKey]).toEqual(before[rootKey]);
  expect(after[allocationKey]).toEqual(before[allocationKey]);
  expect(after["registration:newer:register"]).toEqual(
    before["registration:newer:register"],
  );
  expect(writes).toEqual([]);
});

test("reopening an unfinished next registration shows the selected patient's identity instead of the original patient prop", async ({
  page,
}) => {
  const writes = await fixture(page, "confirmed", true, true);
  await page
    .getByRole("button", {
      name: "Register Another Visit / Booking",
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", { name: "Search Patient", exact: true })
    .fill("Second synthetic child");
  await page
    .getByRole("option")
    .filter({ hasText: "Second synthetic child" })
    .click();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Reopen registration", exact: true })
    .click();
  const identity = page.locator(".reception-registration-identity");
  await expect(
    identity.getByRole("heading", {
      name: "Second synthetic child",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    identity.getByText("01000000002", { exact: true }),
  ).toBeVisible();
  await expect(identity.getByText("2023-02-02", { exact: true })).toBeVisible();
  await expect(identity.getByText("01000000001", { exact: true })).toHaveCount(
    0,
  );
  const remaining = await page.evaluate(
    () => (window as any).cleanupDrafts.current,
  );
  expect(remaining["registration:patient:child-a"].context).toEqual({
    patientId: "child-b",
    patientName: "Second synthetic child",
  });
  expect(writes).toEqual([]);
});
