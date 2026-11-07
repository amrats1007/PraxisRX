import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
const page = await context.newPage();
await page.goto(base + "/staff", { waitUntil: "networkidle" });
await page.locator('input[name="username"]').fill("audit.admin");
await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
await page.locator('input[name="password"]').press("Enter");
await page.waitForTimeout(2200);
await page.goto(base + "/staff/admin/clinic?section=identity", { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const items = await page.evaluate(() =>
  [...document.querySelectorAll("button, a")].filter((el) => {
    const t = (el.innerText || "").trim();
    const r = el.getBoundingClientRect();
    return r.width && r.height && (t === "الإدارة" || t.includes("العودة إلى الرئيسية") || t.includes("بيانات العيادة"));
  }).map((el) => ({ tag: el.tagName, text: (el.innerText || "").trim().replace(/\s+/g, " "), cls: el.className, box: (() => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })() }))
);
console.log(JSON.stringify(items, null, 2));
await browser.close();
