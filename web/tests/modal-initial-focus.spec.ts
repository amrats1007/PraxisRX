import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Modal from './src/shared/modal';import {AppContext} from './src/shared/ui';
function Fixture(){const [open,setOpen]=useState(false);return <><button onClick={()=>setOpen(true)}>Open</button>{open&&<Modal title="Record" closeLabel="Close" onClose={()=>setOpen(false)}>{location.hash==='#empty'?<p>Read only record</p>:<><input type="hidden"/><input type="submit" value="Submit"/><input aria-label="Read Only" readOnly/><fieldset disabled><input aria-label="Disabled by fieldset"/></fieldset><input aria-label="Hidden" style={{display:'none'}}/><input aria-label="Invisible" style={{visibility:'hidden'}}/><input aria-label="Excluded from tab order" tabIndex={-1}/><div inert><input aria-label="Inert"/></div><select aria-label="First editable field"><option>One</option></select><textarea aria-label="Notes"/></>}</Modal>}</>}
createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang:'en',online:true,t:k=>k,epochs:{},refresh:0}}><Fixture/></AppContext.Provider>);`,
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

for (const scenario of ["fields", "empty"]) {
  test(`modal focuses ${scenario === "fields" ? "the first usable field" : "Close when there are no editable fields"} and restores the trigger`, async ({
    page,
  }) => {
    await page.route("https://focus.praxisrx.invalid/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<div id="root"></div>',
      }),
    );
    await page.goto("https://focus.praxisrx.invalid/#" + scenario);
    await page.addScriptTag({ content: code });
    const trigger = page.getByRole("button", { name: "Open", exact: true });
    await trigger.focus();
    await trigger.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(
      scenario === "fields"
        ? page.getByLabel("First editable field")
        : page.getByRole("button", { name: "Close", exact: true }),
    ).toBeFocused();
    await page.getByRole("dialog").press("Escape");
    await expect(trigger).toBeFocused();
  });
}
