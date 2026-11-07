import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
await context.addInitScript(() => {
  localStorage.setItem("praxisrx-language", "ar");
  localStorage.setItem("praxisrx-theme", "light");
});
const page = await context.newPage();
const fails = [];
page.on("response", (r) => { if (r.status() >= 400) fails.push({ status: r.status(), url: r.url() }); });
await page.goto(base + "/staff", { waitUntil: "networkidle" });
await page.locator('input[name="username"]').fill("audit.doctor");
await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
await page.locator('input[name="password"]').press("Enter");
await page.waitForTimeout(2200);
await page.goto(base + "/staff/clinical", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
const tabs = page.locator(".clinical-workflow-tabs button");
const n = await tabs.count();
console.log("tabs", n);
for (let i = 0; i < n; i++) {
  const tab = tabs.nth(i);
  const label = (await tab.innerText()).trim().replace(/\s+/g, " ");
  fails.length = 0;
  await tab.click();
  await page.waitForTimeout(900);
  const alerts = await page.evaluate(() => [...document.querySelectorAll('[role="alert"], .alert, .error, [data-error]')].map((el) => (el.innerText || "").trim().replace(/\s+/g, " ")).filter(Boolean).slice(0, 5));
  const permissionText = await page.evaluate(() => document.body.innerText.includes("ليس لديك تصريح"));
  console.log(JSON.stringify({ i, label, fails, permissionText, alerts }));
}
await browser.close();
