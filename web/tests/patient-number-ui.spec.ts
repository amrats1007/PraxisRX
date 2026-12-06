import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

const code = buildSync({
  stdin: {
    contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {PatientIdentity} from './src/patients/patient-search';
import {receptionPatientReference} from './src/reception/reception-model';
import {AppContext} from './src/shared/ui';
window.patientReference = receptionPatientReference;
window.showPatientIdentity = patient => createRoot(document.getElementById('root')).render(
  <AppContext.Provider value={{lang:'ar'}}><PatientIdentity patient={patient}/></AppContext.Provider>
);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

test.beforeEach(async ({ page }) => {
  await page.goto("about:blank");
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: code });
});

test("patient references use the persistent decimal number without truncation or UUID conversion", async ({
  page,
}) => {
  const values = await page.evaluate(() => {
    const reference = (window as any).patientReference;
    return [
      reference({
        id: "01a1411b-299e-75f7-8261-947760841052",
        patientNumber: "12345",
      }),
      reference({
        id: "01a1411b-299e-75f7-8261-947760841052",
        patient_number: "9007199254740993",
      }),
      reference({ id: "01a1411b-299e-75f7-8261-947760841052" }),
      reference({ patientNumber: "C949C010" }),
    ];
  });
  expect(values).toEqual(["12345", "9007199254740993", "—", "—"]);
});

test("Arabic patient lookup displays the public numeric reference and keeps the internal UUID hidden", async ({
  page,
}) => {
  await page.evaluate(() =>
    (window as any).showPatientIdentity({
      id: "01a1411b-299e-75f7-8261-947760841052",
      patientNumber: "12345",
      name: "مريض للاختبار",
      dob: "2020-01-01",
      phone: "01000000000",
    }),
  );
  const identity = page.locator(".patient-match-identity");
  await expect(identity.locator("bdi").first()).toHaveText("12345");
  await expect(identity).not.toContainText("947760841052");
});
