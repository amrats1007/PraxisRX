import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

const code = buildSync({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {ReportTable} from './src/reports/report-table';
const ar=document.documentElement.lang==='ar';createRoot(document.getElementById('root')).render(<ReportTable title="Visits" ar={ar} columns={[{key:'name',title:'Patient'},{key:'notes',title:'Notes'}]} rows={Array.from({length:15},(_,i)=>({name:'Patient '+i,notes:'Long clinical notes '.repeat(20)}))}/>);`,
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
const styles = ["style.css", "reports/reports.css"]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

for (const lang of ["ar", "en"]) {
  test(`${lang} report headers remain visible while long rows scroll`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await page.route("https://reports.praxisrx.invalid/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><style>${styles}</style><div id="root"></div></html>`,
      }),
    );
    await page.goto("https://reports.praxisrx.invalid/");
    await page.addScriptTag({ content: code });
    const scroll = page.locator(".report-table-scroll");
    const header = page.getByRole("columnheader").first();
    expect(
      await scroll.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    const top = (await header.boundingBox())!.y;
    await scroll.evaluate((el) => {
      el.scrollTop = 250;
    });
    expect(Math.abs((await header.boundingBox())!.y - top)).toBeLessThan(2);
    await page.getByRole("searchbox").fill("missing patient");
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(0);
    await page.getByRole("searchbox").fill("");
    await expect(page.getByRole("row")).toHaveCount(11);
  });
}
