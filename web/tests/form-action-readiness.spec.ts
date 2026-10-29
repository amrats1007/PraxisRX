import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppContext,CommandForm} from './src/ui';
import {DataLockControl,useDataLock} from './src/data-lock';
import {FormActionControls,FormActionControlsProvider} from './src/form-action-controls';
import {FormRecordStateProvider} from './src/form-record-state';
import {FormEditButton,useFormEditMode} from './src/form-edit-mode';
import {ActionButton} from './src/action-button';
import {ApplicationMutationBoundary} from './src/application-access';
import {dictionary} from './src/i18n';
function CustomForm({standalone,controls}){
 const edit=useFormEditMode(true,'saved'),lang=document.documentElement.lang;
 return <form>{standalone&&<div className="medication-item-actions">{controls}</div>}<fieldset disabled={edit.locked}><label>Value<input defaultValue="Saved"/></label></fieldset><div className="form-actions">{!standalone&&<FormActionControls editing={!edit.locked} />}{edit.closed?null:edit.locked?<FormEditButton lang={lang} onClick={edit.begin}/>:<><ActionButton action="save">{dictionary[lang].save}</ActionButton><ActionButton action="cancel" type="button" onClick={edit.end}>{dictionary[lang].cancel}</ActionButton></>}</div></form>;
}
function Record({kind}){
 const lock=useDataLock({applicationId:'clinical',resourceType:'record',resourceId:kind});
 const [target,setTarget]=useState(null);
 const controls=<DataLockControl lock={lock}/>;
 return <section data-form={kind} aria-label={kind}>
 {kind==='custom'||kind==='standalone'?<FormRecordStateProvider value={{saved:true,closed:!!lock.state?.closed,cancel:()=>{}}}><FormActionControlsProvider value={controls}><ApplicationMutationBoundary writable={lock.writable}><CustomForm standalone={kind==='standalone'} controls={controls}/></ApplicationMutationBoundary></FormActionControlsProvider></FormRecordStateProvider>:<CommandForm editFirst editKey={kind} reset={false} disabled={!lock.writable} recordClosed={lock.state?.closed} actionControls={controls} actionsTarget={kind==='portal'?target:undefined} onSubmit={async()=>{}}><label>Value<input name="value" defaultValue="Saved"/></label></CommandForm>}
 {kind==='portal'&&<div ref={setTarget}/>}
 </section>;
}
function Fixture(){
 const [tab,setTab]=useState(0),lang=document.documentElement.lang;
 const app={lang,t:key=>dictionary[lang][key]||key,actor:{id:'editor',portal:'staff',permissions:['*']},online:true,refresh:0,epochs:{},accessRevision:0,changed:()=>{},notify:()=>{}};
 return <AppContext.Provider value={app}><button onClick={()=>setTab(value=>value+1)}>Switch tab</button><div key={tab}>{['shared','custom','portal','standalone'].map(kind=><Record key={kind} kind={kind}/>)}</div><section aria-label="New record"><CommandForm onSubmit={async()=>{}}><input name="new"/></CommandForm></section></AppContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = [
  "style.css",
  "design-system.css",
  "account-levels.css",
  "action-button.css",
]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(
  page: Page,
  lang: "ar" | "en",
  closed = false,
  canClose = true,
) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await page.route(
    "https://action-readiness.praxisrx.invalid/**",
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) {
        reads++;
        await gate;
        return route.fulfill({
          json: {
            data: {
              ...Object.fromEntries(url.searchParams),
              version: 1,
              closed,
              canClose: canClose && !closed,
              canOpen: closed,
            },
          },
        });
      }
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><style>${styles}</style></head><body><div id="root"></div></body></html>`,
      });
    },
  );
  await page.goto("https://action-readiness.praxisrx.invalid/");
  await page.evaluate(() => {
    const probe = {
      running: true,
      frames: [] as { kind: string; actions: string[]; x: number[] }[],
    };
    (window as any).actionProbe = probe;
    const sample = () => {
      if (!probe.running) return;
      for (const section of document.querySelectorAll<HTMLElement>(
        "[data-form]",
      )) {
        const buttons = [
          ...section.querySelectorAll<HTMLElement>("button"),
        ].filter((button) => {
          const style = getComputedStyle(button);
          return (
            button.getClientRects().length &&
            style.visibility === "visible" &&
            style.display !== "none"
          );
        });
        if (buttons.length)
          probe.frames.push({
            kind: section.dataset.form!,
            actions: buttons.map(
              (button) =>
                button.getAttribute("aria-label") || button.textContent!.trim(),
            ),
            x: buttons.map((button) => button.getBoundingClientRect().x),
          });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.addScriptTag({ content: code });
  await expect.poll(() => reads).toBeGreaterThanOrEqual(4);
  return { release };
}

for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} ${width}px tab actions first appear together without moving Edit after lock loading`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const f = await fixture(page, lang);
      const edit = lang === "ar" ? "تعديل" : "Edit";
      await expect(
        page.getByRole("region", { name: "New record" }).getByRole("button", {
          name: lang === "ar" ? "حفظ" : "Save",
          exact: true,
        }),
      ).toBeVisible();
      // Give the pending state several paint opportunities before resolving it.
      await page.waitForTimeout(400);
      const pending = await page.evaluate(() => [
        ...new Set(
          (window as any).actionProbe.frames.map(
            (frame: { kind: string; actions: string[] }) =>
              frame.kind + ":" + frame.actions.join(","),
          ),
        ),
      ]);
      f.release();
      for (const kind of ["shared", "custom", "portal", "standalone"]) {
        const row = page.getByRole("region", { name: kind, exact: true });
        await expect(
          row.getByRole("button", { name: edit, exact: true }),
        ).toBeEnabled({ timeout: 15000 });
      }
      await page
        .getByRole("button", { name: "Switch tab", exact: true })
        .click();
      for (const kind of ["shared", "custom", "portal", "standalone"])
        await expect(
          page
            .getByRole("region", { name: kind, exact: true })
            .getByRole("button", { name: edit, exact: true }),
        ).toBeEnabled({ timeout: 15000 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const frames = await page.evaluate(() => {
        const probe = (window as any).actionProbe;
        probe.running = false;
        return probe.frames as {
          kind: string;
          actions: string[];
          x: number[];
        }[];
      });
      await test.info().attach("action-frames", {
        body: JSON.stringify(frames),
        contentType: "application/json",
      });
      expect(
        pending,
        "actions were painted before their lock state was known",
      ).toEqual([]);
      const close = lang === "ar" ? "إغلاق" : "Close";
      for (const kind of ["shared", "custom", "portal", "standalone"]) {
        const visible = frames.filter((frame) => frame.kind === kind);
        expect(visible.length).toBeGreaterThan(0);
        expect(
          visible.every(
            (frame) => frame.actions.join(",") === `${close},${edit}`,
          ),
          `${kind}: an incomplete action row was painted`,
        ).toBe(true);
        const positions = visible.map((frame) => frame.x[1]);
        expect(
          Math.max(...positions) - Math.min(...positions),
        ).toBeLessThanOrEqual(1);
      }
    });

for (const scenario of ["closed", "cannot-close"] as const)
  test(`${scenario} records never paint a provisional Edit or Close action`, async ({
    page,
  }) => {
    const f = await fixture(
      page,
      "en",
      scenario === "closed",
      scenario !== "cannot-close",
    );
    await page.waitForTimeout(400);
    f.release();
    const action = scenario === "closed" ? "Reopen" : "Edit";
    for (const kind of ["shared", "custom", "portal", "standalone"])
      await expect(
        page
          .getByRole("region", { name: kind, exact: true })
          .getByRole("button", { name: action, exact: true }),
      ).toBeEnabled({ timeout: 15000 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const frames = await page.evaluate(() => {
      const probe = (window as any).actionProbe;
      probe.running = false;
      return probe.frames as { actions: string[] }[];
    });
    const expected = scenario === "closed" ? "Reopen" : "Edit";
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((frame) => frame.actions.join(",") === expected)).toBe(
      true,
    );
  });
