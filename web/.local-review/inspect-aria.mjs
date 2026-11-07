import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();

async function newCtx(user) {
  const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
  await context.addInitScript(() => {
    localStorage.setItem("praxisrx-language", "ar");
    localStorage.setItem("praxisrx-theme", "light");
  });
  const page = await context.newPage();
  await page.goto(base + "/staff", { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill(user);
  await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(2200);
  return { context, page };
}

async function dump(page, label) {
  await page.waitForTimeout(1200);
  const rows = await page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    return [...document.querySelectorAll("button")]
      .filter(visible)
      .filter((el) => !(el.innerText || "").trim() && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby") && !el.getAttribute("title"))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          cls: el.className,
          html: el.outerHTML.slice(0, 500),
          parent: el.parentElement?.outerHTML.slice(0, 700),
          box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        };
      });
  });
  console.log("=== " + label + " ===");
  console.log(JSON.stringify(rows, null, 2));
}

{
  const { context, page } = await newCtx("audit.admin");
  await page.goto(base + "/staff/admin/report-visits", { waitUntil: "networkidle" });
  await dump(page, "report-visits");
  await context.close();
}

{
  const { context, page } = await newCtx("audit.guardian");
  await page.goto(base + "/guardian/children", { waitUntil: "networkidle" });
  await dump(page, "guardian-children");
  await context.close();
}

await browser.close();
