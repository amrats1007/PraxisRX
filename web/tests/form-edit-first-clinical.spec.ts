import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {ClinicalProfile} from './src/clinical-history';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';
const lang=document.body.dataset.lang;
const app={lang,t:k=>dictionary[lang][k]||k,actor:{id:'physician',portal:'staff',permissions:['clinical.create','clinical.write','clinical.read']},online:true,refresh:0,epochs:{},accessRevision:0,drafts:{current:{}},receptionDrafts:{current:{}},receptionAccessPending:false,notify:()=>{},changed:()=>{}};
function Fixture(){const [revision,setRevision]=useState();window.replaceRevision=setRevision;return <AppContext.Provider value={app}><ClinicalProfile patientId="synthetic-child" revision={revision}/></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
for (const lang of ["ar", "en"] as const) {
  test(`${lang} first clinical profile is editable and its saved draft requires Edit for further changes`, async ({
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
              status: "draft",
              version: body.version ? body.version + 1 : 1,
              body: body.body || { profile: body.profile },
            },
          },
        });
      },
    );
    await page.goto("https://clinical-edit.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const birth = page.locator('[name="birthHistory"]');
    await expect(birth).toBeEnabled();
    await birth.fill("First clinical history");
    const save = page.getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect(birth).toBeDisabled();
    expect(writes[0].path).toBe("/api/v1/staff/clinical-profiles");
    await page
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
    const edit = page.getByRole("button", {
      name: lang === "ar" ? "تعديل" : "Edit",
      exact: true,
    });
    await edit.click();
    await expect(birth).toBeEnabled();
    await page.evaluate(() =>
      (window as any).replaceRevision({
        id: "saved-profile",
        patientId: "synthetic-child",
        status: "draft",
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
