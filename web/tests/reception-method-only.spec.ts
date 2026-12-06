import { expect, test } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.use({ serviceWorkers: "block" });
const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AppContext} from './src/shared/ui';
import {dictionary} from './src/shared/i18n';
import {QueuePanel} from './src/reception/reception-queue';
import {VisitPreparation} from './src/visits/visit-preparation';

const row={id:'visit-a',kind:'visit',visitId:'visit-a',appointmentId:'booking-a',patientId:'child-a',canonicalPatientId:'child-a',patientName:'Synthetic child',dob:'2022-01-01',version:1,status:document.body.dataset.status,operatingDay:'2030-01-15',queueOrder:1,visitType:'exam',priority:'normal',source:'staff',notes:'',slotAt:'2030-01-15T09:00:00Z',paymentMode:'later',readiness:{paymentStatus:'unpaid',preparationStatus:'complete'}};
const drafts={current:{}};
function Fixture(){
 const [focus,setFocus]=useState(null),[closed,setClosed]=useState(0);
 const actor={id:'staff-a',portal:'staff',permissions:['queue.read','queue.manage']};
 const context={lang:'en',t:k=>dictionary.en[k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,receptionDrafts:drafts,receptionAccessPending:false,drafts:{current:{}},changed:()=>{},notify:()=>{}};
 return <AppContext.Provider value={context}><QueuePanel day={{day:'2030-01-15',serverNow:'2030-01-15T10:00:00Z',nextDayAt:'2030-01-15T22:00:00Z',rows:[row],room:null,counts:{waiting:1,expected:0,inRoom:0,postConsultation:0,previous:0},hasMore:false}} onAction={(row,action)=>setFocus(action)}/><output aria-label="Saved">{closed}</output>{focus&&<VisitPreparation clinic={{}} visit={row} focus={focus} onClose={()=>{setClosed(x=>x+1);setFocus(null)}}/>}</AppContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,
  },
  bundle: true,
  alias: sourceAliases,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

for (const status of ["waiting", "in_room", "post_consultation", "cancelled"])
  test(`reception edits payment for ${status} after room entry without changing locked visit details`, async ({
    page,
  }) => {
    const writes: any[] = [];
    // The server keeps the saved method, as the next preparation read shows.
    const saved = { paymentMode: "later", version: 1 };
    await page.route(
      "https://method-only.praxisrx.invalid/**",
      async (route) => {
        const req = route.request(),
          path = new URL(req.url()).pathname;
        if (!path.startsWith("/api/"))
          return route.fulfill({
            contentType: "text/html",
            body: `<body data-status="${status}"><div id="root"></div></body>`,
          });
        if (req.method() !== "GET") {
          writes.push({
            path,
            body: req.postDataJSON(),
            key: req.headers()["idempotency-key"],
          });
          Object.assign(saved, {
            paymentMode: req.postDataJSON().paymentMode,
            version: saved.version + 1,
          });
          return route.fulfill({
            json: { data: { id: "visit-a", version: saved.version } },
          });
        }
        if (path.endsWith("/application-access"))
          return route.fulfill({
            json: {
              data: openApplicationStates(["queue.read", "queue.manage"]),
            },
          });
        if (path.endsWith("/reception/registration-policy"))
          return route.fulfill({ json: { data: {} } });
        expect(path).toBe("/api/v1/staff/reception/visits/visit-a/preparation");
        await route.fulfill({
          json: {
            data: {
              registrationEditable: false,
              visit: {
                id: "visit-a",
                kind: "visit",
                visitId: "visit-a",
                patientId: "child-a",
                canonicalPatientId: "child-a",
                patientName: "Synthetic child",
                dob: "2022-01-01",
                version: saved.version,
                status,
                operatingDay: "2030-01-15",
                visitType: "exam",
                priority: "normal",
                source: "staff",
                paymentMode: saved.paymentMode,
                readiness: {
                  paymentStatus: "unpaid",
                  preparationStatus: "complete",
                },
              },
            },
          },
        });
      },
    );
    await page.goto("https://method-only.praxisrx.invalid");
    await page.addScriptTag({ content: bundle });
    const open = async () => {
      await page.locator("details.reception-action-menu > summary").click();
      const menu = page.locator(".reception-action-menu-items");
      await expect(
        menu.getByRole("button", { name: "Payment Method", exact: true }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("button", { name: "Patient File", exact: true }),
      ).toHaveCount(0);
      await menu
        .getByRole("button", { name: "Edit Visit", exact: true })
        .click();
    };
    await expect(
      page.getByText(/Refund|Fees settled|Outstanding fee|Review fee/),
    ).toHaveCount(0);
    await open();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Edit Visit", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.locator(".reception-dialog-identity, details, [data-readiness]"),
    ).toHaveCount(0);
    await expect(
      dialog.locator(
        '[name="visitType"], [name="priority"], [name="source"], [name="notes"]',
      ),
    ).toHaveCount(0);
    const footer = dialog.locator(".reception-preparation-footer");
    await expect(
      dialog.getByRole("combobox", { name: "Payment Method", exact: true }),
    ).toBeDisabled();
    await footer.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      footer.getByRole("button", { name: "Save", exact: true }),
    ).toHaveAttribute("form", "reception-payment-visit-a");
    // Cancel leaves edit mode without saving; Close then dismisses the dialog.
    await footer.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      dialog.getByRole("combobox", { name: "Payment Method", exact: true }),
    ).toBeDisabled();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);
    await open();
    await footer.getByRole("button", { name: "Edit", exact: true }).click();
    await dialog
      .getByRole("combobox", { name: "Payment Method", exact: true })
      .selectOption("cash");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe("/api/v1/staff/visits/visit-a/payment-choice");
    expect(writes[0].body).toEqual({
      version: 1,
      paymentMode: "cash",
    });
    expect(writes[0].key).toBeTruthy();
    // Reopening shows the persisted method; saving again is a new command
    // against the version the server returned.
    await open();
    await footer.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      dialog.getByRole("combobox", { name: "Payment Method", exact: true }),
    ).toHaveValue("cash");
    await expect(
      dialog.getByRole("combobox", { name: "Transfer type", exact: true }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect(writes[1].body).toEqual({ version: 2, paymentMode: "cash" });
    expect(writes[1].key).not.toBe(writes[0].key);
  });
