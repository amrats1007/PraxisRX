import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { registrationMeasurements } from "../src/intake-measurements";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const fields = [{ key: "weight", unit: "kg" }];
const previous = {
  weight: { value: 15, unit: "kg", measuredAt: "2026-10-06T08:55:00Z" },
};

test("automatic measurement times use server assignment even when the client clock is ahead", () => {
  const realDate = globalThis.Date;
  const ahead = new Date("2099-01-01T00:00:00Z");
  globalThis.Date = class extends realDate {
    constructor(value?: any) {
      super(value === undefined ? ahead.getTime() : value);
    }
    static now() {
      return ahead.getTime();
    }
  } as DateConstructor;
  try {
    for (const automaticMetadata of [undefined, true, false]) {
      const created = registrationMeasurements(
        fields,
        { weight: "16" },
        {
          automaticMetadata,
        },
      );
      expect(created.weight).toEqual({ value: 16, unit: "kg" });
      const changed = registrationMeasurements(
        fields,
        { weight: "16" },
        {
          previous,
          automaticMetadata,
        },
      );
      expect(changed.weight).toEqual({ value: 16, unit: "kg" });
    }
    expect(
      registrationMeasurements(fields, { weight: "15" }, { previous }).weight,
    ).toBe(previous.weight);
  } finally {
    globalThis.Date = realDate;
  }
});

test("an explicit manual measurement time retains its timezone offset", () => {
  const result = registrationMeasurements(
    fields,
    {
      weight: "16",
      weightTime: "2026-10-06T10:45:00+02:00",
    },
    { automaticMetadata: false },
  );
  expect(result.weight.measuredAt).toBe("2026-10-06T08:45:00.000Z");
});

for (const lang of ["ar", "en"] as const) {
  for (const clinical of [false, true]) {
    test(`${lang} ${clinical ? "physician" : "reception"} saves measurements with a workstation clock ahead of the server`, async ({
      page,
    }) => {
      test.setTimeout(90000);
      const ar = lang === "ar";
      const permissions = [
        "visits.intake.read",
        "visits.intake",
        "visits.intake.create",
        ...(clinical
          ? ["clinical.read", "clinical.create", "clinical.write"]
          : []),
      ];
      const writes: any[] = [];
      await page.route(
        "http://measurement.praxisrx.invalid/**",
        async (route) => {
          const request = route.request();
          const path = new URL(request.url()).pathname;
          if (!path.startsWith("/api/"))
            return route.fulfill({
              contentType: "text/html",
              body: '<div id="root"></div>',
            });
          let data: any = [];
          if (path.endsWith("/application-access"))
            data = openApplicationStates(permissions);
          else if (path.endsWith("/data-access"))
            data = {
              closed: false,
              version: 0,
              canClose: false,
              canOpen: false,
            };
          else if (path.endsWith("/preparation"))
            data = {
              visit: { id: "visit", status: "waiting", version: 1 },
              intake: {
                version: 1,
                chiefComplaint: "",
                observations: {},
                requirements: [],
                observationHistory: [],
                fields: [
                  {
                    key: "weight",
                    nameAr: "الوزن",
                    nameEn: "Weight",
                    unit: "kg",
                  },
                ],
              },
            };
          else if (path.endsWith("/observations")) {
            writes.push(request.postDataJSON());
            data = { id: "visit", version: 2 };
          }
          await route.fulfill({ json: { data } });
        },
      );
      await page.addInitScript(() => {
        const RealDate = Date;
        window.Date = class extends RealDate {
          constructor(value?: any) {
            super(value === undefined ? "2099-01-01T12:00:00Z" : value);
          }
          static now() {
            return RealDate.parse("2099-01-01T12:00:00Z");
          }
        } as DateConstructor;
      });
      await page.goto("http://measurement.praxisrx.invalid");
      await page.evaluate(() => {
        window.crypto.randomUUID ||= (() => "synthetic-measurement") as any;
      });
      const code = buildSync({
        stdin: {
          contents: `import React,{useState} from 'react';
          import {createRoot} from 'react-dom/client';
          import {VisitIntake} from './src/visit-intake';
          import {AppContext} from './src/ui';
          import {ApplicationAccessProvider} from './src/application-access';
          import {dictionary} from './src/i18n';
          const drafts={current:{}};
          function Fixture(){const [saved,setSaved]=useState(false);return <AppContext.Provider value={{
            actor:{id:'measurement-user',portal:'staff',permissions:${JSON.stringify(permissions)}},
            lang:${JSON.stringify(lang)},t:k=>dictionary[${JSON.stringify(lang)}][k]||k,
            online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,
            receptionDrafts:drafts,drafts:{current:{}},changed:()=>{},notify:()=>{}
          }}><ApplicationAccessProvider><VisitIntake visitId="visit" draftKey="measurements"
            measurementsOnly={${!clinical}} clinical={${clinical}} clinicalSection="measurements"
            onSaved={()=>setSaved(true)}/>{saved&&<p role="status">Saved</p>}
          </ApplicationAccessProvider></AppContext.Provider>}
          createRoot(document.getElementById('root')).render(<Fixture/>);`,
          loader: "tsx",
          resolveDir: process.cwd(),
        },
        bundle: true,
        format: "iife",
        platform: "browser",
        jsx: "automatic",
        loader: { ".css": "empty" },
        write: false,
      }).outputFiles[0].text;
      await page.addScriptTag({ content: code });
      await page.locator('[name="weight"]').fill("16");
      await page
        .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
        .click();
      await expect(page.getByRole("status")).toHaveText("Saved");
      expect(writes).toHaveLength(1);
      expect(writes[0].observations.weight).toEqual({
        value: 16,
        unit: "kg",
      });
    });
  }
}
