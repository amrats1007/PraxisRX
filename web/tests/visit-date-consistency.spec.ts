import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { visitDateValue } from "../src/visits/visit-date";
import { fileDate } from "../src/patients/patient-file-date";

const cases = [
  {
    id: "booking",
    bookingDay: "2026-11-01",
    bookingStartAt: "2026-11-02T10:00:00+02:00",
    slotAt: "2026-11-02T10:00:00+02:00",
    arrivedAt: "2026-11-02T00:15:00+02:00",
    expected: "01/11/2026",
    expectedAr: "2026/11/01",
  },
  {
    id: "legacy-booking",
    bookingStartAt: "2026-11-01T21:00:00+02:00",
    arrivedAt: "2026-11-02T00:15:00+02:00",
    expected: "01/11/2026",
    expectedAr: "2026/11/01",
  },
  {
    id: "direct",
    slotAt: "2026-10-30T23:50:00+02:00",
    arrivedAt: "2026-10-31T00:15:00+02:00",
    expected: "30/10/2026",
    expectedAr: "2026/10/30",
  },
  {
    id: "projected",
    visitDate: "2026-11-01",
    slotAt: "2026-11-02T09:00:00+02:00",
    arrivedAt: "2026-11-02T00:15:00+02:00",
    expected: "01/11/2026",
    expectedAr: "2026/11/01",
  },
  {
    id: "arrival",
    arrivedAt: "2026-11-01T22:15:00Z",
    expected: "02/11/2026",
    expectedAr: "2026/11/02",
  },
  {
    id: "creation",
    createdAt: "2026-11-01T22:15:00Z",
    expected: "02/11/2026",
    expectedAr: "2026/11/02",
  },
  {
    id: "appointment",
    kind: "appointment",
    bookingDay: "2026-11-01",
    startAt: "2026-11-02T09:00:00+02:00",
    expected: "01/11/2026",
    expectedAr: "2026/11/01",
  },
];

test("one visit date policy handles booking, direct registration and legacy fallbacks without mutation", () => {
  const original = structuredClone(cases);
  for (const visit of cases)
    expect(fileDate(visitDateValue(visit)), visit.id).toBe(visit.expected);
  expect(visitDateValue()).toBe("");
  expect(cases).toEqual(original);
});

const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';import{fileVisitDate}from'./src/patients/patient-file-visits';import{PatientVisitHistory}from'./src/patients/patient-visit-history';import{PatientVisitDetails}from'./src/patients/patient-visit-details';
const lang=document.documentElement.lang;const visits=window.dateVisits;const context={lang,t:k=>dictionary[lang][k]||k,actor:{id:'reader',portal:'staff',permissions:['clinical.read']},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false};
createRoot(document.getElementById('root')).render(<AppContext.Provider value={context}><PatientVisitHistory patientId="p" onVisit={()=>{}}/>{visits.map(visit=><section key={visit.id} data-date-case={visit.id}><output>{fileVisitDate(visit,lang)}</output><PatientVisitDetails visit={visit} clinic={{}} showMeasurements={false} now={0}/></section>)}</AppContext.Provider>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

test.describe("visit date labels in other browser time zones", () => {
  test.use({ timezoneId: "America/Los_Angeles", serviceWorkers: "block" });
  for (const lang of ["ar", "en"] as const)
    test(`${lang} patient file and visit details agree while attendance retains its actual timestamp`, async ({
      page,
    }) => {
      await page.route("https://visit-dates.praxisrx.invalid/**", (route) => {
        if (new URL(route.request().url()).pathname.startsWith("/api/"))
          return route.fulfill({ json: { data: cases } });
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><div id="root"></div></html>`,
        });
      });
      await page.goto("https://visit-dates.praxisrx.invalid/");
      await page.evaluate((visits) => {
        (window as any).dateVisits = visits;
      }, cases);
      await page.addScriptTag({ content: script });
      for (const visit of cases) {
        const section = page.locator(`[data-date-case="${visit.id}"]`);
        await expect(section.locator("output")).toHaveText(
          lang === "ar" ? visit.expectedAr : visit.expected,
        );
        await expect(section.getByRole("table")).toHaveAccessibleName(
          `${lang === "ar" ? "بيانات الزيارة" : "Visit Details"} · ${lang === "ar" ? visit.expectedAr : visit.expected}`,
        );
      }
      await expect(
        page.getByRole("heading", {
          name: lang === "ar" ? "2026/11/01" : "01/11/2026",
          exact: true,
        }),
      ).toHaveCount(4);
      await expect(
        page.locator(
          '[data-date-case="booking"] time[datetime="2026-11-02T00:15:00+02:00"]',
        ),
      ).toBeVisible();
    });
});
