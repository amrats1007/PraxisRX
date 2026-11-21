import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { defaultPaymentMethods } from "../src/payment-methods-model";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RegistrationDialog} from './src/registration-dialog';
import {AppContext} from './src/ui';
import {ApplicationAccessProvider} from './src/application-access';
import {PaymentMethodsProvider} from './src/payment-methods';
import {dictionary} from './src/i18n';
const drafts={current:{}};
const patient={id:'child-a',name:'Synthetic child',dob:'2022-02-15',gender:'female',phone:'01000000001',version:1};
const clinic={visitTypes:[{id:'exam',nameAr:'\u0643\u0634\u0641',nameEn:'Examination',enabled:true,priceMinor:2500}]};
function Fixture(){
  const lang=document.body.dataset.lang;
  const [open,setOpen]=useState(false),[mode,setMode]=useState('arrival'),[newPatient,setNewPatient]=useState(false),[saved,setSaved]=useState(null);
  const actor={id:'synthetic-reception',portal:'staff',permissions:['*']};
  const context={lang,t:k=>dictionary[lang][k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>{},notify:()=>{}};
  window.seedUnknownGender=()=>{drafts.current['registration:patient-only:create']={key:'registration:patient-only:create',context:{},completedStages:[],versions:{},attempts:{},sections:{patient:{name:'Synthetic new child',dob:'2023-02-15',phone:'01000000002',gender:'unknown'}}}};
  window.seedLateReason=()=>{drafts.current['registration:patient:child-a']={key:'registration:patient:child-a',context:{patientId:patient.id,patientName:patient.name},completedStages:[],versions:{},attempts:{},sections:{arrival:{lateArrivalReason:'Stale reason from the former form'}}}};
  return <AppContext.Provider value={context}><ApplicationAccessProvider><PaymentMethodsProvider>
    <button onClick={()=>{setNewPatient(false);setMode('arrival');setOpen(true)}}>Open arrival</button>
    <button onClick={()=>{setNewPatient(false);setMode('booking');setOpen(true)}}>Open booking</button>
    <button onClick={()=>{setNewPatient(true);setMode('arrival');setOpen(true)}}>Open patient registration</button>
    <output aria-label="Saved context">{saved?JSON.stringify(saved):''}</output>
    {open&&<RegistrationDialog clinic={clinic} patient={newPatient?undefined:patient} newPatient={newPatient} patientOnly={newPatient} initialMode={mode} onClose={()=>setOpen(false)} onSaved={value=>{setSaved(value);setOpen(false)}}/>}
  </PaymentMethodsProvider></ApplicationAccessProvider></AppContext.Provider>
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

async function fixture(page: Page, lang: "ar" | "en" = "en", custom = false) {
  const writes: { path: string; body: any; key: string }[] = [];
  const requests: string[] = [];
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
      if (/\/(transfer-reports|payment-channels)(?:\/|$)/.test(path))
        return route.fulfill({
          status: 404,
          json: { error: { code: "not_found" } },
        });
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
          data = {
            ...body,
            id: "booking-created",
            bookingDay: body.day,
            bookingOrder: body.bookingOrder || 3,
            startAt: "",
            status: "scheduled",
            version: 1,
          };
        return route.fulfill({ json: { data } });
      }
      let data: any = [];
      if (path.endsWith("/payment-methods"))
        data = {
          value: custom
            ? {
                methods: [
                  {
                    id: "card",
                    nameAr: "بطاقة",
                    nameEn: "Card",
                    enabled: true,
                    children: [
                      {
                        id: "visa",
                        nameAr: "فيزا",
                        nameEn: "Visa",
                        enabled: true,
                      },
                    ],
                  },
                ],
              }
            : defaultPaymentMethods(),
          version: 1,
        };
      if (path.endsWith("/application-access"))
        data = openApplicationStates(["*"]);
      if (path.endsWith("/holidays/availability"))
        return route.fulfill({
          json: {
            data: allAllowedHolidayAvailability(
              new URL(req.url()),
              "2030-01-15",
            ),
          },
        });
      if (path.endsWith("/reception/booking-position"))
        data = {
          day: new URL(req.url()).searchParams.get("day") || "2030-01-15",
          nextBookingOrder: 3,
        };
      if (path.endsWith("/reception/day"))
        data = { day: "2030-01-15", rows: [] };
      if (path.endsWith("/slots"))
        data = [{ startAt: "2030-01-15T09:00:00Z", priceMinor: 2500 }];
      if (path.endsWith("/workflow-settings")) data = {};
      if (path.endsWith("/register"))
        data = { id: "register-open", status: "open" };
      await route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://payment-options.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return { writes, requests };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} registration offers managed methods and optional transfer child`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await page
      .getByRole("button", { name: "Open arrival", exact: true })
      .click();
    const payment = page.getByRole("combobox", {
      name: lang === "ar" ? "طريقة الدفع" : "Payment Method",
      exact: true,
    });
    await expect(payment).toHaveValue("later");
    await expect(
      page.getByText(lang === "ar" ? "رسوم الكشف" : "Visit Fee", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(payment.locator("option")).toHaveCount(3);
    await expect(payment.locator('option[value="transfer"]')).toHaveCount(1);
    const transfer = page.getByRole("combobox", {
      name: lang === "ar" ? "وسيلة الدفع" : "Payment Option",
      exact: true,
    });
    await expect(transfer).toHaveCount(0);
    await expect(payment).toBeEnabled();
    await payment.selectOption("transfer");
    await expect(transfer).toHaveValue("");
    await expect(
      transfer.getByRole("option", {
        name: lang === "ar" ? "بدون طريقة فرعية" : "No submethod",
        exact: true,
      }),
    ).toHaveCount(0);
    await transfer.selectOption("instapay");
    await payment.selectOption("later");
    await expect(payment).toHaveValue("later");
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
      page.getByRole("combobox", { name: "Payment Method", exact: true }),
    ).toHaveValue("later");
    await page
      .getByRole("combobox", { name: "Payment Method", exact: true })
      .selectOption("later");
    await page
      .getByRole("button", {
        name: mode === "arrival" ? "Save" : "Save",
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

for (const mode of ["arrival", "booking"] as const)
  for (const method of ["cash", "transfer"] as const)
    test(`${method} ${mode} saves only its payment choice and closes the dialog`, async ({
      page,
    }) => {
      const f = await fixture(page);
      await page
        .getByRole("button", {
          name: mode === "arrival" ? "Open arrival" : "Open booking",
          exact: true,
        })
        .click();
      await page
        .getByRole("combobox", { name: "Payment Method", exact: true })
        .selectOption(method);
      await expect(
        page.getByRole("combobox", { name: "Payment channel", exact: true }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(f.writes).toHaveLength(1);
      expect(f.writes[0].path).toBe(
        `/api/v1/staff/${mode === "arrival" ? "visits" : "appointments"}`,
      );
      expect(f.writes[0].body).toMatchObject({
        paymentMode: method,
      });
      expect(f.writes[0].body).not.toHaveProperty("transferType");
      expect(
        f.requests.filter((request) =>
          /payments|transfer-reports|\/register(?:\/|$)|\/room-entry/.test(
            request,
          ),
        ),
      ).toEqual([]);
      await page
        .getByRole("button", {
          name: mode === "arrival" ? "Open arrival" : "Open booking",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("button", { name: "Save", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Payment Method", exact: true }),
      ).toHaveValue("later");
      await expect(
        page.getByRole("heading", {
          name: "Payments and settlement",
          exact: true,
        }),
      ).toHaveCount(0);
    });

for (const mode of ["arrival", "booking"] as const)
  test(`managed child ${mode} persists both selected IDs without a receipt`, async ({
    page,
  }) => {
    const f = await fixture(page, "en", true);
    await page
      .getByRole("button", {
        name: mode === "arrival" ? "Open arrival" : "Open booking",
        exact: true,
      })
      .click();
    const payment = page.getByRole("combobox", {
      name: "Payment Method",
      exact: true,
    });
    await expect(payment).toBeEnabled();
    await payment.selectOption("card");
    await page
      .getByRole("combobox", { name: "Payment Option", exact: true })
      .selectOption("visa");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].body).toMatchObject({
      paymentMode: "card",
      transferType: "visa",
    });
    expect(f.writes[0].path).toBe(
      `/api/v1/staff/${mode === "arrival" ? "visits" : "appointments"}`,
    );
    expect(
      f.requests.some((request) =>
        /\/payments(?:\/|$)|transfer-reports|\/register(?:\/|$)/.test(request),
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
  const gender = page.getByRole("radiogroup", { name: "Gender", exact: true });
  const male = gender.getByRole("radio", { name: "Male", exact: true });
  const female = gender.getByRole("radio", { name: "Female", exact: true });
  await expect(male).toHaveAttribute("required", "");
  await expect(female).toHaveAttribute("required", "");
  await expect(male).not.toBeChecked();
  await expect(female).not.toBeChecked();
  expect(
    await male.evaluate(
      (radio: HTMLInputElement) => radio.validity.valueMissing,
    ),
  ).toBe(true);
  expect(
    await female.evaluate(
      (radio: HTMLInputElement) => radio.validity.valueMissing,
    ),
  ).toBe(true);
  expect(
    await gender
      .getByRole("radio")
      .evaluateAll((radios) =>
        radios.map((radio) => (radio as HTMLInputElement).value),
      ),
  ).toEqual(["male", "female"]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(f.writes).toHaveLength(0);
  await female.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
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
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(f.writes[0].path).toBe("/api/v1/staff/visits");
  expect(f.writes[0].body).not.toHaveProperty("lateArrivalReason");
});
