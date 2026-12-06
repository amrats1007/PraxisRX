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

const registration = (registrationOrigin: string) => ({
  id: "arrival",
  action: "visit.arrive",
  occurredAt: "2026-11-19T09:13:00Z",
  actorName: "طبيب تجريبي",
  actorNameEn: "Test doctor",
  snapshotAvailable: true,
  registrationOrigin,
  details: {
    visitType: "consult",
    status: "waiting",
    priority: "normal",
    source: "walk_in",
    slotAt: "2026-11-19T09:13:00Z",
    queueOrder: 2,
    createdAt: "2026-11-19T09:13:00Z",
    arrivedAt: "2026-11-19T09:13:00Z",
    notes: "Visit Notes",
    doctorNote: "Doctor note",
    lifecycle: "open",
    operatingDay: "2026-11-19",
  },
});

async function open(
  page: import("@playwright/test").Page,
  lang: string,
  origin: string,
) {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { data: [registration(origin)] } }),
  );
  await page.route("**/visit-registration", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="${lang}"><div id="root"></div></html>`,
    }),
  );
  await page.goto("/visit-registration");
  await page.addScriptTag({ content: bundle });
  await page.locator(".visit-event-card summary").click();
  return page.locator(".visit-event-snapshot");
}

// The server carries unchanged registration fields into a drag reorder and
// records no user reason for it.
const dragReorder = () => {
  const origin = registration("direct");
  return {
    ...origin,
    id: "reorder",
    action: "visit.queue",
    occurredAt: "2026-11-19T09:42:00Z",
    details: { ...origin.details, queueOrder: 3 },
    changes: [{ field: "queueOrder", before: 2, after: 3 }],
  };
};

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  test(`${lang} a queue reorder reads like its registration step`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: { data: [registration("direct"), dragReorder()] },
      }),
    );
    await page.route("**/visit-registration", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}"><div id="root"></div></html>`,
      }),
    );
    await page.goto("/visit-registration");
    await page.addScriptTag({ content: bundle });
    const cards = page.locator(".visit-event-card");
    await expect(cards).toHaveCount(2);
    for (const card of await cards.all()) await card.locator("summary").click();
    const reorder = page.locator('[data-event-action="visit.queue"]');
    await expect(reorder.locator(".visit-event-summary h4")).toHaveText(
      ar ? "تغيير الدور" : "Queue Position Changed",
    );
    const labels = (item: import("@playwright/test").Locator) =>
      item.locator(".visit-event-snapshot th[scope=row]").allTextContents();
    const registered = await labels(
      page.locator('[data-event-action="visit.arrive"]'),
    );
    expect(await labels(reorder)).toEqual(registered);
    expect(registered).toEqual(
      expect.arrayContaining(
        ar
          ? ["المصدر", "ملاحظات الزيارة", "ملاحظة للطبيب"]
          : ["Source", "Visit Notes", "Note to Doctor"],
      ),
    );
    await expect(reorder.locator(".visit-event-snapshot")).not.toContainText(
      ar ? "وقت الحضور" : "Arrival Time",
    );
    const change = reorder.locator(".visit-event-change");
    await expect(change.locator("h5")).toHaveCount(0);
    await expect(change.locator('[data-change-value="before"]')).toHaveText(
      "2",
    );
    await expect(change.locator('[data-change-value="after"]')).toHaveText("3");
    await expect(reorder.locator(".visit-event-reason")).toHaveCount(0);
    await reorder.screenshot({ path: test.info().outputPath("reorder.png") });
  });

  test(`${lang} direct registration is titled as a registration without internal rows`, async ({
    page,
  }) => {
    const snapshot = await open(page, lang, "direct");
    await expect(page.locator(".visit-event-summary h4")).toHaveText(
      ar ? "تسجيل زيارة" : "Visit Registered",
    );
    await expect(page.locator(".visit-event-meta")).toContainText(
      ar ? "إضافة/تعديل: " : "Added/Updated: ",
    );
    await expect(snapshot).toContainText(
      ar ? "وقت التسجيل" : "Registration Time",
    );
    await expect(snapshot).toContainText("Visit Notes");
    for (const hidden of ar
      ? ["وقت الحضور", "حالة إغلاق الزيارة", "يوم العمل", "موعد الزيارة"]
      : ["Arrival Time", "Visit Lifecycle", "Operating Day", "Visit Date"])
      await expect(snapshot).not.toContainText(hidden);
  });

  test(`${lang} booked arrival keeps its arrival title and time`, async ({
    page,
  }) => {
    const snapshot = await open(page, lang, "booking");
    await expect(page.locator(".visit-event-summary h4")).toHaveText(
      ar ? "حضور المريض" : "Patient Arrived",
    );
    await expect(snapshot).toContainText(ar ? "وقت الحضور" : "Arrival Time");
    await expect(snapshot).not.toContainText(
      ar ? "يوم العمل" : "Operating Day",
    );
  });
}
