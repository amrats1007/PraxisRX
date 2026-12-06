import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

const script = buildSync({
  stdin: {
    contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {TestRequestForm} from './src/clinical/clinical-investigations';
      import {AppContext} from './src/shared/ui';
      import {ApplicationScope} from './src/access/application-access';
      import {dictionary} from './src/shared/i18n';
      const lang=document.documentElement.lang;
      const actor={id:'doctor',portal:'staff',permissions:['clinical.create']};
      createRoot(document.getElementById('root')).render(
        <AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},notify:()=>{},changed:()=>{}}}>
          <ApplicationScope id="clinical"><TestRequestForm patientId="patient" visitId="visit"/></ApplicationScope>
        </AppContext.Provider>
      );
    `,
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

const investigation = {
  id: "cbc",
  nameAr: "صُورة دم كاملة",
  nameEn: "Complete blood count",
  category: "lab",
  enabled: true,
};

async function fixture(page: Page, lang: "ar" | "en") {
  const writes: Record<string, unknown>[] = [];
  await page.route(
    "https://investigation-parity.praxisrx.invalid/**",
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>`,
        });
      if (path.endsWith("/application-access"))
        return route.fulfill({
          json: { data: openApplicationStates(["clinical.create"]) },
        });
      if (path.endsWith("/clinical-master-data"))
        return route.fulfill({
          json: { data: { value: { investigations: [investigation] } } },
        });
      if (request.method() === "POST" && path.endsWith("/test-orders")) {
        writes.push(request.postDataJSON());
        return route.fulfill({
          json: { data: { id: `order-${writes.length}` } },
        });
      }
      return route.fulfill({ json: { data: [] } });
    },
  );
  await page.goto("https://investigation-parity.praxisrx.invalid");
  await page.addScriptTag({ content: script });
  const input = page.getByRole("combobox", {
    name: lang === "ar" ? "الفحص" : "Test",
    exact: true,
  });
  await input.click();
  await page
    .getByRole("option", {
      name: lang === "ar" ? investigation.nameAr : investigation.nameEn,
      exact: true,
    })
    .click();
  await expect(page.locator(".investigation-picker-chip")).toHaveCount(1);
  return { writes, input };
}

for (const lang of ["ar", "en"] as const) {
  for (const [inputLanguage, alias] of [
    ["Arabic", "صورة   دم كاملة"],
    ["English", "  COMPLETE BLOOD COUNT  "],
  ]) {
    for (const path of ["Add", "Save without Add"]) {
      test(`${lang} ${path} recognizes selected test's ${inputLanguage} alias`, async ({
        page,
      }) => {
        const { writes, input } = await fixture(page, lang);
        await input.fill(alias);
        if (path === "Add") {
          await page.locator(".investigation-picker-manual").click();
          await expect(input).toHaveValue("");
          await expect(page.locator(".investigation-picker-chip")).toHaveCount(
            1,
          );
        }
        const save = page.getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        });
        await save.click();
        await expect.poll(() => writes.length).toBe(1);
        await expect(page.locator(".investigation-picker-chip")).toHaveCount(0);
        await expect(save).toBeEnabled();
        expect(writes).toEqual([
          {
            name: lang === "ar" ? investigation.nameAr : investigation.nameEn,
            category: "lab",
            instructions: "",
            patientId: "patient",
            visitId: "visit",
          },
        ]);
      });
    }
  }

  test(`${lang} keeps a distinct manually entered test alongside a selected test`, async ({
    page,
  }) => {
    const { writes, input } = await fixture(page, lang);
    await input.fill("Custom manual test");
    await page.locator(".investigation-picker-manual").click();
    await expect(page.locator(".investigation-picker-chip")).toHaveCount(2);
    const save = page.getByRole("button", {
      name: lang === "ar" ? "حفظ" : "Save",
      exact: true,
    });
    await save.click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(page.locator(".investigation-picker-chip")).toHaveCount(0);
    await expect(save).toBeEnabled();
    expect(writes.map((write) => write.name)).toEqual([
      lang === "ar" ? investigation.nameAr : investigation.nameEn,
      "Custom manual test",
    ]);
  });
}
