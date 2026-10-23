import { test, expect, type Page, type Route } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {AppContext,useResource,State} from './src/ui';import {api} from './src/api';import Modal from './src/modal';import {DataLoadingIndicator} from './src/data-loading-indicator';
function Content(){const [path,setPath]=useState('/probe/one'),[message,setMessage]=useState(''),[error,setError]=useState('');const resource=useResource(path);return <><button onClick={()=>api('/probe/foreground','POST',{}).then(()=>setMessage('Save complete'))}>Save</button><button onClick={()=>api('/probe/background','GET',undefined,undefined,undefined,{background:true}).catch(e=>setError(e.message))}>Background read</button><button onClick={resource.reload}>Refresh record</button><button onClick={()=>setPath('/probe/two')}>Other record</button><State resource={resource}><output>{Array.isArray(resource.data)?resource.data.map(row=>row.name).join(', '):resource.data?.name}</output></State><textarea aria-label="Notes" defaultValue="Keep draft"/><p>{message}</p><p role="alert">{error}</p></>}
function Fixture(){const [open,setOpen]=useState(true);const context={online:true,lang:'en',t:key=>key==='loading'?'Loading data...':key,actor:{id:'staff',portal:'staff',permissions:['*']},refresh:0,epochs:{},accessRevision:0};return <AppContext.Provider value={context}><DataLoadingIndicator/>{open&&<Modal title="Loading verification" closeLabel="Close" onClose={()=>setOpen(false)}><Content/></Modal>}</AppContext.Provider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = ["modal.css", "data-loading.css"]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(page: Page, paginated = false) {
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  await page.route("https://loading.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<style>${styles}</style><div id="root"></div>`,
    }),
  );
  await page.route("**/api/v1/**", (route) => {
    const offset = new URL(route.request().url()).searchParams.get("offset");
    return route.fulfill({
      json: {
        data: paginated
          ? [
              {
                id: offset || "0",
                name: offset ? "Second record" : "Original record",
              },
            ]
          : { name: "Original record" },
      },
      headers: { "X-Has-More": String(paginated), "X-Page-Limit": "1" },
    });
  });
  await page.goto("https://loading.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  await expect(page.locator("output")).toHaveText("Original record");
  await expect(
    page.locator(".dialog-data-loading, .global-data-loading"),
  ).toHaveCount(0);
}

async function hold(page: Page, path: string) {
  let response: Route | undefined;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/v1${path}`, async (route) => {
    response = route;
    await pending;
  });
  return {
    started: () => expect.poll(() => !!response).toBe(true),
    resume: async () => {
      await response!.fallback();
      release();
    },
    finish: async (status = 200, name = "Updated record") => {
      await response!.fulfill(
        status === 200
          ? { json: { data: { name } } }
          : {
              status,
              json: { error: { code: "unavailable", message: "Read failed" } },
            },
      );
      release();
    },
  };
}

test("fast foreground requests finish without a loading flash", async ({
  page,
}) => {
  await fixture(page);
  const pending = await hold(page, "/probe/foreground");
  await page.clock.pauseAt(new Date("2026-10-13T09:01:00Z"));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await pending.started();
  await page.clock.runFor(100);
  await expect(page.locator(".dialog-data-loading")).toHaveCount(0);
  await pending.finish();
  await expect(page.getByText("Save complete")).toBeVisible();
  await page.clock.runFor(300);
  await expect(
    page.locator(".dialog-data-loading, .global-data-loading"),
  ).toHaveCount(0);
});

test("slow commands retain feedback without moving modal fields or waiting for background reads", async ({
  page,
}) => {
  await fixture(page);
  const background = await hold(page, "/probe/background");
  await page
    .getByRole("button", { name: "Background read", exact: true })
    .click();
  await background.started();
  await page.clock.runFor(300);
  await expect(page.locator(".dialog-data-loading")).toHaveCount(0);
  const command = await hold(page, "/probe/foreground");
  const notes = page.getByLabel("Notes");
  await notes.fill("Unsaved text");
  const before = await notes.boundingBox();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await notes.focus();
  await command.started();
  await page.clock.runFor(300);
  await expect(page.locator(".dialog-data-loading")).toHaveCount(1);
  await expect(page.locator(".global-data-loading")).toHaveCount(0);
  expect(await notes.boundingBox()).toEqual(before);
  await expect(notes).toHaveValue("Unsaved text");
  await expect(notes).toBeFocused();
  await command.finish();
  await expect(page.getByText("Save complete")).toBeVisible();
  await expect(page.locator(".dialog-data-loading")).toHaveCount(0);
  await background.finish(503);
  await expect(page.getByRole("alert")).toHaveText("Read failed");
});

test("same-resource updates stay quiet and still report errors; retries remain visible", async ({
  page,
}) => {
  await fixture(page);
  const refresh = await hold(page, "/probe/one");
  await page
    .getByRole("button", { name: "Refresh record", exact: true })
    .click();
  await refresh.started();
  await page.clock.runFor(300);
  await expect(page.locator("output")).toHaveText("Original record");
  await expect(page.locator(".dialog-data-loading")).toHaveCount(0);
  await refresh.finish(503);
  await expect(page.getByText("Read failed", { exact: true })).toBeVisible();
  const retry = await hold(page, "/probe/one");
  await page.getByRole("button", { name: "retry", exact: true }).click();
  await retry.started();
  await page.clock.runFor(300);
  await expect(page.locator(".dialog-data-loading")).toHaveCount(1);
  await retry.finish();
  await expect(page.locator("output")).toHaveText("Updated record");
  await expect(page.getByText("Read failed", { exact: true })).toHaveCount(0);
});

test("switching to a different record still shows loading and hides the previous record", async ({
  page,
}) => {
  await fixture(page);
  const next = await hold(page, "/probe/two");
  await page.getByRole("button", { name: "Other record", exact: true }).click();
  await next.started();
  await page.clock.runFor(300);
  await expect(page.locator(".dialog-data-loading")).toHaveCount(1);
  await expect(page.getByText("Original record", { exact: true })).toHaveCount(
    0,
  );
  await next.finish();
  await expect(page.locator("output")).toHaveText("Updated record");
});

test("refreshing already loaded pages keeps the load-more label and displayed rows stable", async ({
  page,
}) => {
  await fixture(page, true);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(page.locator("output")).toHaveText(
    "Original record, Second record",
  );
  const refresh = await hold(page, "/probe/one");
  await page
    .getByRole("button", { name: "Refresh record", exact: true })
    .click();
  await refresh.started();
  await page.clock.runFor(300);
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toBeDisabled();
  await expect(page.getByText("Loading data...", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator("output")).toHaveText(
    "Original record, Second record",
  );
  await refresh.resume();
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toBeEnabled();
  await expect(page.locator("output")).toHaveText(
    "Original record, Second record",
  );
});
