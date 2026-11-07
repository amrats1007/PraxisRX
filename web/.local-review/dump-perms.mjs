import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();
const out = {};
for (const user of ["audit.doctor", "audit.assistant"]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + "/staff", { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill(user);
  await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(2000);
  const me = await page.evaluate(async () => {
    const r = await fetch("/api/v1/staff/auth/me", { credentials: "same-origin" });
    return r.json();
  });
  out[user] = me.data.actor.permissions;
  await context.close();
}
await writeFile("../.local/ui-ux-review-20261107/effective-permissions.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await browser.close();
