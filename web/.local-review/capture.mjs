import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";

const base = "http://127.0.0.1:18087";
const root = "../.local/ui-ux-review-20261107";
const out = `${root}/screenshots`;
await mkdir(out, { recursive: true });
const results = { pages: [], notes: {}, generatedAt: new Date().toISOString() };
const browser = await chromium.launch();

const adminApps = [
  "clinic", "hours", "visit-types", "daily-capacity", "registration-sources",
  "payment-methods", "portal-capacity", "team", "administrators", "security",
  "roles", "vitals", "growth-standards", "medications", "examination",
  "medical-history", "vaccinations", "diagnoses", "investigations",
  "print-templates", "notifications", "policies", "collections",
  "report-visits", "report-queue", "report-clinical", "backups-local",
  "backups-cloud", "recovery-package", "backup-export", "system-health",
];

function attach(page, bucket) {
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/401 \(Unauthorized\)/.test(msg.text()))
      bucket.push("console: " + msg.text());
  });
  page.on("pageerror", (err) => bucket.push("pageerror: " + err.message));
  page.on("response", (res) => {
    if (res.status() >= 500) bucket.push(`http ${res.status()} ${res.url()}`);
  });
}

async function contextFor({ lang = "ar", dark = false, width = 1536, height = 960 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: lang === "ar" ? "ar-EG" : "en-US",
  });
  await context.addInitScript(
    ([language, theme]) => {
      localStorage.setItem("praxisrx-language", language);
      localStorage.setItem("praxisrx-theme", theme);
    },
    [lang, dark ? "dark" : "light"],
  );
  return context;
}

async function login(context, user, path = "/staff") {
  const page = await context.newPage();
  const errors = [];
  attach(page, errors);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill(user);
  await page.locator('input[name="password"]').fill("Synthetic-UI-Audit-2026!");
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(2200);
  return { page, errors };
}

async function scan(page, key, name, errors) {
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const describe = (el) => (el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("name") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 90);
    const unlabeledButtons = [...document.querySelectorAll("button")]
      .filter(visible)
      .filter((el) => !(el.innerText || "").trim() && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby") && !el.getAttribute("title"))
      .map(describe).slice(0, 10);
    const unlabeledFields = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")]
      .filter(visible)
      .filter((el) => {
        if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return false;
        if (el.closest("label")) return false;
        return !(el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
      })
      .map((el) => ({ name: el.name, type: el.type, placeholder: el.placeholder }))
      .slice(0, 10);
    const smallTargets = [...document.querySelectorAll("button, a[href], select, input[type=checkbox]")]
      .filter(visible)
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width < 24 || rect.height < 24)
      .map(({ el, rect }) => `${describe(el)} (${Math.round(rect.width)}x${Math.round(rect.height)})`)
      .slice(0, 12);
    const headings = [...document.querySelectorAll("h1, h2")]
      .filter(visible)
      .map((el) => `${el.tagName}: ${(el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 100)}`)
      .slice(0, 8);
    const emptyStates = [...document.querySelectorAll("[data-empty-state], .empty")]
      .filter(visible)
      .map((el) => (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120))
      .filter(Boolean)
      .slice(0, 8);
    const dialogs = [...document.querySelectorAll("dialog[open]")].map((el) => (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120));
    return {
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      theme: document.documentElement.dataset.theme || "light",
      title: (document.querySelector("main h1, main h2")?.textContent || "").trim().replace(/\s+/g, " ").slice(0, 120),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      headings,
      unlabeledButtons,
      unlabeledFields,
      smallTargets,
      emptyStates,
      dialogs,
      bodyHeight: document.documentElement.scrollHeight,
    };
  });
  results.pages.push({ key, name, url: page.url(), ...info, errors: [...new Set(errors)] });
  return info;
}

async function shot(page, file, fullPage = false) {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${out}/${file}`, fullPage });
}

// ---------- Admin (Arabic desktop) ----------
{
  const context = await contextFor();
  const { page, errors } = await login(context, "audit.admin");
  await shot(page, "01-admin-home-ar.png");
  await scan(page, "admin-home", "مساحة الإدارة", errors);
  for (const id of adminApps) {
    errors.length = 0;
    await page.goto(`${base}/staff/admin/${id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await shot(page, `02-admin-${id}-ar.png`);
    await scan(page, `admin-${id}`, id, errors);
  }

  // Unsaved-settings guard
  await page.goto(`${base}/staff/admin/clinic?section=identity`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const edit = page.getByRole("button", { name: "تعديل", exact: true }).first();
  if (await edit.isVisible().catch(() => false)) {
    await edit.click();
    await page.waitForTimeout(400);
    const nameField = page.locator('input[name="nameAr"]').first();
    if (await nameField.isVisible().catch(() => false)) {
      const before = await nameField.inputValue();
      await nameField.fill(before + " — تعديل غير محفوظ");
      let dialogMessage = "";
      page.once("dialog", async (dialog) => {
        dialogMessage = dialog.message();
        await dialog.dismiss();
      });
      await page.getByRole("button", { name: /ساعات العمل/ }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      const stillOnPage = page.url().includes("clinic");
      const after = await nameField.inputValue().catch(() => "field-unmounted");
      results.notes.unsavedGuard = { dialogMessage, stillOnPage, valuePreserved: after !== before && after !== "field-unmounted" };
      const cancel = page.getByRole("button", { name: "إلغاء", exact: true }).first();
      if (await cancel.isVisible().catch(() => false)) await cancel.click();
      await page.waitForTimeout(500);
    } else {
      results.notes.unsavedGuard = { skipped: "name field not found" };
    }
  } else {
    results.notes.unsavedGuard = { skipped: "edit button not found" };
  }

  // Open a modal: notifications
  await page.goto(`${base}/staff/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const bell = page.getByRole("button", { name: "الإشعارات" }).first();
  if (await bell.isVisible().catch(() => false)) {
    await bell.click();
    await page.waitForTimeout(700);
    await shot(page, "03-notifications-ar.png");
    await scan(page, "notifications", "مركز الإشعارات", []);
  }
  await context.close();
}

// ---------- Reception ----------
{
  const context = await contextFor();
  const { page, errors } = await login(context, "audit.assistant");
  await page.goto(`${base}/staff/dashboard`, { waitUntil: "networkidle" });
  await shot(page, "04-reception-home-ar.png");
  await scan(page, "reception-home", "الاستقبال", errors);
  for (const [id, file] of [
    ["reception", "05-reception-desk-ar.png"],
    ["booking-requests", "06-booking-requests-ar.png"],
    ["guardian-portal", "07-guardian-portal-ar.png"],
    ["patients", "08-patients-ar.png"],
    ["patient-file", "09-patient-file-ar.png"],
    ["patient-merge", "10-patient-merge-ar.png"],
  ]) {
    errors.length = 0;
    await page.goto(`${base}/staff/${id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    await shot(page, file);
    await scan(page, `reception-${id}`, id, errors);
  }

  // Registration dialog and focus behavior
  errors.length = 0;
  await page.goto(`${base}/staff/reception`, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  const registration = page
    .getByRole("button", { name: /^(مريض جديد|تسجيل مريض|New patient)$/ })
    .first();
  const dialogInfo = { opened: false };
  if (await registration.isVisible().catch(() => false)) {
    await registration.click();
    await page.waitForTimeout(900);
    const dialog = page.locator("dialog[open]").first();
    if (await dialog.isVisible().catch(() => false)) {
      dialogInfo.opened = true;
      dialogInfo.activeElement = await page.evaluate(() => {
        const el = document.activeElement;
        return { tag: el?.tagName, name: el?.getAttribute("name"), text: (el?.innerText || "").trim().slice(0, 60), aria: el?.getAttribute("aria-label") };
      });
      await shot(page, "11-registration-dialog-ar.png");
      await dialog.press("Tab");
      await dialog.press("Tab");
      dialogInfo.focusInsideAfterTabs = await page.evaluate(() => !!document.activeElement?.closest("dialog[open]"));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      dialogInfo.closedByEscape = !(await dialog.isVisible().catch(() => false));
    } else {
      await page.waitForTimeout(500);
      dialogInfo.body = (await page.locator("body").innerText()).slice(0, 400);
    }
  }
  results.notes.registrationDialog = dialogInfo;
  await context.close();

  // Reception mobile
  const mobile = await contextFor({ width: 390, height: 844 });
  const { page: mp } = await login(mobile, "audit.assistant");
  await mp.goto(`${base}/staff/dashboard`, { waitUntil: "networkidle" });
  await shot(mp, "12-reception-home-mobile-ar.png", true);
  await scan(mp, "reception-home-mobile", "الاستقبال هاتف", []);
  await mp.goto(`${base}/staff/reception`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(900);
  await shot(mp, "13-reception-desk-mobile-ar.png", true);
  await scan(mp, "reception-desk-mobile", "مكتب الاستقبال هاتف", []);
  await mobile.close();
}

// ---------- Doctor ----------
{
  const context = await contextFor();
  const { page, errors } = await login(context, "audit.doctor");
  await page.goto(`${base}/staff/dashboard`, { waitUntil: "networkidle" });
  await shot(page, "14-doctor-home-ar.png");
  await scan(page, "doctor-home", "الطبيب", errors);
  errors.length = 0;
  await page.goto(`${base}/staff/clinical`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2200);
  await shot(page, "15-clinical-overview-ar.png");
  await scan(page, "clinical-overview", "الكشف", errors);
  const tabs = ["القياسات والعلامات الحيوية", "التاريخ المرضى", "الفحص الطبى", "التشخيص", "خطة العلاج", "النمو", "التطعيم", "الفحوصات", "الروشتة", "متابعة"];
  for (let i = 0; i < tabs.length; i++) {
    const tab = page.getByRole("button", { name: tabs[i], exact: true }).first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click();
      await page.waitForTimeout(1100);
      await shot(page, `16-clinical-${String(i + 1).padStart(2, "0")}-ar.png`);
      await scan(page, `clinical-tab-${i + 1}`, tabs[i], []);
    }
  }
  await page.goto(`${base}/staff/patients`, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  await shot(page, "17-doctor-patients-ar.png");
  await context.close();

  // Clinical mobile
  const mobile = await contextFor({ width: 390, height: 844 });
  const { page: mp } = await login(mobile, "audit.doctor");
  await mp.goto(`${base}/staff/clinical`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(2200);
  await shot(mp, "18-clinical-mobile-ar.png", true);
  await scan(mp, "clinical-mobile", "الكشف هاتف", []);
  const room = await mp.locator(".clinical-mobile-room, .room-card, .clinical-room-panel").first().boundingBox().catch(() => null);
  const summary = await mp.locator(".clinical-summary, .patient-summary").first().boundingBox().catch(() => null);
  results.notes.mobileLayout = { room, summary, fullHeight: await mp.evaluate(() => document.documentElement.scrollHeight) };
  await mobile.close();
}

// ---------- Guardian ----------
{
  const context = await contextFor();
  const { page, errors } = await login(context, "audit.guardian", "/guardian");
  const pages = [
    ["home", "19-guardian-home-ar.png"],
    ["children", "20-guardian-children-ar.png"],
    ["appointments", "21-guardian-appointments-ar.png"],
    ["records", "22-guardian-records-ar.png"],
    ["documents", "23-guardian-documents-ar.png"],
    ["finance", "24-guardian-finance-ar.png"],
    ["profile", "25-guardian-profile-ar.png"],
  ];
  for (const [id, file] of pages) {
    errors.length = 0;
    await page.goto(`${base}/guardian/${id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1100);
    await shot(page, file);
    await scan(page, `guardian-${id}`, id, errors);
  }
  await context.close();

  // Guardian mobile English dark
  const mobile = await contextFor({ lang: "en", dark: true, width: 390, height: 844 });
  const { page: mp } = await login(mobile, "audit.guardian", "/guardian");
  await mp.goto(`${base}/guardian/home`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(900);
  await shot(mp, "26-guardian-home-en-dark-mobile.png", true);
  await scan(mp, "guardian-home-en-dark-mobile", "Guardian home mobile en dark", []);
  await mp.goto(`${base}/guardian/records`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(900);
  await shot(mp, "27-guardian-records-en-dark-mobile.png");
  await mobile.close();
}

// ---------- Public / login / error ----------
{
  const context = await contextFor();
  const page = await context.newPage();
  const errors = [];
  attach(page, errors);
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await shot(page, "28-landing-ar.png", true);
  await page.goto(base + "/staff", { waitUntil: "networkidle" });
  await shot(page, "29-staff-login-ar.png");
  await scan(page, "staff-login", "تسجيل دخول الفريق", errors);
  await page.locator('input[name="username"]').fill("audit.admin");
  await page.locator('input[name="password"]').fill("wrong-password-value");
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(1200);
  await shot(page, "30-login-error-ar.png");
  const error = await page.evaluate(() => {
    const alert = document.querySelector('[role="alert"]');
    const input = document.querySelector('input[name="password"]');
    return {
      text: alert?.textContent?.trim().slice(0, 200) || "",
      formDescribedBy: input?.closest("form")?.getAttribute("aria-describedby"),
      inputInvalid: input?.getAttribute("aria-invalid"),
      inputDescribedBy: input?.getAttribute("aria-describedby"),
    };
  });
  await page.waitForTimeout(8000);
  const errorStillVisible = await page.locator('[role="alert"]').first().isVisible().catch(() => false);
  results.notes.loginError = { ...error, errorStillVisibleAfter8s: errorStillVisible };
  await context.close();

  const englishDark = await contextFor({ lang: "en", dark: true, width: 390, height: 844 });
  const ep = await englishDark.newPage();
  await ep.goto(base + "/", { waitUntil: "networkidle" });
  await shot(ep, "31-landing-en-dark-mobile.png", true);
  await ep.goto(base + "/staff", { waitUntil: "networkidle" });
  await shot(ep, "32-staff-login-en-dark-mobile.png", true);
  await englishDark.close();
}

// ---------- Admin English/dark + mobile samples ----------
{
  const context = await contextFor({ lang: "en", dark: true });
  const { page } = await login(context, "audit.admin");
  await page.goto(`${base}/staff/admin`, { waitUntil: "networkidle" });
  await shot(page, "33-admin-home-en-dark.png");
  await scan(page, "admin-home-en-dark", "admin home en dark", []);
  await page.goto(`${base}/staff/admin/roles`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, "34-admin-roles-en-dark.png");
  await context.close();

  const mobile = await contextFor({ width: 390, height: 844 });
  const { page: mp } = await login(mobile, "audit.admin");
  await mp.goto(`${base}/staff/admin`, { waitUntil: "networkidle" });
  await shot(mp, "35-admin-home-mobile-ar.png", true);
  await scan(mp, "admin-home-mobile", "admin home mobile", []);
  await mp.goto(`${base}/staff/admin/system-health`, { waitUntil: "networkidle" });
  await mp.waitForTimeout(700);
  await shot(mp, "36-admin-system-health-mobile-ar.png", true);
  await mobile.close();
}

await writeFile(`${root}/audit-results.json`, JSON.stringify(results, null, 2));
console.log("captured", results.pages.length, "pages");
console.log("notes", JSON.stringify(results.notes, null, 2));
console.log("issues", JSON.stringify(results.pages.filter((p) => p.overflowX > 0 || p.unlabeledButtons.length || p.unlabeledFields.length || p.errors.length), null, 2).slice(0, 8000));
await browser.close();
