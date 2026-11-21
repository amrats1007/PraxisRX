import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { openApplicationStates } from "./helpers/application-access-fixture";
test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState,useRef} from 'react';import {createRoot} from 'react-dom/client';import {PrescriptionComposer} from './src/prescription-composer';import {ClinicalProfile} from './src/clinical-history';import {MedicationSettings} from './src/medication-settings';import {Settings} from './src/settings';import {AppContext} from './src/ui';import {ApplicationAccessProvider} from './src/application-access';import {AdministrationDesignScope} from './src/administration-design';import {dictionary} from './src/i18n';import {setLanguage} from './src/api';
const config=JSON.parse(document.body.dataset.config);const PrintingScope=config.administrationDesign?AdministrationDesignScope:React.Fragment;setLanguage(config.lang);function Fixture(){const [refresh,setRefresh]=useState(0),[patient,setPatient]=useState('p1'),[notice,setNotice]=useState('');const [mode,setMode]=useState(config.mode);const [lang,setLang]=useState(config.lang);const drafts=useRef(config.drafts||{});const app={lang,t:k=>dictionary[lang][k]||k,actor:{id:'doctor',portal:'staff',permissions:config.permissions},online:true,refresh,epochs:{},accessRevision:0,drafts,receptionDrafts:{current:{}},receptionAccessPending:false,notify:setNotice,changed:()=>setRefresh(x=>x+1)};return <AppContext.Provider value={app}><ApplicationAccessProvider><p role="status">{notice}</p>{config.languageToggle&&<button onClick={()=>{const next=lang==='ar'?'en':'ar';setLang(next);setLanguage(next);document.documentElement.lang=next;document.documentElement.dir=next==='ar'?'rtl':'ltr';}}>Switch language</button>}{config.mode==='printing'&&<button onClick={()=>setMode(mode==='printing'?'doctor':'printing')}>{mode==='printing'?'Doctor view':'Print settings'}</button>}{mode==='printing'?<PrintingScope><Settings applicationId="print-templates"/></PrintingScope>:config.mode==='history'?<ClinicalProfile patientId="p1"/>:config.mode==='medications'?<MedicationSettings values={config.settings}/>:<><nav><button onClick={()=>setPatient('p1')}>Patient one</button><button onClick={()=>setPatient('p2')}>Patient two</button></nav><PrescriptionComposer key={patient} patientId={patient} visitId={patient==='p1'?'v1':'v2'}/></>}</ApplicationAccessProvider></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const buildDir = process.env.PRAXISRX_E2E_BUILD_DIR || resolve("dist");
const css = readFileSync(
  join(
    buildDir,
    "assets",
    readdirSync(join(buildDir, "assets")).find((f) => f.endsWith(".css"))!,
  ),
  "utf8",
);
const fullCSS = readdirSync(join(buildDir, "assets"))
  .filter((file) => file.endsWith(".css"))
  .map((file) => readFileSync(join(buildDir, "assets", file), "utf8"))
  .join("\n");

for (const lang of ["ar", "en"] as const) {
  test(`${lang} recovered prescription requires reviewing a newer record before saving`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const medicines = [
      {
        medicineId: "m1",
        doseId: "d1",
        name: "Test medicine A",
        amount: 2,
        unit: "ml",
        schedule: "Entered frequency",
      },
    ];
    const f = await fixture(page, {
      lang,
      permissions: ["clinical.read", "clinical.write", "records.print"],
      records: [
        {
          id: "recovered-rx",
          patientId: "p1",
          visitId: "v1",
          kind: "prescription",
          status: "saved",
          version: 2,
          createdAt: "2026-10-18T10:00:00Z",
          body: {
            medicines,
            instructions: "Current record instructions",
            templateId: "template",
          },
        },
      ],
      drafts: {
        "p1|v1|prescription|recovered-rx": {
          baseVersion: 1,
          fields: { instructions: "Earlier recovered instructions" },
          medicines,
        },
      },
    });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: ar ? "حفظ" : "Save", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByText(
        ar
          ? "تغيرت الروشتة منذ إنشاء المسودة؛ راجع الفروق قبل الحفظ."
          : "The prescription changed after this draft was created. Review the differences before saving.",
        { exact: true },
      ),
    ).toBeVisible();
    await page
      .getByText(
        ar ? "مقارنة الروشتة والمسودة" : "Compare Prescription and Draft",
        { exact: true },
      )
      .click();
    await expect(
      page.getByRole("cell", {
        name: "Current record instructions",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", {
        name: "Earlier recovered instructions",
        exact: true,
      }),
    ).toBeVisible();
    expect(f.writes.filter((w) => w.path.includes("/records/"))).toHaveLength(
      0,
    );
    await page
      .getByRole("button", {
        name: ar
          ? "راجعت الفروق؛ السماح بالحفظ"
          : "I reviewed the differences; allow saving",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter(
            (w) => w.path === "/api/v1/staff/records/recovered-rx",
          ).length,
      )
      .toBe(1);
    expect(
      f.writes.find((w) => w.path === "/api/v1/staff/records/recovered-rx")
        .body,
    ).toMatchObject({
      version: 2,
      body: { instructions: "Earlier recovered instructions" },
    });
  });
}
const dose = (id: string, name: string) => ({
  id,
  nameAr: name,
  nameEn:
    ({ d1: "Dose A", d2: "Dose B", d3: "Dose C" } as Record<string, string>)[
      id
    ] || name,
  amount: 2,
  unit: "ml",
  schedule: "Entered frequency",
  duration: "Entered duration",
  instructions: "Entered dose instruction",
  enabled: true,
});
async function fixture(page: Page, config: any = {}) {
  const permissions: string[] =
    config.permissions ||
    (config.mode === "medications"
      ? ["settings.read", "settings.manage", "settings.create"]
      : [
          "clinical.read",
          "clinical.write",
          "clinical.create",
          "records.print",
        ]);
  const writes: any[] = [],
    previews: any[] = [],
    orderReads: string[] = [],
    testOrders: any[] = structuredClone(config.testOrders || []),
    records: any[] = structuredClone(config.records || []);
  let failPreview = false,
    emptyPreviewError = false,
    delayPreview = false,
    release: () => void = () => {};
  let manuallyClosed = !!config.closed;
  let lockVersion = 0;
  const catalog = {
    medications: [
      {
        id: "m1",
        nameAr: "دواء اختبار أ",
        nameEn: "Test medicine A",
        enabled: true,
        doses: [dose("d1", "جرعة أ"), dose("d2", "جرعة ب")],
      },
      {
        id: "m2",
        nameAr: "دواء اختبار ب",
        nameEn: "Test medicine B",
        enabled: true,
        doses: [dose("d3", "جرعة ج")],
      },
    ],
  };
  for (let i = 0; i < (config.extraMedicines || 0); i++)
    catalog.medications.push({
      id: `extra-${i}`,
      nameAr: `دواء إضافي ${i + 1}`,
      nameEn: `Extra medicine ${i + 1}`,
      enabled: true,
      doses: [dose(`extra-dose-${i}`, `جرعة إضافية ${i + 1}`)],
    });
  const layout = {
    widthMm: 148,
    heightMm: 210,
    orientation: "portrait",
    preprinted: true,
    referenceAssetId: "paper",
    margins: { top: 8, right: 8, bottom: 8, left: 8 },
    fields: [
      {
        id: "rx",
        key: "medicines",
        x: 15,
        y: 50,
        width: 118,
        height: 125,
        font: "Amiri",
        fontSize: 12,
        alignment: "left",
        visible: true,
      },
      {
        id: "instructions",
        key: "instructions",
        x: 15,
        y: 178,
        width: 118,
        height: 24,
        font: "Amiri",
        fontSize: 12,
        alignment: "right",
        rtl: true,
        visible: true,
      },
    ],
  };
  let templateSequence = 0;
  const templateRows: any[] = [
    {
      id: "template",
      name: "ورق روشتة الاختبار",
      body: layout,
      status: "published",
      version: 3,
      revision: config.templateRevision ?? 1,
    },
  ];
  const settings = {
    clinicalMasterData: {
      ...catalog,
      diagnoses: [
        {
          id: "diagnosis",
          nameAr: "تشخيص",
          nameEn: "Diagnosis",
          enabled: true,
        },
      ],
      examinationFields: [],
    },
    _versions: { clinicalMasterData: 3 },
  };
  if (config.includeTests) {
    templateRows[0].body.prescriptionStyle = {
      tests: {
        position: "after_medicines",
        showTitle: true,
        title: "",
        showInstructions: true,
        marker: "bullet",
        separator: "none",
        spacing: 4,
      },
    };
    templateRows[0].body.fields.push({
      id: "tests",
      key: "tests",
      visible: true,
      font: "Amiri",
      fontSize: 12,
      alignment: "right",
      rtl: true,
    });
  }
  if (config.templateStyle)
    templateRows[0].body.prescriptionStyle = {
      ...templateRows[0].body.prescriptionStyle,
      ...config.templateStyle,
    };
  await page.route(
    "https://prescription.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (config.fullStyles && path.startsWith("/assets/"))
        return route.fulfill({
          body: readFileSync(join(buildDir, path.slice(1))),
          contentType: path.endsWith(".ttf") ? "font/ttf" : "font/woff2",
        });
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: config.contentSecurityPolicy
            ? { "Content-Security-Policy": config.contentSecurityPolicy }
            : {},
          body: `<html lang="${config.lang || "ar"}" dir="${config.lang === "en" ? "ltr" : "rtl"}"><head><meta charset="utf-8"><style>${config.fullStyles ? fullCSS : css}</style></head><body data-config='${JSON.stringify({ lang: "ar", ...config, permissions, settings }).replaceAll("'", "&#39;")}'><main style="padding:20px;max-width:1600px;margin:auto"><div id="root"></div></main></body></html>`,
        });
      let data: any = null;
      if (path.endsWith("/data-access")) {
        if (req.method() === "POST") {
          const body = req.postDataJSON();
          writes.push({ path, method: req.method(), body });
          manuallyClosed = body.closed;
          lockVersion++;
        }
        data = {
          closed: manuallyClosed,
          version: lockVersion,
          canClose: !!config.manualLock && !manuallyClosed,
          canOpen:
            !!config.manualLock && manuallyClosed && config.mayReopen !== false,
        };
      } else if (path.endsWith("/application-access"))
        data = openApplicationStates(permissions);
      else if (path.endsWith("/clinical-master-data"))
        data = { value: catalog };
      else if (path.endsWith("/test-orders") && req.method() === "GET") {
        orderReads.push(url.search);
        const rows = testOrders.filter(
          (order) =>
            order.patientId === url.searchParams.get("patientId") &&
            order.visitId === url.searchParams.get("visitId"),
        );
        const limit = config.testOrderPageSize || 200;
        const offset = Number(url.searchParams.get("offset") || 0);
        return route.fulfill({
          headers: {
            "X-Page-Limit": String(limit),
            "X-Has-More": String(offset + limit < rows.length),
          },
          json: { data: rows.slice(offset, offset + limit) },
        });
      } else if (path.endsWith("/print-templates") && req.method() === "GET")
        data = templateRows;
      else if (path.endsWith("/preview")) {
        const body = req.postDataJSON();
        previews.push(body);
        if (delayPreview)
          await new Promise<void>((resolve) => (release = resolve));
        if (failPreview && emptyPreviewError)
          return route.fulfill({ status: 500, body: "" });
        if (failPreview)
          return route.fulfill({
            status: 422,
            json: { error: { message: "Text does not fit the paper" } },
          });
        if (config.previewPages && body.format !== "pdf") {
          const count = config.previewPages;
          return route.fulfill({
            contentType: "image/svg+xml",
            body: `<svg xmlns="http://www.w3.org/2000/svg" data-page-count="${count}" viewBox="0 0 148 ${210 * count}">${Array.from({ length: count }, (_, i) => `<svg data-page="${i + 1}" x="0" y="${210 * i}" width="148" height="210" viewBox="0 0 148 210"><text x="15" y="60">Page ${i + 1}</text></svg>`).join("")}</svg>`,
          });
        }
        if (process.env.PRAXISRX_PRINT_RENDERER) {
          try {
            const pdf = body.format === "pdf";
            const rendered = execFileSync(
              process.env.PRAXISRX_PRINT_RENDERER,
              [],
              {
                input: JSON.stringify(body),
                ...(pdf ? {} : { encoding: "utf8" as const }),
                maxBuffer: 8 * 1024 * 1024,
              },
            );
            return route.fulfill({
              contentType: pdf ? "application/pdf" : "image/svg+xml",
              body: rendered,
            });
          } catch (error) {
            return route.fulfill({
              status: 422,
              json: { error: { message: String(error) } },
            });
          }
        }
        if (body.format === "pdf")
          return route.fulfill({
            contentType: "application/pdf",
            body: "%PDF-1.4\n%%EOF",
          });
        return route.fulfill({
          contentType: "image/svg+xml",
          body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 210"><text x="15" y="60" font-size="3">${body.values.medicines.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</text></svg>`,
        });
      } else if (path.includes("/print-paper-assets/"))
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 210"><rect width="148" height="210" fill="white"/><text x="60" y="20" font-size="7" fill="#007f82">عيادة اختبار</text><path d="M15 30H133M15 200H133" stroke="#007f82"/></svg>',
        });
      else if (path.endsWith("/records") && req.method() === "GET")
        data = records.filter(
          (r) =>
            r.patientId === url.searchParams.get("patientId") &&
            r.status !== "superseded",
        );
      else if (path.endsWith("/clinical-profiles") && req.method() === "GET")
        data = null;
      else if (
        path.endsWith("/print-paper-assets") &&
        req.method() === "POST"
      ) {
        writes.push({ path, body: req.postData() });
        data = { id: "paper", mediaType: "image/png", width: 100, height: 150 };
      } else if (req.method() !== "GET") {
        const body = req.postDataJSON();
        writes.push({ path, method: req.method(), body });
        if (path.endsWith("/print-templates") || path.endsWith("/draft")) {
          const source = templateRows.find((row) =>
            path.endsWith(`/${row.id}/draft`),
          );
          data = {
            id: "new-template-" + ++templateSequence,
            name: body.name,
            body: body.body,
            status: "draft",
            version: 1,
            revision: source ? source.revision + 1 : 1,
          };
          templateRows.unshift(data);
        } else if (path.endsWith("/test") || path.endsWith("/publish")) {
          const saved = templateRows.find((t) =>
            path.includes("/" + t.id + "/"),
          );
          saved.version++;
          if (path.endsWith("/test")) saved.testedAt = "2026-10-18T12:00:00Z";
          else saved.status = "published";
          data = { ...saved };
        } else if (path.endsWith("/print"))
          data = { id: "artifact", hash: "test" };
        else if (path.endsWith("/settings/clinicalMasterData"))
          data = { value: body.value, version: 4 };
        else if (path.endsWith("/clinical-profiles"))
          data = {
            id: "profile",
            patientId: "p1",
            status: "saved",
            version: 1,
            body: { profile: body.profile },
          };
        else {
          let record = records.find((r) => path.endsWith("/" + r.id));
          if (record) {
            record.body = body.body;
            record.version++;
          } else {
            record = {
              id: "rx" + (records.length + 1),
              ...body,
              version: 1,
              status: "saved",
              createdAt: "2026-10-18T10:00:00Z",
            };
            records.unshift(record);
          }
          data = { ...record };
        }
      } else if (path.includes("/print-artifacts/"))
        return route.fulfill({
          contentType: "application/pdf",
          body: "%PDF-1.4\n%%EOF",
        });
      return route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://prescription.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return {
    writes,
    previews,
    orderReads,
    testOrders,
    records,
    templateRows,
    settings,
    fail() {
      failPreview = true;
    },
    failEmpty() {
      failPreview = true;
      emptyPreviewError = true;
    },
    recover() {
      failPreview = false;
      emptyPreviewError = false;
    },
    delay() {
      delayPreview = true;
    },
    release() {
      delayPreview = false;
      release();
    },
  };
}
for (const lang of ["ar", "en"] as const) {
  test(`${lang} medicine name and dose formatting stay independent through save draft cancel and reset`, async ({
    page,
  }) => {
    // Full production styles/fonts plus two viewport captures and the complete
    // draft/save/cancel/reload sequence need more time on WebKit CI hosts.
    test.setTimeout(180_000);
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await fixture(page, { lang, fullStyles: true });
    for (const [medicine, doseName] of ar
      ? [
          ["دواء اختبار أ", "جرعة أ"],
          ["دواء اختبار ب", "جرعة ج"],
        ]
      : [
          ["Test medicine A", "Dose A"],
          ["Test medicine B", "Dose C"],
        ]) {
      await page.getByRole("button", { name: medicine, exact: true }).click();
      await page.getByRole("button", { name: doseName, exact: true }).click();
    }
    const row = page.locator(".prescription-selected-row").first();
    await expect(row.locator(".prescription-medicine-name")).toHaveCSS(
      "font-weight",
      "700",
    );
    const open = async () => {
      const toggle = row.getByRole("button", {
        name: new RegExp(ar ? "تنسيق النص" : "Text Formatting"),
      });
      if ((await toggle.getAttribute("aria-expanded")) !== "true")
        await toggle.click();
    };
    await open();
    const toolbar = row.getByRole("toolbar");
    const showMenu = async (label: string) => {
      const toggle = toolbar.getByRole("button", { name: label, exact: true });
      if ((await toggle.getAttribute("aria-expanded")) !== "true")
        await toggle.click();
    };
    const smaller = toolbar.getByRole("button", {
      name: ar ? "تصغير حجم الخط" : "Decrease Font Size",
      exact: true,
    });
    const larger = toolbar.getByRole("button", {
      name: ar ? "تكبير حجم الخط" : "Increase Font Size",
      exact: true,
    });
    await toolbar
      .getByRole("button", { name: ar ? "عريض" : "Bold", exact: true })
      .click();
    await showMenu(ar ? "نوع الخط" : "Font");
    await row
      .getByRole("button", {
        name: ar ? "نوتو سانس" : "Noto Sans",
        exact: true,
      })
      .click();
    // Choosing a family keeps the font chooser on screen.
    await expect(
      row.getByRole("button", {
        name: ar ? "نوتو سانس" : "Noto Sans",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    for (let step = 0; step < 5; step++) await smaller.click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.nameFormat?.fontSize)
      .toBe(7);
    for (let step = 0; step < 30; step++) await larger.click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.nameFormat?.fontSize)
      .toBe(37);
    for (let step = 0; step < 19; step++) await smaller.click();
    await showMenu(ar ? "تظليل" : "Highlight");
    await row
      .getByRole("button", { name: ar ? "أصفر" : "Yellow", exact: true })
      .click();
    // Choosing a highlight keeps the color chooser on screen.
    await expect(
      row.getByRole("button", { name: ar ? "أصفر" : "Yellow", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const nameFormat = {
      bold: true,
      font: "NotoSans",
      fontSize: 18,
      highlight: "yellow",
    };
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.nameFormat)
      .toEqual(nameFormat);
    expect(f.previews.at(-1)?.medicines?.[0]?.doseFormat).toBeUndefined();
    await toolbar
      .getByRole("button", { name: ar ? "الجرعة" : "Dose", exact: true })
      .click();
    await toolbar
      .getByRole("button", { name: ar ? "مائل" : "Italic", exact: true })
      .click();
    await toolbar
      .getByRole("button", { name: ar ? "تسطير" : "Underline", exact: true })
      .click();
    await showMenu(ar ? "تظليل" : "Highlight");
    await row
      .getByRole("button", { name: ar ? "وردي" : "Pink", exact: true })
      .click();
    const doseFormat = { italic: true, underline: true, highlight: "pink" };
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.doseFormat)
      .toEqual(doseFormat);
    expect(f.previews.at(-1)?.medicines?.[0]?.nameFormat).toEqual(nameFormat);
    expect(f.previews.at(-1)?.medicines?.[1]?.nameFormat).toBeUndefined();
    expect(f.previews.at(-1)?.medicines?.[1]?.doseFormat).toBeUndefined();
    // Formatting drives the printed prescription only; the composer row keeps
    // its neutral text styling.
    await expect(
      row.locator(".prescription-medicine-name"),
    ).not.toHaveAttribute("style", /font/);
    await expect(
      row.locator(".prescription-medicine-dose"),
    ).not.toHaveAttribute("style", /font/);
    await expect(row.locator(".prescription-medicine-dose")).toHaveCSS(
      "font-style",
      "normal",
    );
    await page
      .getByRole("button", { name: "Patient two", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Patient one", exact: true })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.doseFormat)
      .toEqual(doseFormat);
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    const edit = page.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await expect(edit).toBeEnabled();
    expect(f.records[0].body.medicines[0].nameFormat).toEqual(nameFormat);
    expect(f.records[0].body.medicines[0].doseFormat).toEqual(doseFormat);
    await expect(
      row.getByRole("button", {
        name: new RegExp(ar ? "تنسيق النص" : "Text Formatting"),
      }),
    ).toBeDisabled();
    await page.screenshot({
      path: test.info().outputPath(`formatted-${lang}-mobile.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.screenshot({
      path: test.info().outputPath(`formatted-${lang}-desktop.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 1000 });
    await edit.click();
    await open();
    await toolbar
      .getByRole("button", { name: ar ? "الجرعة" : "Dose", exact: true })
      .click();
    await toolbar
      .getByRole("button", {
        name: ar ? "إعادة التنسيق الافتراضي" : "Reset Formatting",
        exact: true,
      })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.doseFormat)
      .toBeUndefined();
    expect(f.previews.at(-1)?.medicines?.[0]?.nameFormat).toEqual(nameFormat);
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.doseFormat)
      .toEqual(doseFormat);
    await page.reload();
    await page.addScriptTag({ content: code });
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.nameFormat)
      .toEqual(nameFormat);
    await edit.click();
    await open();
    await toolbar
      .getByRole("button", {
        name: ar ? "الدواء" : "Medicine Name",
        exact: true,
      })
      .click();
    await toolbar
      .getByRole("button", {
        name: ar ? "إعادة التنسيق الافتراضي" : "Reset Formatting",
        exact: true,
      })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.nameFormat)
      .toBeUndefined();
    expect(f.previews.at(-1)?.medicines?.[0]?.doseFormat).toEqual(doseFormat);
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(edit).toBeEnabled({ timeout: 15_000 });
    expect(f.records[0].body.medicines[0].nameFormat).toBeUndefined();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`independent-format-${lang}.png`),
      fullPage: true,
    });
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} prescription item print overrides persist, reset and follow record editing`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await fixture(page, {
      lang,
      includeTests: true,
      templateStyle: {
        flow: {
          startX: 15,
          startY: 50,
          medicinesPerRow: 2,
          instructionSeparator: "none",
        },
        tests: {
          position: "after_medicines",
          testsPerRow: 2,
          showTitle: true,
          showInstructions: true,
          marker: "bullet",
          separator: "none",
          spacing: 4,
        },
      },
      testOrders: [
        {
          id: "later",
          patientId: "p1",
          visitId: "v1",
          name: "Later test",
          instructions: "Later note",
          status: "ordered",
          createdAt: "2026-11-01T10:00:00Z",
        },
        {
          id: "earlier",
          patientId: "p1",
          visitId: "v1",
          name: "Earlier test",
          instructions: "Earlier note",
          status: "ordered",
          createdAt: "2026-11-01T09:00:00Z",
        },
      ],
    });
    for (const [medicine, dose] of ar
      ? [
          ["دواء اختبار أ", "جرعة أ"],
          ["دواء اختبار ب", "جرعة ج"],
        ]
      : [
          ["Test medicine A", "Dose A"],
          ["Test medicine B", "Dose C"],
        ]) {
      await page.getByRole("button", { name: medicine, exact: true }).click();
      await page.getByRole("button", { name: dose, exact: true }).click();
    }
    const medicines = page.locator(".prescription-selected-row");
    const medicineRows = medicines.getByRole("combobox");
    await expect(medicineRows).toHaveCount(2);
    await expect(medicineRows.first()).toHaveValue("");
    await expect(
      medicineRows.first().locator('option[value="with_previous"]'),
    ).toHaveAttribute("disabled", "");
    await medicineRows.nth(1).selectOption("with_previous");
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[1]?.rowLayout)
      .toBe("with_previous");
    await medicineRows.nth(1).selectOption("alone");
    const tests = page.locator(".prescription-test-option");
    await expect(tests.first().getByRole("checkbox")).toHaveAttribute(
      "aria-label",
      "Earlier test",
    );
    const testRows = tests.locator('[data-print-choice="row"] select');
    const notes = tests.locator('[data-print-choice="instructions"] select');
    await expect(tests.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.selectedTestOrderIds)
      .toEqual([]);
    for (const checkbox of await tests.getByRole("checkbox").all())
      await checkbox.check();
    await expect(testRows.first()).toHaveValue("");
    await expect(notes.first()).toHaveValue("");
    await expect(notes.nth(1)).toHaveValue("");
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.testPrintOverrides)
      .toEqual({});
    await testRows.nth(1).selectOption("with_previous");
    await notes.first().selectOption("show");
    await notes.nth(1).selectOption("hide");
    const overrides = {
      earlier: { showInstructions: true },
      later: { rowLayout: "with_previous", showInstructions: false },
    };
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.testPrintOverrides)
      .toEqual(overrides);
    await page
      .getByRole("button", { name: "Patient two", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Patient one", exact: true })
      .click();
    await expect(medicineRows.nth(1)).toHaveValue("alone");
    await expect(notes.first()).toHaveValue("show");
    const save = page.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    const edit = page.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await save.click();
    await expect(edit).toBeEnabled();
    expect(f.records[0].body.medicines[1].rowLayout).toBe("alone");
    expect(f.records[0].body.testPrintOverrides).toEqual(overrides);
    await expect(medicineRows.nth(1)).toBeDisabled();
    await expect(notes.first()).toBeDisabled();
    await edit.click();
    await medicineRows.nth(1).selectOption("");
    await notes.first().selectOption("");
    await notes.nth(1).selectOption("");
    await testRows.nth(1).selectOption("");
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.testPrintOverrides)
      .toEqual({});
    await expect(
      page.getByRole("button", { name: ar ? "طباعة" : "Print", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(medicineRows.nth(1)).toHaveValue("alone");
    await expect(notes.first()).toHaveValue("show");
    await page.reload();
    await page.addScriptTag({ content: code });
    await expect(medicineRows.nth(1)).toHaveValue("alone");
    await expect(notes.nth(1)).toHaveValue("hide");
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.testPrintOverrides)
      .toEqual(overrides);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`prescription-item-overrides-${lang}.png`),
      fullPage: true,
    });
    await edit.click();
    await medicineRows.nth(1).selectOption("");
    await testRows.nth(1).selectOption("");
    await notes.first().selectOption("");
    await notes.nth(1).selectOption("");
    await save.click();
    await expect(edit).toBeEnabled();
    expect(f.records[0].body.medicines[1].rowLayout).toBeUndefined();
    expect(f.records[0].body.testPrintOverrides).toEqual({});
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} selected prescription text follows display language without changing the saved snapshot`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang, languageToggle: true });
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "جرعة أ" : "Dose A", exact: true })
      .click();
    const selected = page.locator(".prescription-selected-row");
    await expect(selected.locator("strong")).toHaveText(
      ar ? "دواء اختبار أ" : "Test medicine A",
    );
    await expect(selected.locator("bdi")).toContainText(
      ar ? "جرعة أ" : "Dose A",
    );
    await expect(selected.locator("bdi")).toContainText(
      "2 · ml · Entered frequency",
    );
    await expect
      .poll(() => f.previews.at(-1)?.values.medicines)
      .toContain(ar ? "دواء اختبار أ — جرعة أ" : "Test medicine A — Dose A");
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    const saved = structuredClone(f.records[0].body);
    expect(saved.medicines[0]).toMatchObject({
      name: "Test medicine A",
      nameAr: "دواء اختبار أ",
      nameEn: "Test medicine A",
      doseNameAr: "جرعة أ",
      doseNameEn: "Dose A",
      amount: 2,
      unit: "ml",
    });
    const writes = f.writes.length;
    await page
      .getByRole("button", { name: "Switch language", exact: true })
      .click();
    await expect(selected.locator("strong")).toHaveText(
      ar ? "Test medicine A" : "دواء اختبار أ",
    );
    await expect(selected.locator("bdi")).toContainText(
      ar ? "Dose A" : "جرعة أ",
    );
    await expect
      .poll(() => f.previews.at(-1)?.values.medicines)
      .toContain(ar ? "Test medicine A — Dose A" : "دواء اختبار أ — جرعة أ");
    if (process.env.PRAXISRX_PRINT_RENDERER) {
      await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
        "data-ready",
        "true",
      );
      const svg = await page
        .locator(".prescription-overlay")
        .evaluate(async (image) =>
          (await fetch((image as HTMLImageElement).src)).text(),
        );
      expect(svg).toContain(ar ? "Test medicine A" : "دواء اختبار أ");
      expect(svg).toContain(ar ? "Dose A" : "جرعة أ");
    }
    expect(f.records[0].body).toEqual(saved);
    expect(f.writes).toHaveLength(writes);
  });

  test(`${lang} prescription retains legacy details and falls back to the available saved translation`, async ({
    page,
  }) => {
    const f = await fixture(page, {
      lang,
      records: [
        {
          id: "legacy-rx",
          patientId: "p1",
          visitId: "v1",
          kind: "prescription",
          status: "saved",
          version: 1,
          body: {
            medicines: [
              {
                name: "Historical medicine",
                amount: 0,
                unit: "ml",
                schedule: "As recorded",
              },
              {
                name: "Legacy name",
                nameAr: "   ",
                nameEn: "Available medicine",
                doseNameAr: " ",
                doseNameEn: "Available dose",
                amount: 1,
                unit: "ml",
              },
            ],
          },
        },
      ],
    });
    const rows = page.locator(".prescription-selected-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("strong")).toHaveText(
      "Historical medicine",
    );
    await expect(rows.nth(0).locator("bdi")).toHaveText("0 · ml · As recorded");
    await expect(rows.nth(1).locator("strong")).toHaveText(
      "Available medicine",
    );
    await expect(rows.nth(1).locator("bdi")).toHaveText(
      "Available dose · 1 · ml",
    );
    await expect
      .poll(() => f.previews.at(-1)?.values.medicines)
      .toContain("Historical medicine — 0 — ml — As recorded");
    await expect
      .poll(() => f.previews.at(-1)?.values.medicines)
      .toContain("Available medicine — Available dose — 1 — ml");
    expect(f.writes).toEqual([]);
  });
}

for (const lang of ["ar", "en"]) {
  test(`${lang} prescription selects configured doses, preserves visit drafts and prints saved output without signing`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, {
        lang,
        permissions: [
          "clinical.read",
          "clinical.write",
          "clinical.create",
          "records.print",
        ],
      });
    await expect(
      page.getByRole("heading", {
        name: ar ? "الروشتة" : "Prescription",
        exact: true,
      }),
    ).toHaveCount(0);
    const medicine = (name: string) =>
      page.getByRole("button", { name, exact: false });
    await expect(
      page.getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page
        .locator(".prescription-list")
        .getByText(ar ? "Test medicine A" : "دواء اختبار أ", { exact: true }),
    ).toHaveCount(0);
    await expect(
      medicine(ar ? "دواء اختبار ب" : "Test medicine B"),
    ).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "جرعة أ", exact: false }),
    ).toHaveCount(0);
    await medicine(ar ? "دواء اختبار أ" : "Test medicine A").click();
    await expect(medicine(ar ? "جرعة أ" : "Dose A")).toBeVisible();
    await expect(
      page
        .locator(".prescription-list")
        .getByText(ar ? "Dose A" : "جرعة أ", { exact: true }),
    ).toHaveCount(0);
    await expect(medicine(ar ? "جرعة ج" : "Dose C")).toHaveCount(0);
    await medicine(ar ? "جرعة أ" : "Dose A").click();
    await expect(page.locator(".prescription-selected-row")).toHaveCount(1);
    await medicine(ar ? "دواء اختبار ب" : "Test medicine B").click();
    await expect(medicine(ar ? "جرعة أ" : "Dose A")).toHaveCount(0);
    await medicine(ar ? "جرعة ج" : "Dose C").click();
    await page
      .getByRole("button", { name: "Patient two", exact: true })
      .click();
    await expect(page.locator(".prescription-selected-row")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Patient one", exact: true })
      .click();
    await expect(page.locator(".prescription-selected-row")).toHaveCount(2);
    await page
      .getByLabel(
        ar
          ? "قالب ورق الروشتة الجاهز"
          : "Published Preprinted Prescription Template",
      )
      .selectOption("template");
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(
      page.getByText(ar ? "طلب مهمة من المساعد" : "Request assistant task", {
        exact: true,
      }),
    ).toHaveCount(0);
    const print = page.getByRole("button", {
      name: ar ? "طباعة" : "Print",
      exact: true,
    });
    await expect(print).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true }),
    ).toBeEnabled();
    expect(f.writes[0].body).toMatchObject({
      patientId: "p1",
      visitId: "v1",
      kind: "prescription",
      body: {
        medicines: [
          { medicineId: "m1", doseId: "d1" },
          { medicineId: "m2", doseId: "d3" },
        ],
      },
    });
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(
      page.getByRole("button", {
        name: ar ? "توقيع الروشتة" : "Sign prescription",
      }),
    ).toHaveCount(0);
    await expect(print).toBeEnabled({ timeout: 15000 });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill("Updated saved instructions");
    await expect(print).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect(print).toBeEnabled({ timeout: 15000 });
    expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
    // Avoid a native print dialog in the isolated browser test.
    await page.evaluate(() => {
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        get: () => ({ print: () => {} }),
        configurable: true,
      });
    });
    await print.click();
    await expect
      .poll(() => f.writes.filter((w) => w.path.endsWith("/print")).length)
      .toBe(1);
    expect(f.writes.find((w) => w.path.endsWith("/print")).body).toEqual({
      templateId: "template",
      version: 2,
    });
    expect(f.previews.at(-1).values.medicines).toContain(
      "Entered dose instruction",
    );
    const output = page.getByRole("link", {
      name: ar ? "فتح ملف الطباعة" : "Open Print Output",
      exact: true,
    });
    await expect(output).toBeVisible();
    await page
      .getByRole("button", { name: "Patient two", exact: true })
      .click();
    await expect(output).toHaveCount(0);
    await expect(print).toBeDisabled();
  });
  test(`${lang} save and print stores the prescription then prints that saved version`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, {
        lang,
        permissions: [
          "clinical.read",
          "clinical.write",
          "clinical.create",
          "records.print",
        ],
      });
    const medicine = (name: string) =>
      page.getByRole("button", { name, exact: false });
    await medicine(ar ? "دواء اختبار أ" : "Test medicine A").click();
    await medicine(ar ? "جرعة أ" : "Dose A").click();
    await page
      .getByLabel(
        ar
          ? "قالب ورق الروشتة الجاهز"
          : "Published Preprinted Prescription Template",
      )
      .selectOption("template");
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.evaluate(() => {
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        get: () => ({ print: () => {} }),
        configurable: true,
      });
    });
    const saveAndPrint = page.getByRole("button", {
      name: ar ? "حفظ وطباعة" : "Save and Print",
      exact: true,
    });
    await expect(saveAndPrint).toBeEnabled();
    await saveAndPrint.click();
    await expect
      .poll(() => f.writes.filter((w) => w.path.endsWith("/print")).length, {
        timeout: 15000,
      })
      .toBe(1);
    const saves = f.writes.filter((w) => w.path === "/api/v1/staff/records");
    expect(saves).toHaveLength(1);
    expect(saves[0].body).toMatchObject({ kind: "prescription" });
    expect(f.writes.indexOf(saves[0])).toBeLessThan(
      f.writes.findIndex((w) => w.path.endsWith("/print")),
    );
    expect(f.writes.find((w) => w.path.endsWith("/print")).body).toEqual({
      templateId: "template",
      version: 1,
    });
    await expect(saveAndPrint).toHaveCount(0);
    const output = page.getByRole("link", {
      name: ar ? "فتح ملف الطباعة" : "Open Print Output",
      exact: true,
    });
    await expect(output).toHaveClass(/\bbutton\b/);
  });
}
for (const lang of ["ar", "en"] as const) {
  test(`${lang} saved prescription edits directly without a reason`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const original = {
      id: "signed-rx",
      patientId: "p1",
      visitId: "v1",
      kind: "prescription",
      status: "saved",
      version: 2,
      createdAt: "2026-10-18T10:00:00Z",
      body: {
        medicines: [
          {
            medicineId: "m1",
            doseId: "d1",
            name: "Test medicine A",
            nameAr: "دواء اختبار أ",
            nameEn: "Test medicine A",
            amount: 2,
            unit: "ml",
            schedule: "Entered frequency",
          },
        ],
        instructions: "Original instructions",
        templateId: "template",
      },
    };
    const f = await fixture(page, {
      lang,
      records: [original],
      permissions: ["clinical.read", "clinical.write", "records.print"],
    });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      page.getByLabel(
        ar ? "سبب تعديل الروشتة" : "Prescription amendment reason",
      ),
    ).toHaveCount(0);
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill("Updated saved prescription instructions");
    const print = page.getByRole("button", {
      name: ar ? "طباعة" : "Print",
      exact: true,
    });
    await expect(print).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((w) => w.path === "/api/v1/staff/records/signed-rx")
            .length,
      )
      .toBe(1);
    const amendment = f.writes.find(
      (w) => w.path === "/api/v1/staff/records/signed-rx",
    );
    expect(amendment.method).toBe("PUT");
    expect(amendment.path).toContain("/records/signed-rx");
    expect(amendment.body.version).toBe(2);
    expect(amendment.body.body.instructions).toBe(
      "Updated saved prescription instructions",
    );
    expect(amendment.body).not.toHaveProperty("reason");
    expect(f.records[0]).toMatchObject({
      id: "signed-rx",
      status: "saved",
      version: 3,
    });
    expect(original.body.instructions).toBe("Original instructions");
    expect(
      f.writes.some((write) => /\/(sign|amend|review)$/.test(write.path)),
    ).toBe(false);
    await expect(print).toBeEnabled({ timeout: 15000 });
  });
}
test("manual prescription lock preserves its draft and allows qualified reopening", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    manualLock: true,
    records: [
      {
        id: "locked-rx",
        patientId: "p1",
        visitId: "v1",
        kind: "prescription",
        status: "saved",
        version: 1,
        body: {
          medicines: [
            {
              medicineId: "m1",
              doseId: "d1",
              name: "Test medicine A",
              amount: 2,
              unit: "ml",
            },
          ],
          instructions: "Saved instructions",
        },
      },
    ],
  });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const input = page.getByLabel("Additional Prescription Instructions");
  await input.fill("Retained correction draft");
  // A different screen can close the record while this editor holds a draft.
  // The local Close action is intentionally hidden during editing.
  await page.evaluate(async () => {
    const response = await fetch("/api/v1/staff/data-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        applicationId: "clinical",
        resourceType: "record",
        resourceId: "locked-rx",
        version: 0,
        closed: true,
      }),
    });
    if (!response.ok) throw new Error("Could not close the fixture record");
    window.dispatchEvent(new Event("praxisrx-data-closed"));
  });
  await expect(input).toBeDisabled();
  await expect(
    page.getByRole("combobox", {
      name: "Row for Test medicine A",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(input).toHaveValue("Retained correction draft");
  await expect(
    page.getByRole("button", { name: "Close", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue("Retained correction draft");
  expect(
    f.writes
      .filter((w) => w.path.endsWith("/data-access"))
      .map((w) => w.body.closed),
  ).toEqual([true, false]);
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} close and reopen data actions use their own colors instead of white`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await fixture(page, {
      lang,
      manualLock: true,
      fullStyles: true,
      records: [
        {
          id: "locked-rx",
          patientId: "p1",
          visitId: "v1",
          kind: "prescription",
          status: "saved",
          version: 1,
          body: {
            medicines: [
              { medicineId: "m1", doseId: "d1", name: "Test medicine A" },
            ],
          },
        },
      ],
    });
    const tokens = await page.evaluate(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      const read = (name: string) => {
        probe.style.color = `var(${name})`;
        return getComputedStyle(probe).color;
      };
      const values = {
        warningBg: read("--warning-bg"),
        warningText: read("--warning-text"),
        infoBg: read("--info-bg"),
        infoText: read("--info-text"),
      };
      probe.remove();
      return values;
    });
    const colors = (name: string) =>
      page.getByRole("button", { name, exact: true }).evaluate((button) => {
        const style = getComputedStyle(button);
        return {
          background: style.backgroundColor,
          border: style.borderTopColor,
          text: style.color,
        };
      });
    const close = ar ? "إغلاق" : "Close";
    await expect(
      page.getByRole("button", { name: close, exact: true }),
    ).toBeVisible();
    // Buttons animate background changes, so wait for the settled colors.
    await expect
      .poll(() => colors(close))
      .toEqual({
        background: tokens.warningBg,
        border: tokens.warningText,
        text: tokens.warningText,
      });
    await page.getByRole("button", { name: close, exact: true }).click();
    await page.mouse.move(0, 0);
    const reopen = ar ? "فتح" : "Reopen";
    await expect(
      page.getByRole("button", { name: reopen, exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => colors(reopen))
      .toEqual({
        background: tokens.infoBg,
        border: tokens.infoText,
        text: tokens.infoText,
      });
  });

test("closed prescription stays readable without reopen authority", async ({
  page,
}) => {
  await fixture(page, {
    lang: "en",
    manualLock: true,
    closed: true,
    mayReopen: false,
    records: [
      {
        id: "locked-rx",
        patientId: "p1",
        visitId: "v1",
        kind: "prescription",
        status: "saved",
        version: 1,
        body: { medicines: [], instructions: "Saved locked instructions" },
      },
    ],
  });
  await expect(
    page.getByText("Closed for Editing", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".data-lock-state")).toHaveAttribute(
    "data-closed",
    "true",
  );
  await expect(
    page.getByLabel("Additional Prescription Instructions"),
  ).toHaveValue("Saved locked instructions");
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Close", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} print settings render every preview sheet under the installed connection policy`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const blockedConnections: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("connect-src"))
        blockedConnections.push(message.text());
    });
    const f = await fixture(page, {
      mode: "printing",
      lang,
      permissions: ["printing.manage", "printing.create"],
      includeTests: true,
      previewPages: 2,
      contentSecurityPolicy: "connect-src 'self'; img-src 'self' data: blob:",
    });
    await page
      .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: ar ? "جرعة أ" : "Dose A" }).click();
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill("Preview instructions under the installed policy");
    await expect
      .poll(() => f.previews.at(-1)?.values.instructions)
      .toBe("Preview instructions under the installed policy");
    expect(f.previews.at(-1).medicines[0]).toMatchObject({
      medicineId: "m1",
      doseId: "d1",
    });
    expect(f.previews.at(-1).tests).toHaveLength(3);
    await expect
      .poll(async () => ({
        ready: await page
          .locator(".prescription-preview-panel")
          .getAttribute("data-ready"),
        blockedConnections,
      }))
      .toEqual({ ready: "true", blockedConnections: [] });
    const overlays = page.locator(".prescription-overlay");
    await expect(overlays).toHaveCount(2);
    expect(
      await overlays.evaluateAll((images: HTMLImageElement[]) =>
        images.every((image) => image.complete && image.naturalWidth > 0),
      ),
    ).toBe(true);
    const download = page.getByRole("button", {
      name: ar ? "تنزيل نسخة اختبار الطباعة" : "Download a Print-Test Copy",
      exact: true,
    });
    await expect(download).toBeEnabled();
    const pendingDownload = page.waitForEvent("download");
    await download.click();
    expect(await (await pendingDownload).failure()).toBeNull();
    expect(f.previews.at(-1).format).toBe("pdf");
    expect(blockedConnections).toEqual([]);
    expect(f.writes).toHaveLength(0);
    expect(f.records).toHaveLength(0);
  });
}

test("prescription failed or pending preview cannot print stale content", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "دواء اختبار أ" }).click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await page.getByLabel("قالب ورق الروشتة الجاهز").selectOption("template");
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
  );
  f.delay();
  await page.getByRole("button", { name: "جرعة ب" }).click();
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect.poll(() => f.previews.length).toBeGreaterThan(1);
  f.fail();
  f.release();
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(
    page.locator(".prescription-preview-panel [role=alert]"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "إعادة تجهيز المعاينة", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "طباعة", exact: true }),
  ).toBeDisabled();
});

for (const lang of ["ar", "en"] as const) {
  test(`${lang} print settings hide preview feedback and recover after editing without losing the unsaved layout or examples`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, {
      mode: "printing",
      lang,
      permissions: ["printing.manage", "printing.create"],
    });
    f.failEmpty();
    await page
      .getByRole("button", { name: ar ? "إضافة" : "Add", exact: true })
      .click();
    await page
      .getByLabel(ar ? "الاسم" : "Name", { exact: true })
      .fill("Retained unsaved layout");
    await page
      .getByLabel(ar ? "عدد الأدوية في الصف" : "Medicines per Row")
      .selectOption("2");
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: ar ? "جرعة أ" : "Dose A" }).click();
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill("Retained preview instructions");
    await expect
      .poll(() => f.previews.at(-1)?.values.instructions)
      .toBe("Retained preview instructions");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".print-template-paper-size")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: ar ? "إعادة تجهيز المعاينة" : "Retry Preview",
        exact: true,
      }),
    ).toHaveCount(0);
    const download = page.getByRole("button", {
      name: ar ? "تنزيل نسخة اختبار الطباعة" : "Download a Print-Test Copy",
      exact: true,
    });
    await expect(download).toBeDisabled();
    await expect(page.locator(".prescription-overlay")).toHaveCount(0);
    const failedBody = structuredClone(f.previews.at(-1));
    failedBody.values.instructions = "Retained preview instructions updated";
    await page.screenshot({
      path: test.info().outputPath(`preview-empty-error-${lang}.png`),
      fullPage: true,
    });
    f.recover();
    f.delay();
    const beforeRetry = f.previews.length;
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill("Retained preview instructions updated");
    await expect.poll(() => f.previews.length).toBeGreaterThan(beforeRetry);
    await expect(
      page.getByRole("button", {
        name: ar ? "إعادة تجهيز المعاينة" : "Retry Preview",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(download).toBeDisabled();
    f.release();
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    expect(f.previews.at(-1)).toEqual(failedBody);
    await expect(
      page.getByLabel(ar ? "الاسم" : "Name", { exact: true }),
    ).toHaveValue("Retained unsaved layout");
    await expect(
      page.getByLabel(ar ? "عدد الأدوية في الصف" : "Medicines per Row"),
    ).toHaveValue("2");
    await expect(
      page.getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      ),
    ).toHaveValue("Retained preview instructions updated");
    await expect(download).toBeEnabled();
    expect(f.writes).toHaveLength(0);
    expect(f.records).toHaveLength(0);
    await page.screenshot({
      path: test.info().outputPath(`preview-recovered-${lang}.png`),
      fullPage: true,
    });
  });
}

for (const lang of ["ar", "en"]) {
  test(`${lang} requested tests are configurable in print settings and examples stay temporary`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1440, height: 1000 });
    const f = await fixture(page, {
      lang,
      mode: "printing",
      administrationDesign: true,
      permissions: ["printing.manage", "printing.create"],
    });
    await page
      .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
      .click();
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const enabled = page.getByLabel(
      ar
        ? "إظهار الفحوصات المطلوبة في الروشتة"
        : "Include Requested Tests on the Prescription",
      { exact: true },
    );
    await expect(enabled).not.toBeChecked();
    await enabled.check();
    const testsPerRow = page.getByRole("combobox", {
      name: ar ? "عدد الفحوصات في الصف" : "Tests per Row",
      exact: true,
    });
    const nameLanguage = page.getByRole("combobox", {
      name: ar ? "لغة اسم الفحص" : "Test Name Language",
      exact: true,
    });
    await expect(testsPerRow).toHaveValue("1");
    await expect(nameLanguage).toHaveValue("");
    await testsPerRow.selectOption("2");
    await nameLanguage.selectOption(ar ? "en" : "ar");
    await page
      .getByRole("combobox", {
        name: ar ? "موضع الفحوصات" : "Tests Position",
        exact: true,
      })
      .selectOption("before_medicines");
    await page
      .getByLabel(ar ? "عنوان قسم الفحوصات" : "Tests Heading", { exact: true })
      .fill("Lab requests");
    await page
      .getByLabel(ar ? "حجم خط الفحوصات" : "Tests Font Size", { exact: true })
      .fill("14");
    await page
      .getByLabel(ar ? "إظهار تعليمات الفحوصات" : "Show Test Instructions", {
        exact: true,
      })
      .uncheck();
    const examples = page.getByRole("group", {
      name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
      exact: true,
    });
    await expect(examples.getByRole("checkbox")).toHaveCount(3);
    await expect(examples.getByRole("checkbox", { checked: true })).toHaveCount(
      3,
    );
    expect(
      await examples.evaluate((element) => {
        const instructions = document.querySelector(
          'textarea[name="previewInstructions"]',
        );
        return !!(
          instructions &&
          element.compareDocumentPosition(instructions) &
            Node.DOCUMENT_POSITION_FOLLOWING
        );
      }),
    ).toBe(true);
    for (const checkbox of await examples.getByRole("checkbox").all())
      await checkbox.uncheck();
    await expect.poll(() => f.previews.at(-1)?.tests).toEqual([]);
    await examples.getByRole("checkbox", { name: /CBC/ }).check();
    await examples.getByRole("checkbox", { name: /CRP/ }).check();
    await expect.poll(() => f.previews.at(-1)?.tests?.length).toBe(2);
    expect(f.previews.at(-1).tests[0]).toMatchObject({
      name: expect.stringContaining("CBC"),
      nameAr: "صورة دم كاملة (CBC)",
      nameEn: "Complete Blood Count (CBC)",
      instructions: expect.any(String),
    });
    expect(f.previews.at(-1).body.prescriptionStyle.tests).toMatchObject({
      testsPerRow: 2,
      nameLanguage: ar ? "en" : "ar",
    });
    await examples.screenshot({
      path: test.info().outputPath(`requested-tests-preview-${lang}.png`),
    });
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    const saved = f.writes[0].body.body;
    expect(saved.prescriptionStyle.tests).toMatchObject({
      position: "before_medicines",
      title: "Lab requests",
      showInstructions: false,
      testsPerRow: 2,
      nameLanguage: ar ? "en" : "ar",
    });
    expect(
      saved.fields.find((field: any) => field.key === "tests"),
    ).toMatchObject({ visible: true, fontSize: 14 });
    expect(JSON.stringify(saved)).not.toContain("CBC");
    expect(JSON.stringify(saved)).not.toContain("CRP");
    expect(f.records).toHaveLength(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page
      .getByLabel(
        ar
          ? "إظهار الفحوصات المطلوبة في الروشتة"
          : "Include Requested Tests on the Prescription",
        { exact: true },
      )
      .scrollIntoViewIfNeeded();
    await page
      .locator(".print-format-section")
      .filter({
        has: page.getByRole("heading", {
          name: ar ? "تنسيق الفحوصات" : "Test Formatting",
          exact: true,
        }),
      })
      .screenshot({
        path: test.info().outputPath(`requested-tests-settings-${lang}.png`),
      });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await enabled.uncheck();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(
      f.writes[1].body.body.fields.find((field: any) => field.key === "tests")
        .visible,
    ).toBe(false);
    await expect(examples).toHaveCount(0);
    await page.reload();
    await page.addScriptTag({ content: code });
    await page
      .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
      .first()
      .click();
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await enabled.check();
    await expect(testsPerRow).toHaveValue("2");
    await expect(nameLanguage).toHaveValue(ar ? "en" : "ar");
    await expect(examples.getByRole("checkbox", { checked: true })).toHaveCount(
      3,
    );
  });
}

for (const lang of ["ar", "en"]) {
  test(`${lang} prescription selects current visit tests before instructions and retains the saved choice`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 950 });
    const f = await fixture(page, {
      lang,
      includeTests: true,
      testOrderPageSize: 2,
      testOrders: [
        {
          id: "cbc",
          patientId: "p1",
          visitId: "v1",
          name: "CBC",
          instructions: "Before breakfast",
          status: "ordered",
        },
        {
          id: "urine",
          patientId: "p1",
          visitId: "v1",
          name: "Urinalysis",
          status: "resulted",
        },
        {
          id: "xray",
          patientId: "p1",
          visitId: "v1",
          name: "Chest X-ray",
          status: "ordered",
        },
        {
          id: "cancelled",
          patientId: "p1",
          visitId: "v1",
          name: "Cancelled test",
          status: "cancelled",
        },
        {
          id: "restricted",
          patientId: "p1",
          visitId: "v1",
          name: "Restricted test",
          status: "ordered",
          restricted: true,
        },
        {
          id: "older",
          patientId: "p1",
          visitId: "old-visit",
          name: "Previous visit test",
          status: "ordered",
        },
      ],
    });
    const picker = page.getByRole("group", {
      name: ar ? "الفحوصات المطلوبة" : "Requested Tests",
    });
    await expect(picker).toBeVisible({ timeout: 15_000 });
    await expect(picker.getByRole("checkbox")).toHaveCount(3);
    await expect(
      picker.getByRole("checkbox", { name: "CBC", exact: true }),
    ).not.toBeChecked();
    await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(
      0,
    );
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.selectedTestOrderIds)
      .toEqual([]);
    expect(
      f.orderReads.some(
        (query) => query.includes("visitId=v1") && query.includes("offset=4"),
      ),
    ).toBe(true);
    expect(
      await picker.evaluate((element) => {
        const instructions = document.querySelector(
          'textarea[name="instructions"]',
        );
        return (
          !!instructions &&
          !!(
            element.compareDocumentPosition(instructions) &
            Node.DOCUMENT_POSITION_FOLLOWING
          )
        );
      }),
    ).toBe(true);
    await picker.getByRole("checkbox", { name: "CBC", exact: true }).check();
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.selectedTestOrderIds)
      .toEqual(["cbc"]);
    await page
      .getByRole("button", { name: "Patient two", exact: true })
      .click();
    await expect(picker.getByRole("checkbox")).toHaveCount(0);
    await expect(
      picker.getByText(
        ar
          ? "لا توجد فحوصات مطلوبة في هذه الزيارة."
          : "No tests requested for this visit.",
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Patient one", exact: true })
      .click();
    await expect(picker).toBeVisible({ timeout: 15_000 });
    await expect(
      picker.getByRole("checkbox", { name: "CBC", exact: true }),
    ).toBeChecked();
    await expect(
      picker.getByRole("checkbox", { name: "Urinalysis", exact: true }),
    ).not.toBeChecked();
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "جرعة أ" : "Dose A", exact: false })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`prescription-test-selection-${lang}.png`),
      fullPage: true,
    });
    const save = page.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    const edit = page.getByRole("button", {
      name: ar ? "تعديل" : "Edit",
      exact: true,
    });
    await save.click();
    await expect(edit).toBeEnabled();
    expect(f.records[0].body.selectedTestOrderIds).toEqual(["cbc"]);
    await expect(
      picker.getByRole("checkbox", { name: "CBC", exact: true }),
    ).toBeDisabled();
    await edit.click();
    await picker.getByRole("checkbox", { name: "CBC", exact: true }).uncheck();
    await expect
      .poll(() => f.previews.at(-1)?.testContext?.selectedTestOrderIds)
      .toEqual([]);
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(
      picker.getByRole("checkbox", { name: "CBC", exact: true }),
    ).toBeChecked();
    await edit.click();
    await picker.getByRole("checkbox", { name: "CBC", exact: true }).uncheck();
    await save.click();
    await expect(edit).toBeEnabled();
    expect(f.records[0].body.selectedTestOrderIds).toEqual([]);
    await page.reload();
    await page.addScriptTag({ content: code });
    await expect(picker.getByRole("checkbox")).toHaveCount(3);
    await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(
      0,
    );
    await expect
      .poll(() => f.previews.at(-1)?.testContext)
      .toEqual({
        recordId: f.records[0].id,
        selectedTestOrderIds: [],
        testPrintOverrides: {},
      });
  });
}

test("prescription create permission can select existing visit requests", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    permissions: ["clinical.create"],
    testOrders: [
      {
        id: "cbc",
        patientId: "p1",
        visitId: "v1",
        name: "CBC",
        status: "ordered",
      },
    ],
  });
  await expect(
    page.getByRole("checkbox", { name: "CBC", exact: true }),
  ).not.toBeChecked({ timeout: 15_000 });
  await page.getByRole("checkbox", { name: "CBC", exact: true }).check();
  await page
    .getByRole("button", { name: "Test medicine A", exact: true })
    .click();
  await page.getByRole("button", { name: "Dose A", exact: false }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => f.records[0]?.body.selectedTestOrderIds)
    .toEqual(["cbc"]);
});

test("prescription test selection stays read-only while its record is closed", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    closed: true,
    records: [
      {
        id: "closed-rx",
        patientId: "p1",
        visitId: "v1",
        kind: "prescription",
        status: "saved",
        version: 1,
        body: { medicines: [{ name: "Medicine" }], selectedTestOrderIds: [] },
      },
    ],
    testOrders: [
      {
        id: "cbc",
        patientId: "p1",
        visitId: "v1",
        name: "CBC",
        status: "ordered",
      },
    ],
  });
  const checkbox = page.getByRole("checkbox", { name: "CBC", exact: true });
  await expect(checkbox).toBeDisabled();
  await expect(checkbox).not.toBeChecked();
  expect(f.writes).toEqual([]);
});

test("prescription test loading failure preserves the saved selection and can retry", async ({
  page,
}) => {
  const f = await fixture(page, {
    lang: "en",
    records: [
      {
        id: "saved-rx",
        patientId: "p1",
        visitId: "v1",
        kind: "prescription",
        status: "saved",
        version: 1,
        body: {
          medicines: [{ name: "Medicine" }],
          selectedTestOrderIds: ["cbc"],
        },
      },
    ],
    testOrders: [
      {
        id: "cbc",
        patientId: "p1",
        visitId: "v1",
        name: "CBC",
        status: "ordered",
      },
    ],
  });
  const pattern = "**/api/v1/staff/test-orders?**";
  await page.route(pattern, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { message: "Could not load requests" } },
    }),
  );
  await page.reload();
  await page.addScriptTag({ content: code });
  await expect(
    page.getByText("Could not load requests", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeDisabled();
  expect(f.records[0].body.selectedTestOrderIds).toEqual(["cbc"]);
  expect(f.writes).toEqual([]);
  await page.unroute(pattern);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "CBC", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeEnabled();
});

test("clinical prescription preview uses the saved record visit and changes context with the patient", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "printing",
    permissions: [
      "printing.manage",
      "printing.create",
      "clinical.read",
      "clinical.create",
      "clinical.write",
      "records.print",
    ],
    records: [
      {
        id: "saved-visit-rx",
        patientId: "p1",
        visitId: "saved-visit",
        kind: "prescription",
        status: "saved",
        version: 1,
        body: { medicines: [{ name: "Saved medicine" }] },
      },
    ],
  });
  f.templateRows[0].body.prescriptionStyle = {
    flow: {
      startX: 15,
      startY: 50,
      medicinesPerRow: 1,
      instructionSeparator: "none",
    },
    tests: {
      position: "after_medicines",
      showTitle: true,
      title: "",
      showInstructions: true,
      marker: "bullet",
      separator: "none",
      spacing: 4,
    },
  };
  f.templateRows[0].body.fields.push({
    id: "tests",
    key: "tests",
    visible: true,
    font: "Amiri",
    fontSize: 12,
    alignment: "right",
    rtl: true,
  });
  await page.getByRole("button", { name: "Doctor view", exact: true }).click();
  await expect
    .poll(() => f.previews.at(-1)?.testContext)
    .toEqual({ recordId: "saved-visit-rx", testPrintOverrides: {} });
  expect(
    f.orderReads.some((query) => query.includes("visitId=saved-visit")),
  ).toBe(true);
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.getByRole("button", { name: "Patient two", exact: true }).click();
  await expect
    .poll(() => f.previews.at(-1)?.testContext)
    .toEqual({
      patientId: "p2",
      visitId: "v2",
      selectedTestOrderIds: [],
      testPrintOverrides: {},
    });
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
  );
});

test("legacy administration preview uses flow without changing the published revision", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "printing",
    permissions: [
      "printing.manage",
      "printing.create",
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "records.print",
    ],
  });
  await page
    .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
    .click();
  await expect.poll(() => f.previews.length).toBeGreaterThan(0);
  expect(f.previews.at(-1).body.prescriptionStyle.flow).toEqual({
    startX: 15,
    startY: 50,
    medicinesPerRow: 1,
    instructionSeparator: "none",
  });
  expect(f.templateRows[0].body.prescriptionStyle).toBeUndefined();
  expect(f.writes).toHaveLength(0);
  await expect(
    page.getByText("تعديلات غير محفوظة", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  await expect(page.getByLabel("عرض مساحة الأدوية (مم)")).toHaveCount(0);
  await expect(page.getByLabel("بداية التعليمات من أعلى (مم)")).toHaveCount(0);
  await page.getByText("بداية الطباعة وهوامش الورق", { exact: true }).click();
  await page.getByLabel("بداية الطباعة من اليسار (مم)").fill("17");
  await page.getByLabel("بداية الطباعة من أعلى (مم)").fill("52");
  await page.getByLabel("هامش الورق السفلي (مم)").fill("12");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.body.prescriptionStyle.flow).toMatchObject({
    startX: 17,
    startY: 52,
  });
  expect(f.writes[0].body.body.margins.bottom).toBe(12);
  expect(
    f.templateRows.find((row) => row.id === "template").body.prescriptionStyle,
  ).toBeUndefined();
  await expect(
    page.getByText("تعديلات غير محفوظة", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "اعتماد", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Doctor view", exact: true }).click();
  await page
    .getByRole("button", { name: "دواء اختبار أ", exact: true })
    .click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await expect
    .poll(() => f.previews.at(-1)?.body?.prescriptionStyle)
    .toMatchObject({ medicineLanguage: "ar", doseLanguage: "ar" });
  expect(
    f.templateRows.find((row) => row.id === "template").body.prescriptionStyle,
  ).toBeUndefined();
});

test("every flow sheet repeats its reference and waits for the last image before readiness", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const stopLastSheet = (event: Event) => {
      const image = event.target;
      if (
        image instanceof HTMLImageElement &&
        image.classList.contains("prescription-overlay") &&
        image.closest('[data-page="2"]')
      ) {
        event.stopImmediatePropagation();
        (window as any).releaseLastSheet = () => {
          document.removeEventListener("load", stopLastSheet, true);
          image.dispatchEvent(new Event("load"));
        };
      }
    };
    document.addEventListener("load", stopLastSheet, true);
  });
  await fixture(page, { previewPages: 2 });
  await page
    .getByRole("button", { name: "دواء اختبار أ", exact: true })
    .click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await page.getByLabel("قالب ورق الروشتة الجاهز").selectOption("template");
  await expect(page.locator(".prescription-paper")).toHaveCount(2);
  await expect(
    page.getByAltText("ورق روشتة الطبيب — مرجع المعاينة"),
  ).toHaveCount(2);
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).releaseLastSheet))
    .toBe("function");
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
  const sheets = await page
    .locator(".prescription-overlay")
    .evaluateAll(async (images) =>
      Promise.all(
        images.map(async (image) =>
          (await fetch((image as HTMLImageElement).src)).text(),
        ),
      ),
    );
  expect(sheets[0]).toContain("Page 1");
  expect(sheets[1]).toContain("Page 2");
  for (const sheet of sheets) {
    expect(sheet).toContain('viewBox="0 0 148 210"');
    expect(sheet).not.toContain('y="210"');
  }
  await page.evaluate(() => (window as any).releaseLastSheet());
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
  );
  const urls = await page
    .locator(".prescription-overlay")
    .evaluateAll((images) =>
      images.map((image) => (image as HTMLImageElement).src),
    );
  await page
    .locator(
      '.prescription-paper[data-page="2"] > img:not(.prescription-overlay)',
    )
    .dispatchEvent("error");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(page.locator(".prescription-overlay")).toHaveCount(0);
  expect(
    await page.evaluate(
      (urls) =>
        Promise.all(
          urls.map((url) =>
            fetch(url).then(
              () => true,
              () => false,
            ),
          ),
        ),
      urls,
    ),
  ).toEqual([false, false]);
});

test("stale multipage responses revoke their URLs and cannot restore readiness", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    (window as any).previewURLs = new Set<string>();
    (window as any).previewURLsCreated = 0;
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      (window as any).previewURLsCreated++;
      (window as any).previewURLs.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      (window as any).previewURLs.delete(url);
      revoke(url);
    };
  });
  const f = await fixture(page, {
    mode: "printing",
    previewPages: 2,
    permissions: ["printing.manage", "printing.create"],
  });
  await page
    .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
    .click();
  await page
    .getByRole("button", { name: "دواء اختبار أ", exact: true })
    .click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).previewURLs.size))
    .toBe(2);
  const created = await page.evaluate(() => (window as any).previewURLsCreated);
  const count = f.previews.length;
  f.delay();
  await page.getByRole("button", { name: "جرعة ب" }).click();
  await expect.poll(() => f.previews.length).toBeGreaterThan(count);
  await page.getByRole("button", { name: "Doctor view", exact: true }).click();
  f.release();
  await expect
    .poll(() => page.evaluate(() => (window as any).previewURLsCreated))
    .toBeGreaterThan(created);
  await expect
    .poll(() => page.evaluate(() => (window as any).previewURLs.size))
    .toBe(0);
  await expect(page.locator(".prescription-paper")).toHaveCount(0);
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
});

test("preview rejects more than 100 sheets without retaining URLs or enabling print", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    (window as any).previewURLs = new Set<string>();
    (window as any).previewURLsCreated = 0;
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      (window as any).previewURLsCreated++;
      (window as any).previewURLs.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      (window as any).previewURLs.delete(url);
      revoke(url);
    };
  });
  const f = await fixture(page, {
    mode: "printing",
    previewPages: 101,
    permissions: ["printing.manage", "printing.create"],
  });
  await page
    .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
    .click();
  await page
    .getByRole("button", { name: "دواء اختبار أ", exact: true })
    .click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await expect.poll(() => f.previews.at(-1)?.medicines?.length).toBe(1);
  await expect
    .poll(() => page.evaluate(() => (window as any).previewURLsCreated))
    .toBeGreaterThan(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(page.locator(".prescription-overlay")).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "تنزيل نسخة اختبار الطباعة",
      exact: true,
    }),
  ).toBeDisabled();
  await expect
    .poll(() => page.evaluate(() => (window as any).previewURLs.size))
    .toBe(0);
});

test("actual flow renderer shows continuation sheets and downloads their PDF", async ({
  page,
}) => {
  test.skip(
    !process.env.PRAXISRX_PRINT_RENDERER,
    "Requires the actual Go print renderer",
  );
  const f = await fixture(page, {
    mode: "printing",
    extraMedicines: 7,
    permissions: ["printing.manage", "printing.create"],
  });
  await page
    .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
    .click();
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  await page.getByLabel("عدد الأدوية في الصف").selectOption("2");
  await page.getByLabel("علامة بداية الدواء").selectOption("number");
  await page.getByLabel("الفاصل قبل التعليمات").selectOption("dashed");
  for (const [medicine, doseName] of [
    ["دواء اختبار أ", "جرعة أ"],
    ["دواء اختبار ب", "جرعة ج"],
    ...Array.from({ length: 7 }, (_, i) => [
      `دواء إضافي ${i + 1}`,
      `جرعة إضافية ${i + 1}`,
    ]),
  ]) {
    await page.getByRole("button", { name: medicine, exact: true }).click();
    await page.getByRole("button", { name: doseName }).click();
  }
  const arabicInstruction =
    "تعليمات اختبار 01: تُطبع بعد كل الأدوية وفق ترتيب المحتوى.";
  await page
    .getByLabel("تعليمات إضافية للروشتة")
    .fill(
      [
        arabicInstruction,
        ...Array.from(
          { length: 45 },
          (_, i) => `تعليمات متابعة ${i + 1} Follow-up instruction ${i + 1}`,
        ),
        "Final flow instruction",
      ].join("\n"),
    );
  await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30000 },
  );
  expect(
    f.previews
      .at(-1)
      .body.fields.find((field: any) => field.key === "instructions").rtl,
  ).toBe(true);
  expect(f.previews.at(-1).values.instructions.split("\n")[0]).toBe(
    arabicInstruction,
  );
  const count = await page.locator(".prescription-overlay").count();
  expect(count).toBeGreaterThan(1);
  await expect(
    page.getByAltText("ورق روشتة الطبيب — مرجع المعاينة"),
  ).toHaveCount(count);
  const sheets = await page
    .locator(".prescription-overlay")
    .evaluateAll(async (images) =>
      Promise.all(
        images.map(async (image) =>
          (await fetch((image as HTMLImageElement).src)).text(),
        ),
      ),
    );
  expect(sheets.join("\n")).toContain("دواء إضافي 7");
  expect(sheets.join("\n")).toContain("Final flow instruction");
  for (const sheet of sheets) expect(sheet).toContain('viewBox="0 0 148 210"');
  await page.screenshot({
    path: test.info().outputPath("prescription-flow-continuation.png"),
    fullPage: true,
  });
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "تنزيل نسخة اختبار الطباعة", exact: true })
    .click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("PraxisRX-prescription-test.pdf");
  expect(
    readFileSync((await file.path())!)
      .subarray(0, 5)
      .toString(),
  ).toBe("%PDF-");
  expect(f.previews.at(-1).format).toBe("pdf");
  expect(f.writes).toHaveLength(0);
  expect(f.records).toHaveLength(0);
});
test("first history fields use inline actions and blank rows stay unknown", async ({
  page,
}) => {
  const f = await fixture(page, { mode: "history" });
  await expect(
    page.locator('[name="allergyAssessment"], [name="conditionAssessment"]'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "التاريخ المرضى", exact: true }),
  ).toHaveCount(0);
  const allergy = page.locator('[data-kind="allergy"]'),
    chronic = page.locator('[data-kind="condition"]');
  await expect(allergy.getByLabel("المسبب", { exact: true })).toBeEnabled();
  await expect(chronic.getByLabel("المرض", { exact: true })).toBeEnabled();
  await expect(page.locator(".medical-history-add")).toHaveCount(2);
  await page.locator('[name="birthHistory"]').fill("Narrative only");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeEnabled();
  expect(f.writes[0].body.profile).toMatchObject({
    allergyAssessment: "unknown",
    allergies: [],
    conditionAssessment: "unknown",
    chronicConditions: [],
  });
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  await allergy.getByLabel("المسبب", { exact: true }).fill("Entered allergen");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  expect(f.writes).toHaveLength(1);
  await allergy.getByLabel("التفاعل", { exact: true }).fill("Entered reaction");
  await chronic.getByLabel("المرض", { exact: true }).fill("Entered condition");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  await expect(
    allergy.getByRole("button", { name: "إضافة حساسية جديدة", exact: true }),
  ).toBeEnabled();
  await expect(
    chronic.getByRole("button", { name: "إضافة مرض مزمن جديد", exact: true }),
  ).toBeEnabled();
  expect(f.writes[1].body.body.profile).toMatchObject({
    allergyAssessment: "recorded",
    conditionAssessment: "recorded",
  });
});
for (const lang of ["ar", "en"] as const)
  for (const width of [390, 1440])
    test(`${lang} template revisions increase across saved edits and reload at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const ar = lang === "ar";
      const f = await fixture(page, {
        mode: "printing",
        lang,
        administrationDesign: true,
        templateRevision: 7,
        permissions: ["printing.manage", "printing.create"],
      });
      const prompt = page.locator(".print-template-selection-prompt");
      const icon = prompt.locator(".print-template-prompt-icon svg");
      const heading = prompt.getByRole("heading", {
        name: ar ? "اختر قالبًا للبدء" : "Choose a Template to Get Started",
      });
      await expect(icon).toBeVisible();
      await expect(heading).toBeVisible();
      const iconBounds = (await icon.boundingBox())!;
      expect(iconBounds.y + iconBounds.height).toBeLessThan(
        (await heading.boundingBox())!.y,
      );
      await page
        .getByRole("button", { name: "ورق روشتة الاختبار", exact: true })
        .click();
      await expect(prompt).toHaveCount(0);
      const editor = page.locator(".print-template-editor");
      const revision = editor.locator(".print-template-editor-revision bdi");
      await expect(revision).toHaveText("7");
      for (const [index, number] of [8, 9].entries()) {
        await expect(
          editor.locator(".print-template-header-actions .form-actions"),
        ).toHaveCSS("border-top-width", "0px");
        await editor
          .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
          .click();
        await editor
          .getByLabel(ar ? "الاسم" : "Name", { exact: true })
          .fill(`Revision ${number}`);
        await editor
          .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
          .click();
        await expect(revision).toHaveText(String(number));
        const saved = f.writes
          .filter((write) => write.path.endsWith("/draft"))
          .at(-1);
        expect(saved.body.version).toBe(index === 0 ? 3 : 1);
        const row = page
          .locator(".print-template-library tbody tr")
          .filter({ hasText: `Revision ${number}` });
        await expect(row.locator("td").nth(2)).toHaveText(String(number));
      }
      await page.reload();
      await page.addScriptTag({ content: code });
      await page
        .getByRole("button", { name: "Revision 9", exact: true })
        .click();
      await expect(revision).toHaveText("9");
      await expect(
        editor.locator(".print-template-header-actions .form-actions"),
      ).toHaveCSS("border-top-width", "0px");
      await editor.locator(".print-template-editor-header").screenshot({
        path: test.info().outputPath(`template-revision-${lang}-${width}.png`),
      });
    });

test("paper settings upload the reference and save a preprinted medicine layout without publishing", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "printing",
    permissions: ["printing.manage", "printing.create"],
  });
  await page.getByRole("button", { name: "إضافة", exact: true }).waitFor();
  await page.screenshot({
    path: test.info().outputPath("paper-template-list.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "إضافة", exact: true }).click();
  await page.getByLabel("صورة روشتة الطبيب (PNG أو JPEG)").setInputFiles({
    name: "paper.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/FcAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(
    page.getByAltText("ورق روشتة الطبيب — مرجع المعاينة"),
  ).toBeVisible();
  const editor = page.locator(".print-layout > .card").first();
  await editor.getByLabel("الاسم", { exact: true }).fill("روشتة الطبيب");
  await editor.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    editor.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeEnabled();
  const saved = f.writes.find((w) => w.path.endsWith("/print-templates"));
  await expect(
    page.getByRole("button", { name: "روشتة الطبيب", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(saved.body.body).toMatchObject({
    preprinted: true,
    referenceAssetId: "paper",
    prescriptionStyle: {
      medicineSpacing: 4,
      detailsOnNewLine: true,
      marker: "none",
      separator: "none",
      flow: {
        startX: 15,
        startY: 50,
        medicinesPerRow: 1,
        instructionSeparator: "none",
      },
    },
    fields: expect.arrayContaining([
      {
        id: expect.any(String),
        key: "medicines",
        x: 15,
        y: 50,
        width: 118,
        height: 125,
        font: "Amiri",
        fontSize: 12,
        alignment: "left",
        rtl: false,
        visible: true,
        text: "",
      },
    ]),
  });
  await expect(
    page.getByRole("button", { name: "نشر الإصدار المختبر", exact: true }),
  ).toHaveCount(0);
  expect(f.writes.some((w) => /\/test$|\/publish$/.test(w.path))).toBe(false);
  await editor.getByRole("button", { name: "تعديل", exact: true }).click();
  await editor
    .getByLabel("المسافة بين الأدوية (مم)", { exact: true })
    .fill("11");
  await editor.getByRole("button", { name: "إلغاء", exact: true }).click();
  await expect(
    editor.getByLabel("المسافة بين الأدوية (مم)", { exact: true }),
  ).toHaveValue("4");
  await editor.getByRole("button", { name: "تعديل", exact: true }).click();
  await editor.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect
    .poll(() => f.writes.filter((w) => w.path.endsWith("/draft")).length)
    .toBe(1);
  expect(
    f.writes.find((w) => w.path.endsWith("/draft"))!.body.body.prescriptionStyle
      .medicineSpacing,
  ).toBe(4);
  await page.screenshot({
    path: test.info().outputPath("paper-settings.png"),
    fullPage: true,
  });
});
for (const lang of ["ar", "en"] as const) {
  test(`${lang} independent medicine and dose print languages survive reload and reach the doctor`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: ar ? 390 : 1280, height: 900 });
    const f = await fixture(page, {
      mode: "printing",
      lang,
      permissions: [
        "printing.manage",
        "printing.create",
        "clinical.read",
        "clinical.write",
        "clinical.create",
        "records.print",
      ],
    });
    await page
      .getByRole("button", { name: ar ? "إضافة" : "Add", exact: true })
      .click();
    await page
      .getByLabel(ar ? "الاسم" : "Name", { exact: true })
      .fill("Language layout");
    const medicineLabel = ar ? "لغة اسم الدواء" : "Medicine Name Language";
    const doseLabel = ar ? "لغة الجرعة" : "Dose Language";
    const medicineLanguage = ar ? "en" : "ar",
      doseLanguage = ar ? "ar" : "en";
    await page
      .getByRole("combobox", { name: medicineLabel, exact: true })
      .selectOption(medicineLanguage);
    await page
      .getByRole("combobox", { name: doseLabel, exact: true })
      .selectOption(doseLanguage);
    await page.locator(".print-formatting").screenshot({
      path: test.info().outputPath("prescription-language-settings.png"),
    });
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "جرعة أ" : "Dose A", exact: true })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.medicineId)
      .toBe("m1");
    await expect
      .poll(() => f.previews.at(-1)?.body.prescriptionStyle)
      .toMatchObject({ medicineLanguage, doseLanguage });
    expect(f.previews.at(-1).medicines[0]).toMatchObject({
      nameAr: "دواء اختبار أ",
      nameEn: "Test medicine A",
      doseNameAr: "جرعة أ",
      doseNameEn: "Dose A",
      amount: 2,
      unit: "ml",
    });
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    const saved = f.writes.find((write) =>
      write.path.endsWith("/print-templates"),
    );
    expect(saved.body.body.prescriptionStyle).toMatchObject({
      medicineLanguage,
      doseLanguage,
    });
    await page.reload();
    await page.addScriptTag({ content: code });
    await page
      .getByRole("cell", { name: "Language layout", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: medicineLabel, exact: true }),
    ).toHaveValue(medicineLanguage);
    await expect(
      page.getByRole("combobox", { name: doseLabel, exact: true }),
    ).toHaveValue(doseLanguage);
    await expect(
      page.getByRole("combobox", { name: medicineLabel, exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "اعتماد" : "Publish", exact: true })
      .click();
    await page
      .getByLabel(
        ar
          ? "طبعت نسخة اختبار وراجعت مواضع الأدوية والتعليمات"
          : "I printed a test and checked medicine and instruction positions",
      )
      .check();
    await page
      .getByLabel(ar ? "ملاحظات اختبار الطباعة" : "Print-Test Notes")
      .fill("Synthetic print test");
    await page
      .getByRole("button", {
        name: ar ? "اعتماد القالب" : "Publish Template",
        exact: true,
      })
      .click();
    await expect
      .poll(
        () =>
          f.writes.filter((write) => write.path.endsWith("/publish")).length,
      )
      .toBe(1);
    await page
      .getByRole("button", { name: "Doctor view", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار ب" : "Test medicine B",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: ar ? "جرعة ج" : "Dose C", exact: true })
      .click();
    await expect
      .poll(() => f.previews.at(-1)?.medicines?.[0]?.medicineId)
      .toBe("m2");
    expect(f.previews.at(-1).body.prescriptionStyle).toMatchObject({
      medicineLanguage,
      doseLanguage,
    });
    if (process.env.PRAXISRX_PRINT_RENDERER) {
      await expect(page.locator(".prescription-overlay")).toBeVisible();
      await expect
        .poll(async () =>
          page
            .locator(".prescription-overlay")
            .evaluate(async (image) =>
              (await fetch((image as HTMLImageElement).src)).text(),
            ),
        )
        .toContain(
          medicineLanguage === "ar" ? "دواء اختبار ب" : "Test medicine B",
        );
      const svg = await page
        .locator(".prescription-overlay")
        .evaluate(async (image) =>
          (await fetch((image as HTMLImageElement).src)).text(),
        );
      expect(svg).toContain(doseLanguage === "ar" ? "جرعة ج" : "Dose C");
    }
    expect(f.records).toHaveLength(0);
  });
}

test("saved prescription formatting survives reload and drives the doctor's preview", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "printing",
    permissions: [
      "printing.manage",
      "printing.create",
      "clinical.read",
      "clinical.write",
      "clinical.create",
      "records.print",
    ],
  });
  await page.getByRole("button", { name: "إضافة", exact: true }).click();
  await page.getByLabel("الاسم", { exact: true }).fill("تنسيق الروشتة");
  await page.getByLabel("المسافة بين الأدوية (مم)").fill("9");
  await page.getByLabel("تباعد سطور الأدوية (مم)").fill("1.5");
  await page.getByLabel("علامة بداية الدواء").selectOption("number");
  await page.getByLabel("الفاصل بين الأدوية").selectOption("dashed");
  await page.getByLabel("الجرعة في سطر مستقل").check();
  await page.getByLabel("عدد الأدوية في الصف").selectOption("2");
  await page.getByLabel("الفاصل قبل التعليمات").selectOption("solid");
  await page
    .getByRole("button", { name: "دواء اختبار أ", exact: true })
    .click();
  await page.getByRole("button", { name: /جرعة أ/, exact: false }).click();
  await page.getByLabel("تعليمات إضافية للروشتة").fill("تعليمات معاينة مؤقتة");
  await expect
    .poll(() => f.previews.at(-1)?.medicines?.[0]?.medicineId)
    .toBe("m1");
  expect(f.previews.at(-1).body.prescriptionStyle).toMatchObject({
    medicineSpacing: 9,
    marker: "number",
    separator: "dashed",
    detailsOnNewLine: true,
    flow: {
      startX: 15,
      startY: 50,
      medicinesPerRow: 2,
      instructionSeparator: "solid",
    },
  });
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  const saved = f.writes.find((w) => w.path.endsWith("/print-templates"));
  expect(saved.body.body.prescriptionStyle).toMatchObject({
    medicineSpacing: 9,
    marker: "number",
    separator: "dashed",
    flow: {
      startX: 15,
      startY: 50,
      medicinesPerRow: 2,
      instructionSeparator: "solid",
    },
  });
  expect(
    saved.body.body.fields.find((f: any) => f.key === "medicines").lineSpacing,
  ).toBe(1.5);
  expect(JSON.stringify(saved.body)).not.toContain("تعليمات معاينة مؤقتة");
  expect(f.records).toHaveLength(0);
  await page.reload();
  await page.addScriptTag({ content: code });
  await page.getByRole("cell", { name: "تنسيق الروشتة", exact: true }).click();
  await expect(page.getByLabel("المسافة بين الأدوية (مم)")).toHaveValue("9");
  await expect(page.getByLabel("الفاصل بين الأدوية")).toHaveValue("dashed");
  await expect(page.getByLabel("عدد الأدوية في الصف")).toHaveValue("2");
  await expect(page.getByLabel("الفاصل قبل التعليمات")).toHaveValue("solid");
  await expect(page.locator(".prescription-selected-row")).toHaveCount(0);
  await page.getByRole("button", { name: "اعتماد", exact: true }).click();
  await page
    .getByLabel("طبعت نسخة اختبار وراجعت مواضع الأدوية والتعليمات")
    .check();
  await page
    .getByLabel("ملاحظات اختبار الطباعة")
    .fill("Synthetic print test affirmation");
  await page
    .getByRole("button", { name: "اعتماد القالب", exact: true })
    .click();
  await expect
    .poll(() => f.writes.filter((w) => w.path.endsWith("/publish")).length)
    .toBe(1);
  await page.getByRole("button", { name: "Doctor view", exact: true }).click();
  await expect(page.getByLabel("قالب ورق الروشتة الجاهز")).toHaveValue(
    "new-template-1",
  );
  await page
    .getByRole("button", { name: "دواء اختبار ب", exact: true })
    .click();
  await page.getByRole("button", { name: /جرعة ج/, exact: false }).click();
  await page.getByLabel("تعليمات إضافية للروشتة").fill("تعليمات الطبيب");
  await expect
    .poll(() => f.previews.at(-1)?.medicines?.[0]?.medicineId)
    .toBe("m2");
  expect(f.previews.at(-1).body.prescriptionStyle).toMatchObject({
    medicineSpacing: 9,
    marker: "number",
    separator: "dashed",
    flow: {
      startX: 15,
      startY: 50,
      medicinesPerRow: 2,
      instructionSeparator: "solid",
    },
  });
  await expect
    .poll(() => f.previews.at(-1)?.values.instructions)
    .toBe("تعليمات الطبيب");
});

for (const [lang, width] of [
  ["ar", 390],
  ["ar", 1440],
  ["en", 1440],
] as const) {
  test(`${lang} prescription formatting and sample paper fit ${width}px`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, {
      mode: "printing",
      lang,
      administrationDesign: true,
      fullStyles: true,
      permissions: ["printing.manage"],
    });
    await page
      .getByRole("cell", { name: "ورق روشتة الاختبار", exact: true })
      .click();
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await page
      .getByLabel(ar ? "علامة بداية الدواء" : "Medicine Marker")
      .selectOption("number");
    await page
      .getByLabel(ar ? "الفاصل بين الأدوية" : "Medicine Separator")
      .selectOption("solid");
    await page
      .getByLabel(
        ar ? "المسافة بين الأدوية (مم)" : "Space Between Medicines (mm)",
      )
      .fill("4");
    await page
      .getByLabel(ar ? "الجرعة في سطر مستقل" : "Dose on a Separate Line")
      .check();
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار أ" : "Test medicine A",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: ar ? /جرعة أ/ : /Dose A/ }).click();
    await page
      .getByRole("button", {
        name: ar ? "دواء اختبار ب" : "Test medicine B",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: ar ? /جرعة ج/ : /Dose C/ }).click();
    await page
      .getByLabel(
        ar ? "تعليمات إضافية للروشتة" : "Additional Prescription Instructions",
      )
      .fill(
        ar
          ? "تعليمات المعاينة\nسطر تعليمات ثانٍ"
          : "Preview instruction\nSecond instruction line",
      );
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    if (process.env.PRAXISRX_PRINT_RENDERER) {
      const svg = await page
        .getByAltText(
          ar ? "معاينة الأدوية والجرعات" : "Medicine and dose preview",
        )
        .evaluate(async (image: HTMLImageElement) =>
          (await fetch(image.src)).text(),
        );
      expect(svg).toContain(
        `aria-label="1. ${ar ? "دواء اختبار أ" : "Test medicine A"}"`,
      );
      expect(svg).toContain(
        `aria-label="2. ${ar ? "دواء اختبار ب" : "Test medicine B"}"`,
      );
      expect(svg).toContain('stroke-width="0.2"');
    }
    if (width >= 1100) {
      const previewPages = page.getByRole("region", {
        name: ar ? "صفحات معاينة الروشتة" : "Prescription Preview Pages",
        exact: true,
      });
      await expect(previewPages).toBeVisible();
      const panel = page.locator(".print-template-preview");
      const previewStart = await panel.evaluate(
        (element) =>
          element.parentElement!.getBoundingClientRect().top + window.scrollY,
      );
      await page.evaluate((top) => window.scrollTo(0, top), previewStart + 200);
      const bounds = (await panel.boundingBox())!;
      expect(Math.abs(bounds.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(bounds.height - 900)).toBeLessThanOrEqual(1);
      const downloadBounds = (await panel
        .locator(".print-template-download")
        .boundingBox())!;
      expect(downloadBounds.y).toBeGreaterThanOrEqual(0);
      expect(downloadBounds.y + downloadBounds.height).toBeLessThanOrEqual(900);
      const needsScroll = await previewPages.evaluate(
        (element) => element.scrollHeight > element.clientHeight + 1,
      );
      await previewPages.focus();
      await expect(previewPages).toBeFocused();
      await page.keyboard.press("End");
      if (needsScroll)
        await expect
          .poll(() => previewPages.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
      else
        expect(
          await previewPages.evaluate((element) => element.scrollTop),
        ).toBe(0);
      await page.keyboard.press("Home");
    }
    const capturePreview = async (path: string) => {
      const panel = page.locator(".print-template-preview");
      if (width >= 1100) {
        const previewTop = await panel.evaluate(
          (element) =>
            element.parentElement!.getBoundingClientRect().top + window.scrollY,
        );
        await page.evaluate((top) => window.scrollTo(0, top), previewTop + 200);
        await page.screenshot({ path });
      } else await panel.screenshot({ path });
    };
    await capturePreview(
      test.info().outputPath(`prescription-designer-${lang}-${width}.png`),
    );
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await capturePreview(
      test.info().outputPath(`prescription-designer-${lang}-${width}-dark.png`),
    );
  });
}

test("saved prescription has no signing control and respects missing print permission", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["clinical.read", "clinical.write", "clinical.create"],
  });
  await page.getByRole("button", { name: "دواء اختبار أ" }).click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "توقيع الروشتة" })).toHaveCount(
    0,
  );
  expect(f.writes.some((w) => w.path.endsWith("/sign"))).toBe(false);
  await expect(
    page.getByRole("button", { name: "طباعة", exact: true }),
  ).toHaveCount(0);
  expect(f.previews).toHaveLength(0);
});
test("medicine settings save dose labels without removed fields and retain existing presets", async ({
  page,
}) => {
  const f = await fixture(page, { mode: "medications" }),
    card = page.locator(".medication-settings");
  await card.locator(".medication-select").first().click();
  await card.getByRole("button", { name: "تعديل", exact: true }).click();
  await card.getByRole("button", { name: "إضافة جرعة", exact: true }).click();
  for (const [label, value] of [
    ["الاسم بالعربية", "جرعة جديدة"],
    ["الاسم بالإنجليزية", "New dose"],
  ])
    await card.getByLabel(label + " 3", { exact: true }).fill(value);
  for (const label of [
    "الكمية",
    "الوحدة",
    "التكرار / المواعيد",
    "المدة",
    "تعليمات الجرعة",
  ])
    await expect(card.getByLabel(new RegExp(`^${label} \\d+$`))).toHaveCount(0);
  await card.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value.diagnoses).toEqual(
    f.settings.clinicalMasterData.diagnoses,
  );
  expect(f.writes[0].body.value.medications[0].doses[2]).toMatchObject({
    nameEn: "New dose",
    enabled: true,
  });
  const doses = f.writes[0].body.value.medications[0].doses;
  for (const key of ["amount", "unit", "schedule", "duration", "instructions"])
    expect(doses[2]).not.toHaveProperty(key);
  expect(doses.slice(0, 2)).toEqual(
    f.settings.clinicalMasterData.medications[0].doses,
  );
});
for (const width of [390, 768, 1440])
  test(`prescription adjacent lists and paper fit ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1100 });
    await fixture(page);
    await page.getByRole("button", { name: "دواء اختبار أ" }).click();
    await page.getByRole("button", { name: "جرعة أ" }).click();
    await page.getByLabel("قالب ورق الروشتة الجاهز").selectOption("template");
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const boxes = await page
      .locator(".prescription-list")
      .evaluateAll((elements) =>
        elements.map((e) => ({
          x: e.getBoundingClientRect().x,
          y: e.getBoundingClientRect().y,
        })),
      );
    expect(boxes[0].y).toEqual(boxes[1].y);
    expect(boxes[0].x).not.toEqual(boxes[1].x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`prescription-${width}.png`),
      fullPage: true,
    });
  });
