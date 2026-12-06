import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { visitTimelineDetails } from "../src/patients/patient-visit-event-timeline-model";

const saved = {
  paymentMode: "method-123",
  transferType: "child-456",
  paymentLabelAr: "بطاقة — فيزا",
  paymentLabelEn: "Card — Visa",
};
test("timeline retains payment label context without exposing unrelated fields", () => {
  expect(
    Object.fromEntries(
      visitTimelineDetails({ ...saved, privateKey: "secret" }),
    ),
  ).toEqual(saved);
});
const bundle = buildSync({
  bundle: true,
  alias: sourceAliases,
  write: false,
  format: "iife",
  platform: "browser",
  loader: { ".css": "empty" },
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {AppContext} from './src/shared/ui';import {PatientVisitEventTimeline} from './src/patients/patient-visit-event-timeline';
createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang:document.documentElement.lang,actor:{id:'test',portal:'staff',permissions:['*']},epochs:{},refresh:0,accessRevision:0,receptionAccessPending:false,t:k=>k,notify:()=>{}}}><PatientVisitEventTimeline patientId="patient" visitId="visit" clinic={{}}/></AppContext.Provider>);
`,
  },
}).outputFiles[0].text;

for (const lang of ["ar", "en"])
  test(`${lang} timeline shows stored names in snapshots and both sides of edits`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "payment-edit",
              action: "visit.payment_choice",
              occurredAt: "2026-10-06T08:00:00Z",
              actorName: "Reception",
              snapshotAvailable: true,
              details: saved,
              changes: [
                {
                  field: "paymentMode",
                  before: "method-old",
                  after: saved.paymentMode,
                  beforePayment: {
                    paymentMode: "method-old",
                    paymentLabelAr: "طريقة سابقة",
                    paymentLabelEn: "Previous method",
                  },
                  afterPayment: saved,
                },
              ],
            },
          ],
        },
      }),
    );
    await page.route("**/payment-history", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}"><div id="root"></div></html>`,
      }),
    );
    await page.goto("/payment-history");
    await page.addScriptTag({ content: bundle });
    await page.locator(".visit-event-card summary").click();
    const snapshot = page.locator(".visit-event-snapshot");
    await expect(snapshot).toContainText(
      lang === "ar" ? saved.paymentLabelAr : saved.paymentLabelEn,
    );
    await expect(page.locator('[data-change-value="before"]')).toHaveText(
      lang === "ar" ? "طريقة سابقة" : "Previous method",
    );
    await expect(page.locator('[data-change-value="after"]')).toHaveText(
      lang === "ar" ? saved.paymentLabelAr : saved.paymentLabelEn,
    );
    await expect(page.locator(".visit-event-content")).not.toContainText(
      "method-123",
    );
    await expect(snapshot).not.toContainText("paymentLabel");
  });
