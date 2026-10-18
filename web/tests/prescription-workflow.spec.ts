import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState,useRef} from 'react';import {createRoot} from 'react-dom/client';import {PrescriptionComposer} from './src/prescription-composer';import {ClinicalProfile} from './src/clinical-history';import {MedicationSettings} from './src/medication-settings';import {Settings} from './src/settings';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';
const config=JSON.parse(document.body.dataset.config);function Fixture(){const [refresh,setRefresh]=useState(0),[patient,setPatient]=useState('p1'),[notice,setNotice]=useState('');const drafts=useRef({});const app={lang:config.lang,t:k=>dictionary[config.lang][k]||k,actor:{id:'doctor',portal:'staff',permissions:config.permissions||['clinical.read','clinical.write','clinical.sign','records.print']},online:true,refresh,epochs:{},accessRevision:0,drafts,receptionDrafts:{current:{}},receptionAccessPending:false,notify:setNotice,changed:()=>setRefresh(x=>x+1)};return <AppContext.Provider value={app}><p role="status">{notice}</p>{config.mode==='printing'?<Settings applicationId="print-templates"/>:config.mode==='history'?<ClinicalProfile patientId="p1"/>:config.mode==='medications'?<MedicationSettings values={config.settings}/>:<><nav><button onClick={()=>setPatient('p1')}>Patient one</button><button onClick={()=>setPatient('p2')}>Patient two</button></nav><PrescriptionComposer key={patient} patientId={patient} visitId={patient==='p1'?'v1':'v2'}/></>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;
const css = readFileSync(
  join(
    "dist/assets",
    readdirSync("dist/assets").find((f) => f.endsWith(".css"))!,
  ),
  "utf8",
);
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
  const writes: any[] = [],
    previews: any[] = [],
    records: any[] = [];
  let failPreview = false,
    delayPreview = false,
    release: () => void = () => {};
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
        visible: true,
      },
    ],
  };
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
  await page.route(
    "https://prescription.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<html lang="${config.lang || "ar"}" dir="${config.lang === "en" ? "ltr" : "rtl"}"><head><meta charset="utf-8"><style>${css}</style></head><body data-config='${JSON.stringify({ lang: "ar", ...config, settings })}'><main style="padding:20px;max-width:1600px;margin:auto"><div id="root"></div></main></body></html>`,
        });
      let data: any = null;
      if (path.endsWith("/clinical-master-data")) data = { value: catalog };
      else if (path.endsWith("/print-templates") && req.method() === "GET")
        data = [
          {
            id: "template",
            name: "ورق روشتة الاختبار",
            body: layout,
            status: "published",
            version: 3,
          },
        ];
      else if (path.endsWith("/preview")) {
        const body = req.postDataJSON();
        previews.push(body);
        if (delayPreview)
          await new Promise<void>((resolve) => (release = resolve));
        if (failPreview)
          return route.fulfill({
            status: 422,
            json: { error: { message: "Text does not fit the paper" } },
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
        if (path.endsWith("/print-templates"))
          data = {
            id: "new-template",
            name: body.name,
            body: body.body,
            status: "draft",
            version: 1,
          };
        else if (path.endsWith("/print"))
          data = { id: "artifact", hash: "test" };
        else if (path.endsWith("/settings/clinicalMasterData"))
          data = { value: body.value, version: 4 };
        else if (path.endsWith("/sign")) {
          const record = records.find((r) => path.includes("/" + r.id + "/"));
          record.status = "signed";
          record.version++;
          data = { ...record };
        } else if (path.endsWith("/clinical-profiles"))
          data = {
            id: "profile",
            patientId: "p1",
            status: "draft",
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
              status: "draft",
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
    records,
    settings,
    fail() {
      failPreview = true;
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
for (const lang of ["ar", "en"]) {
  test(`${lang} prescription selects configured doses, preserves visit drafts and requires saved signed output without extra review controls`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang });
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
          : "Published preprinted prescription layout",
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
    await page
      .getByRole("button", {
        name: ar ? "توقيع الروشتة" : "Sign prescription",
      })
      .click();
    await expect(page.locator(".prescription-preview-panel")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await expect(print).toBeEnabled();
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
    });
    expect(f.previews.at(-1).values.medicines).toContain(
      "Entered dose instruction",
    );
    const output = page.getByRole("link", {
      name: ar ? "فتح ملف الطباعة" : "Open print output",
      exact: true,
    });
    await expect(output).toBeVisible();
    await page
      .getByLabel(
        ar
          ? "قالب ورق الروشتة الجاهز"
          : "Published preprinted prescription layout",
      )
      .selectOption("");
    await expect(output).toHaveCount(0);
    await expect(print).toBeDisabled();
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
  await expect(page.getByRole("alert")).toContainText("Text does not fit");
  await expect(
    page.getByRole("button", { name: "طباعة", exact: true }),
  ).toBeDisabled();
});
test("first history fields appear with no selectors or Add buttons and blank rows stay unknown", async ({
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
  await expect(allergy.getByLabel("الاسم", { exact: true })).toBeEnabled();
  await expect(chronic.getByLabel("الاسم", { exact: true })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "إضافة", exact: true }),
  ).toHaveCount(0);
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
  await allergy.getByLabel("الاسم", { exact: true }).fill("Entered allergen");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  expect(f.writes).toHaveLength(1);
  await allergy.getByLabel("التفاعل", { exact: true }).fill("Entered reaction");
  await chronic.getByLabel("الاسم", { exact: true }).fill("Entered condition");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "إضافة", exact: true }),
  ).toHaveCount(2);
  expect(f.writes[1].body.body.profile).toMatchObject({
    allergyAssessment: "recorded",
    conditionAssessment: "recorded",
  });
});
test("paper settings upload the reference and save a preprinted medicine layout without publishing", async ({
  page,
}) => {
  const f = await fixture(page, {
    mode: "printing",
    permissions: ["printing.manage"],
  });
  await page
    .getByRole("button", { name: "روشتة ورق جاهز جديدة", exact: true })
    .click();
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
  expect(saved.body.body).toMatchObject({
    preprinted: true,
    referenceAssetId: "paper",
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
});
test("prescription signing remains available without print permission", async ({
  page,
}) => {
  const f = await fixture(page, {
    permissions: ["clinical.read", "clinical.write", "clinical.sign"],
  });
  await page.getByRole("button", { name: "دواء اختبار أ" }).click();
  await page.getByRole("button", { name: "جرعة أ" }).click();
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تعديل", exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "توقيع الروشتة" }).click();
  await expect
    .poll(() => f.writes.filter((w) => w.path.endsWith("/sign")).length)
    .toBe(1);
  await expect(
    page.getByRole("button", { name: "طباعة", exact: true }),
  ).toHaveCount(0);
  expect(f.previews).toHaveLength(0);
});
test("medicine settings save dose presets and retain other configured catalogs", async ({
  page,
}) => {
  const f = await fixture(page, { mode: "medications" }),
    card = page.locator(".medication-settings");
  await card.getByRole("button", { name: "تعديل", exact: true }).click();
  await card.getByRole("button", { name: "إضافة جرعة", exact: true }).click();
  for (const [label, value] of [
    ["الاسم بالعربية", "جرعة جديدة"],
    ["الاسم بالإنجليزية", "New dose"],
    ["الكمية", "3"],
    ["الوحدة", "ml"],
    ["التكرار / المواعيد", "Entered schedule"],
  ])
    await card.getByLabel(label + " 3", { exact: true }).fill(value);
  await card.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.value.diagnoses).toEqual(
    f.settings.clinicalMasterData.diagnoses,
  );
  expect(f.writes[0].body.value.medications[0].doses[2]).toMatchObject({
    nameEn: "New dose",
    amount: 3,
    schedule: "Entered schedule",
    enabled: true,
  });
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
