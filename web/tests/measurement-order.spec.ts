import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { summaryMeasurements } from "../src/clinical/clinical-summary-history-model";
import {
  clinicalHistorySummary,
  historyMeasurements,
} from "../src/clinical/clinical-tab-history-model";
import { comparisonColumns } from "../src/measurements/measurement-comparison-model";
import { measurementLinkedDetails } from "../src/measurements/intake-measurements";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
import { registrationDesignFixture } from "./helpers/registration-design-fixture";
import { growthMetrics } from "../src/growth/growth-model";

const fields = [
  { key: "customZ", nameEn: "First custom" },
  { key: "weight", nameEn: "Weight" },
  { key: "headCircumference", nameEn: "Head Circumference" },
  { key: "bmi", nameEn: "BMI" },
  { key: "height", nameEn: "Height" },
  { key: "customA", nameEn: "Second custom" },
];
const visit = {
  id: "saved",
  observations: {
    customA: { value: false },
    retired: { value: "Historical detail", unit: "old" },
    headCircumference: { value: 48, unit: "cm" },
    bmi: { value: 16 },
    customZ: { value: 0 },
    weight: { value: 12, unit: "kg" },
    height: { value: 90, unit: "cm", posture: "standing" },
  },
};
const expected = [
  "height",
  "weight",
  "bmi",
  "headCircumference",
  "customZ",
  "customA",
  "retired",
];

test("measurement comparison uses the administration order before configured custom and retired fields", () => {
  const original = structuredClone({ fields, visit });
  expect(comparisonColumns([visit], fields).map((field) => field.key)).toEqual(
    expected,
  );
  expect({ fields, visit }).toEqual(original);
  expect(Object.keys(growthMetrics)).toEqual(expected.slice(0, 4));
});

test("visit history and its preview follow administration order without changing saved observations", () => {
  const original = structuredClone(visit);
  expect(
    historyMeasurements(visit, "visitIntake", fields).map(([key]) => key),
  ).toEqual(expected);
  expect(
    historyMeasurements(visit, "growth", fields).map(([key]) => key),
  ).toEqual(expected.slice(0, 4));
  const preview = clinicalHistorySummary(
    { id: "saved", date: "", visit, records: [], orders: [] },
    "visitIntake",
    false,
    fields,
  );
  expect(preview.indexOf("Height:")).toBeLessThan(preview.indexOf("Weight:"));
  expect(preview.indexOf("First custom:")).toBeLessThan(
    preview.indexOf("Second custom:"),
  );
  expect(visit).toEqual(original);
});

test("patient summaries use administration order for saved objects and JSON, retaining zero and false", () => {
  for (const observations of [
    visit.observations,
    JSON.stringify(visit.observations),
  ]) {
    const values = summaryMeasurements({ observations }, fields);
    expect(values.map(([key]) => key)).toEqual(expected);
    expect(values.find(([key]) => key === "customZ")?.[1].value).toBe(0);
    expect(values.find(([key]) => key === "customA")?.[1].value).toBe(false);
  }
});

test("linked values follow their definition order and retain retired historical details", () => {
  const field = {
    key: "height",
    linkedFields: [
      { key: "z", nameEn: "First" },
      { key: "a", nameEn: "Second" },
    ],
  };
  expect(
    measurementLinkedDetails(
      field,
      { linkedValues: { a: false, retired: "old", z: 0 } },
      "en",
    ),
  ).toEqual(["First: 0", "Second: No", "retired: old"]);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} administration, reception, doctor and patient visit details render the same measurement order`, async ({
    page,
  }) => {
    const fixed = new Set(["height", "weight", "bmi", "headCircumference"]);
    const definitions = fields.map((field) => ({
      ...field,
      nameAr: `ع ${field.nameEn}`,
      unit: "",
      type: "number",
      required: false,
      protected: fixed.has(field.key),
    }));
    const saved = {
      ...visit,
      patientId: "patient",
      arrivedAt: "2026-10-01T10:00:00Z",
      version: 1,
      status: "in_room",
    };
    await page.route("https://order.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<div id="root"></div>',
      }),
    );
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      let data: any = [];
      if (path.endsWith("/application-access"))
        data = openApplicationStates(["*"]);
      else if (path.endsWith("/data-access"))
        data = { closed: false, version: 0 };
      else if (path.endsWith("/preparation"))
        data = {
          visit: saved,
          intake: {
            version: 1,
            observations: saved.observations,
            fields: definitions,
            requirements: [],
            observationHistory: [],
          },
        };
      else if (path.endsWith("/intake-settings"))
        data = { fields: definitions };
      else if (path.endsWith("/staff/visits")) data = [saved];
      return route.fulfill({ json: { data } });
    });
    await page.goto("https://order.praxisrx.invalid/");
    await page.evaluate((language) => {
      document.documentElement.lang = language;
      document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    }, lang);
    const code = buildSync({
      stdin: {
        resolveDir: process.cwd(),
        loader: "tsx",
        contents: `
        import React from 'react'; import {createRoot} from 'react-dom/client';
        import {AppContext} from './src/shared/ui'; import {dictionary} from './src/shared/i18n';

        import {VitalsSettings} from './src/measurements/vitals-settings'; import {VisitIntake} from './src/visits/visit-intake';
        import {HistoricalMeasurements} from './src/clinical/clinical-tab-history'; import {PatientDirectoryVisits} from './src/patients/patient-directory-visits';
        import {ClinicalPatientSummary} from './src/clinical/clinical-patient-summary';
        const fields=${JSON.stringify(definitions)}, visit=${JSON.stringify(saved)}, lang=${JSON.stringify(lang)};
        const context={actor:{id:'reader',portal:'staff',workspaceRole:'doctor',permissions:['*']},lang,t:key=>dictionary[lang][key]||key,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},changed:()=>{},notify:()=>{}};
        createRoot(document.getElementById('root')).render(<AppContext.Provider value={context}>
          <section id="administration"><VitalsSettings value={{fields}} version={1} onSave={async()=>{}}/></section>
          <section id="reception"><VisitIntake visitId="saved" draftKey="reception" measurementsOnly/></section>
          <section id="doctor"><VisitIntake visitId="saved" draftKey="doctor" clinical/></section>
          <section id="history"><HistoricalMeasurements visit={visit} fields={fields} tab="measurements"/></section>
          <section id="directory"><PatientDirectoryVisits patientId="patient" clinic={{}}/></section>
          <section id="patient-summary"><ClinicalPatientSummary patientId="patient" visit={visit} visitHistory={{data:[visit]}} tests={{data:[]}}/></section>
        </AppContext.Provider>);
      `,
      },
      bundle: true,
      alias: sourceAliases,
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      loader: { ".css": "empty" },
      write: false,
    }).outputFiles[0].text;
    await page.addScriptTag({ content: code });
    const labels = definitions.map(
      (field) => field[lang === "ar" ? "nameAr" : "nameEn"],
    );
    const expectedLabels = expected
      .filter((key) => key !== "retired")
      .map(
        (key) =>
          definitions.find((field) => field.key === key)![
            lang === "ar" ? "nameAr" : "nameEn"
          ],
      );
    await page
      .locator("#administration")
      .getByRole("tab", {
        name:
          lang === "ar"
            ? "القياسات والعلامات الحيوية"
            : "Measurements & Vital Signs",
        exact: true,
      })
      .click();
    await expect(
      page.locator("#administration .vitals-system-catalog h3"),
    ).toHaveText(expectedLabels.slice(0, 4));
    await expect(
      page.locator("#administration .vitals-settings-option strong"),
    ).toHaveText(expectedLabels.slice(4));
    await expect
      .poll(() =>
        page
          .locator("#reception [data-measurement]")
          .evaluateAll((items) =>
            items.map((item) => item.getAttribute("data-measurement")),
          ),
      )
      .toEqual(expected.slice(0, 6));
    await expect
      .poll(() =>
        page
          .locator("#doctor [data-measurement]")
          .evaluateAll((items) =>
            items.map((item) => item.getAttribute("data-measurement")),
          ),
      )
      .toEqual(expected);
    await expect(
      page.locator("#history .clinical-history-measurements dt"),
    ).toHaveText([...expectedLabels, "retired"]);
    await expect
      .poll(() =>
        page
          .locator("#directory th")
          .allTextContents()
          .then((items) =>
            items.filter((item) => labels.includes(item) || item === "retired"),
          ),
      )
      .toEqual([...expectedLabels, "retired"]);
    await expect
      .poll(() =>
        page
          .locator(
            "#patient-summary .clinical-summary-measurements .reception-pill",
          )
          .evaluateAll((items) =>
            items.map(
              (item) => item.getAttribute("data-tooltip")?.split(":")[0],
            ),
          ),
      )
      .toEqual([...expectedLabels, "retired"]);
  });

  test(`${lang} registration follows the same administration order`, async ({
    page,
  }) => {
    const f = await registrationDesignFixture(page, {
      lang,
      permissions: ["*"],
    });
    await page.route("**/api/v1/staff/reception/intake-settings", (route) =>
      route.fulfill({
        json: {
          data: {
            fields: fields.map((field) => ({
              ...field,
              nameAr: `ع ${field.nameEn}`,
            })),
            visitTypes: [],
          },
        },
      }),
    );
    await page
      .locator(".reception-patient-search")
      .getByRole("combobox")
      .fill("Nour");
    await page
      .locator(".reception-patient-search")
      .getByRole("option")
      .filter({ hasText: f.patient.name })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .locator(".registration-intake-details > summary")
      .first()
      .click();
    await expect
      .poll(() =>
        dialog
          .locator(".measurement-field [name]")
          .evaluateAll((items) =>
            items.map((item) => item.getAttribute("name")),
          )
          .then((keys) => keys.filter((key) => expected.includes(key!))),
      )
      .toEqual(expected.slice(0, 6));
  });
}
