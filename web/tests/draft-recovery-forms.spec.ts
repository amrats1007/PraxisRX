import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { openApplicationStates } from "./helpers/application-access-fixture";

const script = build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import React from 'react';import{createRoot}from'react-dom/client';
import{RecordComposer}from'./src/clinical/clinical';import{ProfileForm}from'./src/clinical/clinical-history';
import{RegistrationDialog}from'./src/registration/registration-dialog';
import{DraftRecovery}from'./src/drafts/draft-recovery';import{AppContext}from'./src/shared/ui';
import{dictionary}from'./src/shared/i18n';
import{setCSRF,setLanguage}from'./src/shared/api';import{storedDrafts}from'./src/drafts/draft-recovery-store';
const clinical={current:{}},reception={current:{}};const actor={id:'owner',portal:'staff',permissions:['*']};
const context={actor,lang:'en',t:k=>dictionary.en[k]||k,activeWorkspaceRole:'doctor',online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:clinical,receptionDrafts:reception,notify:()=>{},changed:()=>{}};
setCSRF('test');setLanguage('en');Object.assign(window,{clinical,reception,storedDrafts});
const kind=document.body.dataset.kind;
createRoot(document.getElementById('root')).render(<AppContext.Provider value={context}>
<DraftRecovery actor={actor} lang="en" clinical={clinical} reception={reception} notify={()=>{}}/>
{kind==='profile'?<ProfileForm patientId="patient" profile={{allergyAssessment:'unknown',conditionAssessment:'unknown'}} definitions={[]} settingsVersion={1} onReloadSettings={()=>{}}/>
:kind==='arrival'?<RegistrationDialog clinic={{visitTypes:[{id:'exam',nameEn:'Examination',enabled:true,priceMinor:2500}],vitalFields:[]}} appointment={{id:'appointment',patientId:'patient',patientName:'Synthetic child',patientNumber:1,version:3,visitType:'exam',priority:'normal',status:'booked',startAt:'2030-01-14T10:00:00Z',source:'staff',paymentMode:'cash',doctorNote:'Already saved note'}} initialMode="arrival" onClose={()=>{}} onSaved={()=>{}}/>
:<RecordComposer patientId="patient" visitId="visit" kind="followup" followupVisitTypes={[{id:'followup',nameEn:'Follow-up',enabled:true,doctorFollowup:true}]} source={{id:'followup-record',version:2,body:{type:'followup',timeframe:'Next week',notes:'Already saved'}}}/>}
</AppContext.Provider>);`,
  },
  plugins: [
    {
      name: "expose-form-for-test",
      setup(builder) {
        builder.onLoad(
          { filter: /[\\/]clinical(?:-history)?\.tsx$/ },
          (args) => ({
            contents:
              readFileSync(args.path, "utf8") +
              (args.path.endsWith("clinical-history.tsx")
                ? "\nexport { ProfileForm };"
                : "\nexport { RecordComposer };"),
            loader: "tsx",
          }),
        );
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

async function openForm(page: Page, kind: string) {
  await page.route("http://127.0.0.1:39873/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<body data-kind="${kind}"><div id="root"></div></body>`,
    }),
  );
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: {
        data: route.request().url().endsWith("/staff/drafts/key")
          ? {
              version: 1,
              userId: "owner",
              keyId: "abcdefghijklmnop",
              key: Buffer.alloc(32, 7).toString("base64url"),
            }
          : route.request().url().includes("/staff/application-access")
            ? openApplicationStates(["*"])
            : [],
      },
    }),
  );
  await page.goto("http://127.0.0.1:39873/");
  await page.addScriptTag({ content: await script });
  await expect(
    kind === "arrival"
      ? page.getByRole("dialog")
      : page.locator("form").first(),
  ).toBeVisible();
}

for (const kind of ["profile", "followup", "arrival"]) {
  test(`opening the saved ${kind} form does not create a recoverable draft`, async ({
    page,
  }) => {
    await openForm(page, kind);
    await page.waitForTimeout(1300);
    expect(
      await page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    ).toBe(0);
    await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
  });
}

test("clearing saved follow-up notes is protected and cancelling removes the draft", async ({
  page,
}) => {
  await openForm(page, "followup");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[name="followupNotes"]').fill("");
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(1);
  expect(
    await page.evaluate(
      () =>
        (window as any).clinical.current[
          "patient|visit|followup|followup-record"
        ].fields.followupNotes,
    ),
  ).toBe("");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await page.evaluate(() => (window as any).clinical.current)).toEqual(
    {},
  );
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(0);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});

test("clearing a booked arrival note is retained as a real draft", async ({
  page,
}) => {
  await openForm(page, "arrival");
  await page.getByLabel("Note to Doctor", { exact: true }).fill("");
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await (window as any).storedDrafts("owner")).length,
      ),
    )
    .toBe(1);
  expect(
    await page.evaluate(
      () =>
        (window as any).reception.current[
          "registration:appointment:appointment"
        ].versions["dirty:arrival"],
    ),
  ).toBe(1);
  await expect(page.locator(".draft-recovery-notice")).toHaveCount(0);
});
