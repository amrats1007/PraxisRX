import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });

const requestId = "01a1368f-1b5f-7be3-94ce-4609194d55b9";
const messages = {
  ar: {
    forbidden: "ليس لديك تصريح لتنفيذ هذا الإجراء",
    invalid_credentials: "اسم المستخدم أو كلمة المرور غير صحيحة",
    conflict: "تم تغيير البيانات؛ حدّث الصفحة وحاول مجدداً",
    not_found: "العنصر غير متاح",
    internal: "تعذر إتمام الطلب",
    invalid_input: "راجع البيانات المطلوبة والمحاولة مرة أخرى",
  },
  en: {
    forbidden: "You do not have permission for this action",
    invalid_credentials: "The username or password is incorrect",
    conflict: "The data changed; refresh and try again",
    not_found: "The item is unavailable",
    internal: "The request could not be completed",
    invalid_input: "Check the required information and try again",
  },
};

const bundle = buildSync({
  stdin: {
    contents: `import React from "react"; import { createRoot } from "react-dom/client";
      import { api, download, preview, ApiError, setLanguage } from "./src/shared/api";
      import { AppContext, CommandForm, Action, State, useResource } from "./src/shared/ui";
      import { PortalEntry } from "./src/shared/portal-entry"; import { dictionary } from "./src/shared/i18n";
      const lang=document.documentElement.lang; setLanguage(lang);
      window.messageAPI={api,download,preview,ApiError};
      const notify=(message,error=false)=>{const output=document.createElement("p"); output.setAttribute("role",error?"alert":"status");output.textContent=message;document.getElementById("notifications").append(output);};
      const context={lang,t:key=>dictionary[lang][key]||key,actor:{id:"synthetic",portal:"staff",permissions:["*"]},online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},changed:()=>{},notify};
      function LoadFailure(){const resource=useResource("/message-errors/not_found");return <State resource={resource}/>;}
      createRoot(document.getElementById("root")).render(<AppContext.Provider value={context}>
        <section id="login"><PortalEntry portal="staff" clinic={{nameAr:"عيادة اختبار",nameEn:"Test clinic"}} onLogin={()=>{}} onRegister={()=>{}}/></section>
        <section id="command"><CommandForm submitLabel="Submit fixture" onSubmit={()=>api("/message-errors/forbidden","POST",{})}/></section>
        <section id="action"><Action path="/message-errors/conflict">Action fixture</Action></section>
        <section id="load"><LoadFailure/></section>
        <button onClick={()=>download("/message-errors/internal","fixture.pdf").catch(error=>notify(error.message,true))}>Download fixture</button>
        <button onClick={()=>preview("/message-errors/invalid_input",{}).catch(error=>notify(error.message,true))}>Preview fixture</button>
      </AppContext.Provider>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
});

async function fixture(page: Page, lang: "ar" | "en") {
  await page.route("https://messages.praxisrx.invalid/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith("/api/v1/")) {
      await route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div><div id="notifications"></div></body></html>`,
      });
      return;
    }
    const code = path.endsWith("/login")
      ? "invalid_credentials"
      : path.split("/").at(-1)!;
    const message =
      messages[lang][code as keyof typeof messages.en] ||
      (lang === "ar" ? "رسالة توضيحية" : "Readable message");
    await route.fulfill({
      status: 403,
      json: { error: { code, message, requestId } },
    });
  });
  await page.goto("https://messages.praxisrx.invalid/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} preview handles empty and non-JSON error responses without exposing parser errors`, async ({
    page,
  }) => {
    await fixture(page, lang);
    await page.route("**/api/v1/preview-response/**", async (route) => {
      const kind = route.request().url().split("/").at(-1);
      await route.fulfill({
        status: kind === "empty" ? 500 : 502,
        contentType: kind === "html" ? "text/html" : "application/json",
        headers: { "X-Request-ID": requestId },
        body:
          kind === "empty"
            ? ""
            : kind === "html"
              ? "<h1>Temporary proxy failure</h1>"
              : "null",
      });
    });
    const outcomes = await page.evaluate(async () => {
      const results = [];
      for (const kind of ["empty", "html", "null"]) {
        try {
          await (window as any).messageAPI.preview(
            "/preview-response/" + kind,
            {},
          );
        } catch (error) {
          const actual = error as any;
          results.push({
            code: actual.code,
            message: actual.message,
            httpStatus: actual.httpStatus,
            requestId: actual.requestId,
          });
        }
      }
      return results;
    });
    expect(outcomes).toHaveLength(3);
    for (const [index, outcome] of outcomes.entries()) {
      expect(outcome).toEqual({
        code: "preview_failed",
        message:
          lang === "ar"
            ? "تعذر تجهيز معاينة الطباعة. تحقق من الاتصال ثم أعد المحاولة."
            : "Could not prepare the print preview. Check the connection and try again.",
        httpStatus: index === 0 ? 500 : 502,
        requestId,
      });
    }
  });

  test(`${lang} preview reports interrupted connections with a readable localized error`, async ({
    page,
  }) => {
    await fixture(page, lang);
    await page.route("**/api/v1/preview-connection", (route) =>
      route.abort("connectionfailed"),
    );
    const outcome = await page.evaluate(async () => {
      try {
        await (window as any).messageAPI.preview("/preview-connection", {});
      } catch (error) {
        const actual = error as any;
        return { code: actual.code, message: actual.message };
      }
    });
    expect(outcome).toEqual({
      code: "disconnected",
      message:
        lang === "ar"
          ? "تعذر تجهيز معاينة الطباعة. تحقق من الاتصال ثم أعد المحاولة."
          : "Could not prepare the print preview. Check the connection and try again.",
    });
  });

  test(`${lang} API errors contain only the supplied message across all request helpers`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const outcomes = await page.evaluate(
      async ({ lang, messages, requestId }) => {
        const { api, download, preview, ApiError } = (window as any).messageAPI;
        const codes = [
          "forbidden",
          "invalid_credentials",
          "unauthorized",
          "conflict",
          "not_found",
          "internal",
          "invalid_input",
          "password_strength",
          "policy_acknowledgement_required",
          "storage_unavailable",
          "attachment_type",
          "future_error",
        ];
        const results = [];
        for (const code of codes) {
          const message =
            messages[lang][code as keyof typeof messages.en] ||
            (lang === "ar" ? "رسالة توضيحية" : "Readable message");
          const direct = new ApiError(code, message, requestId);
          results.push({
            helper: "constructor",
            code: direct.code,
            message: direct.message,
            requestId: direct.requestId,
            expected: message,
          });
          for (const helper of [
            "api",
            "upload",
            "download",
            "preview",
          ] as const) {
            try {
              const path = "/message-errors/" + code;
              if (helper === "api") await api(path);
              else if (helper === "upload") {
                const body = new FormData();
                body.append("file", new Blob(["synthetic"]), "fixture.txt");
                await api(path, "POST", body);
              } else if (helper === "download")
                await download(path, "fixture.pdf");
              else await preview(path, {});
              throw new Error("Expected rejected response");
            } catch (error) {
              const actual = error as any;
              results.push({
                helper,
                code: actual.code,
                message: actual.message,
                requestId: actual.requestId,
                expected: message,
              });
            }
          }
        }
        const noReference = new ApiError(
          "internal",
          "Message without reference",
        );
        return {
          results,
          noReference: {
            message: noReference.message,
            requestId: noReference.requestId,
          },
        };
      },
      { lang, messages, requestId },
    );
    expect(outcomes.results).toHaveLength(60);
    for (const outcome of outcomes.results) {
      expect(outcome.message, `${outcome.helper}: ${outcome.code}`).toBe(
        outcome.expected,
      );
      expect(outcome.message).not.toContain(requestId);
      expect(outcome.requestId).toBe(requestId);
    }
    expect(outcomes.noReference).toEqual({
      message: "Message without reference",
      requestId: undefined,
    });
  });

  test(`${lang} login, forms, actions, loading, download and preview show no request identifier`, async ({
    page,
  }) => {
    await fixture(page, lang);
    await expect(page.locator("#load .state.error span")).toHaveText(
      messages[lang].not_found,
    );
    await page
      .locator('#login input[name="username"]')
      .fill("synthetic-account");
    await page
      .locator('#login input[name="password"]')
      .fill("Synthetic-password-123");
    await page.locator('#login button[type="submit"]').click();
    const notifications = page.locator('#notifications [role="alert"]');
    await expect(notifications).toHaveText(
      messages[lang].invalid_credentials,
    );
    await expect(page.locator("#login").getByRole("alert")).toHaveCount(0);
    for (const [button, code] of [
      ["Submit fixture", "forbidden"],
      ["Action fixture", "conflict"],
      ["Download fixture", "internal"],
      ["Preview fixture", "invalid_input"],
    ] as const) {
      await page.getByRole("button", { name: button, exact: true }).click();
      await expect(notifications.last()).toHaveText(messages[lang][code]);
    }
    await expect(notifications).toHaveCount(5);
    await expect(page.locator("body")).not.toContainText(requestId);
  });
}
