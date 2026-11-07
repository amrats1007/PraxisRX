import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const base = "http://127.0.0.1:18087";
const out = "../.local/ui-ux-review-20261107/screenshots";
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1536, height: 960 },
  locale: "ar-EG",
});
const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push("console: " + msg.text());
});
page.on("pageerror", (err) => errors.push("pageerror: " + err.message));
page.on("response", (res) => {
  if (res.status() >= 500) errors.push(`http ${res.status()} ${res.url()}`);
});

await page.goto(base + "/staff", { waitUntil: "networkidle" });
await page.screenshot({ path: `${out}/00-login-ar.png`, fullPage: true });
console.log("title:", await page.title());
console.log("body:", (await page.locator("body").innerText()).slice(0, 800));
const inputs = await page.locator("input").evaluateAll((els) =>
  els.map((e) => ({ name: e.name, type: e.type, placeholder: e.placeholder })),
);
console.log("inputs:", JSON.stringify(inputs));

await page.getByLabel("اسم المستخدم").fill("audit.admin").catch(async () => {
  await page.locator('input[name="username"]').fill("audit.admin");
});
await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
await page.getByRole("button", { name: "دخول" }).click();
await page.waitForTimeout(2500);
console.log("after login url:", page.url());
console.log("after login body:", (await page.locator("body").innerText()).slice(0, 1500));
await page.screenshot({ path: `${out}/01-admin-home-ar.png`, fullPage: true });
console.log("errors:", JSON.stringify(errors, null, 2));
await browser.close();
