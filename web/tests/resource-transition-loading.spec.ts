import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppContext,useResource,State} from './src/shared/ui';
import {ResourceTransitionBoundary} from './src/shared/resource-transition';
import {DataLoadingIndicator} from './src/shared/data-loading-indicator';
import {pendingDataLoads} from './src/shared/data-loading';
function Workspace(){const r=useResource('/probe/prepared');return <State resource={r}><output>{r.data?.name}</output></State>}
function Fixture(){const [open,setOpen]=useState(false);const context={lang:'en',online:true,t:key=>key==='loading'?'Loading data...':key,actor:{id:'staff',portal:'staff',permissions:['*']},refresh:0,epochs:{},accessRevision:0};return <AppContext.Provider value={context}><DataLoadingIndicator/><button onClick={()=>setOpen(true)}>Open workspace</button>{open&&<ResourceTransitionBoundary><Workspace/></ResourceTransitionBoundary>}</AppContext.Provider>}
window.pendingPreparedReads=pendingDataLoads;
createRoot(document.getElementById('root')).render(<Fixture/>);`,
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

test("opening a prepared workspace settles without updating the loading presenter during render", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://prepared.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<div id="root"></div>',
    }),
  );
  await page.route("**/api/v1/probe/prepared", (route) =>
    route.fulfill({ json: { data: { name: "Prepared workspace is ready" } } }),
  );
  await page.goto("https://prepared.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  await page.getByRole("button", { name: "Open workspace" }).click();
  await expect(page.locator("output")).toHaveText(
    "Prepared workspace is ready",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).pendingPreparedReads()))
    .toBe(0);
  expect(errors).toEqual([]);
});
