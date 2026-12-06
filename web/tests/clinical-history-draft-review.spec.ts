import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

test.use({ serviceWorkers: "block" });
const script = build({
  stdin: {
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';import{ProfileForm}from'./src/clinical/clinical-history';import{setCSRF,setLanguage}from'./src/shared/api';
const c=window.historyFixture;const drafts={current:c.drafts||{}};const root=createRoot(document.getElementById('root'));setCSRF('test');setLanguage(c.lang);
function Harness(){const[current,setCurrent]=useState(c.record);window.updateHistoryRecord=setCurrent;return <AppContext.Provider value={{lang:c.lang,t:k=>dictionary[c.lang][k]||k,actor:{id:'doctor',portal:'staff',permissions:['*']},online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts,receptionDrafts:{current:{}},notify:()=>{},changed:()=>{}}}><ProfileForm patientId="patient" current={current} profile={current?.body?.profile||{}} definitions={c.definitions} settingsVersion={c.settingsVersion||2} onReloadSettings={()=>{}}/></AppContext.Provider>};window.historyDrafts=drafts;root.render(<Harness/>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  plugins: [
    {
      name: "test-profile-form",
      setup(build) {
        build.onLoad({ filter: /clinical-history\.tsx$/ }, (args) => ({
          contents:
            readFileSync(args.path, "utf8") + "\nexport { ProfileForm };",
          loader: "tsx",
        }));
      },
    },
  ],
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).then((result) => result.outputFiles[0].text);

const definitions = [
  {
    id: "allergy",
    nameAr: "الحساسية",
    nameEn: "Allergies",
    type: "allergies",
    enabled: true,
  },
  {
    id: "condition",
    nameAr: "الأمراض المزمنة",
    nameEn: "Chronic Conditions",
    type: "chronic_conditions",
    enabled: true,
  },
  {
    id: "medicalHistory",
    nameAr: "التاريخ المرضي",
    nameEn: "Medical History",
    type: "textarea",
    enabled: true,
  },
];
const profile = {
  allergyAssessment: "recorded",
  allergies: [
    { name: "Current allergy", reaction: "Current reaction", severity: "" },
  ],
  conditionAssessment: "unknown",
  chronicConditions: [],
  historyAnswers: { medicalHistory: "Current saved history" },
  historyFields: definitions,
  historySettingsVersion: 2,
};
const record = (version = 8) => ({
  id: "current-history",
  patientId: "patient",
  kind: "longitudinal_history",
  status: "saved",
  version,
  body: { profile: structuredClone(profile) },
});
const historyDraft = (
  sourceVersion: number | null,
  dirty: Record<string, boolean> = { history: true },
) => ({
  fields: { historyChanged: "true" },
  medicines: [],
  extra: {
    allergy: "recorded",
    allergies: [{ name: "Old clean allergy" }],
    condition: "unknown",
    conditions: [],
    historyFields: definitions,
    historyAnswers: { medicalHistory: "Recovered unsaved history" },
    historySettingsVersion: 2,
    dirtySections: dirty,
    ...(sourceVersion === null
      ? {}
      : {
          sourceVersions: {
            history: { id: "current-history", version: sourceVersion },
          },
        }),
  },
});
async function fixture(
  page: Page,
  options: { lang?: string; draft?: any; current?: any } = {},
) {
  const writes: any[] = [];
  await page.route("http://127.0.0.1:39873/", (route) =>
    route.fulfill({
      body: '<!doctype html><div id="root"></div>',
      contentType: "text/html",
    }),
  );
  await page.route("**/api/v1/staff/records/**", async (route) => {
    const request = route.request(),
      input = request.postDataJSON();
    writes.push(input);
    return route.fulfill({
      json: { data: { ...record(input.version + 1), body: input.body } },
    });
  });
  await page.goto("http://127.0.0.1:39873/");
  await page.evaluate((value) => ((window as any).historyFixture = value), {
    lang: options.lang || "en",
    definitions,
    record: options.current || record(),
    drafts: options.draft ? { "patient|profile": options.draft } : {},
  });
  await page.addScriptTag({ content: await script });
  const form = page.locator(".medical-history-section-history");
  await expect(form).toBeVisible();
  return { form, writes };
}
const edit = async (form: ReturnType<Page["locator"]>, ar = false) =>
  form
    .getByRole("button", { name: ar ? "تعديل" : "Edit", exact: true })
    .click();

for (const lang of ["en", "ar"]) {
  test(`${lang} stale recovered history requires explicit review and keeps current sibling values`, async ({
    page,
  }) => {
    const ar = lang === "ar",
      f = await fixture(page, { lang, draft: historyDraft(7) });
    await edit(f.form, ar);
    const save = f.form.getByRole("button", {
      name: ar ? "حفظ" : "Save",
      exact: true,
    });
    await expect(f.form.locator('textarea[name="medicalHistory"]')).toHaveValue(
      "Recovered unsaved history",
    );
    await expect(save).toBeDisabled();
    await f.form.evaluate((form) => (form as HTMLFormElement).requestSubmit());
    expect(f.writes).toHaveLength(0);
    await f.form.locator("summary").click();
    await expect(
      f.form.getByText("Current saved history", { exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(".medical-history-section-allergies input").first(),
    ).toHaveValue("Current allergy");
    await f.form
      .getByRole("button", {
        name: ar
          ? "راجعت البيانات الحالية ومسودتي"
          : "I reviewed the current data and my draft",
      })
      .click();
    await expect(save).toBeEnabled();
    await save.click();
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].version).toBe(8);
    expect(f.writes[0].body.profile.historyAnswers.medicalHistory).toBe(
      "Recovered unsaved history",
    );
    expect(f.writes[0].body.profile.allergies[0].name).toBe("Current allergy");
  });
}

test("legacy recovered history with no source version is guarded", async ({
  page,
}) => {
  const f = await fixture(page, { draft: historyDraft(null) });
  await edit(f.form);
  await expect(
    f.form.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(f.form.getByRole("alert")).toContainText(
    "original version is unknown",
  );
  await expect(f.form.locator("textarea")).toHaveValue(
    "Recovered unsaved history",
  );
});

for (const section of ["allergies", "chronic_conditions"]) {
  test(`stale ${section} requires review and cancel retains the history draft`, async ({
    page,
  }) => {
    const draft: any = historyDraft(7, { history: true, [section]: true });
    draft.extra.sourceVersions[section] = { id: "current-history", version: 7 };
    draft.extra.conditions = [
      {
        name: "Recovered condition",
        status: "active",
        sinceDate: "",
        notes: "",
      },
    ];
    const current = record();
    current.body.profile.chronicConditions = [
      { name: "Current condition", status: "active", sinceDate: "", notes: "" },
    ] as any;
    const f = await fixture(page, { draft, current });
    const selected = page.locator(`.medical-history-section-${section}`);
    await edit(selected);
    await expect(
      selected.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
    await expect(selected.locator("input").first()).toHaveValue(
      section === "allergies" ? "Old clean allergy" : "Recovered condition",
    );
    await selected.locator("summary").click();
    await expect(
      selected.getByText(
        section === "allergies" ? "Current allergy" : "Current condition",
        { exact: true },
      ),
    ).toBeVisible();
    await selected.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(selected.locator("input").first()).toHaveValue(
      section === "allergies" ? "Current allergy" : "Current condition",
    );
    await expect(f.form.locator("textarea")).toHaveValue(
      "Recovered unsaved history",
    );
    const retained = await page.evaluate(
      () =>
        (window as any).historyDrafts.current["patient|profile"].extra
          .dirtySections,
    );
    expect(retained[section]).toBeUndefined();
    expect(retained.history).toBe(true);
    expect(f.writes).toHaveLength(0);
  });
}

test("matching recovered source can save and a later server change rearms review", async ({
  page,
}) => {
  const f = await fixture(page, { draft: historyDraft(8) });
  await edit(f.form);
  const save = f.form.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await page.evaluate(
    (next) => (window as any).updateHistoryRecord(next),
    record(9),
  );
  await expect(save).toBeDisabled();
  await f.form
    .getByRole("button", { name: "I reviewed the current data and my draft" })
    .click();
  await expect(save).toBeEnabled();
  await page.evaluate(
    (next) => (window as any).updateHistoryRecord(next),
    record(10),
  );
  await expect(save).toBeDisabled();
  await expect(f.form.locator("textarea")).toHaveValue(
    "Recovered unsaved history",
  );
  expect(f.writes).toHaveLength(0);
});

test("fresh editing captures its source and saving a sibling keeps the other draft", async ({
  page,
}) => {
  const f = await fixture(page);
  await edit(f.form);
  await f.form.locator("textarea").fill("New history draft");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).historyDrafts.current["patient|profile"].extra
            .sourceVersions.history.version,
      ),
    )
    .toBe(8);
  const allergies = page.locator(".medical-history-section-allergies");
  await edit(allergies);
  await allergies.locator("input").first().fill("New allergy draft");
  await allergies.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(f.form.locator("textarea")).toHaveValue("New history draft");
  await expect(
    f.form.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await f.form.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(2);
  expect(f.writes[1].version).toBe(9);
  expect(f.writes[1].body.profile.allergies[0].name).toBe("New allergy draft");
  expect(f.writes[1].body.profile.historyAnswers.medicalHistory).toBe(
    "New history draft",
  );
});

test("source review does not bypass the independent history settings review", async ({
  page,
}) => {
  const draft = historyDraft(7);
  draft.extra.historySettingsVersion = 1;
  const f = await fixture(page, { draft });
  await edit(f.form);
  await f.form
    .getByRole("button", { name: "I reviewed the current data and my draft" })
    .click();
  await f.form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(f.form).toContainText("Medical history settings changed");
  expect(f.writes).toHaveLength(0);
  await f.form.getByRole("button", { name: "Review Current Fields" }).click();
  await f.form.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0].body.profile.historyAnswers.medicalHistory).toBe(
    "Recovered unsaved history",
  );
  expect(f.writes[0].body.profile.historySettingsVersion).toBe(2);
});
