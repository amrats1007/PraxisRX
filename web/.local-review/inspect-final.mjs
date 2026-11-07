import { chromium } from "playwright";

const base = "http://127.0.0.1:18087";
const password = "Synthetic-UI-Audit-2026!";
const browser = await chromium.launch();

async function contextFor({ lang = "ar", width = 1536, height = 960 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: lang === "ar" ? "ar-EG" : "en-US",
  });
  await context.addInitScript(
    ([language]) => {
      localStorage.setItem("praxisrx-language", language);
      localStorage.setItem("praxisrx-theme", "light");
    },
    [lang],
  );
  return context;
}

async function login(context, user, path = "/staff") {
  const page = await context.newPage();
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill(user);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(2200);
  return page;
}

const out = {};

// Admin: roles + registration sources + date input + cloud backup labels
{
  const context = await contextFor();
  const page = await login(context, "audit.admin");
  await page.goto(base + "/staff/admin/roles", { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  out.roles = await page.evaluate(() => {
    const content = document.querySelector(".system-roles .admin-editor-content");
    const navigation = document.querySelector(".system-roles .admin-editor-navigation");
    return {
      contentText: (content?.innerText || "").trim(),
      contentRect: content
        ? [Math.round(content.getBoundingClientRect().width), Math.round(content.getBoundingClientRect().height)]
        : null,
      navigationRect: navigation
        ? [Math.round(navigation.getBoundingClientRect().x), Math.round(navigation.getBoundingClientRect().width)]
        : null,
      roleButtons: [...document.querySelectorAll(".system-role-navigation button")].map((b) => ({
        pressed: b.getAttribute("aria-pressed"),
        text: (b.innerText || "").trim().replace(/\s+/g, " "),
      })),
      hasEmptyMessage: /اختر|حدد|لا يوجد/.test(content?.innerText || ""),
    };
  });

  await page.goto(base + "/staff/admin/registration-sources", { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  out.registrationSources = await page.evaluate(() => {
    const section = document.querySelector(".registration-sources-list");
    const heading = section?.querySelector(".admin-section-heading");
    const actions = heading?.querySelector(".admin-section-actions, .admin-section-heading-actions");
    const count = section?.querySelector(".admin-section-heading .muted");
    return {
      sectionText: (section?.innerText || "").slice(0, 400).replace(/\s+/g, " "),
      headingHtml: heading?.outerHTML.slice(0, 900),
      countText: (count?.innerText || "").trim(),
      countRect: count
        ? [
            Math.round(count.getBoundingClientRect().x),
            Math.round(count.getBoundingClientRect().y),
            Math.round(count.getBoundingClientRect().width),
            Math.round(count.getBoundingClientRect().height),
          ]
        : null,
    };
  });

  await page.goto(base + "/staff/booking-requests", { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  out.bookingDates = await page.evaluate(() =>
    [...document.querySelectorAll('input[type="date"]')].map((input) => ({
      name: input.getAttribute("name"),
      ariaLabel: input.getAttribute("aria-label"),
      placeholder: input.getAttribute("placeholder"),
      value: input.value,
      lang: input.getAttribute("lang"),
      dir: getComputedStyle(input).direction,
    })),
  );

  await page.goto(base + "/staff/admin/backups-cloud", { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  out.cloudLabels = await page.evaluate(() =>
    [...document.querySelectorAll(".field > span:first-child")].map((el) => (el.innerText || "").trim()).filter(Boolean),
  );

  await page.goto(base + "/staff/admin/report-visits", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  out.reportDates = await page.evaluate(() => ({
    inputs: [...document.querySelectorAll('input[type="date"]')].map((input) => input.value),
    rangeText: [...document.querySelectorAll("*")]
      .filter((el) => el.children.length === 0 && /—|–/.test(el.textContent || ""))
      .map((el) => (el.textContent || "").trim())
      .filter((t) => /\d{2}\/\d{2}\/\d{4}/.test(t))
      .slice(0, 6),
  }));

  await context.close();
}

// Doctor: prescription preview template select + mobile layout metrics
{
  const context = await contextFor();
  const page = await login(context, "audit.doctor");
  await page.goto(base + "/staff/clinical", { waitUntil: "networkidle" });
  await page.waitForTimeout(1400);
  const prescriptionTab = page.locator(".clinical-workflow-tabs button", { hasText: "الروشتة" });
  if (await prescriptionTab.count()) {
    await prescriptionTab.first().click();
    await page.waitForTimeout(1400);
  }
  out.prescription = await page.evaluate(() => {
    const panel = document.querySelector(".prescription-preview-panel");
    const select = panel?.querySelector("select");
    return {
      panelText: (panel?.innerText || "").trim().replace(/\s+/g, " ").slice(0, 500),
      select: select
        ? {
            ariaLabel: select.getAttribute("aria-label"),
            value: select.value,
            options: [...select.options].map((o) => o.textContent?.trim()),
            rect: [
              Math.round(select.getBoundingClientRect().x),
              Math.round(select.getBoundingClientRect().y),
              Math.round(select.getBoundingClientRect().width),
              Math.round(select.getBoundingClientRect().height),
            ],
            visibleLabel: (select.closest(".field")?.querySelector("span")?.innerText || "").trim(),
          }
        : null,
    };
  });
  await context.close();
}

{
  const context = await contextFor({ width: 390, height: 844 });
  const page = await login(context, "audit.doctor");
  await page.goto(base + "/staff/clinical", { waitUntil: "networkidle" });
  await page.waitForTimeout(1400);
  out.mobileClinical = await page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top + window.scrollY),
        bottom: Math.round(r.bottom + window.scrollY),
        height: Math.round(r.height),
        width: Math.round(r.width),
      };
    };
    const tabs = document.querySelector(".clinical-workflow-tabs");
    const tops = tabs
      ? [...tabs.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().top + window.scrollY))
      : [];
    return {
      pageHeight: document.documentElement.scrollHeight,
      hero: rect(".staff-hero, .page-hero, .workspace-hero, h1"),
      tabs: rect(".clinical-workflow-tabs"),
      tabRows: [...new Set(tops)].length,
      tabPanelTop: rect(".clinical-tab-content")?.top,
      roomCard: rect(".clinical-room-now, .room-now, .clinical-room, .clinical-active-room"),
      summary: rect(".clinical-summary, .clinical-patient-summary, .clinical-room-summary"),
    };
  });
  await context.close();
}

// Guardian: record selector labels + options
{
  const context = await contextFor();
  const page = await login(context, "audit.guardian", "/guardian");
  await page.goto(base + "/guardian/records", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  out.guardianRecords = await page.evaluate(() => {
    const select = document.querySelector(".patient-picker select");
    const picker = select?.closest(".patient-picker");
    const label = picker?.querySelector(".field > span:first-child");
    return {
      fieldLabel: (label?.innerText || "").trim(),
      selectAria: select?.getAttribute("aria-label"),
      value: select?.value,
      options: select ? [...select.options].map((o) => o.textContent?.trim()) : [],
      emptyStateText: (document.querySelector("[data-empty-state]")?.textContent || "").trim(),
    };
  });
  await page.goto(base + "/guardian/appointments", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  out.guardianAppointments = await page.evaluate(() => ({
    dateInputs: [...document.querySelectorAll('input[type="date"]')].map((i) => ({
      value: i.value,
      placeholder: i.getAttribute("placeholder"),
    })),
    selects: [...document.querySelectorAll("select")].map((s) => ({
      aria: s.getAttribute("aria-label"),
      value: s.value,
      options: [...s.options].slice(0, 6).map((o) => o.textContent?.trim()),
    })),
  }));
  await context.close();
}

// Login error accessibility
{
  const context = await contextFor();
  const page = await context.newPage();
  await page.goto(base + "/staff", { waitUntil: "networkidle" });
  await page.locator('input[name="username"]').fill("audit.admin");
  await page.locator('input[name="password"]').fill("wrong-password");
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForTimeout(1600);
  out.loginError = await page.evaluate(() => ({
    alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => (el.innerText || "").trim().replace(/\s+/g, " ")),
    usernameInvalid: document.querySelector('input[name="username"]')?.getAttribute("aria-invalid"),
    passwordInvalid: document.querySelector('input[name="password"]')?.getAttribute("aria-invalid"),
    usernameDescribedBy: document.querySelector('input[name="username"]')?.getAttribute("aria-describedby"),
    passwordDescribedBy: document.querySelector('input[name="password"]')?.getAttribute("aria-describedby"),
    inlineErrorNearFields: !!document.querySelector('.login-form [role="alert"], form [role="alert"]'),
    toasts: [...document.querySelectorAll(".toast, [data-toast]")].map((el) => (el.innerText || "").trim()).slice(0, 4),
  }));
  await context.close();
}

console.log(JSON.stringify(out, null, 2));
await browser.close();
