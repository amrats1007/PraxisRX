import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
const page = await context.newPage();
await page.goto(base + "/staff", { waitUntil: "networkidle" });
await page.locator('input[name="username"]').fill("audit.doctor");
await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
await page.locator('input[name="password"]').press("Enter");
await page.waitForTimeout(2200);
const out = await page.evaluate(async () => {
  const vid = "01a1b632-1e52-7a08-b6e3-8c212c36d17e";
  const prep = await fetch("/api/v1/staff/reception/visits/" + vid + "/preparation", { credentials: "same-origin" });
  const day = await fetch("/api/v1/staff/reception/day", { credentials: "same-origin" }).then((r) => r.json());
  return { prepStatus: prep.status, prepBody: await prep.json().catch(() => null), room: day?.data?.room, rows: day?.data?.rows?.slice?.(0, 2), counts: day?.data?.counts };
});
console.log(JSON.stringify(out, null, 2).slice(0, 8000));
await browser.close();
