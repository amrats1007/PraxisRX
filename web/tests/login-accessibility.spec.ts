import { expect, test, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
    import React,{useState}from'react';import{createRoot}from'react-dom/client';
    import{AppContext}from'./src/shared/ui';import{PortalEntry}from'./src/shared/portal-entry';import{Toast}from'./src/shared/toast';import{dictionary}from'./src/shared/i18n';import{setLanguage}from'./src/shared/api';
    function Fixture(){const[toast,setToast]=useState(null),[session,setSession]=useState(null),lang=document.documentElement.lang;setLanguage(lang);
      return <AppContext.Provider value={{lang,t:k=>dictionary[lang][k]||k,actor:null,online:true,refresh:0,epochs:{},accessRevision:0,changed:()=>{},notify:(message,error)=>setToast({message,error})}}>
        {session?<output aria-label="Signed in">{session.actor.id}</output>:<PortalEntry portal={location.hash.slice(1)} clinic={{nameAr:'عيادة اختبار',nameEn:'Test clinic'}} onLogin={setSession} onRegister={()=>{}}/>}
        {toast&&<Toast {...toast} onClose={()=>setToast(null)}/>}</AppContext.Provider>}
    createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(page: Page, lang: string, portal: string) {
  const requests: { path: string; body: Record<string, string> }[] = [];
  let kind = "credentials";
  let release: (() => void) | undefined;
  let gate: Promise<void> | undefined;
  const failure =
    lang === "ar"
      ? "اسم المستخدم أو كلمة المرور غير صحيحة"
      : "The username or password is incorrect";
  const unavailable =
    lang === "ar" ? "تعذر إتمام الطلب" : "The request could not be completed";
  await page.route(
    "https://login-feedback.praxisrx.invalid/**",
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (!path.startsWith("/api/v1/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><div id="root"></div></html>`,
        });
      requests.push({ path, body: route.request().postDataJSON() });
      if (gate) await gate;
      if (kind === "success")
        return route.fulfill({
          json: {
            data: { actor: { id: "signed-in-account" }, csrf: "synthetic" },
          },
        });
      return route.fulfill({
        status: kind === "credentials" ? 401 : 503,
        json: {
          error: {
            code: kind === "credentials" ? "invalid_credentials" : "internal",
            message: kind === "credentials" ? failure : unavailable,
          },
        },
      });
    },
  );
  await page.goto(`https://login-feedback.praxisrx.invalid/#${portal}`);
  await page.addScriptTag({ content: script });
  return {
    requests,
    failure,
    unavailable,
    result: (value: string) => {
      kind = value;
    },
    delay: () => {
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    release: () => {
      release?.();
      gate = undefined;
    },
  };
}

for (const lang of ["ar", "en"])
  for (const portal of ["staff", "guardian"]) {
    test(`${lang} ${portal} rejected credentials show one toast with accessible field errors that reset on correction`, async ({
      page,
    }) => {
      const f = await fixture(page, lang, portal);
      const form = page.locator(".portal-login-card form");
      const username = form.locator('[name="username"]'),
        password = form.locator('[name="password"]');
      await username.fill("synthetic.user");
      await password.fill("Wrong password");
      await password.press("Enter");
      const error = page.locator(".toast[role=alert]");
      await expect(error).toHaveText(f.failure);
      await expect(
        page.getByText(f.failure, { exact: true }).filter({ visible: true }),
      ).toHaveCount(1);
      await expect(error).toBeVisible();
      await expect(form.getByRole("alert")).toHaveCount(0);
      const id = await form.getAttribute("aria-describedby");
      expect(id).toBeTruthy();
      for (const input of [username, password]) {
        await expect(input).toHaveAttribute("aria-invalid", "true");
        await expect(input).toHaveAttribute("aria-describedby", id!);
        await expect(input).toHaveAccessibleDescription(f.failure);
      }
      await expect(username).toHaveValue("synthetic.user");
      await expect(password).toHaveValue("Wrong password");
      await page.locator(".toast-close").click();
      await password.fill("Another wrong password");
      await expect(error).toHaveCount(0);
      for (const input of [username, password]) {
        await expect(input).not.toHaveAttribute("aria-invalid", "true");
        await expect(input).not.toHaveAttribute("aria-describedby");
      }
      await expect(password).toBeFocused();
      await password.press("Enter");
      await expect(error).toHaveText(f.failure);
      await expect(form.getByRole("alert")).toHaveCount(0);
      await expect(error).toBeVisible();
      await page.locator(".toast-close").click();
      f.result("success");
      await password.fill("Correct synthetic password");
      await password.press("Enter");
      await expect(page.getByLabel("Signed in")).toHaveText(
        "signed-in-account",
      );
      expect(f.requests.map((request) => request.path)).toEqual([
        `/api/v1/${portal}/auth/login`,
        `/api/v1/${portal}/auth/login`,
        `/api/v1/${portal}/auth/login`,
      ]);
      expect(f.requests.at(-1)?.body).toEqual({
        username: "synthetic.user",
        password: "Correct synthetic password",
      });
      await expect(error).toHaveCount(0);
    });

    test(`${lang} ${portal} slow failed login cannot submit twice and server errors do not invalidate credentials`, async ({
      page,
    }) => {
      const f = await fixture(page, lang, portal);
      f.result("unavailable");
      f.delay();
      const form = page.locator(".portal-login-card form");
      await form.locator('[name="username"]').fill("synthetic.user");
      await form.locator('[name="password"]').fill("Synthetic password");
      const submit = form.locator('[type="submit"]');
      await submit.click();
      await expect(submit).toBeDisabled();
      await form.evaluate((node) => {
        (node as HTMLFormElement).requestSubmit();
      });
      await expect.poll(() => f.requests.length).toBe(1);
      f.release();
      const error = page.locator(".toast[role=alert]");
      await expect(error).toHaveText(f.unavailable);
      await expect(form.getByRole("alert")).toHaveCount(0);
      await expect(error).toBeVisible();
      for (const name of ["username", "password"])
        await expect(form.locator(`[name="${name}"]`)).not.toHaveAttribute(
          "aria-invalid",
          "true",
        );
      expect(f.requests).toHaveLength(1);
      await expect(submit).toBeEnabled();
    });
  }
