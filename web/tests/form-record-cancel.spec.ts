import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState,useRef} from 'react';import {createRoot} from 'react-dom/client';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';
import {PatientDemographics} from './src/patient-demographics';import {VaccinationSettings} from './src/vaccination-settings';import {FormRecordStateProvider} from './src/form-record-state';import {hasSavedSetting} from './src/saved-setting';
import {DataLockControl} from './src/data-lock';import {FormActionControlsProvider} from './src/form-action-controls';import {VaccineRevision} from './src/clinical-history';
const patient={id:'p',version:1,name:'Child',temporary:true,gender:'male',phone:'01000000001',contacts:JSON.stringify([{name:'Saved guardian',phone:'01000000002',relationship:'Parent',address:'Home'}])};
const values={_versions:{clinicalMasterData:3},clinicalMasterData:{vaccinationAdministrationFields:[{id:'vaccineName',nameAr:'التطعيم',nameEn:'Vaccine',type:'text',enabled:true}]}};
if(document.body.dataset.kind==='vaccinations-saved')values.clinicalMasterData.vaccinationSchedule={nameAr:'جدول',nameEn:'Schedule',rows:[{id:'dose',nameAr:'تطعيم محفوظ',nameEn:'Saved vaccine',doseAr:'أولى',doseEn:'First',targetAge:{years:0,months:2,days:0},enabled:true}]};
function Fixture(){const kind=document.body.dataset.kind;const[draft,setDraft]=useState(),[writes,setWrites]=useState([]);const recovered=useRef({...patient,name:'Recovered draft',phone:'01099999999',contacts:JSON.parse(patient.contacts)});const lock={state:{closed:kind==='closed',canClose:true,canOpen:true},busy:false,fetching:false,error:'',reload:()=>{},setClosed:async()=>{}};return <AppContext.Provider value={{lang:'en',t:k=>dictionary.en[k]||k,actor:{id:'editor',portal:'staff',permissions:['settings.create','settings.manage']},online:true,accessRevision:0,epochs:{},changed:()=>{},notify:()=>{}}}>
{kind.startsWith('patient')?<><output aria-label="Writes">{JSON.stringify(writes)}</output><PatientDemographics patient={patient} registrationLayout={kind==='patient'} draft={kind==='patient-recovered'?recovered.current:draft} onDraft={kind==='patient-recovered'?fields=>{recovered.current=fields}:setDraft} onSubmit={async value=>setWrites(v=>[...v,value])}/></>:kind==='legacy'?<VaccineRevision record={{id:'legacy',version:1,kind:'vaccination_history',body:{vaccineName:'Saved vaccine',administeredDate:'2026-10-20',doseStatus:'known',doseAmount:0.5,doseUnit:'ml'}}}/>:<FormRecordStateProvider value={{saved:hasSavedSetting(values,'clinicalMasterData','vaccinations'),closed:kind==='closed',cancel:()=>{}}}><FormActionControlsProvider value={<DataLockControl lock={lock}/>}><VaccinationSettings values={values} section={document.body.dataset.section}/></FormActionControlsProvider></FormRecordStateProvider>}
</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(
  page: import("@playwright/test").Page,
  kind: string,
  section = "administration",
) {
  await page.route("https://record-cancel.praxisrx.invalid/**", (route) =>
    route.request().url().includes("/api/")
      ? route.fulfill({ json: { data: [] } })
      : route.fulfill({
          contentType: "text/html",
          body: `<body data-kind="${kind}" data-section="${section}"><div id="root"></div></body>`,
        }),
  );
  await page.goto("https://record-cancel.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
}

test("cancel restores patient contact rows before the next save", async ({
  page,
}) => {
  await fixture(page, "patient");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .locator(".registration-contact-card input")
    .first()
    .fill("Cancelled guardian");
  await page
    .getByRole("button", { name: "Add Contact Person", exact: true })
    .click();
  await expect(page.locator(".registration-contact-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".registration-contact-card")).toHaveCount(1);
  await expect(
    page.locator(".registration-contact-card input").first(),
  ).toHaveValue("Saved guardian");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Save Patient", exact: true }).click();
  await expect(page.getByLabel("Writes", { exact: true })).toContainText(
    '"name":"Saved guardian"',
  );
  await expect(page.getByLabel("Writes", { exact: true })).not.toContainText(
    "Cancelled guardian",
  );
});

test("vaccination actions follow saved and new dose state independently of legacy administration fields", async ({
  page,
}) => {
  await fixture(page, "vaccinations-saved");
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add Dose", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  await fixture(page, "vaccinations");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Add Dose", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
});

test("cancel discards recovered uncontrolled patient fields", async ({
  page,
}) => {
  await fixture(page, "patient-recovered");
  await expect(page.locator('[name="name"]')).toHaveValue("Recovered draft");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator('[name="name"]')).toHaveValue("Child");
  await expect(page.locator('[name="phone"]')).toHaveValue("01000000001");
  await expect(page.locator('[name="name"]')).toBeDisabled();
});

test("closed vaccination settings keep Reopen on an empty schedule", async ({
  page,
}) => {
  await fixture(page, "closed");
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
});

test("legacy vaccination cancellation restores the saved dose state", async ({
  page,
}) => {
  await fixture(page, "legacy");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="doseStatus"]').selectOption("unknown");
  await expect(page.locator('[name="doseAmount"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator('[name="doseStatus"]')).toHaveValue("known");
  await expect(page.locator('[name="doseAmount"]')).toHaveValue("0.5");
});
