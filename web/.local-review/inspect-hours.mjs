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
const items = await page.evaluate(() => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  let el;
  while ((el = walker.nextNode())) {
    const text = (el.innerText || "").trim().replace(/\s+/g, " ");
    if (text === "ساعات العمل") {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) out.push({ tag: el.tagName, cls: el.className, role: el.getAttribute("role"), parent: el.parentElement?.tagName + "." + el.parentElement?.className, html: el.outerHTML.slice(0, 300), box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
    }
  }
  return out.slice(0, 10);
});
console.log(JSON.stringify(items, null, 2));
await browser.close();
