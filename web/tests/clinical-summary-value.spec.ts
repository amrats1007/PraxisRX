import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ClinicalSummaryValue} from './src/clinical/clinical-summary-value';
import {AppContext} from './src/shared/ui';
import {emptyDataText,dictionary} from './src/shared/i18n';
const lang=document.documentElement.lang,ar=lang==='ar';
const contexts=['clinicalAllergyDetails','clinicalChronicConditionDetails','clinicalPatientDiagnosis','clinicalPatientTreatmentPlan','clinicalDoctorNote','clinicalChiefComplaint','clinicalVisitMeasurements','clinicalLatestVaccination'];
const recorded='Recorded clinical detail. '.repeat(20);
function DynamicSummary(){const[hasData,setHasData]=useState(true);window.setSummaryData=setHasData;return <ClinicalSummaryValue title="Changing data" hasData={hasData} text={recorded} forceDetails/>}
createRoot(document.getElementById('root')).render(
  <AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key}}>
    <main className="clinical-workspace clinical-patient-summary">
      <section aria-label="Empty summaries">
        {contexts.map(context=><div key={context}><ClinicalSummaryValue title={context} hasData={false} text={emptyDataText(ar,context)} detailsLabel={context.includes('Details')?(ar?'التفاصيل':'Details'):undefined}/></div>)}
      </section>
      <section aria-label="Recorded summary">
        <ClinicalSummaryValue title="Recorded detail" hasData text={recorded}/>
      </section>
      <section aria-label="Recorded allergy">
        <ClinicalSummaryValue title="Allergy detail" hasData text="Latex" forceDetails detailsLabel={ar?'التفاصيل':'Details'} details={<p>Recorded reaction</p>}/>
      </section>
      <section aria-label="Unavailable details">
        {['', '  ', '—', ar?'البيانات غير متاحة لهذا الحساب':'Details are not available to this account', ar?'لا توجد حساسية حسب التقييم المسجل':'No allergies in the recorded assessment'].map((text,index)=><ClinicalSummaryValue key={index} title="Unavailable" hasData={false} text={text} forceDetails>{index===3?<span>{text}</span>:undefined}</ClinicalSummaryValue>)}
      </section>
      <section aria-label="Recorded matching text">
        <ClinicalSummaryValue title="Saved text" hasData text={emptyDataText(ar,'clinicalDoctorNote')} forceDetails/>
      </section>
      <section aria-label="Changing data"><DynamicSummary/></section>
    </main>
  </AppContext.Provider>
);`,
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
  "shared/modal.css",
  "clinical/clinical-details-modal.css",
  "shared/action-button.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(page: Page, lang: "ar" | "en", width: number) {
  await page.setViewportSize({ width: Math.max(390, width + 40), height: 900 });
  await page.setContent(
    `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${styles}</style></head><body><div id="root" style="width:${width}px;max-width:100%"></div></body></html>`,
  );
  await page.addScriptTag({ content: script });
}

for (const lang of ["ar", "en"] as const) {
  for (const width of [220, 360])
    test(`${lang} empty summary messages never offer details when truncated at ${width}px`, async ({
      page,
    }) => {
      await fixture(page, lang, width);
      const empty = page.getByRole("region", { name: "Empty summaries" });
      await expect(empty.locator(".clinical-summary-preview")).toHaveCount(8);
      await expect(
        empty.getByRole("button", { name: /^(View|Details|عرض|التفاصيل)$/ }),
      ).toHaveCount(0);
      await expect(empty.locator("[data-empty-state='compact']")).toHaveCount(
        8,
      );
      if (lang === "en" && width === 220)
        expect(
          await empty
            .locator(".clinical-summary-preview")
            .evaluateAll((nodes) =>
              nodes.some((node) => node.scrollWidth > node.clientWidth + 1),
            ),
        ).toBe(true);
      await empty.screenshot({
        path: test.info().outputPath(`empty-summaries-${lang}-${width}.png`),
      });
    });

  test(`${lang} recorded summaries retain overflow and explicit detail buttons`, async ({
    page,
  }) => {
    await fixture(page, lang, 220);
    const recorded = page.getByRole("region", { name: "Recorded summary" });
    const view = recorded.getByRole("button", {
      name: lang === "ar" ? "عرض" : "View",
      exact: true,
    });
    await view.click();
    await expect(page.getByRole("dialog")).toHaveText(
      /Recorded clinical detail\./,
    );
    await expect(
      page.getByRole("dialog").locator("input,textarea,[contenteditable=true]"),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(view).toBeFocused();
    await page
      .getByRole("region", { name: "Recorded allergy" })
      .getByRole("button", {
        name: lang === "ar" ? "التفاصيل" : "Details",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Recorded reaction");
  });

  test(`${lang} data availability overrides forced details and translated presentation text`, async ({
    page,
  }) => {
    await fixture(page, lang, 220);
    await expect(
      page
        .getByRole("region", { name: "Unavailable details" })
        .getByRole("button"),
    ).toHaveCount(0);
    const saved = page.getByRole("region", { name: "Recorded matching text" });
    await saved.getByRole("button").click();
    await expect(page.getByRole("dialog")).toContainText(
      lang === "ar" ? "ملاحظة" : "note",
    );
  });

  test(`${lang} removing source data closes its detail dialog without reopening for later data`, async ({
    page,
  }) => {
    await fixture(page, lang, 220);
    const summary = page.getByRole("region", { name: "Changing data" });
    await summary.getByRole("button").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => (window as any).setSummaryData(false));
    await expect(summary.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => (window as any).setSummaryData(true));
    await expect(summary.getByRole("button")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}
