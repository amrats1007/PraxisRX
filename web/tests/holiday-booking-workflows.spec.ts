import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";
import { defaultRegistrationSources } from "../src/registration/registration-sources-model";

const code = buildSync({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {AppContext} from './src/shared/ui';import {RegistrationDialog} from './src/registration/registration-dialog';import {dictionary} from './src/shared/i18n';
const patient={id:'child',name:'Synthetic child',dob:'2022-01-01',gender:'female',phone:'01000000000'};const request={id:'request',patientId:'child',patientName:patient.name,guardianId:'guardian',guardianName:'Synthetic guardian',startAt:'2030-01-15T09:00:00Z',visitType:'exam',priority:'normal',chiefComplaint:'Synthetic complaint',notes:'Original guardian note',status:'pending',effectiveStatus:'pending',version:1};const clinic={visitTypes:[{id:'exam',nameEn:'Examination',nameAr:'كشف',enabled:true,priceMinor:2500}]};const drafts={current:{}};window.drafts=drafts;window.request=request;const context={lang:'en',t:key=>dictionary.en[key]||key,actor:{id:'staff',portal:'staff',permissions:['*']},online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>{},notify:message=>{const toast=document.createElement('div');toast.setAttribute('role','alert');toast.textContent=message;document.body.append(toast);}};createRoot(document.getElementById('root')).render(<AppContext.Provider value={context}>{location.search.includes('approval')?<RegistrationDialog clinic={clinic} patient={patient} bookingRequest={request} initialMode="booking" onClose={()=>{}} onSaved={value=>window.saved=value}/>:<RegistrationDialog clinic={clinic} patient={patient} initialMode="booking" onClose={()=>{}} onSaved={value=>window.saved=value}/>}</AppContext.Provider>);`,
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

async function fixture(page: Page, approval = false) {
  const reads: URL[] = [],
    writes: string[] = [];
  await page.route("https://holiday-workflow.praxisrx.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (route.request().method() !== "GET") writes.push(path);
    reads.push(url);
    let data: any = [];
    if (path.endsWith("/holidays/availability")) {
      data = allAllowedHolidayAvailability(url, "2030-01-14");
      // A policy change happens after opening the dialog. Only the fresh
      // submit read sees the newly blocked target date.
      if (url.searchParams.get("from") === url.searchParams.get("to")) {
        data.days = data.days.map((entry: any) => ({
          ...entry,
          holiday: true,
          allowed: false,
        }));
        if (data.interval) data.interval.allowed = false;
      }
    } else if (path.endsWith("/application-access"))
      data = openApplicationStates(["*"]);
    else if (path.endsWith("/registration-sources"))
      data = defaultRegistrationSources();
    else if (path.endsWith("/reception/booking-position"))
      data = { day: "2030-01-15", nextBookingOrder: 1 };
    else if (path.endsWith("/workflow-settings"))
      data = {
        schedule: {
          visitTypes: [
            {
              id: "exam",
              nameEn: "Examination",
              enabled: true,
              priceMinor: 2500,
            },
          ],
        },
      };
    else if (path.endsWith("/booking-requests/request"))
      data = await page.evaluate(() => (window as any).request);
    else if (path.endsWith("/patients/child"))
      data = {
        id: "child",
        name: "Synthetic child",
        dob: "2022-01-01",
        gender: "female",
        phone: "01000000000",
      };
    return route.fulfill({ json: { data } });
  });
  await page.goto(
    `https://holiday-workflow.praxisrx.invalid/${approval ? "?approval" : ""}`,
  );
  await page.addScriptTag({ content: code });
  await expect(page.getByRole("dialog")).toBeVisible();
  return { reads, writes };
}

test("fresh reception booking uses current reception policy and preserves its unsaved note", async ({
  page,
}) => {
  const api = await fixture(page);
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  await page.getByLabel("Date", { exact: true }).fill("15/01/2030");
  await page
    .getByLabel("Organizational Notes", { exact: true })
    .fill("Preserve this reception draft");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "reception booking is unavailable",
  );
  await expect(
    page.getByLabel("Organizational Notes", { exact: true }),
  ).toHaveValue("Preserve this reception draft");
  expect(api.writes).toEqual([]);
  expect(
    api.reads.some(
      (url) =>
        url.searchParams.get("action") === "receptionBooking" &&
        url.searchParams.get("from") === url.searchParams.get("to"),
    ),
  ).toBe(true);
});

test("fresh guardian-request approval uses bookingApproval and retains request and doctor note", async ({
  page,
}) => {
  const api = await fixture(page, true);
  await page
    .getByLabel("Note to Doctor", { exact: true })
    .fill("Preserve this approval draft");
  // The request opens the ordinary booking form on the guardian's day.
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(
    "15/01/2030",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "booking approval is unavailable",
  );
  await expect(page.getByLabel("Note to Doctor", { exact: true })).toHaveValue(
    "Preserve this approval draft",
  );
  expect(await page.evaluate(() => (window as any).request.status)).toBe(
    "pending",
  );
  expect(api.writes).toEqual([]);
  expect(
    api.reads.some(
      (url) =>
        url.searchParams.get("action") === "bookingApproval" &&
        url.searchParams.get("from") === "2030-01-15" &&
        url.searchParams.get("to") === "2030-01-15" &&
        url.searchParams.get("visitType") === "exam",
    ),
  ).toBe(true);
});
