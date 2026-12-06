import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{AppContext,CommandForm}from'./src/shared/ui';import{useOperationFeedback,useOperationNotice}from'./src/shared/operation-feedback';import{dictionary}from'./src/shared/i18n';import{Toast}from'./src/shared/toast';import Modal from'./src/shared/modal';
function Editor(){const[error,setError,reportError,inlineError]=useOperationFeedback(),notice=useOperationNotice();return <section aria-label="Editor"><button onClick={()=>reportError(new Error('Operation failed'))}>Fail operation</button><button onClick={()=>setError('Required value')}>Invalid field</button><button onClick={()=>setError('')}>Clear</button><button onClick={()=>notice('Saved')}>Success</button><button disabled={!!error}>Guard</button>{inlineError&&<p role="alert">{inlineError}</p>}<CommandForm onSubmit={async()=>{const failure=new Error('Save failed');reportError(failure);throw failure;}}><input name="name" defaultValue="Draft value"/></CommandForm></section>}
function Fixture(){const[toast,setToast]=useState(null),[count,setCount]=useState(0),[open,setOpen]=useState(false),lang=document.documentElement.lang;return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'editor',portal:'staff',permissions:['settings.manage']},online:true,accessRevision:0,epochs:{},changed:()=>{},notify:(message,error)=>{setToast({message,error});setCount(n=>n+1)}}}><output aria-label="Notifications">{count}</output><Editor/><button onClick={()=>setOpen(true)}>Open dialog</button>{open&&<Modal title="Details" closeLabel="Dismiss details" onClose={()=>setOpen(false)}><button onClick={()=>setToast({message:'Dialog failed',error:true})}>Fail in dialog</button><button onClick={()=>{setOpen(false);setToast({message:'Dialog closed',error:false})}}>Close dialog</button></Modal>}{toast&&<Toast message={toast.message} error={!!toast.error} onClose={()=>setToast(null)}/>} </AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  jsx: "automatic",
  platform: "browser",
  format: "iife",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

for (const lang of ["ar", "en"])
  test(`${lang} operations notify once without inline duplication and retain validation and command state`, async ({
    page,
  }) => {
    await page.route(
      "https://operation-feedback.praxisrx.invalid/**",
      (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}"><head><link rel="icon" href="data:,"></head><body><div id="root"></div></body></html>`,
        }),
    );
    await page.goto("https://operation-feedback.praxisrx.invalid/");
    await page.addScriptTag({ content: script });
    await page.addStyleTag({
      content: [
        "style.css",
        "shared/design-system.css",
        "shared/modal.css",
        "shared/action-button.css",
        "shared/toast.css",
        "shared/system-messages.css",
      ]
        .map((file) => readFileSync(`src/${file}`, "utf8"))
        .join("\n"),
    });
    const editor = page.getByRole("region", { name: "Editor" });
    await editor
      .getByRole("button", { name: "Fail operation", exact: true })
      .click();
    await expect(page.locator(".toast")).toHaveText("Operation failed");
    await expect(editor.getByRole("alert")).toHaveCount(0);
    await expect(
      editor.getByRole("button", { name: "Guard", exact: true }),
    ).toBeDisabled();
    await editor
      .getByRole("button", { name: "Fail operation", exact: true })
      .click();
    await expect(page.getByLabel("Notifications")).toHaveText("2");
    await editor
      .getByRole("button", { name: "Invalid field", exact: true })
      .click();
    await expect(editor.getByRole("alert")).toHaveText("Required value");
    await expect(page.getByLabel("Notifications")).toHaveText("2");
    await editor.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(
      editor.getByRole("button", { name: "Guard", exact: true }),
    ).toBeEnabled();
    await editor
      .getByRole("button", {
        name: lang === "ar" ? "حفظ" : "Save",
        exact: true,
      })
      .click();
    await expect(page.locator(".toast")).toHaveText("Save failed");
    await expect(page.getByLabel("Notifications")).toHaveText("3");
    await expect(editor.getByRole("alert")).toHaveCount(0);
    await expect(editor.locator("input[name=name]")).toHaveValue("Draft value");
    await editor.getByRole("button", { name: "Success", exact: true }).click();
    await expect(page.locator(".toast")).toHaveText("Saved");
    await expect(page.locator(".toast")).toHaveAttribute("role", "status");
    await expect(editor.getByText("Saved", { exact: true })).toHaveCount(0);
    await page
      .getByRole("button", { name: "Open dialog", exact: true })
      .click();
    await expect(page.locator("dialog .toast")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Fail in dialog", exact: true })
      .click();
    await expect(page.locator("dialog .toast")).toHaveText("Dialog failed");
    await expect(page.locator("dialog .toast button")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await expect(page.locator("body > .toast")).toHaveText("Dialog closed");
  });
