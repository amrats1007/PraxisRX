import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });

async function feedbackFixture(page: Page, lang: "ar" | "en") {
  const requests: { key?: string; body: unknown }[] = [];
  const releases: (() => Promise<void>)[] = [];
  const path = "/staff/save-feedback";
  let finish: (status: number) => Promise<void> = async () => {};
  await page.route(
    "https://save-feedback.praxisrx.invalid/**",
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (!url.pathname.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: '<html><body><div id="root"></div></body></html>',
        });
      const endpoint = url.pathname.replace("/api/v1", "");
      if (request.method() === "POST" && endpoint === path) {
        const body = request.postDataJSON();
        requests.push({ key: request.headers()["idempotency-key"], body });
        let released = false;
        const respond = async (status: number) => {
          if (released) return;
          released = true;
          await route.fulfill({
            status,
            json:
              status >= 400
                ? {
                    error: {
                      code: "save_failed",
                      message: "Synthetic save failed",
                    },
                  }
                : { data: { id: "saved-intake", version: 2 } },
          });
        };
        finish = respond;
        releases.push(() => respond(200));
        return;
      }
      await route.fulfill({ json: { data: [] } });
    },
  );
  await page.goto("https://save-feedback.praxisrx.invalid/");
  const code = buildSync({
    stdin: {
      contents: `
        import React, {useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {AppContext, Field} from './src/shared/ui';
        import {dictionary} from './src/shared/i18n';
        import {setLanguage} from './src/shared/api';
        import {PreparationForm} from './src/visits/visit-preparation-form';
        const lang=${JSON.stringify(lang)};
        setLanguage(lang);
        const receptionDrafts={current:{}}, drafts={current:{}};
        function Fixture(){
          const [refresh,setRefresh]=useState(0);
          window.refreshSaveFeedback=()=>setRefresh(n=>n+1);
          const app={lang,t:k=>dictionary[lang][k]||k,actor:{id:'owner',portal:'staff',permissions:['*'],applicationLevels:{intake:3}},
            online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts,drafts,
            workflowContext:{patientId:'child',patientName:'Synthetic child'},changed:()=>setRefresh(n=>n+1),notify:()=>{}};
          return <AppContext.Provider value={app}>
            <PreparationForm draftKey="feedback" stage="visit.intake" section="intake" path="/staff/save-feedback"
              label={lang==='ar'?'حفظ':'Save'} body={v=>v}>
              <Field name="chiefComplaint" label="Synthetic complaint"/>
            </PreparationForm>
          </AppContext.Provider>;
        }
        createRoot(document.getElementById('root')).render(<Fixture/>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    alias: sourceAliases,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    write: false,
  }).outputFiles[0].text;
  await page.addScriptTag({ content: code });
  return {
    requests,
    finish: (status: number) => finish(status),
    cleanup: () => Promise.all(releases.map((release) => release())),
  };
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} intake shows retry only after an uncertain result and retains the original request`, async ({
    page,
  }) => {
    const fixture = await feedbackFixture(page, lang);
    const ar = lang === "ar";
    const label = ar ? "حفظ" : "Save";
    const retry = page.getByRole("button", {
      name: ar ? /^إعادة/ : /^Retry/,
    });
    try {
      await page.locator("input").fill("Synthetic complaint");
      await page.getByRole("button", { name: label, exact: true }).click();
      await expect.poll(() => fixture.requests.length).toBe(1);
      await page.evaluate(() => (window as any).refreshSaveFeedback());
      await expect(retry).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: label, exact: true }),
      ).toBeDisabled();
      await fixture.finish(500);
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect.poll(() => fixture.requests.length).toBe(2);
      await page.evaluate(() => (window as any).refreshSaveFeedback());
      await expect(retry).toHaveCount(0);
      expect(fixture.requests[0].key).toBeTruthy();
      expect(fixture.requests[1]).toEqual(fixture.requests[0]);
      await fixture.finish(200);
      await expect(page.getByRole("alert")).toHaveCount(0);
      await expect(retry).toHaveCount(0);
    } finally {
      await fixture.cleanup();
    }
  });
