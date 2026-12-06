import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {ClinicalProfile} from './src/clinical/clinical-history';import {AppContext} from './src/shared/ui';import {dictionary} from './src/shared/i18n';
const lang=document.body.dataset.lang;
const app={lang,t:k=>dictionary[lang][k]||k,actor:{id:'physician',portal:'staff',permissions:JSON.parse(document.body.dataset.permissions||'null')||['clinical.create','clinical.write','clinical.read']},online:true,refresh:0,epochs:{},accessRevision:0,drafts:{current:{}},receptionDrafts:{current:{}},receptionAccessPending:false,notify:()=>{},changed:()=>{}};
function Fixture(){const [revision,setRevision]=useState();window.replaceRevision=setRevision;return <AppContext.Provider value={app}><ClinicalProfile patientId="synthetic-child" visitId={document.body.dataset.visitId} revision={revision}/></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
for (const lang of ["ar", "en"] as const) {
  test(`${lang} first clinical profile is editable and its saved record requires Edit for further changes`, async ({
    page,
  }) => {
    const writes: { path: string; method: string; body: any }[] = [];
    await page.route(
      "https://clinical-edit.praxisrx.invalid/**",
      async (route) => {
        const req = route.request(),
          path = new URL(req.url()).pathname;
        if (!path.startsWith("/api/"))
          return route.fulfill({
            contentType: "text/html",
            body: `<body data-lang="${lang}"><div id="root"></div></body>`,
          });
        if (req.method() === "GET")
          return route.fulfill({ json: { data: null } });
        const body = req.postDataJSON();
        writes.push({ path, method: req.method(), body });
        return route.fulfill({
          json: {
            data: {
              id: "saved-profile",
              patientId: "synthetic-child",
              kind: "longitudinal_history",
              status: "saved",
              version: body.version ? body.version + 1 : 1,
              body: body.body || { profile: body.profile },
            },
          },
        });
      },
    );
    await page.goto("https://clinical-edit.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const history = page.locator(".medical-history-section-history");
    const birth = page.locator('[name="birthHistory"]');
    await expect(birth).toBeEnabled();
    await birth.fill("First clinical history");
    const save = history.getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(birth).toBeDisabled();
    expect(writes[0].path).toBe("/api/v1/staff/clinical-profiles");
    await history
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await birth.fill("Updated saved history");
    await expect(page.locator('[name="reason"]')).toHaveCount(0);
    await save.click();
    await expect(birth).toBeDisabled();
    await expect(birth).toHaveValue("Updated saved history");
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({
      path: "/api/v1/staff/records/saved-profile",
      method: "PUT",
      body: {
        version: 1,
        body: { profile: { birthHistory: "Updated saved history" } },
      },
    });
    const edit = history.getByRole("button", {
      name: lang === "ar" ? "تعديل" : "Edit",
      exact: true,
    });
    await edit.click();
    await expect(birth).toBeEnabled();
    await page.evaluate(() =>
      (window as any).replaceRevision({
        id: "saved-profile",
        patientId: "synthetic-child",
        status: "saved",
        version: 4,
        body: { profile: { birthHistory: "Newer authoritative history" } },
      }),
    );
    await expect(birth).toBeDisabled();
    expect(writes).toHaveLength(2);
    await edit.click();
    await birth.fill("Reviewed newer profile");
    await save.click();
    await expect(birth).toBeDisabled();
    expect(writes[2]).toMatchObject({
      path: "/api/v1/staff/records/saved-profile",
      method: "PUT",
      body: { version: 4 },
    });
  });
}

for (const scenario of [
  "saved revision",
  "merged patient",
  "legacy without create",
  "new visit with legacy history",
  "new visit with previous visit history",
  "exact visit record",
  "new visit from restricted history",
] as const)
  test(`medical history preserves visit ownership for ${scenario}`, async ({
    page,
  }) => {
    const writes: any[] = [];
    const profile = (text: string) => ({
      profile: {
        birthHistory: text,
        allergyAssessment: "unknown",
        allergies: [],
        conditionAssessment: "unknown",
        chronicConditions: [],
      },
    });
    const legacy = {
      id: "legacy",
      patientId: "synthetic-child",
      kind: "longitudinal_history",
      status: "saved",
      version: 1,
      createdAt: "2026-10-21T10:00:00Z",
      body: profile("Legacy history"),
    };
    const selected = {
      ...legacy,
      id: "selected",
      visitId: "selected-visit",
      createdAt: "2026-10-20T10:00:00Z",
      body: profile("Selected visit history"),
    };
    await page.route(
      "https://clinical-edit.praxisrx.invalid/**",
      async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        if (!path.startsWith("/api/"))
          return route.fulfill({
            contentType: "text/html",
            body: `<body data-lang="en" ${scenario === "saved revision" ? "" : 'data-visit-id="selected-visit"'} ${scenario === "legacy without create" ? `data-permissions='["clinical.read","clinical.write"]'` : ""}><div id="root"></div></body>`,
          });
        if (request.method() === "GET")
          return route.fulfill({
            json: {
              data: path.endsWith("/records")
                ? scenario === "exact visit record"
                  ? [legacy, selected]
                  : scenario === "legacy without create"
                    ? [legacy]
                    : []
                : path.endsWith("/clinical-profiles") &&
                    [
                      "legacy without create",
                      "new visit with legacy history",
                      "new visit with previous visit history",
                    ].includes(scenario)
                  ? {
                      ...legacy,
                      ...(scenario === "new visit with previous visit history"
                        ? { visitId: "previous-visit" }
                        : {}),
                    }
                  : null,
            },
          });
        const body = request.postDataJSON();
        writes.push({ path, body });
        return route.fulfill({
          json: {
            data: {
              ...selected,
              id: "saved",
              patientId: body.patientId,
              visitId: body.visitId,
              body: { profile: body.profile },
            },
          },
        });
      },
    );
    await page.goto("https://clinical-edit.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const history = page.locator(".medical-history-section-history");
    if (scenario === "legacy without create") {
      await expect(page.locator(".medical-history-form")).toHaveCount(0);
      await expect(page.locator(".medical-history-card")).not.toContainText(
        "Legacy history",
      );
      await expect(
        page.getByRole("button", { name: "Save", exact: true }),
      ).toHaveCount(0);
      await expect(page.locator(".medical-history-card")).toContainText(
        "requires permission to create",
      );
      expect(writes).toEqual([]);
      return;
    }
    if (
      scenario === "new visit with legacy history" ||
      scenario === "new visit with previous visit history"
    ) {
      const birth = page.locator('[name="birthHistory"]');
      await expect(birth).toHaveValue("");
      await expect(birth).toBeEditable();
      await birth.fill("New independent visit history");
      await history.getByRole("button", { name: "Save", exact: true }).click();
      await expect(birth).toBeDisabled();
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({
        path: "/api/v1/staff/clinical-profiles",
        body: {
          patientId: "synthetic-child",
          visitId: "selected-visit",
          profile: { birthHistory: "New independent visit history" },
        },
      });
      expect(writes[0].body.sourceId).toBeUndefined();
      expect(writes[0].body.version).toBeUndefined();
      return;
    }
    if (scenario === "exact visit record") {
      await expect(page.locator('[name="birthHistory"]')).toHaveValue(
        "Selected visit history",
      );
      return;
    }
    await page.evaluate(
      ({ merged, body }) =>
        (window as any).replaceRevision({
          id: "signed",
          patientId: merged ? "merged-source" : "synthetic-child",
          visitId: "source-visit",
          status: "saved",
          restricted: true,
          version: 2,
          body,
        }),
      {
        merged: scenario === "merged patient",
        body: profile("Saved history"),
      },
    );
    const birth = page.locator('[name="birthHistory"]');
    if (scenario === "merged patient") {
      await expect(birth).toHaveValue("");
      await expect(birth).toBeEditable();
      await expect(page.locator(".medical-history-card")).toContainText(
        "independent history for the current patient file",
      );
    } else {
      await expect(birth).toBeDisabled();
      await history.getByRole("button", { name: "Edit", exact: true }).click();
    }
    await birth.fill("Reviewed history");
    await history.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    if (scenario === "saved revision") {
      expect(writes[0]).toMatchObject({
        path: "/api/v1/staff/records/signed",
        body: {
          version: 2,
          body: { profile: { birthHistory: "Reviewed history" } },
        },
      });
      expect(writes[0].body.sourceId).toBeUndefined();
    } else {
      expect(writes[0]).toMatchObject({
        path: "/api/v1/staff/clinical-profiles",
        body: { patientId: "synthetic-child", visitId: "selected-visit" },
      });
      if (scenario === "merged patient") {
        expect(writes[0].body.sourceId).toBeUndefined();
        expect(writes[0].body.version).toBeUndefined();
      }
    }
    if (scenario === "new visit from restricted history") {
      expect(writes[0]).toMatchObject({
        path: "/api/v1/staff/clinical-profiles",
        body: {
          patientId: "synthetic-child",
          visitId: "selected-visit",
          sourceId: "signed",
          version: 2,
        },
      });
    }
  });
