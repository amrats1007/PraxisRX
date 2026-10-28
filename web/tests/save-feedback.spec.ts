import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });

type View = "intake" | "message" | "conversation";

async function feedbackFixture(page: Page, view: View, lang: "ar" | "en") {
  const thread = {
    id: "thread",
    patientId: "child",
    guardianId: "guardian",
    title: "Synthetic family conversation",
    members: [],
  };
  const requests: { key?: string; body: unknown }[] = [];
  const releases: (() => Promise<void>)[] = [];
  const path = {
    intake: "/staff/save-feedback",
    message: "/staff/chat/thread/messages",
    conversation: "/staff/chat",
  }[view];
  let messageBody = "";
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
        messageBody = body.body || "";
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
                : {
                    data:
                      view === "conversation"
                        ? thread
                        : { ...thread, id: "message", version: 2 },
                  },
          });
        };
        finish = respond;
        releases.push(() => respond(200));
        return;
      }
      let data: unknown = [];
      if (endpoint === "/staff/chat/recipients")
        data = [
          {
            id: "guardian",
            patientId: "child",
            name: "Synthetic guardian",
            relationship: "parent",
          },
        ];
      else if (endpoint === "/staff/chat/thread") data = thread;
      else if (endpoint === "/staff/chat/thread/messages")
        data = [{ id: "message", body: messageBody }];
      await route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://save-feedback.praxisrx.invalid/");
  const code = buildSync({
    stdin: {
      contents: `
        import React, {useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {AppContext, Field} from './src/ui';
        import {dictionary} from './src/i18n';
        import {setLanguage} from './src/api';
        import {PreparationForm} from './src/visit-preparation-form';
        import {FamilyMessageComposer} from './src/family-message-composer';
        import {FamilyMessages} from './src/family-messages';
        const lang=${JSON.stringify(lang)}, view=${JSON.stringify(view)};
        setLanguage(lang);
        const receptionDrafts={current:{}}, drafts={current:{}};
        function Fixture(){
          const [refresh,setRefresh]=useState(0);
          window.refreshSaveFeedback=()=>setRefresh(n=>n+1);
          const app={lang,t:k=>dictionary[lang][k]||k,actor:{id:'owner',portal:'staff',permissions:['*'],applicationLevels:{intake:3,chat:3}},
            online:true,refresh,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts,drafts,
            workflowContext:{patientId:'child',patientName:'Synthetic child'},changed:()=>setRefresh(n=>n+1),notify:()=>{}};
          return <AppContext.Provider value={app}>{view==='intake'?
            <PreparationForm draftKey="feedback" stage="visit.intake" section="intake" path="/staff/save-feedback"
              label={lang==='ar'?'حفظ':'Save'} body={v=>v}>
              <Field name="chiefComplaint" label="Synthetic complaint"/>
            </PreparationForm>:
            view==='message'?<FamilyMessageComposer thread={${JSON.stringify(thread)}}/>:<FamilyMessages clinic={{}}/>}
          </AppContext.Provider>;
        }
        createRoot(document.getElementById('root')).render(<Fixture/>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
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
  for (const view of ["intake", "message", "conversation"] as const)
    test(`${lang} ${view} shows retry only after an uncertain result and retains the original request`, async ({
      page,
    }) => {
      const fixture = await feedbackFixture(page, view, lang);
      const ar = lang === "ar";
      const label = {
        intake: ar ? "حفظ" : "Save",
        message: ar ? "إرسال الرسالة بعد المراجعة" : "Send reviewed message",
        conversation: ar
          ? "إنشاء المحادثة بعد المراجعة"
          : "Create reviewed conversation",
      }[view];
      const retry = page.getByRole("button", {
        name: ar ? /^إعادة/ : /^Retry/,
      });
      try {
        if (view === "conversation") {
          await page
            .getByRole("combobox", {
              name: ar ? "جهة اتصال أسرة متحققة" : "Verified family recipient",
            })
            .selectOption("guardian");
          await page
            .getByLabel(ar ? "عنوان المحادثة" : "Conversation title")
            .fill("Synthetic appointment");
        } else {
          await page
            .locator(view === "message" ? "textarea" : "input")
            .fill("Synthetic complaint or message");
        }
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
