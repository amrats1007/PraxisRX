import { expect, test, type Page, type Route } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { receptionFixture } from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

test.use({ serviceWorkers: "block" });

// A dialog must not enter the top layer until its initial forms and reads settle.
const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Modal from './src/shared/modal';import {AppContext,State,useResource} from './src/shared/ui';import {api} from './src/shared/api';
function Last(){const r=useResource('/opening/last');return <State resource={r}>{r.data&&<textarea aria-label="Notes" defaultValue={r.data.name}/>}</State>}
function Content(){const r=useResource('/opening/first');return <><button onClick={r.reload}>Refresh</button><State resource={r}>{r.data&&<><p>{r.data.name}</p><Last/></>}</State></>}
function Fixture(){const [open,setOpen]=useState(false);const scenario=location.hash.slice(1);const parent=useResource(open&&scenario==='parent'?'/opening/parent':null);return <><button onClick={()=>setOpen(true)}>Open</button><button onClick={()=>setOpen(false)}>Stop opening</button><button onClick={()=>api('/opening/unrelated','GET',undefined,undefined,undefined,{background:true})}>Background read</button>{open&&<Modal title="Complete window" closeLabel="Close" onClose={()=>setOpen(false)} loading={parent.loading} footer={<footer><button>Save</button></footer>}>{scenario==='local'?<textarea aria-label="Notes" defaultValue="Local value"/>:(!parent.loading&&<Content/>)}</Modal>}</>}
const context={online:true,lang:document.documentElement.lang,t:k=>k==='loading'?'Loading data...':k,actor:{id:'synthetic',portal:'staff',permissions:['*']},refresh:0,epochs:{},accessRevision:0};createRoot(document.getElementById('root')).render(<AppContext.Provider value={context}><Fixture/></AppContext.Provider>);`,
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
const styles = ["shared/modal.css", "shared/data-loading.css"]
  .map((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
  )
  .join("\n");

async function fixture(page: Page, scenario = "nested", lang = "en") {
  const reads = new Map<string, { route: Route; release: () => void }[]>();
  await page.route("https://opening.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><style>${styles}</style><div id="root"></div></html>`,
    }),
  );
  await page.route("**/api/v1/opening/**", async (route) => {
    const key = new URL(route.request().url()).pathname.split("/").at(-1)!;
    await new Promise<void>((release) => {
      const queue = reads.get(key) || [];
      queue.push({ route, release });
      reads.set(key, queue);
    });
  });
  await page.goto("https://opening.praxisrx.invalid/#" + scenario);
  await page.addScriptTag({ content: code });
  return {
    started: (key: string) =>
      expect.poll(() => reads.get(key)?.length || 0).toBeGreaterThan(0),
    finish: async (key: string, error = false) => {
      await expect.poll(() => reads.get(key)?.length || 0).toBeGreaterThan(0);
      const pending = reads.get(key)!.shift()!;
      await pending.route.fulfill(
        error
          ? {
              status: 503,
              json: { error: { code: "unavailable", message: "Read failed" } },
            }
          : {
              json: {
                data: { name: key === "last" ? "Saved notes" : "Record" },
              },
            },
      );
      pending.release();
    },
  };
}

for (const lang of ["ar", "en"])
  for (const scenario of ["nested", "parent"])
    test(`${lang} dialog opens with its complete content after ${scenario} reads`, async ({
      page,
    }) => {
      const f = await fixture(page, scenario, lang);
      await page.evaluate(() => {
        (window as any).incompleteFrames = 0;
        const sample = () => {
          const dialog = document.querySelector("dialog");
          if (
            dialog?.open &&
            (!dialog.querySelector("textarea") ||
              !dialog.querySelector("footer button"))
          )
            (window as any).incompleteFrames++;
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      const open = page.getByRole("button", { name: "Open", exact: true });
      await open.focus();
      await open.press("Enter");
      if (scenario === "parent") {
        await f.started("parent");
        await expect(page.locator("dialog")).toBeHidden();
        await f.finish("parent");
      }
      await f.started("first");
      await expect(page.locator("dialog")).toBeHidden();
      await expect(page.getByRole("status")).toHaveText("Loading data...");
      await f.finish("first");
      await f.started("last");
      await expect(page.locator("dialog")).toBeHidden();
      await f.finish("last");
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByLabel("Notes")).toHaveValue("Saved notes");
      await expect(page.getByLabel("Notes")).toBeFocused();
      await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
      await expect(page.getByRole("status")).toHaveCount(0);
      expect(await page.evaluate(() => (window as any).incompleteFrames)).toBe(
        0,
      );
      const notes = page.getByLabel("Notes");
      await notes.fill("Unsaved draft");
      const bounds = await notes.boundingBox();
      await page.getByRole("button", { name: "Refresh" }).click();
      await f.started("first");
      await notes.focus();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(notes).toHaveValue("Unsaved draft");
      await expect(notes).toBeFocused();
      expect(await notes.boundingBox()).toEqual(bounds);
      await f.finish("first");
      await page.getByRole("dialog").press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Open", exact: true }),
      ).toBeFocused();
    });

test("local dialogs open immediately while an unrelated read is pending", async ({
  page,
}) => {
  const f = await fixture(page, "local");
  await page.getByRole("button", { name: "Background read" }).click();
  await f.started("unrelated");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Notes")).toHaveValue("Local value");
  await expect(page.getByLabel("Notes")).toBeFocused();
  await f.finish("unrelated");
});

test("failed initial reads reveal the dialog error and allow retry", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await f.started("first");
  await expect(page.locator("dialog")).toBeHidden();
  await f.finish("first", true);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Read failed");
  await page.getByRole("button", { name: "Refresh" }).click();
  await f.finish("first");
  await f.finish("last");
  await expect(page.getByLabel("Notes")).toHaveValue("Saved notes");
});

test("closing a pending dialog prevents it opening after the request completes", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await f.started("first");
  const stop = page.getByRole("button", { name: "Stop opening" });
  await stop.focus();
  await stop.press("Enter");
  await f.finish("first");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Stop opening" }),
  ).toBeFocused();
});

for (const lang of ["ar", "en"] as const)
  for (const action of ["edit", "cancel"] as const)
    test(`${lang} reception ${action} opens its fields together after a slow visit read`, async ({
      page,
    }) => {
      await serveRegistrationBuild(page);
      const f = await receptionFixture(page, { permissions: ["*"], lang });
      let requested = false;
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        "**/api/v1/staff/reception/visits/v1/preparation",
        async (route) => {
          requested = true;
          await held;
          await route.fulfill({ json: { data: { visit: f.day().rows[0] } } });
        },
      );
      const label =
        action === "edit"
          ? lang === "ar"
            ? "تعديل الزيارة"
            : "Edit Visit"
          : lang === "ar"
            ? "إلغاء الزيارة"
            : "Cancel Visit";
      await page
        .locator(".reception-queue-panel tbody tr")
        .first()
        .locator("details.reception-action-menu > summary")
        .click();
      await page
        .locator(".reception-action-menu-items")
        .getByRole("button", { name: label, exact: true })
        .click();
      await expect.poll(() => requested).toBe(true);
      await expect(page.locator("dialog")).toBeHidden();
      release();
      const dialog = page.getByRole("dialog", { name: label, exact: true });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.locator(
          action === "edit" ? '[name="visitType"]' : '[name="reason"]',
        ),
      ).toBeVisible();
      expect(f.mutations).toEqual([]);
    });
