import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';import{PatientRecordBody,PatientRecordCard}from'./src/patients/patient-record-card';import{ClinicalVisitDetails}from'./src/clinical/clinical-tab-history';import Modal from './src/shared/modal';
const c=window.fixtureConfig;const resource={data:[],loading:false,error:'',hasMore:false,reload:()=>{}};const entry={id:'visit',visitId:'visit',date:'2026-11-01',visit:{id:'visit',patientId:'patient'},records:[c.record],orders:[]};createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang:c.lang,t:k=>dictionary[c.lang][k]||k,actor:{id:'reader',portal:c.portal,permissions:c.permissions},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:()=>{},changed:()=>{}}}>{c.surface==='history'?<ClinicalVisitDetails entry={entry} patientId="patient" tab="prescription" onClose={()=>{}}/>:c.surface==='file'?<PatientRecordCard record={c.record} presentation="file" artifacts={[]} readOnly/>:<Modal title="Prescription details" closeLabel="Close" onClose={()=>{}}><PatientRecordBody record={c.record} legacy/></Modal>}</AppContext.Provider>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const css = [
  "style.css",
  "shared/design-system.css",
  "shared/system-theme.css",
  "shared/modal.css",
  "prescriptions/prescription-record-body.css",
  "clinical/clinical-tab-history.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(
  page: Page,
  {
    lang = "en",
    surface = "history",
    selection = ["selected", "resulted", "cancelled", "restricted", "foreign"],
    portal = "staff",
    permissions = ["clinical.read"],
    fail = false,
    linked = true,
  }: {
    lang?: string;
    surface?: string;
    selection?: string[] | null;
    portal?: string;
    permissions?: string[];
    fail?: boolean;
    linked?: boolean;
  } = {},
) {
  const record = {
    id: "rx",
    patientId: "patient",
    visitId: linked ? "visit" : undefined,
    kind: "prescription",
    status: "saved",
    version: 1,
    body: {
      medicines: [{ name: "Saved medicine", amount: 2, unit: "ml" }],
      instructions: "Saved instructions",
      ...(selection === null ? {} : { selectedTestOrderIds: selection }),
    },
  };
  const orders = [
    {
      id: "unselected",
      visitId: "visit",
      name: "Unselected test",
      status: "ordered",
      createdAt: "2026-11-01T08:00:00Z",
    },
    {
      id: "selected",
      visitId: "visit",
      name: "CBC",
      category: "laboratory",
      instructions: "Morning sample",
      status: "ordered",
      createdAt: "2026-11-01T09:00:00Z",
    },
    {
      id: "resulted",
      visitId: "visit",
      name: "Urinalysis",
      category: "Custom category",
      status: "resulted",
      result: { text: "Do not display result" },
      createdAt: "2026-11-01T10:00:00Z",
    },
    {
      id: "cancelled",
      visitId: "visit",
      name: "Cancelled test",
      status: "cancelled",
    },
    {
      id: "restricted",
      visitId: "visit",
      name: "Restricted test",
      status: "ordered",
      restricted: true,
    },
    {
      id: "foreign",
      visitId: "other-visit",
      name: "Other visit test",
      status: "ordered",
    },
  ];
  const reads: URL[] = [],
    writes: string[] = [];
  await page.route(
    "https://prescription-record.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root"></div></body></html>`,
        });
      if (req.method() !== "GET") writes.push(url.pathname);
      if (url.pathname.endsWith("/test-orders")) {
        reads.push(url);
        if (fail)
          return route.fulfill({
            status: 500,
            json: {
              error: {
                code: "failed",
                message: "Unable to load requested tests",
              },
            },
          });
        const offset = Number(url.searchParams.get("offset") || 0);
        const visibleOrders =
          portal === "guardian"
            ? orders.filter(
                (order) => order.status === "resulted" && !order.restricted,
              )
            : orders;
        return route.fulfill({
          headers: {
            "X-Page-Limit": "2",
            "X-Has-More": String(offset + 2 < visibleOrders.length),
          },
          json: { data: visibleOrders.slice(offset, offset + 2) },
        });
      }
      return route.fulfill({
        json: { data: url.pathname.endsWith("/records") ? [record] : [] },
      });
    },
  );
  await page.goto("https://prescription-record.praxisrx.invalid/");
  await page.evaluate(
    (config) => {
      (window as any).fixtureConfig = config;
    },
    { record, lang, surface, portal, permissions },
  );
  await page.addScriptTag({ content: script });
  return { reads, writes };
}

for (const lang of ["ar", "en"])
  for (const surface of ["history", "file", "legacy"])
    test(`${lang} ${surface} prescription details show saved requested tests before instructions`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: lang === "ar" ? 390 : 1440,
        height: 1100,
      });
      const f = await fixture(page, { lang, surface });
      const section = page.getByRole("region", {
        name: lang === "ar" ? "الفحوصات المطلوبة" : "Requested Tests",
        exact: true,
      });
      await expect(section).toBeVisible();
      await expect(section.getByRole("listitem")).toHaveCount(2);
      await expect(section).not.toContainText(
        lang === "ar" ? "الفحص:" : "Test:",
      );
      await expect(
        section.getByRole("listitem").first().locator("dt"),
      ).toHaveText(
        lang === "ar" ? ["الفئة:", "ملاحظات:"] : ["Category:", "Notes:"],
      );
      await expect(section).toContainText("CBC");
      await expect(section).toContainText("Morning sample");
      await expect(section).toContainText("Urinalysis");
      await expect(section).toContainText(
        lang === "ar" ? "تحليل" : "Laboratory",
      );
      await expect(section).toContainText("Custom category");
      for (const text of [
        "Unselected test",
        "Cancelled test",
        "Restricted test",
        "Other visit test",
        "Do not display result",
      ])
        await expect(section).not.toContainText(text);
      await expect(section.locator("input,textarea,select,button")).toHaveCount(
        0,
      );
      expect(f.reads).toHaveLength(3);
      expect(
        f.reads.every(
          (url) =>
            url.searchParams.get("patientId") === "patient" &&
            url.searchParams.get("visitId") === "visit",
        ),
      ).toBe(true);
      expect(
        await section.evaluate(
          (node) =>
            !!(
              node.compareDocumentPosition(
                document.querySelector(".prescription-instructions")!,
              ) & Node.DOCUMENT_POSITION_FOLLOWING
            ),
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await section.screenshot({
        path: test.info().outputPath(`requested-tests-${lang}-${surface}.png`),
      });
      if (lang === "ar" && surface === "history") {
        await page.setViewportSize({ width: 1440, height: 1100 });
        await section.screenshot({
          path: test
            .info()
            .outputPath("requested-tests-ar-history-desktop.png"),
        });
      }
      expect(f.writes).toEqual([]);
    });

test("legacy prescriptions without a saved selection show eligible visit tests", async ({
  page,
}) => {
  await fixture(page, { selection: null });
  const section = page.getByRole("region", {
    name: "Requested Tests",
    exact: true,
  });
  await expect(section.getByRole("listitem")).toHaveCount(3);
  await expect(section).toContainText("Unselected test");
});

test("an explicitly empty selection shows an empty section without reading visit tests", async ({
  page,
}) => {
  const f = await fixture(page, { selection: [] });
  const section = page.getByRole("region", {
    name: "Requested Tests",
    exact: true,
  });
  await expect(section).toContainText(
    "No tests selected for this prescription.",
  );
  expect(f.reads).toEqual([]);
});

test("unlinked prescriptions do not read tests from other patient visits", async ({
  page,
}) => {
  const f = await fixture(page, { surface: "legacy", linked: false });
  await expect(
    page.getByRole("region", { name: "Requested Tests", exact: true }),
  ).toContainText("No requested tests are available for this prescription.");
  expect(f.reads).toEqual([]);
});

test("guardian prescription details read requested tests through the guardian endpoint", async ({
  page,
}) => {
  const f = await fixture(page, {
    surface: "legacy",
    portal: "guardian",
    permissions: [],
  });
  await expect(
    page
      .getByRole("region", { name: "Requested Tests", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "Requested Tests", exact: true }),
  ).toContainText("Urinalysis");
  expect(
    f.reads.every((url) => url.pathname === "/api/v1/guardian/test-orders"),
  ).toBe(true);
});

test("guardian pending test selections are reported as unavailable rather than unselected", async ({
  page,
}) => {
  await fixture(page, {
    surface: "legacy",
    portal: "guardian",
    permissions: [],
    selection: ["selected"],
  });
  const section = page.getByRole("region", {
    name: "Requested Tests",
    exact: true,
  });
  await expect(section).toContainText(
    "No requested tests are available for this prescription.",
  );
  await expect(section).not.toContainText(
    "No tests selected for this prescription.",
  );
});

test("a failed requested-tests read is shown as an error rather than an empty prescription", async ({
  page,
}) => {
  await fixture(page, { fail: true });
  const section = page.getByRole("region", {
    name: "Requested Tests",
    exact: true,
  });
  await expect(section).toContainText("Unable to load requested tests");
  await expect(section).not.toContainText(
    "No tests selected for this prescription.",
  );
});

test("readers without test access do not request test data or show a false empty state", async ({
  page,
}) => {
  const f = await fixture(page, {
    surface: "legacy",
    permissions: ["records.read"],
  });
  const section = page.getByRole("region", {
    name: "Requested Tests",
    exact: true,
  });
  await expect(section).toContainText(
    "Requested tests are not available to this account.",
  );
  await expect(section).not.toContainText(
    "No tests selected for this prescription.",
  );
  expect(f.reads).toEqual([]);
});
