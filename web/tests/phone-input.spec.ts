import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });

const script = buildSync({
  stdin: {
    contents: `
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {AppContext,Field,values} from './src/shared/ui';
      import {PhoneInput} from './src/shared/contact-phone-input';
      import {dictionary} from './src/shared/i18n';
      function Fixture(){
        const lang=location.hash.slice(1);
        const [controlled,setControlled]=useState('');
        window.setControlledPhone=setControlled;
        const ar=lang==='ar',label=(a,e)=>ar?a:e;
        return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{portal:'staff',permissions:[]},epochs:{}}}>
          <form id="phones" onSubmit={e=>{e.preventDefault();window.submitted=values(e.currentTarget);}}>
            <Field name="phone" type="tel" label={label('رقم الهاتف','Phone Number')} required/>
            <Field name="legacy" type="tel" label={label('الهاتف القديم','Old Phone')} defaultValue="01012345678"/>
            <Field name="saudi" type="tel" label={label('هاتف دولي','International Phone')} defaultValue="+966 501234567"/>
            <Field name="locked" type="tel" label={label('هاتف مقفل','Locked Phone')} defaultValue="+20 1020100656" disabled/>
            <label className="field"><span>{label('هاتف متحكم','Controlled Phone')}</span>
              <PhoneInput label={label('هاتف متحكم','Controlled Phone')} value={controlled} onValue={setControlled}/>
            </label>
            <output id="controlled">{controlled}</output>
            <button type="submit">Save</button>
            <button type="reset">Reset</button>
          </form>
        </AppContext.Provider>;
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
const styles = [
  "style.css",
  "shared/design-system.css",
  "shared/system-theme.css",
  "shared/phone-input.css",
]
  .map((name) =>
    readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8"),
  )
  .join("\n");

for (const lang of ["ar", "en"] as const)
  test(`${lang} phone fields carry an international code with Egypt by default`, async ({
    page,
  }, testInfo) => {
    const ar = lang === "ar";
    await page.route("https://phone-input.praxisrx.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${ar ? "rtl" : "ltr"}"><head><style>${styles} form{display:grid;gap:16px;max-width:420px;padding:24px}</style></head><body><div id="root"></div></body></html>`,
      }),
    );
    await page.goto(`https://phone-input.praxisrx.invalid/#${lang}`);
    await page.addScriptTag({ content: script });

    const phone = page.getByRole("textbox", {
      name: ar ? "رقم الهاتف" : "Phone Number",
      exact: true,
    });
    const country = page.getByRole("combobox", {
      name: ar ? "رمز الدولة لـ«رقم الهاتف»" : "Phone Number Country Code",
    });
    const hidden = page.locator('input[type="hidden"][name="phone"]');

    // Egypt is the default and a typed local number drops its trunk 0.
    await expect(country).toHaveValue("EG");
    await expect(page.locator(".phone-input").first()).toContainText("+20");
    await phone.fill("01012345678");
    await expect(hidden).toHaveValue("+20 1012345678");
    await expect(phone).toHaveJSProperty("validity.valid", true);

    // Older local records read as Egypt; international ones keep their country.
    await expect(
      page.locator('[data-phone-name="legacy"]'),
    ).toHaveValue("1012345678");
    await expect(page.locator('input[name="legacy"]')).toHaveValue(
      "+20 1012345678",
    );
    await expect(
      page.locator(".phone-input:has([name=saudi]) select"),
    ).toHaveValue("SA");
    await expect(page.locator('[data-phone-name="saudi"]')).toHaveValue(
      "501234567",
    );

    // A locked form shows the code chip, never the native picker behind it.
    const locked = page.locator(".phone-input:has([name=locked])");
    await expect(locked.locator("select")).toBeDisabled();
    await expect(locked.locator("select")).toHaveCSS("opacity", "0");
    await expect(locked).toContainText("+20");

    // The code and the number read as one joined control.
    await expect(phone).toHaveCSS("border-top-left-radius", "0px");

    // Choosing a country changes only the code.
    await country.selectOption("SA");
    await expect(hidden).toHaveValue("+966 1012345678");
    await country.selectOption("EG");

    // A pasted international number picks its country.
    await phone.fill("+971 50 123 4567");
    await expect(country).toHaveValue("AE");
    await expect(hidden).toHaveValue("+971 501234567");
    await phone.fill("00201098765432");
    await expect(country).toHaveValue("EG");
    await expect(hidden).toHaveValue("+20 1098765432");

    // Arabic-Indic digits are accepted; letters are not typed in.
    await phone.fill("٠١١١٢٢٢٣٣٣٣");
    await expect(hidden).toHaveValue("+20 1112223333");
    await phone.fill("01abc5");
    await expect(phone).toHaveValue("015");
    await expect(phone).toHaveJSProperty("validity.valid", false);

    // Controlled inputs report the stored form.
    const controlled = page.getByRole("textbox", {
      name: ar ? "هاتف متحكم" : "Controlled Phone",
    });
    await controlled.fill("01234567890");
    await expect(page.locator("#controlled")).toHaveText("+20 1234567890");
    await page.evaluate(() => (window as any).setControlledPhone("+44 7700900123"));
    await expect(controlled).toHaveValue("7700900123");
    await expect(
      page.getByRole("combobox", {
        name: ar ? "رمز الدولة لـ«هاتف متحكم»" : "Controlled Phone Country Code",
      }),
    ).toHaveValue("GB");

    await phone.fill("1012345678");
    await testInfo.attach(`phone-input-${lang}`, {
      body: await page.locator("#phones").screenshot({ path: testInfo.outputPath(`phone-input-${lang}.png`) }),
      contentType: "image/png",
    });
    await page.getByRole("button", { name: "Save" }).click();
    expect(
      await page.evaluate(() => (window as any).submitted),
    ).toMatchObject({
      phone: "+20 1012345678",
      legacy: "+20 1012345678",
      saudi: "+966 501234567",
    });

    // Form reset restores the saved value and country.
    await page.locator('[data-phone-name="saudi"]').fill("01000000000");
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.locator('input[name="saudi"]')).toHaveValue(
      "+966 501234567",
    );
    await expect(page.locator('[data-phone-name="saudi"]')).toHaveValue(
      "501234567",
    );
  });
