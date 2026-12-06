import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppContext} from './src/shared/ui';
import Modal from './src/shared/modal';
import {Toast} from './src/shared/toast';
function Fixture(){
  const [toast,setToast]=useState(null),[open,setOpen]=useState(false),[nested,setNested]=useState(false);
  const lang=document.documentElement.lang;
  return <AppContext.Provider value={{lang,t:k=>k,online:true,epochs:{},refresh:0}}>
    <button onClick={()=>setToast({message:'Saved',error:false})}>Notify</button>
    <button onClick={()=>setToast(null)}>Clear toast</button>
    <button onClick={()=>setOpen(true)}>Open dialog</button>
    {open&&<Modal title="Details" closeLabel="Close dialog" onClose={()=>setOpen(false)}>
      <input aria-label="Notes"/>
      <button onClick={()=>setToast({message:'Operation failed',error:true})}>Fail in dialog</button>
      <button onClick={()=>setNested(true)}>Open nested dialog</button>
      {nested&&<Modal title="Nested details" closeLabel="Close nested dialog" onClose={()=>setNested(false)}>
        <input aria-label="Nested notes"/>
      </Modal>}
    </Modal>}
    {toast&&<Toast {...toast} onClose={()=>setToast(null)}/>}
  </AppContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  jsx: "automatic",
  platform: "browser",
  format: "iife",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const styles = [
  "style.css",
  "shared/design-system.css",
  "shared/modal.css",
  "shared/action-button.css",
  "shared/toast.css",
  "shared/system-messages.css",
]
  .map((file) => readFileSync(`src/${file}`, "utf8"))
  .join("\n");

for (const lang of ["ar", "en"])
  for (const width of [390, 1440])
    test(`${lang} ${width}px toast stays at the screen bottom across modal changes`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("https://toast-position.praxisrx.invalid/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
        }),
      );
      await page.goto("https://toast-position.praxisrx.invalid/");
      await page.addStyleTag({ content: styles });
      await page.addScriptTag({ content: script });
      const toast = page.locator(".toast");
      const inset = width === 390 ? 12 : 25;
      async function expectScreenPosition() {
        await expect(toast).toBeVisible();
        await expect
          .poll(() =>
            toast.evaluate((element) => {
              const bounds = element.getBoundingClientRect();
              return Math.round(innerHeight - bounds.bottom);
            }),
          )
          .toBe(inset);
        const bounds = (await toast.boundingBox())!;
        const viewport = await page.evaluate(() => ({
          left: document.documentElement.clientLeft,
          width: document.documentElement.clientWidth,
        }));
        if (width === 390 || lang === "ar")
          expect(bounds.x - viewport.left).toBeCloseTo(inset, 0);
        else
          expect(
            viewport.left + viewport.width - bounds.x - bounds.width,
          ).toBeCloseTo(inset, 0);
        // The toast must be painted above the modal backdrop, not clipped by it.
        expect(
          await toast.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return element.contains(
              document.elementFromPoint(
                bounds.left + bounds.width / 2,
                bounds.top + bounds.height / 2,
              ),
            );
          }),
        ).toBe(true);
        await expect(toast.locator("button")).toHaveCount(1);
      }
      await page.getByRole("button", { name: "Notify", exact: true }).click();
      await expect(page.getByRole("status")).toHaveText("Saved");
      await expectScreenPosition();
      const trigger = page.getByRole("button", {
        name: "Open dialog",
        exact: true,
      });
      await trigger.focus();
      await trigger.press("Enter");
      await expect(page.getByLabel("Notes", { exact: true })).toBeFocused();
      await expectScreenPosition();
      await page
        .getByRole("button", { name: "Fail in dialog", exact: true })
        .click();
      await expect(page.getByRole("alert")).toHaveText("Operation failed");
      await expectScreenPosition();
      await page
        .getByRole("button", { name: "Open nested dialog", exact: true })
        .click();
      await expect(
        page.getByLabel("Nested notes", { exact: true }),
      ).toBeFocused();
      await expect(page.getByRole("alert")).toHaveText("Operation failed");
      await expectScreenPosition();
      await page
        .getByRole("button", { name: "Close nested dialog", exact: true })
        .click();
      await expectScreenPosition();
      await page.screenshot({
        path: test.info().outputPath("toast-below-dialog.png"),
      });
      await page
        .getByRole("button", { name: "Close dialog", exact: true })
        .click();
      await expect(trigger).toBeFocused();
      await expectScreenPosition();
      const dismissName =
        lang === "ar" ? "إغلاق الرسالة" : "Dismiss Notification";
      await toast
        .getByRole("button", { name: dismissName, exact: true })
        .click();
      await expect(toast).toHaveCount(0);
      await page.getByRole("button", { name: "Notify", exact: true }).click();
      await trigger.focus();
      await trigger.press("Enter");
      await expect(page.getByLabel("Notes", { exact: true })).toBeFocused();
      await toast
        .getByRole("button", { name: dismissName, exact: true })
        .click();
      await expect(toast).toHaveCount(0);
      await expect(
        page.getByRole("dialog", { name: "Details", exact: true }),
      ).toBeVisible();
      expect(errors).toEqual([]);
    });
