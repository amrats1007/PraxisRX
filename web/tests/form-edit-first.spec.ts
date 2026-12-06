import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CommandForm,AppContext} from './src/shared/ui';
import {dictionary} from './src/shared/i18n';
function Fixture(){
  const [record,setRecord]=useState('a'),[access,setAccess]=useState(0),[online,setOnline]=useState(true),[permission,setPermission]=useState(true),[writes,setWrites]=useState([]),[error,setError]=useState('');
  const lang=document.body.dataset.lang;
  const context={lang,t:k=>dictionary[lang][k]||k,actor:{id:'synthetic-editor',portal:'staff',permissions:permission?['settings.manage']:[]},online,refresh:0,epochs:{},accessRevision:access,receptionAccessPending:false,changed:()=>{},notify:message=>setError(message)};
  return <AppContext.Provider value={context}>
    <button onClick={()=>setRecord(record==='a'?'b':'a')}>Switch record</button>
    <button onClick={()=>{setPermission(false);setAccess(v=>v+1)}}>Revoke access</button>
    <button onClick={()=>setOnline(v=>!v)}>Toggle connection</button>
    <output aria-label="Writes">{JSON.stringify(writes)}</output><output aria-label="Notification">{error}</output>
    <section aria-label="Saved record"><CommandForm editFirst editKey={record} reset={false} submitHint={<label>Extra<input type="checkbox" name="extra"/></label>} disabled={!permission} onSubmit={async values=>{setWrites(previous=>[...previous,values]);if(values.name==='fail')throw Error('Synthetic save failure')}}>
      <label>Name<input name="name" key={record} defaultValue={'Saved '+record}/></label>
      <label>Choice<select name="choice" aria-label="Choice" defaultValue="one"><option value="one">One</option><option value="two">Two</option></select></label>
      <label>Notes<textarea name="notes" defaultValue="Saved notes"/></label>
      <label>Logo<input type="file" name="logo"/></label>
      <button type="button">Add row</button>
    </CommandForm></section>
    <section aria-label="Other saved record"><CommandForm editFirst editKey="other" reset={false} onSubmit={async()=>{}}><label>Other<input name="other" defaultValue="Other saved value"/></label></CommandForm></section>
    <section aria-label="New record"><CommandForm onSubmit={async values=>setWrites(previous=>[...previous,values])}><label>New name<input name="name"/></label></CommandForm></section>
  </AppContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(page: Page, lang: "ar" | "en") {
  await page.route("https://form-edit.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="${lang}"><body data-lang="${lang}"><div id="root"></div></body></html>`,
    }),
  );
  await page.goto("https://form-edit.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return {
    saved: page.getByRole("region", { name: "Saved record", exact: true }),
    edit: lang === "ar" ? "تعديل" : "Edit",
    save: lang === "ar" ? "حفظ" : "Save",
  };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved fields require Edit, remain independent, and save then relock`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    for (const control of await f.saved.locator("input,select,textarea").all())
      await expect(control).toBeDisabled();
    await expect(
      f.saved.getByRole("button", { name: "Add Row", exact: true }),
    ).toBeDisabled();
    await f.saved
      .locator("form")
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    await expect(page.getByLabel("Writes", { exact: true })).toHaveText("[]");
    await f.saved.getByRole("button", { name: f.edit, exact: true }).click();
    await f.saved
      .getByLabel("Name", { exact: true })
      .fill("Updated saved name");
    await f.saved.getByLabel("Choice", { exact: true }).selectOption("two");
    await expect(
      f.saved.getByRole("button", { name: "Add Row", exact: true }),
    ).toBeEnabled();
    await expect(
      page
        .getByRole("region", { name: "Other saved record" })
        .getByLabel("Other", { exact: true }),
    ).toBeDisabled();
    await expect(
      page
        .getByRole("region", { name: "New record" })
        .getByLabel("New name", { exact: true }),
    ).toBeEnabled();
    await f.saved.getByRole("button", { name: f.save, exact: true }).click();
    await expect(f.saved.getByLabel("Name", { exact: true })).toBeDisabled();
    await expect(f.saved.getByLabel("Name", { exact: true })).toHaveValue(
      "Updated saved name",
    );
    await expect(page.getByLabel("Writes", { exact: true })).toContainText(
      '"choice":"two"',
    );
  });

  test(`${lang} failed save keeps input editable and record/access changes revoke edit mode`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await f.saved.getByRole("button", { name: f.edit, exact: true }).click();
    await f.saved.getByLabel("Name", { exact: true }).fill("fail");
    await f.saved.getByRole("button", { name: f.save, exact: true }).click();
    await expect(page.getByLabel("Notification", { exact: true })).toHaveText(
      "Synthetic save failure",
    );
    await expect(f.saved.getByLabel("Name", { exact: true })).toBeEnabled();
    await expect(f.saved.getByLabel("Name", { exact: true })).toHaveValue(
      "fail",
    );
    await page
      .getByRole("button", { name: "Switch record", exact: true })
      .click();
    await expect(f.saved.getByLabel("Name", { exact: true })).toBeDisabled();
    await f.saved.getByRole("button", { name: f.edit, exact: true }).click();
    await page
      .getByRole("button", { name: "Revoke access", exact: true })
      .click();
    await expect(f.saved.getByLabel("Name", { exact: true })).toBeDisabled();
    await expect(
      f.saved.getByRole("button", { name: f.edit, exact: true }),
    ).toBeDisabled();
  });

  test(`${lang} offline state blocks Edit and new records stay directly editable online`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await page
      .getByRole("button", { name: "Toggle connection", exact: true })
      .click();
    await expect(
      f.saved.getByRole("button", { name: f.edit, exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Toggle connection", exact: true })
      .click();
    const form = page.getByRole("region", { name: "New record" });
    await expect(
      form.getByRole("button", { name: f.edit, exact: true }),
    ).toHaveCount(0);
    await form
      .getByLabel("New name", { exact: true })
      .fill("New synthetic name");
    await form.getByRole("button", { name: f.save, exact: true }).click();
    await expect(form.getByLabel("New name", { exact: true })).toHaveValue("");
    await expect(form.getByLabel("New name", { exact: true })).toBeEnabled();
  });
}
