import { expect, test, type Locator, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block", timezoneId: "America/Los_Angeles" });

const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {RegistrationDialog} from './src/registration/registration-dialog';import {AppContext} from './src/shared/ui';import {dictionary} from './src/shared/i18n';
const drafts={current:{}};function Fixture(){const lang=document.body.dataset.lang;const [open,setOpen]=useState(false);const actor={id:'age-registration',portal:'staff',permissions:['patients.register']};return <AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>{},notify:()=>{}}}><button onClick={()=>setOpen(true)}>Open registration</button>{open&&<RegistrationDialog clinic={{}} newPatient patientOnly initialMode="arrival" onClose={()=>setOpen(false)} onSaved={()=>setOpen(false)}/>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);window.ageRegistrationDrafts=drafts;`,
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
  options: {
    lang?: "ar" | "en";
    now?: string;
    uncertain?: boolean;
  } = {},
) {
  const writes: { path: string; body: any; key: string }[] = [];
  const patients = new Map<string, any>();
  await page.clock.install({
    time: new Date(options.now || "2030-01-15T09:00:00Z"),
  });
  await page.route("https://patient-age.praxisrx.invalid/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html lang="${options.lang || "en"}"><body data-lang="${options.lang || "en"}"><div id="root"></div></body></html>`,
      });
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      const key = req.headers()["idempotency-key"];
      writes.push({ path, body, key });
      if (path.endsWith("/patients")) {
        if (!patients.has(key))
          patients.set(key, {
            ...body,
            id: "patient-age-created",
            patientNumber: "1234",
            dob: body.dob || "2027-10-11",
            dobEstimated: !!body.age || !!body.dobEstimated,
            version: 1,
          });
        if (options.uncertain && writes.length === 1)
          return route.abort("failed");
        return route.fulfill({ json: { data: patients.get(key) } });
      }
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto("https://patient-age.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  await page.getByRole("button", { name: "Open registration" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return { dialog, writes, patients };
}

async function fillIdentity(dialog: Locator) {
  await dialog.locator('[name="name"]').fill("Synthetic age patient");
  await dialog
    .locator('input[type="radio"][name="gender"][value="male"]')
    .check();
  await dialog.locator('[data-phone-name="phone"]').fill("01000000001");
}

async function savePatient(dialog: Locator, lang: "ar" | "en" = "en") {
  await dialog
    .getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    })
    .click();
}

async function chooseAge(dialog: Locator, lang: "ar" | "en" = "en") {
  const choice = dialog.getByRole("radio", {
    name: lang === "ar" ? "إدخال السن" : "Enter Age",
    exact: true,
  });
  await expect(choice).toBeVisible();
  await choice.check();
}

test("registration accepts age in years months and days without requiring a birth date", async ({
  page,
}) => {
  const f = await fixture(page);
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Years", { exact: true }).fill("2");
  await f.dialog.getByLabel("Months", { exact: true }).fill("3");
  await f.dialog.getByLabel("Days", { exact: true }).fill("4");
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].path).toBe("/api/v1/staff/patients");
  expect(f.writes[0].body).toMatchObject({
    dob: "",
    age: { years: 2, months: 3, days: 4, asOf: "2030-01-15" },
    dobEstimated: true,
  });
  expect(f.writes[0].key).toBeTruthy();
});

test("Arabic age entry has distinct accessible choices and submits structured age", async ({
  page,
}) => {
  const f = await fixture(page, { lang: "ar" });
  // Age is the default birth entry mode for new patients.
  await expect(
    f.dialog.getByRole("radio", { name: "إدخال السن", exact: true }),
  ).toBeChecked();
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog, "ar");
  await f.dialog.getByLabel("السنوات", { exact: true }).fill("1");
  await f.dialog.getByLabel("الشهور", { exact: true }).fill("2");
  await f.dialog.getByLabel("الأيام", { exact: true }).fill("3");
  await savePatient(f.dialog, "ar");
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    dob: "",
    age: { years: 1, months: 2, days: 3, asOf: "2030-01-15" },
    dobEstimated: true,
  });
});

test("switching between age and date preserves entries while submitting only the active birth date", async ({
  page,
}) => {
  const f = await fixture(page);
  await fillIdentity(f.dialog);
  const useDate = f.dialog.getByRole("radio", {
    name: "Use Date of Birth",
    exact: true,
  });
  await expect(useDate).toBeChecked();
  await f.dialog
    .getByLabel("Date of Birth", { exact: true })
    .fill("2020-02-29");
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Years", { exact: true }).fill("4");
  await f.dialog.getByLabel("Months", { exact: true }).fill("5");
  await f.dialog.getByLabel("Days", { exact: true }).fill("6");
  await useDate.check();
  await expect(
    f.dialog.getByLabel("Date of Birth", { exact: true }),
  ).toHaveValue("2020-02-29");
  await chooseAge(f.dialog);
  await expect(f.dialog.getByLabel("Years", { exact: true })).toHaveValue("4");
  await expect(f.dialog.getByLabel("Months", { exact: true })).toHaveValue("5");
  await expect(f.dialog.getByLabel("Days", { exact: true })).toHaveValue("6");
  await useDate.check();
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body).toMatchObject({
    dob: "2020-02-29",
    dobEstimated: false,
  });
  expect(f.writes[0].body).not.toHaveProperty("age");
});

test("age mode does not submit a previously entered birth date", async ({
  page,
}) => {
  const f = await fixture(page);
  await fillIdentity(f.dialog);
  await f.dialog
    .getByLabel("Date of Birth", { exact: true })
    .fill("2020-02-29");
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Months", { exact: true }).fill("3");
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes[0].body).toMatchObject({
    dob: "",
    age: { years: 0, months: 3, days: 0, asOf: "2030-01-15" },
    dobEstimated: true,
  });
});

for (const [field, value] of [
  ["Days", "0"],
  ["Days", "15"],
  ["Months", "3"],
] as const)
  test(`infant registration accepts explicit ${value} ${field.toLowerCase()} without requiring years`, async ({
    page,
  }) => {
    const f = await fixture(page);
    await fillIdentity(f.dialog);
    await chooseAge(f.dialog);
    await f.dialog.getByLabel(field, { exact: true }).fill(value);
    await savePatient(f.dialog);
    await expect(f.dialog).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body.age).toEqual({
      years: 0,
      months: field === "Months" ? Number(value) : 0,
      days: field === "Days" ? Number(value) : 0,
      asOf: "2030-01-15",
    });
  });

test("age validation rejects blank negative and fractional values and allows correction", async ({
  page,
}) => {
  const f = await fixture(page);
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog);
  await savePatient(f.dialog);
  await expect(f.dialog).toBeVisible();
  expect(f.writes).toEqual([]);
  const months = f.dialog.getByLabel("Months", { exact: true });
  for (const value of ["-1", "1.5"]) {
    await months.fill(value);
    await savePatient(f.dialog);
    await expect(f.dialog).toBeVisible();
    expect(f.writes).toEqual([]);
  }
  await months.fill("2");
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body.age.months).toBe(2);
});

test("age reference uses Cairo's calendar day across the UTC and browser date boundary", async ({
  page,
}) => {
  const f = await fixture(page, { now: "2026-10-15T21:30:00Z" });
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Days", { exact: true }).fill("1");
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes[0].body.age.asOf).toBe("2026-10-16");
});

test("closing and reopening an age registration preserves its mode infant age and Cairo reference date", async ({
  page,
}) => {
  const f = await fixture(page, { now: "2026-10-15T20:59:00Z" });
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Months", { exact: true }).fill("2");
  await f.dialog.getByLabel("Days", { exact: true }).fill("7");
  await f.dialog.press("Escape");
  await page.clock.setFixedTime(new Date("2026-10-15T21:02:00Z"));
  await page.getByRole("button", { name: "Open registration" }).click();
  await expect(
    f.dialog.getByRole("radio", { name: "Enter Age", exact: true }),
  ).toBeChecked();
  await expect(f.dialog.getByLabel("Months", { exact: true })).toHaveValue("2");
  await expect(f.dialog.getByLabel("Days", { exact: true })).toHaveValue("7");
  await expect(f.dialog.locator('[name="name"]')).toHaveValue(
    "Synthetic age patient",
  );
  expect(f.writes).toEqual([]);
  await savePatient(f.dialog);
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes[0].body.age).toEqual({
    years: 0,
    months: 2,
    days: 7,
    asOf: "2026-10-15",
  });
});

test("uncertain age registration retries its frozen body and key after Cairo midnight", async ({
  page,
}) => {
  const f = await fixture(page, {
    now: "2026-10-15T20:59:00Z",
    uncertain: true,
  });
  await fillIdentity(f.dialog);
  await chooseAge(f.dialog);
  await f.dialog.getByLabel("Days", { exact: true }).fill("15");
  await savePatient(f.dialog);
  await expect(
    f.dialog.getByText(
      "The save outcome is uncertain. Replay the same request before editing.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(f.writes).toHaveLength(1);
  expect(f.writes[0].body.age.asOf).toBe("2026-10-15");
  await f.dialog.press("Escape");
  await page.clock.setFixedTime(new Date("2026-10-15T21:02:00Z"));
  await page.getByRole("button", { name: "Open registration" }).click();
  await expect(
    f.dialog.getByRole("radio", { name: "Enter Age", exact: true }),
  ).toBeDisabled();
  await expect(
    f.dialog.getByRole("radio", { name: "Use Date of Birth", exact: true }),
  ).toBeDisabled();
  await expect(f.dialog.getByLabel("Days", { exact: true })).toHaveValue("15");
  await f.dialog
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(f.dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(2);
  expect(f.writes[1]).toEqual(f.writes[0]);
  expect(f.patients.size).toBe(1);
});

test("shared patient editor preserves estimated birth dates on unrelated edits and submits explicit age corrections", async ({
  page,
}) => {
  const writes: { path: string; body: any }[] = [];
  await page.clock.install({ time: new Date("2030-01-15T09:00:00Z") });
  await page.route(
    "https://patient-age-edit.praxisrx.invalid/**",
    async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: '<html><body><div id="root"></div></body></html>',
        });
      if (req.method() === "PUT") {
        const body = req.postDataJSON();
        writes.push({ path, body });
        return route.fulfill({
          json: {
            data: {
              ...body,
              id: "estimated-child",
              dob: body.age ? "2029-10-13" : body.dob,
              version: body.version + 1,
            },
          },
        });
      }
      return route.fulfill({ json: { data: [] } });
    },
  );
  await page.goto("https://patient-age-edit.praxisrx.invalid/");
  const editorCode = buildSync({
    stdin: {
      contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {PatientDemographics} from './src/patients/patient-demographics';import {AppContext} from './src/shared/ui';import {api} from './src/shared/api';import {dictionary} from './src/shared/i18n';
function Fixture(){const [patient,setPatient]=useState({id:'estimated-child',name:'Synthetic estimated child',dob:'2027-10-11',dobEstimated:true,gender:'female',phone:'01000000001',address:'Synthetic home',version:4,guardians:[],contacts:[],temporary:false});return <AppContext.Provider value={{lang:'en',t:key=>dictionary.en[key]||key,actor:{id:'editor',portal:'staff',permissions:['patients.register']},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:{current:{}},drafts:{current:{}},changed:()=>{},notify:()=>{}}}><PatientDemographics key={patient.version} patient={patient} hideIdentityStatus submitLabel="Save Changes" onSubmit={async values=>setPatient(await api('/staff/patients/'+patient.id,'PUT',{...values,version:patient.version}))}/><output aria-label="Saved patient version">{patient.version}</output></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
  await page.addScriptTag({ content: editorCode });
  await expect(page.getByLabel("Date of Birth", { exact: true })).toHaveValue(
    "2027-10-11",
  );
  await page.getByLabel("Phone", { exact: true }).fill("01000000002");
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Updated contact number");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(page.getByLabel("Saved patient version")).toHaveText("5");
  expect(writes[0]).toMatchObject({
    path: "/api/v1/staff/patients/estimated-child",
    body: {
      version: 4,
      dob: "2027-10-11",
      dobEstimated: true,
      phone: "01000000002",
      reason: "Updated contact number",
    },
  });
  expect(writes[0].body).not.toHaveProperty("age");
  await page.getByRole("radio", { name: "Enter Age", exact: true }).check();
  await page.getByLabel("Months", { exact: true }).fill("3");
  await page.getByLabel("Days", { exact: true }).fill("2");
  await page
    .getByLabel("Reason", { exact: true })
    .fill("Corrected reported age");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(page.getByLabel("Saved patient version")).toHaveText("6");
  expect(writes).toHaveLength(2);
  expect(writes[1].body).toMatchObject({
    version: 5,
    dob: "",
    age: { years: 0, months: 3, days: 2, asOf: "2030-01-15" },
    dobEstimated: true,
    phone: "01000000002",
    reason: "Corrected reported age",
  });
  await expect(page.getByLabel("Date of Birth", { exact: true })).toHaveValue(
    "2029-10-13",
  );
});
