import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { openApplicationStates } from "./helpers/application-access-fixture";

// Exercise the real save, restriction and operational finish components with isolated synthetic state.
test.use({ serviceWorkers: "block" });
const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useEffect,useRef,useState} from 'react';import {createRoot} from 'react-dom/client';
import {ClinicalTestOrder} from './src/clinical-test-order';import {FinishConsultation} from './src/finish-consultation';
import {ApplicationAccessProvider,ApplicationScope} from './src/application-access';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';import {api} from './src/api';
function Fixture(){const lang=document.body.dataset.lang;const mode=document.body.dataset.mode;
const [row,setRow]=useState(JSON.parse(document.body.dataset.row));const [refresh,setRefresh]=useState(0);const drafts=useRef({});const receptionDrafts=useRef({});
const path=mode==='finish'?'/staff/visits/visit-a':'/staff/test-orders/order-a';
const reload=async()=>setRow(await api(path));useEffect(()=>{if(refresh)void reload()},[refresh]);
const app={actor:{id:'doctor',portal:'staff',permissions:JSON.parse(document.body.dataset.permissions)},lang,t:k=>dictionary[lang][k]||k,online:true,refresh,epochs:{},accessRevision:0,drafts,receptionDrafts,receptionAccessPending:false,notify:()=>{},changed:()=>setRefresh(n=>n+1)};
return <AppContext.Provider value={app}><ApplicationAccessProvider><ApplicationScope id="clinical">{mode==='finish'?<FinishConsultation visit={row} hasUnsaved={()=>document.body.dataset.unsaved==='true'}/>:<ClinicalTestOrder test={row} patientId="child-a" onSaved={reload}/>}</ApplicationScope></ApplicationAccessProvider></AppContext.Provider>}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    mode?: "result" | "finish";
    permissions: string[];
    closed?: string[];
    restricted?: boolean;
    status?: string;
  },
) {
  const mode = options.mode || "result",
    lang = options.lang || "en";
  let row: any =
    mode === "finish"
      ? {
          id: "visit-a",
          patientId: "child-a",
          patientName: "Child A",
          status: "in_room",
          version: 7,
        }
      : {
          id: "order-a",
          patientId: "child-a",
          visitId: "old-visit",
          name: "CBC",
          status: options.status || "ordered",
          version: 7,
          restricted: !!options.restricted,
          result:
            options.status === "resulted" ? { text: "Saved result" } : null,
        };
  const writes: { path: string; body: any }[] = [];
  await page.route("https://direct-save.praxisrx.invalid/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.replace("/api/v1", "");
    if (!new URL(request.url()).pathname.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<body data-mode="${mode}" data-lang="${lang}" data-permissions='${JSON.stringify(options.permissions)}' data-row='${JSON.stringify(row)}'><div id="root"></div></body>`,
      });
    if (path === "/staff/application-access")
      return route.fulfill({
        json: {
          data: openApplicationStates(options.permissions).map((state) => ({
            ...state,
            closed: options.closed?.includes(state.id) || false,
          })),
        },
      });
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      writes.push({ path, body });
      expect(path).not.toMatch(/\/(sign|review|amend|revise-draft|finalize)$/);
      expect(body.version).toBe(row.version);
      if (path.endsWith("/result"))
        row = {
          ...row,
          result: body.result,
          status: "resulted",
          version: row.version + 1,
        };
      else if (path.endsWith("/restrict"))
        row = { ...row, restricted: body.restricted, version: row.version + 1 };
      else if (path.endsWith("/finish"))
        row = { ...row, status: "post_consultation", version: row.version + 1 };
      return route.fulfill({ json: { data: row } });
    }
    return route.fulfill({
      json: { data: path.includes("/attachments") ? [] : row },
    });
  });
  await page.goto("https://direct-save.praxisrx.invalid/");
  await page.addScriptTag({ content: bundle });
  return { writes, row: () => row };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} ordered result saves and corrects immediately without approval or visibility authority`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      permissions: ["results.create", "results.capture", "clinical.read"],
      restricted: true,
    });
    const text = page.getByLabel(
      lang === "ar" ? "النتيجة المستلمة" : "Received result",
      { exact: true },
    );
    await text.fill("Initial result");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ النتيجة" : "Save result",
        exact: true,
      })
      .click();
    await expect.poll(() => f.row().status).toBe("resulted");
    await expect(text).toBeDisabled();
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await text.fill("Corrected result");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ النتيجة" : "Save result",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes.map((w) => w.body.version)).toEqual([7, 8]);
    expect(
      f.writes.every(
        (w) =>
          w.path === "/staff/test-orders/order-a/result" &&
          w.body.restricted === undefined,
      ),
    ).toBe(true);
    expect(f.row().restricted).toBe(true);
    await expect(
      page.getByRole("button", {
        name: /اعتماد|توقيع|Review and approve|Sign record/,
      }),
    ).toHaveCount(0);
  });
  test(`${lang} ordered result visibility saves independently without changing its text`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      status: "resulted",
      permissions: ["clinical.read", "clinical.restrict"],
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await page
      .getByLabel(lang === "ar" ? "رؤية النتيجة" : "Result visibility", {
        exact: true,
      })
      .selectOption("true");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "حفظ الرؤية" : "Save visibility",
        exact: true,
      })
      .click();
    await expect.poll(() => f.row().restricted).toBe(true);
    expect(f.writes).toEqual([
      {
        path: "/staff/test-orders/order-a/restrict",
        body: { version: 7, restricted: true },
      },
    ]);
    expect(f.row().result).toEqual({ text: "Saved result" });
  });
  test(`${lang} finish uses only visits authority while clinical is closed and leaves records unchanged`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      mode: "finish",
      permissions: ["visits.finish"],
      closed: ["clinical"],
    });
    await page
      .getByRole("button", {
        name:
          lang === "ar"
            ? "إنهاء الكشف: Child A"
            : "Finish consultation: Child A",
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", {
        name: lang === "ar" ? "إنهاء الكشف" : "Finish consultation",
        exact: true,
      })
      .click();
    await expect.poll(() => f.row().status).toBe("post_consultation");
    expect(f.writes).toEqual([
      { path: "/staff/visits/visit-a/finish", body: { version: 7 } },
    ]);
  });
}

test("closed visits blocks finish independently of an open clinical application", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "finish",
    permissions: ["visits.finish"],
    closed: ["visits"],
  });
  await expect(
    page.getByRole("button", {
      name: "Finish consultation: Child A",
      exact: true,
    }),
  ).toBeDisabled();
  expect(f.writes).toEqual([]);
});
