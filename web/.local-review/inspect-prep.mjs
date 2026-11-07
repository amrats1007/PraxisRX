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
  const list = await fetch("/api/v1/staff/reception/day", { credentials: "same-origin" });
  const day = await list.json().catch(() => null);
  const room = day?.data?.room || day?.data?.inRoom || [];
  const visit = room[0] || day?.data?.visits?.[0];
  const vid = visit?.id || visit?.visitId;
  if (!vid) return { dayStatus: list.status, sample: JSON.parse(JSON.stringify(day)).slice?.(0, 100) ?? null, keys: day && Object.keys(day.data || {}) };
  const prep = await fetch("/api/v1/staff/reception/visits/" + vid + "/preparation", { credentials: "same-origin" });
  return { vid, prepStatus: prep.status, prepBody: await prep.json().catch(() => null) };
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
