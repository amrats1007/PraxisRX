import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
const page = await context.newPage();
const fails = [];
page.on("response", (r) => { if (r.status() >= 400) fails.push(r.status() + " " + r.url()); });
await page.goto(base + "/staff", { waitUntil: "networkidle" });
await page.locator('input[name="username"]').fill("audit.doctor");
await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
await page.locator('input[name="password"]').press("Enter");
await page.waitForTimeout(2200);
const me = await page.evaluate(async () => {
  const r = await fetch("/api/v1/staff/auth/me", { credentials: "same-origin" });
  return { status: r.status, body: await r.json().catch(() => null) };
});
console.log("ME", JSON.stringify(me, null, 2));
console.log("FAILS-SO-FAR", fails);
await page.goto(base + "/staff/clinical", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
console.log("FAILS-CLINICAL", fails);
const body = await page.locator("body").innerText();
console.log("BODY-SNIPPET", body.slice(0, 1500));
await browser.close();
