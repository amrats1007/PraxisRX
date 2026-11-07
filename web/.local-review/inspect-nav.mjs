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
  [...document.querySelectorAll("nav a, nav button, aside a, aside button, [class*=sidebar] a, [class*=sidebar] button")]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height; })
    .map((el) => ({ tag: el.tagName, text: (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 60), href: el.getAttribute("href"), cls: el.className, aria: el.getAttribute("aria-label") }))
    .slice(0, 80)
);
console.log(JSON.stringify(items, null, 2));
await browser.close();
