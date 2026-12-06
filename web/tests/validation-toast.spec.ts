import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });

async function fixture(page: Page, lang: "ar" | "en") {
  await page.route("https://validation.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
    }),
  );
  await page.goto("https://validation.praxisrx.invalid");
  const script = buildSync({
    stdin: {
      contents: `
import React,{useEffect,useState} from 'react'; import {createRoot} from 'react-dom/client';
import {Toast} from './src/shared/toast'; import {AppContext} from './src/shared/ui'; import {installValidationToasts} from './src/shared/validation-toast';
function Fixture(){
  const [toast,setToast]=useState(null);
  useEffect(()=>installValidationToasts(m=>setToast({message:m,error:true})),[]);
  return <AppContext.Provider value={{lang:${JSON.stringify(lang)}}}>
    <form onSubmit={e=>{e.preventDefault();window.submitted=true}}>
      <label><span>Name</span><input name="name" required/></label>
      <label><span>Amount</span><input name="amount" type="number"
        onInvalid={e=>e.currentTarget.setCustomValidity('Custom amount error')}
        onInput={e=>e.currentTarget.setCustomValidity('')} min="1"/></label>
      <button>Save</button>
    </form>
    {toast&&<Toast message={toast.message} error={toast.error} onClose={()=>setToast(null)}/>}
  </AppContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    alias: sourceAliases,
    write: false,
    jsx: "automatic",
    format: "iife",
    platform: "browser",
    loader: { ".css": "empty" },
  }).outputFiles[0].text;
  await page.addScriptTag({ content: script });
}

test("native validation failures are announced as a toast in the app language", async ({
  page,
}) => {
  await fixture(page, "ar");
  const name = page.locator('[name="name"]'),
    amount = page.locator('[name="amount"]');
  let prevented = false;
  await page.exposeFunction("reportPrevented", (value: boolean) => {
    prevented = value;
  });
  await page.evaluate(() =>
    window.addEventListener(
      "invalid",
      (event) => (window as any).reportPrevented(event.defaultPrevented),
      true,
    ),
  );
  await page.getByRole("button", { name: "Save" }).click();
  const toast = page.locator(".toast.error");
  await expect(toast).toHaveText("«Name»: هذا الحقل مطلوب.");
  await expect(toast).toHaveAttribute("role", "alert");
  await expect(name).toBeFocused();
  expect(prevented).toBe(true);

  await name.fill("Ali");
  await amount.fill("0");
  await page.getByRole("button", { name: "Save" }).click();
  // Messages a form sets inside its own invalid handler still reach the toast.
  await expect(toast).toHaveText("Custom amount error");
  await expect(amount).toBeFocused();
  expect(await page.evaluate(() => (window as any).submitted)).toBeUndefined();

  await amount.fill("5");
  await page.getByRole("button", { name: "Save" }).click();
  expect(await page.evaluate(() => (window as any).submitted)).toBe(true);
});

test("Arabic toasts keep numbers, units and Latin text in reading order", async ({
  page,
}) => {
  await page.route("https://validation.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="ar" dir="rtl"><body><div id="root"></div></body></html>`,
    }),
  );
  await page.goto("https://validation.praxisrx.invalid");
  const script = buildSync({
    stdin: {
      contents: `
import React from 'react'; import {createRoot} from 'react-dom/client';
import {Toast} from './src/shared/toast'; import {AppContext} from './src/shared/ui';
createRoot(document.getElementById('root')).render(
  <AppContext.Provider value={{lang:'ar'}}>
    <Toast message="أدخل درجة حرارة من 25 إلى 45 °C. راجع PraxisRX 2.0 أو https://example.test/help." error onClose={()=>{}}/>
  </AppContext.Provider>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    alias: sourceAliases,
    write: false,
    jsx: "automatic",
    format: "iife",
    platform: "browser",
    loader: { ".css": "empty" },
  }).outputFiles[0].text;
  await page.addScriptTag({ content: script });
  const toast = page.locator(".toast.error");
  await expect(toast).toHaveText(
    "أدخل درجة حرارة من 25 إلى 45 °C. راجع PraxisRX 2.0 أو https://example.test/help.",
  );
  // Each left-to-right run is isolated; sentence punctuation stays Arabic.
  await expect(toast.locator("bdi[dir=ltr]")).toHaveText([
    "25",
    "45 °C",
    "PraxisRX 2.0",
    "https://example.test/help",
  ]);
});
