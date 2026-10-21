import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RegistrationDialog} from './src/registration-dialog';
import {AppContext} from './src/ui';
import {ApplicationAccessProvider} from './src/application-access';
import {dictionary} from './src/i18n';
import {sanitizeReceptionDrafts} from './src/reception-state';
const drafts={current:{}};
function Fixture(){
  const lang=document.body.dataset.lang;
  const [open,setOpen]=useState(false),[patientOnly,setPatientOnly]=useState(true);
  const [actor,setActor]=useState({id:'synthetic-registry',portal:'staff',permissions:JSON.parse(document.body.dataset.permissions)});
  const [saved,setSaved]=useState(null);
  window.revokeRegistration=()=>{const next={...actor,permissions:['patients.read']};sanitizeReceptionDrafts(drafts,next);setActor(next)};
  window.changeActor=()=>{drafts.current={};setActor({...actor,id:'different-actor'})};
  window.seedTemporary=()=>{drafts.current['registration:patient-only:create']={key:'registration:patient-only:create',context:{},completedStages:[],versions:{},attempts:{},sections:{patient:{name:'Synthetic child',temporary:'true',identityReason:'stale emergency draft'}}}};
  const context={lang,t:k=>dictionary[lang][k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>{},notify:()=>{}};
  return <AppContext.Provider value={context}><ApplicationAccessProvider>
    <button onClick={()=>{setPatientOnly(true);setOpen(true)}}>Open patient registration</button>
    <button onClick={()=>{setPatientOnly(false);setOpen(true)}}>Open combined registration</button>
    <output aria-label="Saved context">{saved?JSON.stringify(saved):''}</output>
    {open&&<RegistrationDialog clinic={{visitTypes:[{id:'exam',nameEn:'Examination',nameAr:'كشف',enabled:true,priceMinor:2500}]}} newPatient patientOnly={patientOnly} initialMode="arrival" onClose={()=>setOpen(false)} onSaved={value=>{setSaved(value);setOpen(false)}}/>}
  </ApplicationAccessProvider></AppContext.Provider>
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

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    uncertain?: boolean;
    delayed?: boolean;
  } = {},
) {
  const requests: string[] = [];
  const writes: { path: string; key: string; body: any }[] = [];
  const patients = new Map<string, any>();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "https://patient-registration.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${options.lang || "en"}"><body data-lang="${options.lang || "en"}" data-permissions='${JSON.stringify(options.permissions || ["patients.create"])}'><div id="root"></div></body></html>`,
        });
      requests.push(req.method() + " " + path);
      if (req.method() === "POST") {
        const body = req.postDataJSON(),
          key = req.headers()["idempotency-key"];
        writes.push({ path, key, body });
        if (path.endsWith("/patients")) {
          if (!patients.has(key))
            patients.set(key, { ...body, id: "patient-created", version: 1 });
          if (options.delayed) await held;
          if (options.uncertain && writes.length === 1)
            return route.abort("failed");
          return route.fulfill({ json: { data: patients.get(key) } });
        }
        return route.fulfill({
          json: {
            data: {
              id: "visit-created",
              patientId: body.patientId,
              version: 1,
              queueOrder: 1,
            },
          },
        });
      }
      let data: any = [];
      if (path.endsWith("/application-access"))
        data = openApplicationStates(
          options.permissions || ["patients.create"],
        );
      if (path.endsWith("/reception/day"))
        data = { day: "2030-01-15", rows: [] };
      if (path.endsWith("/slots"))
        data = [{ startAt: "2030-01-15T09:00:00Z", priceMinor: 2500 }];
      if (path.endsWith("/workflow-settings")) data = {};
      await route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://patient-registration.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return { requests, writes, patients, release };
}

async function fillPatient(page: Page) {
  const fields = page.locator("#registration-new-patient-fields");
  await fields.locator('[name="name"]').fill("Synthetic child");
  await fields.locator('[name="dob"]').fill("2023-02-15");
  const gender = fields.locator('select[name="gender"]');
  if (await gender.count()) await gender.selectOption("male");
  else
    await fields
      .locator('input[type="radio"][name="gender"][value="male"]')
      .check();
  await fields.locator('[name="phone"]').fill("01000000001");
  await fields.locator('[name="address"]').fill("Patient home address");
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} registry-only employee saves a patient and contact address without a visit`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    await page
      .getByRole("button", { name: "Open patient registration" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: lang === "ar" ? "تسجيل مريض" : "Register patient",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.locator(
        '[name="temporary"], .registration-visit-fields, .registration-intake-details, .registration-results-details, .registration-price',
      ),
    ).toHaveCount(0);
    await fillPatient(page);
    const contact = dialog.locator(".registration-contact-details");
    if (!(await contact.evaluate((el) => el.hasAttribute("open"))))
      await contact.locator("summary").click();
    await contact
      .getByLabel(lang === "ar" ? "الاسم 1" : "Name 1", { exact: true })
      .fill("Synthetic aunt");
    await contact
      .getByLabel(lang === "ar" ? "صلة القرابة 1" : "Relationship 1", {
        exact: true,
      })
      .fill("aunt");
    await contact
      .getByLabel(lang === "ar" ? "العنوان 1" : "Address 1", { exact: true })
      .fill("Contact's own address");
    await dialog
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(dialog).not.toBeVisible();
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].path).toBe("/api/v1/staff/patients");
    expect(f.writes[0].body).toMatchObject({
      address: "Patient home address",
      temporary: false,
      identityReason: "",
      contacts: [
        {
          name: "Synthetic aunt",
          relationship: "aunt",
          address: "Contact's own address",
        },
      ],
    });
    expect([...f.patients.values()][0].contacts[0].address).toBe(
      "Contact's own address",
    );
    await expect(page.getByLabel("Saved context")).toHaveText(
      JSON.stringify({
        patientId: "patient-created",
        patientName: "Synthetic child",
      }),
    );
    expect(
      f.requests.some((request) =>
        /workflow-settings|appointments|visits|reception\/day|payments|results/.test(
          request,
        ),
      ),
    ).toBe(false);
  });
}

test("patient-only mode skips visit resources even with every capability and rejects a stale temporary draft", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["*"] });
  await page.evaluate(() => (window as any).seedTemporary());
  await page.getByRole("button", { name: "Open patient registration" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await fillPatient(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(f.writes[0].body).toMatchObject({
    temporary: false,
    identityReason: "",
  });
  expect(
    f.requests.some((request) =>
      /workflow-settings|appointments|visits|reception\/day/.test(request),
    ),
  ).toBe(false);
});

test("uncertain patient creation reopens and retries the same request without a second patient", async ({
  page,
}) => {
  const f = await fixture(page, { uncertain: true });
  await page.getByRole("button", { name: "Open patient registration" }).click();
  await fillPatient(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText(
      "The save outcome is uncertain. Replay the same request before editing.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Open patient registration" }).click();
  await expect(page.locator('[name="name"]')).toBeDisabled();
  await page
    .getByRole("button", { name: "Retry same request", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(f.writes).toHaveLength(2);
  expect(f.writes[1]).toEqual(f.writes[0]);
  expect(f.patients.size).toBe(1);
  expect(f.writes.every((write) => write.path.endsWith("/patients"))).toBe(
    true,
  );
});

for (const change of ["revokeRegistration", "changeActor"] as const) {
  test(`an in-flight patient save cannot complete after ${change}`, async ({
    page,
  }) => {
    const f = await fixture(page, { delayed: true });
    await page
      .getByRole("button", { name: "Open patient registration" })
      .click();
    await fillPatient(page);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => f.writes.length).toBe(1);
    await page.evaluate((name) => (window as any)[name](), change);
    const response = page.waitForResponse(
      (reply) =>
        reply.url().endsWith("/staff/patients") &&
        reply.request().method() === "POST",
    );
    f.release();
    await response;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(page.getByLabel("Saved context")).toHaveText("");
    expect(f.writes).toHaveLength(1);
  });
}

test("a patient save confirmed while closed is adopted on reopening without another create", async ({
  page,
}) => {
  const f = await fixture(page, { delayed: true });
  await page.getByRole("button", { name: "Open patient registration" }).click();
  await fillPatient(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await page.keyboard.press("Escape");
  const response = page.waitForResponse(
    (reply) =>
      reply.url().endsWith("/staff/patients") &&
      reply.request().method() === "POST",
  );
  f.release();
  await response;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.getByRole("button", { name: "Open patient registration" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByLabel("Saved context")).toContainText(
    '"patientId":"patient-created"',
  );
  expect(f.writes).toHaveLength(1);
});

test("combined booking and registration still creates the patient then the visit", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["*"] });
  await page
    .getByRole("button", { name: "Open combined registration" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Booking and registration", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[name="temporary"]')).toHaveCount(0);
  await fillPatient(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(f.writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/visits",
  ]);
  expect(f.writes[1].body.patientId).toBe("patient-created");
  await expect(page.getByLabel("Saved context")).toContainText(
    '"visitId":"visit-created"',
  );
});
