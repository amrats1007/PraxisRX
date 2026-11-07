import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const browser = await chromium.launch();

async function login(user) {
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

// ---- Unsaved settings guard ----
{
  const { context, page } = await login("audit.admin");
  await page.goto(base + "/staff/admin/clinic?section=identity", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const edit = page.getByRole("button", { name: "تعديل", exact: true }).first();
  const editVisible = await edit.isVisible().catch(() => false);
  if (editVisible) await edit.click();
  await page.waitForTimeout(500);
  const nameField = page.locator('input[name="nameAr"]').first();
  const fieldVisible = await nameField.isVisible().catch(() => false);
  let dirty = null;
  if (fieldVisible) {
    const before = await nameField.inputValue();
    await nameField.click();
    await nameField.fill(before + " — اختبار");
    dirty = await page.evaluate(() => {
      const form = document.querySelector('form[data-unsaved]');
      return form ? form.getAttribute("data-unsaved") : null;
    });
    console.log("dirty-state", dirty);
  }
  let dialogMessage = null;
  let dialogSeen = false;
  page.once("dialog", async (dialog) => {
    dialogSeen = true;
    dialogMessage = dialog.message();
    await dialog.dismiss();
  });
  const hours = page.getByRole("button", { name: "الإدارة", exact: true }).first();
  const hoursVisible = await hours.isVisible().catch(() => false);
  console.log("hours-visible", hoursVisible, "edit-visible", editVisible, "field-visible", fieldVisible);
  if (hoursVisible) await hours.click();
  await page.waitForTimeout(1200);
  console.log("unsaved-guard", JSON.stringify({ dialogSeen, dialogMessage, url: page.url(), value: fieldVisible ? await nameField.inputValue().catch(() => null) : null }));

  // Accept path
  let acceptMessage = null;
  page.once("dialog", async (dialog) => { acceptMessage = dialog.message(); await dialog.accept(); });
  await hours.click();
  await page.waitForTimeout(1200);
  console.log("unsaved-guard-accept", JSON.stringify({ acceptMessage, url: page.url() }));
  await context.close();
}

// ---- Registration modal focus ----
{
  const { context, page } = await login("audit.assistant");
  await page.goto(base + "/staff/reception", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const trigger = page.getByRole("button", { name: "مريض جديد", exact: true }).first();
  const trigVisible = await trigger.isVisible().catch(() => false);
  console.log("registration-trigger", trigVisible);
  const out = { opened: false };
  if (trigVisible) {
    await trigger.click();
    await page.waitForTimeout(900);
    const dialog = page.locator("dialog[open]").first();
    out.opened = await dialog.isVisible().catch(() => false);
    if (out.opened) {
      out.title = (await dialog.locator("h1,h2,h3").first().innerText().catch(() => "")).trim();
      out.initialFocus = await page.evaluate(() => {
        const el = document.activeElement;
        return { tag: el?.tagName, name: el?.getAttribute("name"), aria: el?.getAttribute("aria-label"), text: (el?.innerText || "").trim().slice(0, 40), placeholder: el?.getAttribute("placeholder") };
      });
      out.tabStops = [];
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Tab");
        out.tabStops.push(await page.evaluate(() => {
          const el = document.activeElement;
          return { tag: el?.tagName, name: el?.getAttribute("name"), text: (el?.innerText || "").trim().slice(0, 30), inside: !!el?.closest("dialog[open]") };
        }));
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      out.closedByEscape = !(await dialog.isVisible().catch(() => false));
      out.focusAfterClose = await page.evaluate(() => {
        const el = document.activeElement;
        return { tag: el?.tagName, text: (el?.innerText || "").trim().slice(0, 40), aria: el?.getAttribute("aria-label") };
      });
      out.closeButtonLabel = await dialog.getByRole("button", { name: /إغلاق|close/i }).count().catch(() => 0);
    }
  }
  console.log("registration-dialog", JSON.stringify(out, null, 2));
  await context.close();
}

await browser.close();
