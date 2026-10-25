import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";

const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppContext,CommandForm} from './src/ui';
import {useDataLock,DataLockControl} from './src/data-lock';
import {dictionary} from './src/i18n';
function Record({applicationId,resourceType,record,onWrite}) {
  const lock=useDataLock({applicationId,resourceType,resourceId:record});
  return <section aria-label={applicationId}>
    <CommandForm editFirst editKey={applicationId+record} reset={false}
      disabled={!lock.writable} recordClosed={lock.state?.closed}
      actionControls={<DataLockControl lock={lock}/>} onSubmit={onWrite}>
      <label>Value<input name="value" defaultValue={'Saved '+record}/></label>
    </CommandForm>
    <output aria-label={applicationId+' fetching'}>{String(lock.fetching)}</output>
  </section>;
}
function Fixture() {
  const [record,setRecord]=useState('one'),[revision,setRevision]=useState(0),[epochs,setEpochs]=useState({}),[refresh,setRefresh]=useState(0),[online,setOnline]=useState(true),[writes,setWrites]=useState([]);
  window.changeRecord=()=>setRecord('two');
  window.recheckAccess=()=>setRevision(value=>value+1);
  window.dataChanged=()=>setEpochs(value=>({'data-access':(value['data-access']||0)+1}));
  window.toggleOnline=()=>setOnline(value=>!value);
  const lang=document.documentElement.lang;
  const context={lang,t:key=>dictionary[lang][key]||key,actor:{id:'synthetic-editor',portal:'staff',permissions:['*']},online,refresh,epochs,accessRevision:revision,changed:()=>setRefresh(value=>value+1),notify:()=>{}};
  return <AppContext.Provider value={context}>
    {['intake','clinical','settings','team'].map(applicationId=><Record key={applicationId} applicationId={applicationId} resourceType={applicationId==='intake'?'intake':'record'} record={record} onWrite={async value=>setWrites(previous=>[...previous,value])}/>)}
    <output aria-label="Writes">{JSON.stringify(writes)}</output>
  </AppContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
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

async function fixture(page: Page, lang: "ar" | "en" = "en") {
  let gate = Promise.resolve();
  let release = () => {};
  let failure = 0;
  let closed = false;
  const reads: string[] = [];
  const writes: unknown[] = [];
  await page.route("https://data-lock.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="${lang}"><div id="root"></div></html>`,
    }),
  );
  await page.route("**/api/v1/staff/data-access?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    reads.push(query.toString());
    await gate;
    if (failure)
      return route.fulfill({
        status: failure,
        json: { error: { message: "Synthetic lock read failure" } },
      });
    await route.fulfill({
      json: {
        data: {
          ...Object.fromEntries(query),
          version: closed ? 1 : 0,
          closed,
          canClose: !closed,
          canOpen: closed,
        },
      },
    });
  });
  await page.route("**/api/v1/staff/data-access", async (route) => {
    writes.push(route.request().postDataJSON());
    closed = !!route.request().postDataJSON().closed;
    await route.fulfill({ json: { data: {} } });
  });
  await page.goto("https://data-lock.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  const edit = lang === "ar" ? "تعديل" : "Edit";
  const close = lang === "ar" ? "إغلاق" : "Close";
  await expect(
    page.getByRole("button", { name: edit, exact: true }),
  ).toHaveCount(4);
  await expect
    .poll(() =>
      page
        .getByRole("button", { name: edit, exact: true })
        .evaluateAll((buttons) =>
          buttons.every((button) => !(button as HTMLButtonElement).disabled),
        ),
    )
    .toBe(true);
  await expect(page.getByLabel("intake fetching")).toHaveText("false");
  return {
    reads,
    writes,
    edit,
    close,
    hold() {
      gate = new Promise<void>((resolve) => (release = resolve));
      reads.length = 0;
    },
    resume() {
      release();
      gate = Promise.resolve();
    },
    fail(status: number) {
      failure = status;
    },
    closeRemotely() {
      closed = true;
    },
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} routine window focus and visibility checks keep shared Edit and Close controls stable`, async ({
    page,
  }) => {
    const f = await fixture(page, lang);
    await page.evaluate(() => {
      (window as any).lockButtonChanges = [];
      new MutationObserver((changes) => {
        for (const change of changes)
          if (change.target instanceof HTMLButtonElement)
            (window as any).lockButtonChanges.push(change.target.textContent);
      }).observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled"],
      });
    });
    for (const event of ["focus", "visibilitychange"]) {
      f.hold();
      await page.evaluate((event) => {
        if (event === "focus") window.dispatchEvent(new Event(event));
        else document.dispatchEvent(new Event(event));
      }, event);
      await expect.poll(() => f.reads.length).toBeGreaterThanOrEqual(4);
      await expect(page.getByLabel("intake fetching")).toHaveText("true");
      for (const applicationId of ["intake", "clinical", "settings", "team"]) {
        const region = page.getByRole("region", {
          name: applicationId,
          exact: true,
        });
        await expect(
          region.getByRole("button", { name: f.edit, exact: true }),
        ).toBeEnabled();
        await expect(
          region.getByRole("button", { name: f.close, exact: true }),
        ).toBeEnabled();
      }
      f.resume();
      await expect(page.getByLabel("intake fetching")).toHaveText("false");
    }
    expect(
      await page.evaluate(() => (window as any).lockButtonChanges),
    ).toEqual([]);
    expect(f.writes).toEqual([]);
  });

test("an explicit close keeps controls blocked until its updated state is confirmed", async ({
  page,
}) => {
  const f = await fixture(page);
  const region = page.getByRole("region", { name: "intake", exact: true });
  f.hold();
  await region.getByRole("button", { name: f.close, exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(page.getByLabel("intake fetching")).toHaveText("true");
  await expect(
    region.getByRole("button", { name: f.edit, exact: true }),
  ).toBeDisabled();
  await expect(
    region.getByRole("button", { name: f.close, exact: true }),
  ).toBeDisabled();
  f.resume();
  await expect(
    region.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeEnabled();
  await expect(
    region.getByRole("button", { name: f.edit, exact: true }),
  ).toHaveCount(0);
});

test("focus refresh keeps an active draft editable and applies a remote closure when it arrives", async ({
  page,
}) => {
  const f = await fixture(page);
  const region = page.getByRole("region", { name: "intake", exact: true });
  await region.getByRole("button", { name: f.edit, exact: true }).click();
  const value = region.getByLabel("Value", { exact: true });
  await value.fill("Unsaved local draft");
  f.hold();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("intake fetching")).toHaveText("true");
  await expect(value).toBeEnabled();
  await expect(
    region.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  f.closeRemotely();
  f.resume();
  await expect(
    region.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeEnabled();
  await expect(value).toBeDisabled();
  await expect(value).toHaveValue("Unsaved local draft");
  expect(f.writes).toEqual([]);
});

for (const change of ["epoch", "closed-event", "record", "access"] as const)
  test(`${change} invalidation still blocks shared forms until a fresh lock check completes`, async ({
    page,
  }) => {
    const f = await fixture(page);
    f.hold();
    await page.evaluate((change) => {
      if (change === "epoch") (window as any).dataChanged();
      else if (change === "closed-event")
        window.dispatchEvent(new Event("praxisrx-data-closed"));
      else if (change === "record") (window as any).changeRecord();
      else (window as any).recheckAccess();
    }, change);
    await expect.poll(() => f.reads.length).toBeGreaterThanOrEqual(4);
    const region = page.getByRole("region", { name: "intake", exact: true });
    await expect(
      region.getByRole("button", { name: f.edit, exact: true }),
    ).toBeDisabled();
    const close = region.getByRole("button", { name: f.close, exact: true });
    if (await close.count()) await expect(close).toBeDisabled();
    f.resume();
    await expect(
      region.getByRole("button", { name: f.edit, exact: true }),
    ).toBeEnabled();
    expect(f.writes).toEqual([]);
  });

test("failed focus checks block editing and retries cannot use the last confirmed lock state", async ({
  page,
}) => {
  const f = await fixture(page);
  const region = page.getByRole("region", { name: "intake", exact: true });
  f.fail(403);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(region).toContainText("Synthetic lock read failure");
  await expect(
    region.getByRole("button", { name: f.edit, exact: true }),
  ).toBeDisabled();
  f.hold();
  f.fail(0);
  await region
    .getByRole("button", { name: "Refresh state", exact: true })
    .click();
  await expect(page.getByLabel("intake fetching")).toHaveText("true");
  await expect(
    region.getByRole("button", { name: f.edit, exact: true }),
  ).toBeDisabled();
  f.resume();
  await expect(
    region.getByRole("button", { name: f.edit, exact: true }),
  ).toBeEnabled();
  expect(f.writes).toEqual([]);
});
