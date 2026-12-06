import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import React,{useState,useRef} from 'react';import {createRoot} from 'react-dom/client';
import {MedicationSettings} from './src/clinical/medication-settings';import {PrescriptionComposer} from './src/prescriptions/prescription-composer';
import {AppContext,useResource,State} from './src/shared/ui';
import {AdministrationDesignScope} from './src/administration/administration-design';
import {dictionary} from './src/shared/i18n';import {setLanguage} from './src/shared/api';
import {Toast} from './src/shared/toast';
const config=JSON.parse(document.body.dataset.config);setLanguage(config.lang);
function Surface(){const [doctor,setDoctor]=useState(false);const r=useResource('/staff/settings');return <><button onClick={()=>setDoctor(!doctor)}>Switch workspace</button>{doctor?<PrescriptionComposer patientId="p1" visitId="v1"/>:<State resource={r}>{r.data&&<div className="administration-design"><AdministrationDesignScope><MedicationSettings values={r.data}/></AdministrationDesignScope></div>}</State>}</>}
function Fixture(){const [refresh,setRefresh]=useState(0),[notice,setNotice]=useState(null);const drafts=useRef({});const app={lang:config.lang,t:k=>dictionary[config.lang][k]||k,actor:{id:'admin',portal:'staff',permissions:config.permissions},online:config.online!==false,refresh,epochs:{},accessRevision:0,drafts,receptionDrafts:{current:{}},receptionAccessPending:false,notify:(message,error=false)=>setNotice({message,error}),changed:()=>setRefresh(x=>x+1)};return <AppContext.Provider value={app}>{notice&&<Toast {...notice} onClose={()=>setNotice(null)}/>}<Surface/></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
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

async function fixture(page: Page, config: any = {}) {
  const permissions = config.permissions || [
    "settings.read",
    "settings.manage",
    "settings.create",
    "settings.delete",
    "clinical.read",
    "clinical.create",
  ];
  const settings = {
    _versions: { clinicalMasterData: 4 },
    clinicalMasterData: {
      diagnoses: [
        { id: "diag", nameAr: "تشخيص", nameEn: "Diagnosis", enabled: true },
      ],
      medications: config.empty
        ? []
        : [
            {
              id: "m1",
              nameAr: "دواء ألف",
              nameEn: "Alpha medicine",
              enabled: true,
              doses: [
                {
                  id: "d1",
                  nameAr: "جرعة أولى",
                  nameEn: "First dose",
                  enabled: true,
                  amount: 2,
                  unit: "ml",
                  schedule: "Daily",
                },
                {
                  id: "d2",
                  nameAr: "جرعة ثانية",
                  nameEn: "Second dose",
                  enabled: true,
                },
                {
                  id: "d3",
                  nameAr: "جرعة متوقفة",
                  nameEn: "Disabled dose",
                  enabled: false,
                },
              ],
            },
            {
              id: "m2",
              nameAr: "دواء باء",
              nameEn: "Beta medicine",
              enabled: true,
              doses: [],
            },
            {
              id: "m3",
              nameAr: "دواء متوقف",
              nameEn: "Disabled medicine",
              enabled: false,
              doses: [],
            },
          ],
    },
  };
  if (config.longNames) {
    settings.clinicalMasterData.medications[0].nameAr = "د".repeat(300);
    settings.clinicalMasterData.medications[0].nameEn = "M".repeat(300);
  }
  const writes: any[] = [];
  let failSave = !!config.failSave;
  await page.route(
    "https://medication-order.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<html lang="${config.lang || "en"}" dir="${config.lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${css}</style></head><body data-config='${JSON.stringify({ lang: "en", ...config, permissions })}'><main style="padding:20px;max-width:1500px;margin:auto"><div id="root"></div></main></body></html>`,
        });
      let data: any;
      if (path.endsWith("/application-access"))
        data = openApplicationStates(permissions);
      else if (path.endsWith("/data-access"))
        data = {
          closed: !!config.closed,
          version: 0,
          canOpen: false,
          canClose: false,
        };
      else if (path.endsWith("/clinicalMasterData") && req.method() === "PUT") {
        const body = req.postDataJSON();
        writes.push(body);
        if (failSave) {
          failSave = false;
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "unavailable",
                message: "Save unavailable; try again",
              },
            },
          });
        }
        settings.clinicalMasterData = body.value;
        settings._versions.clinicalMasterData++;
        data = {
          value: body.value,
          version: settings._versions.clinicalMasterData,
        };
      } else if (path.endsWith("/settings")) data = settings;
      else if (path.endsWith("/clinical-master-data"))
        data = {
          value: {
            medications: settings.clinicalMasterData.medications
              .filter((m) => m.enabled)
              .map((m) => ({ ...m, doses: m.doses.filter((d) => d.enabled) })),
          },
        };
      else if (path.endsWith("/records") || path.endsWith("/test-orders"))
        data = [];
      else throw new Error(`Unexpected API ${req.method()} ${path}`);
      return route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://medication-order.praxisrx.invalid");
  await page.addScriptTag({ content: code });
  await expect(page.locator(".medication-settings")).toBeVisible();
  if (!config.empty) {
    await expect(
      page.getByRole("heading", {
        name:
          config.lang === "ar" ? "اختر دواءً من القائمة" : "Select a Medicine",
      }),
    ).toBeVisible();
    await page.locator(".medication-select").first().click();
  }
  return { settings, writes };
}

for (const lang of ["ar", "en"]) {
  test(`${lang} one medicine and its doses can be edited and saved independently`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    const f = await fixture(page, { lang });
    const original = structuredClone(f.settings.clinicalMasterData);
    const actions = page.locator(".medication-item-actions");
    const englishName = page.getByLabel(
      ar ? "الاسم بالإنجليزية" : "English Name",
      {
        exact: true,
      },
    );
    await expect(englishName).toBeDisabled();
    await actions
      .getByRole("button", {
        name: ar ? "تعديل الدواء" : "Edit Medicine",
        exact: true,
      })
      .click();
    await englishName.fill("Updated Alpha");
    await page
      .getByLabel((ar ? "الاسم بالإنجليزية" : "English Name") + " 1", {
        exact: true,
      })
      .fill("Updated dose");
    await expect(page.locator(".medication-select").nth(1)).toBeDisabled();
    await expect(
      page
        .locator(".medication-catalog-list .medication-order-controls button")
        .nth(1),
    ).toBeDisabled();
    await expect(page.locator(".medication-add")).toBeDisabled();
    await page.locator(".medication-definition").screenshot({
      path: test.info().outputPath(`individual-medicine-${lang}-desktop.png`),
    });
    await actions
      .getByRole("button", {
        name: ar ? "حفظ الدواء" : "Save Medicine",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(4);
    expect(f.writes[0].value.medications[0].nameEn).toBe("Updated Alpha");
    expect(f.writes[0].value.medications[0].doses[0].nameEn).toBe(
      "Updated dose",
    );
    expect(f.writes[0].value.medications.slice(1)).toEqual(
      original.medications.slice(1),
    );
    expect(f.writes[0].value.diagnoses).toEqual(original.diagnoses);
    await expect(englishName).toBeDisabled();

    await page.locator(".medication-select").nth(1).click();
    await actions
      .getByRole("button", {
        name: ar ? "تعديل الدواء" : "Edit Medicine",
        exact: true,
      })
      .click();
    await englishName.fill("Updated Beta");
    await actions
      .getByRole("button", {
        name: ar ? "حفظ الدواء" : "Save Medicine",
        exact: true,
      })
      .click();
    await expect.poll(() => f.writes.length).toBe(2);
    expect(f.writes[1].version).toBe(5);
    expect(f.writes[1].value.medications[0]).toEqual(
      f.writes[0].value.medications[0],
    );
    expect(f.writes[1].value.medications[1].nameEn).toBe("Updated Beta");
    expect(f.writes[1].value.medications[2]).toEqual(original.medications[2]);
    await page.reload();
    await page.addScriptTag({ content: code });
    await page.locator(".medication-select").nth(1).click();
    await expect(englishName).toHaveValue("Updated Beta");
    await expect(englishName).toBeDisabled();
  });

  test(`${lang} cancelling an individual medicine edit restores its names and doses`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 390, height: 1000 });
    const f = await fixture(page, { lang });
    const actions = page.locator(".medication-item-actions");
    await actions
      .getByRole("button", {
        name: ar ? "تعديل الدواء" : "Edit Medicine",
        exact: true,
      })
      .click();
    const englishName = page.getByLabel(
      ar ? "الاسم بالإنجليزية" : "English Name",
      {
        exact: true,
      },
    );
    await englishName.fill("Unsaved medicine");
    await page
      .getByLabel((ar ? "الاسم بالإنجليزية" : "English Name") + " 1", {
        exact: true,
      })
      .fill("Unsaved dose");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    await page.locator(".medication-definition").screenshot({
      path: test.info().outputPath(`individual-medicine-${lang}-mobile.png`),
    });
    await actions
      .getByRole("button", {
        name: ar ? "إلغاء تعديل الدواء" : "Cancel Medicine Edit",
        exact: true,
      })
      .click();
    await expect(englishName).toHaveValue("Alpha medicine");
    await expect(englishName).toBeDisabled();
    await expect(
      page.getByLabel((ar ? "الاسم بالإنجليزية" : "English Name") + " 1", {
        exact: true,
      }),
    ).toHaveValue("First dose");
    await expect(page.locator(".medication-select").nth(1)).toBeEnabled();
    expect(f.writes).toEqual([]);
  });
}

test("an individual medicine save failure retains its draft for retry", async ({
  page,
}) => {
  const f = await fixture(page, { failSave: true });
  const actions = page.locator(".medication-item-actions");
  await actions
    .getByRole("button", { name: "Edit Medicine", exact: true })
    .click();
  const name = page.getByLabel("English Name", { exact: true });
  await name.fill("Retry Alpha");
  await actions
    .getByRole("button", { name: "Save Medicine", exact: true })
    .click();
  await expect(page.locator(".toast")).toContainText("Save unavailable");
  await expect(name).toHaveValue("Retry Alpha");
  await expect(name).toBeEnabled();
  await actions
    .getByRole("button", { name: "Save Medicine", exact: true })
    .click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].value.medications[0].nameEn).toBe("Retry Alpha");
});

for (const lang of ["ar", "en"]) {
  test(`${lang} English medicine and dose names keep leading numbers in LTR order after saving`, async ({
    page,
  }) => {
    const ar = lang === "ar";
    await page.setViewportSize({ width: 1440, height: 1000 });
    const f = await fixture(page, { lang });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const englishName = page.getByLabel(
      ar ? "الاسم بالإنجليزية" : "English Name",
      { exact: true },
    );
    const englishDose = page.getByLabel(
      (ar ? "الاسم بالإنجليزية" : "English Name") + " 1",
      { exact: true },
    );
    await englishName.fill("Broncopro 500m.g");
    await englishDose.fill("50 times per day for 3 months");
    for (const input of [englishName, englishDose]) {
      await expect(input).toHaveCSS("direction", "ltr");
      expect(
        await input.evaluate((element) => getComputedStyle(element).textAlign),
      ).toMatch(/^(start|left)$/);
    }
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].value.medications[0].nameEn).toBe("Broncopro 500m.g");
    expect(f.writes[0].value.medications[0].doses[0].nameEn).toBe(
      "50 times per day for 3 months",
    );
    await page.reload();
    await page.addScriptTag({ content: code });
    await page.locator(".medication-select").first().click();
    await expect(englishName).toHaveValue("Broncopro 500m.g");
    await expect(englishDose).toHaveValue("50 times per day for 3 months");
    await expect(englishDose).toHaveCSS("direction", "ltr");
    await expect(englishDose).toBeDisabled();
    await page.locator(".medication-settings").screenshot({
      path: test.info().outputPath(`english-label-directions-${lang}.png`),
    });
  });

  const ar = lang === "ar",
    alpha = ar ? "دواء ألف" : "Alpha medicine",
    beta = ar ? "دواء باء" : "Beta medicine";
  const first = ar ? "جرعة أولى" : "First dose",
    second = ar ? "جرعة ثانية" : "Second dose";
  const move = (name: string, up: boolean) =>
    ar
      ? `نقل ${name} ${up ? "لأعلى" : "لأسفل"}`
      : `Move ${name} ${up ? "up" : "down"}`;
  test(`${lang} shared order survives saving and reaches prescription lists`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    await expect(
      page.getByRole("button", { name: move(alpha, false), exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: move(alpha, true), exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: move(beta, true), exact: true })
      .click();
    await expect(page.locator(".medication-select").first()).toHaveAttribute(
      "aria-label",
      beta,
    );
    await expect(
      page.getByLabel(ar ? "الاسم بالإنجليزية" : "English Name", {
        exact: true,
      }),
    ).toHaveValue("Alpha medicine");
    await page
      .getByRole("button", { name: move(second, true), exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: move(second, true), exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: ar ? "حفظ" : "Save", exact: true })
      .click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(4);
    expect(f.settings.clinicalMasterData.medications.map((m) => m.id)).toEqual([
      "m2",
      "m1",
      "m3",
    ]);
    expect(
      f.settings.clinicalMasterData.medications[1].doses.map((d) => d.id),
    ).toEqual(["d2", "d1", "d3"]);
    expect(f.settings.clinicalMasterData.medications[1].doses[1]).toMatchObject(
      { amount: 2, unit: "ml", schedule: "Daily" },
    );
    expect(f.settings.clinicalMasterData.diagnoses[0].id).toBe("diag");
    await page.getByRole("button", { name: "Switch Workspace" }).click();
    await expect(
      page.locator(".prescription-list").first().getByRole("button"),
    ).toHaveText([beta, alpha]);
    await page.getByRole("button", { name: alpha, exact: true }).click();
    await expect(
      page.locator(".prescription-list").nth(1).getByRole("button"),
    ).toHaveText([second, first]);
    await page.getByRole("button", { name: second, exact: true }).click();
    await expect(page.locator(".prescription-selected-row")).toContainText(
      second,
    );
    await page.getByRole("button", { name: "Switch Workspace" }).click();
    await expect(page.locator(".medication-select").first()).toHaveAttribute(
      "aria-label",
      beta,
    );
  });

  test(`${lang} search preserves order and cancel restores both arrays`, async ({
    page,
  }) => {
    const f = await fixture(page, { lang });
    await page
      .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
      .click();
    const search = page.getByRole("searchbox", {
      name: ar ? "البحث في الأدوية" : "Search Medicines",
    });
    await search.fill("  bEtA  ");
    await search.press("Enter");
    expect(f.writes).toHaveLength(0);
    await expect(page.locator(".medication-select")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: move(beta, true), exact: true }),
    ).toBeDisabled();
    await search.fill("ألف");
    await expect(page.locator(".medication-select")).toHaveCount(1);
    await search.fill("no match");
    await expect(
      page.locator(".medication-catalog-list [data-empty-state]"),
    ).toBeVisible();
    await search.clear();
    await page
      .getByRole("button", { name: move(alpha, false), exact: true })
      .click();
    await page
      .getByRole("button", { name: move(second, true), exact: true })
      .click();
    await page
      .getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })
      .click();
    await expect(page.locator(".medication-select").first()).toHaveAttribute(
      "aria-label",
      alpha,
    );
    await expect(
      page.getByLabel((ar ? "الاسم بالإنجليزية" : "English Name") + " 1", {
        exact: true,
      }),
    ).toHaveValue("First dose");
    expect(f.writes).toHaveLength(0);
  });
}

test("save errors retain the reordered draft for retry", async ({ page }) => {
  const f = await fixture(page, { failSave: true });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("button", { name: "Move Beta medicine up", exact: true })
    .click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Save unavailable");
  await expect(page.locator(".medication-settings")).not.toContainText(
    "Save unavailable",
  );
  await expect(page.locator(".medication-select").first()).toHaveAttribute(
    "aria-label",
    "Beta medicine",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].value.medications.map((m: any) => m.id)).toEqual([
    "m2",
    "m1",
    "m3",
  ]);
});

for (const config of [
  { permissions: ["settings.read"] },
  { permissions: ["settings.read", "settings.create"] },
  { closed: true },
  { online: false },
])
  test(`reordering is blocked for ${JSON.stringify(config)}`, async ({
    page,
  }) => {
    const f = await fixture(page, config);
    await expect(page.locator(".medication-order-controls button")).toHaveCount(
      12,
    );
    for (const button of await page
      .locator(".medication-order-controls button")
      .all())
      await expect(button).toBeDisabled();
    const individualEdit = page.getByRole("button", {
      name: "Edit Medicine",
      exact: true,
    });
    if ("online" in config) await expect(individualEdit).toBeDisabled();
    else await expect(individualEdit).toHaveCount(0);
    expect(f.writes).toHaveLength(0);
  });

for (const lang of ["ar", "en"])
  test(`${lang} catalog fits a narrow screen and supports an empty catalog`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    await fixture(page, { lang });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    );
    expect(overflow).toBe(false);
    await page.screenshot({
      path: testInfo.outputPath(`catalog-${lang}-mobile.png`),
      fullPage: true,
    });
    await page.unrouteAll();
    await fixture(page, { lang, empty: true });
    await expect(page.locator(".medication-select")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: lang === "ar" ? "إضافة دواء" : "Add Medicine",
        exact: true,
      }),
    ).toBeEnabled();
  });

for (const lang of ["ar", "en"])
  test(`${lang} long medicine names fit mobile and desktop`, async ({
    page,
  }) => {
    await fixture(page, { lang, longNames: true });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      await expect(page.locator(".medication-select").first()).toBeVisible();
    }
  });
