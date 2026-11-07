import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();

async function login(user, path = "/staff") {
  const context = await browser.newContext({ viewport: { width: 1536, height: 960 }, locale: "ar-EG" });
  const page = await context.newPage();
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill(user);
  await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
  await page.getByRole("button", { name: "تسجيل الدخول" }).or(page.getByRole("button", { name: "دخول" })).first().click();
  await page.waitForTimeout(2000);
  return { context, page };
}

for (const user of ["audit.assistant", "audit.doctor"]) {
  const { context, page } = await login(user);
  console.log("\n=== " + user + " url=" + page.url());
  console.log((await page.locator("body").innerText()).slice(0, 1400));
  const buttons = await page.locator("button").evaluateAll((els) =>
    els
      .filter((e) => e.getClientRects().length)
      .map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim())
      .filter(Boolean),
  );
  console.log("buttons:", JSON.stringify(buttons));
  const links = await page.locator("a").evaluateAll((els) => els.map((e) => (e.innerText || "").trim()).filter(Boolean));
  console.log("links:", JSON.stringify(links));
  if (user === "audit.doctor") {
    await page.goto(base + "/staff/clinical", { waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    console.log("\n=== doctor clinical");
    console.log((await page.locator("body").innerText()).slice(0, 1800));
    const tabs = await page.locator('[aria-pressed]').evaluateAll((els) => els.map((e) => e.innerText.trim()));
    console.log("tabs:", JSON.stringify(tabs));
  }
  await context.close();
}
await browser.close();
