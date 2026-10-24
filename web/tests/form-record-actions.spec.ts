import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {AppContext,CommandForm} from './src/ui';import {DataLockControl} from './src/data-lock';import {dictionary} from './src/i18n';
function Fixture(){
 const lang=document.body.dataset.lang,[saved,setSaved]=useState(false),[closed,setClosed]=useState(false),[value,setValue]=useState(''),[snapshot,setSnapshot]=useState(''),[writes,setWrites]=useState(0),[notice,setNotice]=useState('');
 const lock={state:{closed,canClose:true,canOpen:true,version:1},writable:!closed,busy:false,fetching:false,error:'',reload:()=>{},setClosed:async value=>setClosed(value)};
 return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'editor',portal:'staff',permissions:['settings.create','settings.manage']},online:true,accessRevision:0,epochs:{},changed:()=>{},notify:setNotice}}>
 <output aria-label="Writes">{writes}</output><output aria-label="Notice">{notice}</output>
 <CommandForm editFirst={saved} recordClosed={closed} disabled={closed} reset={false} actionControls={saved&&<DataLockControl lock={lock}/>} onCancel={()=>setValue(snapshot)} onSubmit={async()=>{if(value==='fail')throw Error('Save failed');setSnapshot(value);setSaved(true);setWrites(v=>v+1)}}>
 <label>Name<input name="name" value={value} onChange={e=>setValue(e.target.value)} required/></label>
 </CommandForm></AppContext.Provider>
}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved form follows Save Edit Close Cancel and Reopen states`, async ({
    page,
  }) => {
    await page.route("https://record-actions.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<body data-lang="${lang}"><div id="root"></div></body>`,
      }),
    );
    await page.goto("https://record-actions.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const ar = lang === "ar",
      save = ar ? "حفظ" : "Save",
      edit = ar ? "تعديل" : "Edit",
      cancel = ar ? "إلغاء" : "Cancel",
      close = ar ? "إغلاق" : "Close",
      open = ar ? "فتح" : "Reopen";
    const actions = page.locator(".form-actions");
    const labels = () => actions.getByRole("button").allTextContents();
    await expect.poll(labels).toEqual([expect.stringContaining(save)]);
    await page.getByLabel("Name", { exact: true }).fill("Saved value");
    await actions.getByRole("button", { name: save, exact: true }).click();
    await expect.poll(labels).toEqual([close, expect.stringContaining(edit)]);
    await actions.getByRole("button", { name: edit, exact: true }).click();
    await expect.poll(labels).toEqual([expect.stringContaining(save), cancel]);
    await page.getByLabel("Name", { exact: true }).fill("Unsaved value");
    await actions.getByRole("button", { name: cancel, exact: true }).click();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      "Saved value",
    );
    await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Writes", { exact: true })).toHaveText("1");
    await actions.getByRole("button", { name: close, exact: true }).click();
    await expect.poll(labels).toEqual([open]);
    await actions.getByRole("button", { name: open, exact: true }).click();
    await expect.poll(labels).toEqual([close, expect.stringContaining(edit)]);
    await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
    await actions.getByRole("button", { name: edit, exact: true }).click();
    await page.getByLabel("Name", { exact: true }).fill("fail");
    await actions.getByRole("button", { name: save, exact: true }).click();
    await expect(page.getByLabel("Notice", { exact: true })).toHaveText(
      "Save failed",
    );
    await expect.poll(labels).toEqual([expect.stringContaining(save), cancel]);
    await page.getByLabel("Name", { exact: true }).fill("Updated value");
    await actions.getByRole("button", { name: save, exact: true }).click();
    await expect.poll(labels).toEqual([close, expect.stringContaining(edit)]);
    await expect(page.getByLabel("Writes", { exact: true })).toHaveText("2");
  });
}
