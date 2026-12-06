import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import {
  startLayoutSampling,
  finishLayoutSampling,
  attachLayoutFrames,
} from "./helpers/layout-sampling";

test.use({ serviceWorkers: "block" });

const code = buildSync({
  stdin: {
    contents: `
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {AppContext,State} from './src/shared/ui';
      import Modal from './src/shared/modal';
      function Fixture(){
        const [loading,setLoading]=useState(false);
        window.loadingPhase=(pending)=>setLoading(pending);
        const context={lang:'en',t:k=>k==='loading'?'Loading data...':k,actor:{id:'synthetic',portal:'staff',permissions:['*']}};
        const content=<div id="save-layout-scope"><State resource={{loading,error:'',reload:()=>{}}}>{null}</State><label>Details<textarea id="save-layout-anchor" defaultValue="Saved content"/></label><p>Content below the editor</p></div>;
        return <AppContext.Provider value={context}>{location.hash==='#dialog'?<Modal title="Save layout" closeLabel="Close" onClose={()=>{}}>{content}</Modal>:<main>{content}</main>}</AppContext.Provider>;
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

const styles = ["style.css", "shared/modal.css", "shared/data-loading.css"]
  .map((name) =>
    readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8"),
  )
  .join("\n");

for (const place of ["page", "dialog"] as const)
  for (const delay of [75, 450])
    test(`${place} catalogue loading keeps the sibling editor still for a ${delay}ms read`, async ({
      page,
    }, testInfo) => {
      await page.route("https://save-layout.praxisrx.invalid/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<html><head><style>${styles}</style></head><body><div id="root"></div></body></html>`,
        }),
      );
      await page.goto(`https://save-layout.praxisrx.invalid/#${place}`);
      await page.addScriptTag({ content: code });
      await expect(page.locator("#save-layout-anchor")).toBeVisible();
      await startLayoutSampling(page, { editor: "#save-layout-anchor" });
      await page.evaluate(() => (window as any).loadingPhase(true));
      await page.waitForTimeout(delay);
      if (delay > 200)
        await expect(
          page.getByRole("status", { name: "Loading data...", exact: true }),
        ).toBeVisible();
      else await expect(page.getByRole("status")).toHaveCount(0);
      await page.evaluate(() => (window as any).loadingPhase(false));
      const frames = await finishLayoutSampling(page);
      await attachLayoutFrames(testInfo, "loading-layout-frames", frames);
      const before = frames[0].anchors.editor!.top;
      expect(
        Math.max(
          ...frames.map((frame) =>
            Math.abs(frame.anchors.editor!.top - before),
          ),
        ),
      ).toBeLessThanOrEqual(1);
      await expect(page.locator("#save-layout-anchor")).toHaveValue(
        "Saved content",
      );
    });
