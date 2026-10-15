import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RegistrationDialog} from './src/registration-dialog';
import {AppContext} from './src/ui';
import {dictionary} from './src/i18n';
const drafts={current:{}};
const patient={id:'child-a',name:'Synthetic child',dob:'2022-02-15',gender:'female',phone:'01000000001',version:1};
const clinic={visitTypes:[{id:'exam',nameAr:'كشف',nameEn:'Examination',enabled:true,priceMinor:2500}],paymentChannels:[
  {id:'instapay-1',type:'instapay',label:'Clinic InstaPay',account:'clinic@instapay',enabled:true},
  {id:'wallet-1',type:'wallet',label:'Clinic wallet',account:'01000000001',enabled:true},
  {id:'bank-1',type:'bank_transfer',label:'Clinic bank',account:'123456789',enabled:true},
  {id:'disabled-instapay',type:'instapay',label:'Disabled InstaPay',account:'old@instapay',enabled:false}
]};
function Fixture(){
  const lang=document.body.dataset.lang;
  const [open,setOpen]=useState(false),[mode,setMode]=useState('arrival'),[newPatient,setNewPatient]=useState(false),[saved,setSaved]=useState(null);
  const actor={id:'synthetic-reception',portal:'staff',permissions:['*']};
  const context={lang,t:k=>dictionary[lang][k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>{},notify:()=>{}};
  window.seedUnknownGender=()=>{drafts.current['registration:patient-only:create']={key:'registration:patient-only:create',context:{},completedStages:[],versions:{},attempts:{},sections:{patient:{name:'Synthetic new child',dob:'2023-02-15',phone:'01000000002',gender:'unknown'}}}};
  window.seedLateReason=()=>{drafts.current['registration:patient:child-a']={key:'registration:patient:child-a',context:{patientId:patient.id,patientName:patient.name},completedStages:[],versions:{},attempts:{},sections:{arrival:{lateArrivalReason:'Stale reason from the former form'}}}};
  return <AppContext.Provider value={context}>
    <button onClick={()=>{setNewPatient(false);setMode('arrival');setOpen(true)}}>Open arrival</button>
    <button onClick={()=>{setNewPatient(false);setMode('booking');setOpen(true)}}>Open booking</button>
    <button onClick={()=>{setNewPatient(true);setMode('arrival');setOpen(true)}}>Open patient registration</button>
    <output aria-label="Saved context">{saved?JSON.stringify(saved):''}</output>
    {open&&<RegistrationDialog clinic={clinic} patient={newPatient?undefined:patient} newPatient={newPatient} patientOnly={newPatient} initialMode={mode} onClose={()=>setOpen(false)} onSaved={value=>{setSaved(value);setOpen(false)}}/>}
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

async function fixture(page: Page, lang: "ar" | "en" = "en") {
  const writes: { path: string; body: any; key: string }[] = [];
  const requests: string[] = [];
  const reports: any[] = [];
  await page.clock.install({ time: new Date("2030-01-15T09:00:00Z") });
  await page.route(
    "https://payment-options.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}"><body data-lang="${lang}"><div id="root"></div></body></html>`,
        });
      requests.push(req.method() + " " + path);
      if (req.method() !== "GET") {
        const body = req.postDataJSON();
        writes.push({ path, body, key: req.headers()["idempotency-key"] });
        let data: any = {
          ...body,
          id: "visit-created",
          version: 1,
          queueOrder: 1,
        };
        if (path.endsWith("/patients"))
          data = { ...body, id: "patient-created", version: 1 };
        if (path.endsWith("/appointments"))
          data = { ...body, id: "booking-created", version: 1 };
        if (path.endsWith("/transfer-reports")) {
          data = {
            ...body,
            id: "report-created",
            status: "pending",
            version: 1,
          };
          reports.push(data);
        }
        return route.fulfill({ json: { data } });
      }
      let data: any = [];
      if (path.endsWith("/reception/day"))
        data = { day: "2030-01-15", rows: [] };
      if (path.endsWith("/slots"))
        data = [{ startAt: "2030-01-15T09:00:00Z", priceMinor: 2500 }];
      if (path.endsWith("/workflow-settings")) data = {};
      if (path.endsWith("/register"))
        data = { id: "register-open", status: "open" };
      if (path.endsWith("/transfer-reports")) data = reports;
      await route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://payment-options.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return { writes, requests };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} registration payment choices separate cash and transfer subtype`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await page
      .getByRole("button", { name: "Open arrival", exact: true })
      .click();
    const payment = page.getByRole("combobox", {
      name: lang === "ar" ? "تسجيل الدفع" : "Payment treatment",
      exact: true,
    });
    await expect(payment).toHaveValue("later");
    await expect(payment.locator("option")).toHaveText(
      lang === "ar"
        ? ["غير مدفوع", "كاش", "تحويل"]
        : ["Unpaid", "Cash", "Transfer"],
    );
    const transfer = page.getByRole("combobox", {
      name: lang === "ar" ? "نوع التحويل" : "Transfer type",
      exact: true,
    });
    await expect(transfer).toHaveCount(0);
    await payment.selectOption("transfer");
    await expect(transfer).toBeVisible();
    await expect(transfer.locator('option[value="instapay"]')).toHaveText(
      lang === "ar" ? "انستاباى" : "InstaPay",
    );
    await expect(transfer.locator('option[value="wallet"]')).toHaveText(
      lang === "ar" ? "محفظة الكترونية" : "Electronic wallet",
    );
    await payment.selectOption("cash");
    await expect(transfer).toHaveCount(0);
    expect(f.writes).toHaveLength(0);
  });

for (const mode of ["arrival", "booking"] as const)
  test(`deferred ${mode} registration creates no payment or transfer side effects`, async ({
    page,
  }) => {
    const f = await fixture(page);
    await page
      .getByRole("button", {
        name: mode === "arrival" ? "Open arrival" : "Open booking",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Payment treatment", exact: true }),
    ).toHaveValue("later");
    if (mode === "booking")
      await page
        .getByRole("combobox", { name: "Appointment time", exact: true })
        .selectOption("2030-01-15T09:00:00Z");
    await page
      .getByRole("button", {
        name: mode === "arrival" ? "Register in waiting" : "Confirm booking",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes.map((write) => write.path)).toEqual([
      mode === "arrival"
        ? "/api/v1/staff/visits"
        : "/api/v1/staff/appointments",
    ]);
    expect(
      f.requests.some((request) =>
        /payments|transfer-reports|\/register(?:\/|$)|\/room-entry/.test(
          request,
        ),
      ),
    ).toBe(false);
  });

test("selecting cash opens receipt preparation without automatically recording money", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Open arrival", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Payment treatment", exact: true })
    .selectOption("cash");
  await page
    .getByRole("button", { name: "Register in waiting", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Record cash receipt", exact: true }),
  ).toBeVisible();
  expect(f.writes.map((write) => write.path)).toEqual(["/api/v1/staff/visits"]);
});

for (const type of ["instapay", "wallet"] as const)
  test(`${type} registration carries the selected transfer subtype to its configured payment channel`, async ({
    page,
  }) => {
    const f = await fixture(page);
    await page
      .getByRole("button", { name: "Open arrival", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Payment treatment", exact: true })
      .selectOption("transfer");
    await page
      .getByRole("combobox", { name: "Transfer type", exact: true })
      .selectOption(type);
    await page
      .getByRole("button", { name: "Register in waiting", exact: true })
      .click();
    const channel = page.getByRole("combobox", {
      name: "Payment channel",
      exact: true,
    });
    await expect(channel).toBeVisible();
    expect(
      await channel
        .locator("option")
        .evaluateAll((options) =>
          options
            .map((option) => (option as HTMLOptionElement).value)
            .filter(Boolean),
        ),
    ).toEqual([type + "-1"]);
    await channel.selectOption(type + "-1");
    expect(f.writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/visits",
    ]);
    const report = page.locator("form").filter({ has: channel });
    await report
      .getByLabel("Transfer reference", { exact: true })
      .fill("Synthetic " + type + " reference");
    await report
      .getByLabel("Transfer time", { exact: true })
      .fill("2030-01-15T11:00");
    await report
      .getByRole("button", { name: "Submit for verification", exact: true })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((write) => write.path.endsWith("/transfer-reports"))
            .length,
      )
      .toBe(1);
    expect(
      f.writes.find((write) => write.path.endsWith("/transfer-reports"))?.body,
    ).toMatchObject({
      patientId: "child-a",
      visitId: "visit-created",
      channelId: type + "-1",
      amountMinor: 2500,
    });
    expect(
      f.writes.some((write) =>
        /\/payments\/cash|\/verify$|\/room-entry$/.test(write.path),
      ),
    ).toBe(false);
  });

test("registration gender requires an explicit male or female choice even for a stale unknown draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.evaluate(() => (window as any).seedUnknownGender());
  await page
    .getByRole("button", { name: "Open patient registration", exact: true })
    .click();
  const gender = page.getByRole("combobox", { name: "Gender", exact: true });
  await expect(gender).toHaveAttribute("required", "");
  await expect(gender).toHaveValue("");
  expect(
    await gender
      .locator("option")
      .evaluateAll((options) =>
        options
          .map((option) => (option as HTMLOptionElement).value)
          .filter(Boolean),
      ),
  ).toEqual(["male", "female"]);
  await page.getByRole("button", { name: "Save patient", exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await gender.selectOption("female");
  await page.getByRole("button", { name: "Save patient", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.writes[0].body.gender).toBe("female");
});

test("registration omits a late-arrival field and discards a reason retained by an old draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.evaluate(() => (window as any).seedLateReason());
  await page.getByRole("button", { name: "Open arrival", exact: true }).click();
  await expect(
    page.getByLabel("Late arrival reason", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".registration-late-arrival")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Register in waiting", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.writes[0].path).toBe("/api/v1/staff/visits");
  expect(f.writes[0].body).not.toHaveProperty("lateArrivalReason");
});
