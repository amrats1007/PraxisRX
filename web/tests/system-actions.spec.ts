import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

test.use({ serviceWorkers: "block" });

const styles = [
  "style.css",
  "design-system.css",
  ...readdirSync("src").filter(
    (file) =>
      file.endsWith(".css") &&
      !["style.css", "design-system.css"].includes(file),
  ),
]
  .map((file) => readFileSync(join("src", file), "utf8"))
  .join("\n");

const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {AppContext,CommandForm,Action} from './src/ui';import {DataLockControl} from './src/data-lock';
import {Trash2} from 'lucide-react';
import Modal from './src/modal';import {dictionary} from './src/i18n';
import {ActionButton} from './src/action-button';import {AdministrationDesignScope} from './src/administration-design';
function Fixture(){
 const lang=document.documentElement.lang,[closed,setClosed]=useState(false);
 const lock={state:{closed,canClose:true,canOpen:true,version:1},busy:false,pending:false,error:'',setClosed:async v=>setClosed(v)};
 const wrappers=['baseline','administration-design admin-panel','app-shell','patient-file','registration-design'];
 return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:{id:'editor',portal:'staff',permissions:['settings.create','settings.manage']},online:true,accessRevision:0,epochs:{},changed:()=>{},notify:()=>{}}}>
 {wrappers.map((cls,i)=>{const Scope=i===1?AdministrationDesignScope:React.Fragment;return <section key={cls} className={cls} data-doctor="true" id={i===4?'reception-registration-dialog':undefined} data-testid={'surface-'+i}>
 <div className="clinical-workspace"><div className="clinical-note-form file-record-actions registration-footer-actions">
 <Scope><CommandForm reset={false} editFirst editKey={cls} actionControls={<DataLockControl lock={lock}/>} onSubmit={async()=>{}}><label>Name<input name="name" defaultValue="value"/></label></CommandForm></Scope>
 </div></div>
 <div className="system-roles"><div className="system-role-actions"><ActionButton action="delete" primary aria-label="Role delete">Delete</ActionButton></div></div>
 <ActionButton action="delete" primary aria-label="Primary delete">Delete</ActionButton>
 <button type="button" data-action="delete" aria-label="Inline delete">Delete</button>
 <div className="registration-contact-fields"><button type="button" data-action="delete" className="registration-contact-remove" aria-label="Contact delete">Remove</button></div>
 <button type="button" data-action="delete" className="medical-history-remove" aria-label="Icon delete"><Trash2 size={16}/></button>
 <button type="button" data-action="delete" aria-label="Disabled delete" disabled>Delete</button>
 <Action path="/staff/preview/remove">API remove</Action><Action method="DELETE" path="/staff/preview/item">API delete</Action>
 {i===4&&<div className="registration-identity-compact"><div className="registration-patient-heading"><ActionButton action="edit" aria-label="Compact edit">Edit</ActionButton><ActionButton action="cancel" aria-label="Compact cancel">Cancel</ActionButton></div></div>}
 </section>})}
 <div className="app-shell" data-doctor="true"><div className="staff-home"><div className="staff-home-person"><ActionButton action="open" aria-label="Home open">Open</ActionButton></div><div className="staff-home-current"><ActionButton action="open" aria-label="Home room">Open</ActionButton></div></div></div>
 <div className="reception-app-panel"><ActionButton action="save" aria-label="Reception save">Save</ActionButton></div>
 <div className="reception-desk"><div className="reception-list-table"><div className="reception-row-actions"><ActionButton action="edit" aria-label="Row edit">Edit</ActionButton><ActionButton action="cancel" aria-label="Row cancel">Cancel</ActionButton></div></div></div>
 <div className="reception-action-menu-items"><ActionButton action="edit" aria-label="Menu edit">Edit</ActionButton><ActionButton action="cancel" aria-label="Menu cancel">Cancel</ActionButton></div>
 <ActionButton action="close" iconOnly className="mobile-close" aria-label="Close menu"/>
 {new URLSearchParams(location.search).has('modal')&&<Modal title="Details" closeLabel={lang==='ar'?'إغلاق':'Close'} onClose={()=>{}} id={new URLSearchParams(location.search).get('id')||undefined} className={new URLSearchParams(location.search).get('modal')||''}><p>Details</p></Modal>}
 </AppContext.Provider>
}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function presentation(button: import("@playwright/test").Locator) {
  await button.page().mouse.move(0, 0);
  return button.evaluate((element) => {
    const css = getComputedStyle(element),
      icon = element.querySelector("svg");
    return Object.fromEntries([
      ...[
        "minHeight",
        "paddingTop",
        "paddingRight",
        "paddingBottom",
        "paddingLeft",
        "borderRadius",
        "fontSize",
        "fontWeight",
        "lineHeight",
        "gap",
        "backgroundColor",
        "color",
        "borderColor",
      ].map((key) => [key, css[key as keyof CSSStyleDeclaration]]),
      ["iconWidth", icon?.getBoundingClientRect().width],
      ["iconHeight", icon?.getBoundingClientRect().height],
    ]);
  });
}

for (const touch of [false, true])
  test.describe(touch ? "mobile touch" : "desktop", () => {
    test.use({
      hasTouch: touch,
      viewport: touch
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1000 },
    });
    for (const lang of ["ar", "en"])
      for (const theme of ["light", "dark"]) {
        test(`${lang} ${theme} actions share presentation across workspaces and dialogs`, async ({
          page,
        }, testInfo) => {
          await page.route(
            "https://system-actions.praxisrx.invalid/**",
            (route) =>
              route.fulfill({
                contentType: "text/html",
                body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}" data-theme="${theme}"><head><link rel="icon" href="data:,"></head><body><div id="root"></div></body></html>`,
              }),
          );
          async function load(query = "") {
            await page.goto("https://system-actions.praxisrx.invalid/" + query);
            await page.addStyleTag({ content: styles });
            await page.addStyleTag({
              content: "*,*::before,*::after{transition:none!important}",
            });
            await page.addScriptTag({ content: code });
          }
          await load();
          const ar = lang === "ar",
            labels = {
              save: ar ? "حفظ" : "Save",
              edit: ar ? "تعديل" : "Edit",
              cancel: ar ? "إلغاء" : "Cancel",
              close: ar ? "إغلاق" : "Close",
              open: ar ? "فتح" : "Reopen",
            };
          const surfaces = page.locator("[data-testid^=surface-]");
          const referenceDelete = surfaces
            .first()
            .getByRole("button", { name: "Role delete", exact: true });
          const deleteColors = (button: import("@playwright/test").Locator) =>
            button.evaluate((element) => {
              const style = getComputedStyle(element);
              return {
                color: style.color,
                background: style.backgroundColor,
                border: style.borderColor,
              };
            });
          await page.mouse.move(0, 0);
          const deleteStyle = await deleteColors(referenceDelete);
          for (const surface of await surfaces.all()) {
            for (const name of [
              "Primary delete",
              "Inline delete",
              "Contact delete",
              "Icon delete",
              "Disabled delete",
              "API remove",
              "API delete",
            ])
              expect(
                await deleteColors(
                  surface.getByRole("button", { name, exact: true }),
                ),
              ).toEqual(deleteStyle);
            await expect(
              surface.getByRole("button", {
                name: "Disabled delete",
                exact: true,
              }),
            ).toHaveCSS("opacity", "0.5");
          }
          await referenceDelete.hover();
          const hoveredDeleteStyle = await deleteColors(referenceDelete);
          for (const button of [
            surfaces
              .first()
              .getByRole("button", { name: "Inline delete", exact: true }),
            surfaces
              .first()
              .getByRole("button", { name: "Primary delete", exact: true }),
            surfaces
              .last()
              .getByRole("button", { name: "Contact delete", exact: true }),
          ]) {
            await button.hover();
            expect(await deleteColors(button)).toEqual(hoveredDeleteStyle);
          }
          await page.mouse.move(0, 0);
          await page.keyboard.press("Tab");
          for (const surface of await surfaces.all()) {
            const deletion = surface.getByRole("button", {
              name: "Contact delete",
              exact: true,
            });
            await deletion.focus();
            await expect(deletion).toHaveCSS(
              "outline-color",
              deleteStyle.color,
            );
            await expect(deletion).toHaveCSS("outline-style", "solid");
          }
          if (lang === "ar" && theme === "light")
            await surfaces
              .first()
              .screenshot({ path: testInfo.outputPath("delete-actions.png") });
          const editStyle = await presentation(
            surfaces
              .nth(0)
              .getByRole("button", { name: labels.edit, exact: true }),
          );
          const closeStyle = await presentation(
            surfaces
              .nth(0)
              .getByRole("button", { name: labels.close, exact: true }),
          );
          expect(editStyle).toMatchObject({
            minHeight: "44px",
            borderRadius: "10px",
            fontSize: "14px",
            iconWidth: 17,
            iconHeight: 17,
          });
          expect(closeStyle).toMatchObject({
            minHeight: "44px",
            borderRadius: "10px",
            fontSize: "14px",
            iconWidth: 17,
            iconHeight: 17,
          });
          expect(
            await presentation(
              page.getByRole("button", { name: "Compact edit", exact: true }),
            ),
          ).toEqual(editStyle);
          expect(
            await presentation(
              page.getByRole("button", { name: "Compact cancel", exact: true }),
            ),
          ).toEqual(closeStyle);
          expect(
            await presentation(
              page.getByRole("button", { name: "Home open", exact: true }),
            ),
          ).toEqual(closeStyle);
          expect(
            await presentation(
              page.getByRole("button", { name: "Home room", exact: true }),
            ),
          ).toEqual(closeStyle);
          expect(
            await presentation(
              page.getByRole("button", { name: "Reception save", exact: true }),
            ),
          ).toEqual(editStyle);
          if (touch)
            await expect(
              page.getByRole("button", { name: "Close menu", exact: true }),
            ).toBeVisible();
          else
            await expect(
              page.getByRole("button", { name: "Close menu", exact: true }),
            ).toBeHidden();
          for (const name of ["Row edit", "Menu edit"])
            expect(
              await presentation(
                page.getByRole("button", { name, exact: true }),
              ),
            ).toEqual(editStyle);
          for (const name of ["Row cancel", "Menu cancel"])
            expect(
              await presentation(
                page.getByRole("button", { name, exact: true }),
              ),
            ).toEqual(closeStyle);
          if (lang === "ar" && theme === "light")
            await surfaces
              .nth(0)
              .locator(".form-actions")
              .screenshot({ path: testInfo.outputPath("actions.png") });
          for (let i = 0; i < (await surfaces.count()); i++) {
            const surface = surfaces.nth(i);
            expect(
              await presentation(
                surface.getByRole("button", { name: labels.edit, exact: true }),
              ),
            ).toEqual(editStyle);
            expect(
              await presentation(
                surface.getByRole("button", {
                  name: labels.close,
                  exact: true,
                }),
              ),
            ).toEqual(closeStyle);
            await surface
              .getByRole("button", { name: labels.edit, exact: true })
              .click();
            expect(
              await presentation(
                surface.getByRole("button", { name: labels.save, exact: true }),
              ),
            ).toEqual(editStyle);
            expect(
              await presentation(
                surface.getByRole("button", {
                  name: labels.cancel,
                  exact: true,
                }),
              ),
            ).toEqual(closeStyle);
            await surface
              .getByRole("button", { name: labels.cancel, exact: true })
              .click();
          }
          await surfaces
            .nth(0)
            .getByRole("button", { name: labels.close, exact: true })
            .click();
          expect(
            await presentation(
              surfaces
                .nth(0)
                .getByRole("button", { name: labels.open, exact: true }),
            ),
          ).toEqual(closeStyle);
          for (const [cls, id] of [
            ["", ""],
            ["clinical-history-summary-dialog", ""],
            ["clinical-history-dialog", ""],
            ["vitals-system-dialog", ""],
            ["registration-design", "reception-registration-dialog"],
          ]) {
            await load(`?modal=${cls}&id=${id}`);
            const close = page
              .getByRole("dialog")
              .getByRole("button", { name: labels.close, exact: true });
            expect(await presentation(close)).toMatchObject({
              ...closeStyle,
              paddingTop: "0px",
              paddingRight: "0px",
              paddingBottom: "0px",
              paddingLeft: "0px",
            });
            await expect(close).toHaveCSS("width", "44px");
          }
        });
      }
  });
