import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

const actions = {
  save: "save",
  login: "log-in",
  continue: "arrow-right",
  register: "user-plus",
  confirm: "check",
  delete: "trash2",
  deactivate: "user-x",
  download: "download",
  print: "printer",
  send: "send",
  upload: "upload",
  unlink: "unlink",
  publish: "clipboard-check",
  credentials: "key-round",
  lock: "lock-keyhole",
  unlock: "lock-keyhole-open",
  open: "folder-open",
  close: "x",
  cancel: "x",
} as const;
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{AppContext,CommandForm}from'./src/ui';import{DataLockControl}from'./src/data-lock';import{ActionButton}from'./src/action-button';import{dictionary}from'./src/i18n';
const actions=${JSON.stringify(Object.keys(actions))};function Fixture(){const lang=document.documentElement.lang,[closed,setClosed]=useState(false);const lock={state:{closed,canClose:true,canOpen:true,version:1},busy:false,pending:false,error:'',setClosed:async value=>setClosed(value)};return <AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor:{id:'editor',portal:'staff',permissions:['settings.manage']},online:true,epochs:{},accessRevision:0,changed:()=>{},notify:()=>{}}}>{actions.map(action=><CommandForm key={action} ariaLabel={'Submit '+action} submitAction={action} submitLabel={'Submit '+action} onSubmit={async()=>{}}><input name="value" defaultValue="Draft"/></CommandForm>)}<div aria-label="Data lock"><DataLockControl lock={lock}/></div><ActionButton action="open">Open visit</ActionButton><ActionButton action="close">Dismiss preview</ActionButton></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = ["style.css", "design-system.css", "action-button.css"]
  .map((file) => readFileSync(`src/${file}`, "utf8"))
  .join("\n");

for (const lang of ["ar", "en"])
  test(`${lang} submit icons represent their action and preserve primary styling`, async ({
    page,
  }) => {
    await page.route("https://button-icons.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><link rel="icon" href="data:,"></head><body><div id="root"></div></body></html>`,
      }),
    );
    await page.goto("https://button-icons.praxisrx.invalid/");
    await page.addStyleTag({ content: styles });
    await page.addScriptTag({ content: code });
    for (const [action, icon] of Object.entries(actions)) {
      const button = page
        .getByRole("form", { name: `Submit ${action}`, exact: true })
        .getByRole("button", { name: `Submit ${action}`, exact: true });
      await expect(button.locator(`svg.lucide-${icon}`)).toHaveCount(1);
      await expect(button).toHaveClass(/primary/);
    }
    await expect(
      page
        .getByRole("button", { name: "Open visit", exact: true })
        .locator("svg.lucide-folder-open"),
    ).toHaveCount(1);
    await expect(
      page
        .getByRole("button", { name: "Dismiss preview", exact: true })
        .locator("svg.lucide-x"),
    ).toHaveCount(1);
    const lock = page.locator('[aria-label="Data lock"]');
    await expect(
      lock.getByRole("button").locator("svg.lucide-lock-keyhole"),
    ).toHaveCount(1);
    await lock.getByRole("button").click();
    await expect(
      lock.getByRole("button").locator("svg.lucide-lock-keyhole-open"),
    ).toHaveCount(1);
    await page
      .getByRole("form", { name: "Submit login", exact: true })
      .screenshot({ path: test.info().outputPath(`login-action-${lang}.png`) });
  });
