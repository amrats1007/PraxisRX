import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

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

const events = [
  {
    id: "order",
    action: "test.create",
    occurredAt: "2026-10-06T08:10:00Z",
    actorName: "د. أحمد",
    actorNameEn: "Dr Ahmed",
    snapshotAvailable: true,
    details: {
      testName: "CBC",
      testCategory: "laboratory",
      instructions: "Fasting",
      testStatus: "ordered",
    },
  },
  {
    id: "order-edit",
    action: "test.update",
    occurredAt: "2026-10-06T08:12:00Z",
    actorNameEn: "Dr Ahmed",
    snapshotAvailable: true,
    details: { testName: "CBC with differential", testStatus: "ordered" },
    changes: [
      { field: "testName", before: "CBC", after: "CBC with differential" },
    ],
  },
  {
    id: "order-cancel",
    action: "test.cancel",
    occurredAt: "2026-10-06T08:14:00Z",
    actorNameEn: "Dr Ahmed",
    snapshotAvailable: true,
    reason: "Parent declined",
    details: { testName: "CBC with differential", testStatus: "cancelled" },
    changes: [{ field: "testStatus", before: "ordered", after: "cancelled" }],
  },
  {
    id: "amend",
    action: "record.amend",
    occurredAt: "2026-10-06T08:16:00Z",
    actorNameEn: "Dr Ahmed",
    snapshotAvailable: true,
    reason: "Corrected laterality",
    details: { kind: "diagnosis" },
  },
  {
    id: "print",
    action: "record.print",
    occurredAt: "2026-10-06T08:20:00Z",
    actorNameEn: "Dr Ahmed",
    snapshotAvailable: true,
    details: { kind: "prescription" },
  },
];

const titles = {
  ar: [
    "طلب فحص",
    "تعديل طلب الفحص",
    "إلغاء طلب الفحص",
    "تعديل التشخيص",
    "طباعة الروشتة",
  ],
  en: [
    "Test Ordered",
    "Test Order Updated",
    "Test Order Cancelled",
    "Diagnosis amended",
    "Prescription printed",
  ],
};

for (const lang of ["ar", "en"] as const)
  test(`${lang} visit timeline names clinical actions and their details`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({ json: { data: events } }),
    );
    await page.route("**/visit-timeline", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}"><div id="root"></div></html>`,
      }),
    );
    await page.goto("/visit-timeline");
    await page.addScriptTag({ content: bundle });
    await expect(page.locator(".visit-event-summary h4")).toHaveText(
      titles[lang],
    );
    const order = page.locator('[data-event-action="test.create"]');
    await order.locator("summary").click();
    await expect(order.locator(".visit-event-snapshot")).toContainText("CBC");
    await expect(order.locator(".visit-event-snapshot")).toContainText(
      lang === "ar" ? "تحليل" : "Laboratory",
    );
    await expect(order.locator(".visit-event-snapshot")).not.toContainText(
      "laboratory",
    );
    const cancel = page.locator('[data-event-action="test.cancel"]');
    await cancel.locator("summary").click();
    await expect(cancel.locator('[data-change-value="after"]')).toHaveText(
      lang === "ar" ? "ملغي" : "Cancelled",
    );
    await expect(cancel.locator(".visit-event-reason")).toContainText(
      "Parent declined",
    );
    const amend = page.locator('[data-event-action="record.amend"]');
    await amend.locator("summary").click();
    await expect(amend.locator(".visit-event-reason")).toContainText(
      "Corrected laterality",
    );
  });
