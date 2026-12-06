import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });

const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ClinicalPatientSummary} from './src/clinical/clinical-patient-summary';
import {AppContext} from './src/shared/ui';
import {dictionary} from './src/shared/i18n';
import {setLanguage} from './src/shared/api';
import {pendingDataLoads} from './src/shared/data-loading';
const config=JSON.parse(document.getElementById('fixture-data').textContent);
const lang=document.documentElement.lang;setLanguage(lang);
window.summaryPendingDataLoads=pendingDataLoads;
function Fixture(){
  const[orders,setOrders]=useState(config.orders);
  useEffect(()=>{window.setSummaryOrders=setOrders;return()=>{delete window.setSummaryOrders}},[]);
  const resource={data:orders,loading:false,fetching:false,error:'',hasMore:false,loadingMore:false,loadMore:()=>{},reload:()=>{}};
  return <AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor:{id:'summary-reader',portal:'staff',permissions:config.permissions},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:()=>{},changed:()=>{}}}>
    <div className="app-shell" data-doctor="true"><main className="clinical-workspace"><div className="clinical-overview"><ClinicalPatientSummary patientId="patient-1" visit={config.visit} tests={resource}/></div></main></div>
  </AppContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

const styles = [
  "style.css",
  "shared/design-system.css",
  "clinical/clinical-overview.css",
  "clinical/clinical-history-summary.css",
  "clinical/clinical-details-modal.css",
  "clinical/clinical-tab-history.css",
  "clinical/clinical-history-test-card.css",
  "clinical/clinical-investigations.css",
  "shared/modal.css",
  "shared/action-button.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

const cards = [
  ".clinical-doctor-note",
  ".clinical-allergies",
  ".clinical-chronic-conditions",
  ".clinical-diagnosis-summary",
  ".clinical-plan-summary",
  ".clinical-complaint",
  ".clinical-measurements",
  ".clinical-overview-tests",
  ".clinical-overview-vaccines",
] as const;
const scenarios = [
  "missing",
  "whitespace",
  "denied",
  "none-assessed",
  "recorded-without-items",
  "historical-results",
  "current-result",
  "populated",
] as const;
type Scenario = (typeof scenarios)[number];

const currentOrder = {
  id: "current-order",
  patientId: "patient-1",
  visitId: "earlier-visit",
  resultVisitId: "current-visit",
  name: "Current saved test",
  category: "laboratory",
  status: "resulted",
  result: { text: "Current visit saved result" },
};

async function fixture(page: Page, lang: "ar" | "en", scenario: Scenario) {
  const populated = scenario === "populated";
  const permissions = [
    "patients.read",
    scenario === "denied" ? "clinical.write" : "clinical.read",
  ];
  const visit = {
    id: "current-visit",
    patientId: "patient-1",
    arrivedAt: "2026-10-30T09:00:00Z",
    doctorNote: populated
      ? "Saved clinical note with detailed information. ".repeat(8)
      : scenario === "whitespace"
        ? " \n\t "
        : "",
    chiefComplaint: populated
      ? "Saved chief complaint with detailed information. ".repeat(8)
      : scenario === "whitespace"
        ? " \n\t "
        : "",
    observations: populated
      ? {
          weight: { value: 0, unit: "kg" },
          verified: { value: false },
          note: { value: "Saved measurement information. ".repeat(8) },
        }
      : {},
  };
  const orders =
    scenario === "current-result"
      ? [currentOrder]
      : scenario === "historical-results"
        ? [{ ...currentOrder, resultVisitId: "earlier-visit" }]
        : [];
  const profile =
    populated ||
    scenario === "none-assessed" ||
    scenario === "recorded-without-items"
      ? {
          id: "saved-history",
          patientId: "patient-1",
          status: "saved",
          body: {
            profile: {
              allergyAssessment:
                scenario === "none-assessed" ? "none" : "recorded",
              allergies: populated
                ? [
                    {
                      name: "Latex",
                      reaction: "Saved reaction",
                      severity: "severe",
                    },
                  ]
                : [],
              conditionAssessment:
                scenario === "none-assessed" ? "none" : "recorded",
              chronicConditions: populated
                ? [{ name: "Saved chronic condition", status: "active" }]
                : [],
            },
          },
        }
      : null;
  const records = populated
    ? [
        {
          id: "saved-diagnosis",
          patientId: "patient-1",
          kind: "diagnosis",
          status: "saved",
          body: {
            diagnosisType: "final",
            diagnosisNameAr: "تشخيص مسجل",
            diagnosisNameEn: "Saved diagnosis",
            description: "Saved detailed diagnosis. ".repeat(8),
          },
        },
        {
          id: "saved-plan",
          patientId: "patient-1",
          kind: "treatment_plan",
          status: "saved",
          body: { instructions: "Saved treatment plan. ".repeat(8) },
        },
      ]
    : [];
  const reads: string[] = [];
  const writes: string[] = [];
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.route("https://summary-parity.praxisrx.invalid/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    if (!url.pathname.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${styles}</style></head><body><script type="application/json" id="fixture-data">${JSON.stringify({ permissions, visit, orders }).replace(/</g, "\\u003c")}</script><div id="root" style="width:220px;max-width:100%"></div></body></html>`,
      });
    reads.push(path);
    if (request.method() !== "GET") writes.push(path);
    let data: unknown = [];
    if (path === "/staff/reception/intake-settings")
      data = {
        fields: [
          { key: "weight", nameAr: "الوزن", nameEn: "Weight", type: "number" },
          {
            key: "verified",
            nameAr: "مؤكد",
            nameEn: "Verified",
            type: "boolean",
          },
          {
            key: "note",
            nameAr: "ملاحظة القياس",
            nameEn: "Measurement note",
            type: "text",
          },
        ],
      };
    else if (path === "/staff/clinical-profiles") data = profile;
    else if (path === "/staff/records")
      data = records.filter(
        (record) => record.kind === url.searchParams.get("kind"),
      );
    else if (path === "/staff/clinical-master-data")
      data = { value: { vaccinationSchedule: { rows: [] } } };
    else if (path === "/staff/external-results")
      data =
        scenario === "historical-results"
          ? [
              {
                id: "earlier-external",
                status: "captured",
                visitId: "earlier-visit",
              },
              { id: "unlinked-external", status: "captured" },
            ]
          : [];
    return route.fulfill({ json: { data } });
  });
  await page.goto("https://summary-parity.praxisrx.invalid/");
  await page.addScriptTag({ content: script });
  await expect(page.locator(".clinical-patient-summary")).toBeVisible();
  if (scenario !== "denied")
    await expect
      .poll(() => reads.filter((path) => path === "/staff/records").length)
      .toBeGreaterThanOrEqual(4);
  await expect
    .poll(() => page.evaluate(() => (window as any).summaryPendingDataLoads()))
    .toBe(0);
  await expect(
    page.locator('.clinical-patient-summary [aria-busy="true"]'),
  ).toHaveCount(0);
  return { reads, writes, orders };
}

async function actionCounts(page: Page) {
  return Promise.all(
    cards.map((selector) =>
      page.locator(selector).locator(".clinical-summary-view").count(),
    ),
  );
}

for (const scenario of scenarios)
  test(`clinical summary action availability matches Arabic and English for ${scenario}`, async ({
    page,
  }) => {
    const outcomes: number[][] = [];
    for (const lang of ["ar", "en"] as const) {
      const f = await fixture(page, lang, scenario);
      const expected =
        scenario === "populated"
          ? [1, 1, 1, 1, 1, 1, 1, 0, 0]
          : scenario === "current-result"
            ? [0, 0, 0, 0, 0, 0, 0, 1, 0]
            : cards.map(() => 0);
      await expect.poll(() => actionCounts(page)).toEqual(expected);
      outcomes.push(await actionCounts(page));
      if (scenario === "denied") expect(f.reads).toEqual([]);
      if (scenario === "populated") {
        const view = page.locator(
          ".clinical-measurements .clinical-summary-view",
        );
        await view.click();
        const dialog = page.getByRole("dialog");
        await expect(
          dialog
            .locator(".clinical-measurement-detail")
            .filter({ hasText: lang === "ar" ? "الوزن" : "Weight" }),
        ).toContainText("0");
        await expect(
          dialog
            .locator(".clinical-measurement-detail")
            .filter({ hasText: lang === "ar" ? "مؤكد" : "Verified" }),
        ).toContainText(lang === "ar" ? "لا" : "No");
        await page.keyboard.press("Escape");
        await expect(view).toBeFocused();
        for (const selector of [
          ".clinical-allergies",
          ".clinical-chronic-conditions",
        ]) {
          await page
            .locator(selector)
            .locator(".clinical-summary-view")
            .click();
          await expect(
            page.getByRole("dialog").locator(".clinical-history-detail-card"),
          ).toHaveCount(1);
          await page.keyboard.press("Escape");
        }
      }
      if (scenario === "current-result") {
        const view = page.locator(
          ".clinical-overview-tests .clinical-summary-view",
        );
        await view.click();
        await expect(page.getByRole("dialog")).toContainText(
          "Current visit saved result",
        );
        await page.evaluate(() => (window as any).setSummaryOrders([]));
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(view).toHaveCount(0);
        await page.evaluate(
          (orders) => (window as any).setSummaryOrders(orders),
          f.orders,
        );
        await expect(view).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      expect(f.writes).toEqual([]);
    }
    expect(outcomes[0]).toEqual(outcomes[1]);
  });
