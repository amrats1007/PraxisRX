import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const modulePath = "src/visit-capacity-fields.tsx";
const types = [
  { id: "consult", nameAr: "كشف", nameEn: "Consultation", enabled: true },
  { id: "followup", nameAr: "متابعة", nameEn: "Follow-up", enabled: true },
  { id: "disabled", nameAr: "موقوف", nameEn: "Disabled", enabled: false },
];
const days = Array.from({ length: 7 }, (_, day) => ({
  day,
  enabled: day === 1 || day === 4,
  opens: "09:00",
  closes: "15:00",
}));

function capacityExports() {
  // A missing feature produces an assertion failure before calling its API.
  if (!existsSync(modulePath)) return {} as any;
  const bundle = buildSync({
    stdin: {
      contents: 'export * from "./src/visit-capacity-fields";',
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    external: ["react", "react/*"],
    loader: { ".css": "empty" },
    write: false,
  });
  const compiled = { exports: {} as any };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    compiled,
    compiled.exports,
  );
  return compiled.exports;
}

test("legacy schedules retain unlimited daily and visit-type booking counts", () => {
  const { visitCapacityDrafts, visitCapacityValue } = capacityExports();
  expect(visitCapacityDrafts).toEqual(expect.any(Function));
  const draft = visitCapacityDrafts({ days: [1, 4] });
  expect(draft).toHaveLength(7);
  expect(draft[1]).toEqual({ day: 1, normal: "", urgent: "", visitTypes: [] });
  expect(visitCapacityValue(draft, days, types, "en")).toEqual([]);
});

test("daily totals and each type's normal and urgent limits round-trip independently", () => {
  const { visitCapacityDrafts, visitCapacityValue } = capacityExports();
  expect(visitCapacityDrafts).toEqual(expect.any(Function));
  const current = {
    dailyLimits: [
      {
        day: 1,
        normal: 12,
        urgent: 3,
        visitTypes: [
          { visitType: "consult", normal: 8, urgent: 2 },
          { visitType: "followup", normal: 4, urgent: 1 },
        ],
      },
      {
        day: 4,
        normal: 20,
        urgent: 0,
        visitTypes: [{ visitType: "consult", normal: 15, urgent: 0 }],
      },
    ],
  };
  expect(
    visitCapacityValue(visitCapacityDrafts(current), days, types, "en"),
  ).toEqual(current.dailyLimits);
});

test("null and blank mean unlimited while zero remains an explicit limit", () => {
  const { visitCapacityDrafts, visitCapacityValue } = capacityExports();
  expect(visitCapacityDrafts).toEqual(expect.any(Function));
  const draft = visitCapacityDrafts({
    dailyLimits: [
      {
        day: 1,
        normal: null,
        urgent: 0,
        visitTypes: [{ visitType: "consult", normal: 0, urgent: null }],
      },
    ],
  });
  draft[4].normal = "   ";
  expect(visitCapacityValue(draft, days, types, "en")).toEqual([
    { day: 1, urgent: 0, visitTypes: [{ visitType: "consult", normal: 0 }] },
  ]);
});

test("closed-day and disabled-type quotas are retained while deleted types are excluded", () => {
  const { visitCapacityDrafts, visitCapacityValue } = capacityExports();
  expect(visitCapacityDrafts).toEqual(expect.any(Function));
  const draft = visitCapacityDrafts({
    dailyLimits: [
      { day: 0, normal: 9 },
      {
        day: 1,
        visitTypes: [
          { visitType: "consult", normal: 3 },
          { visitType: "disabled", urgent: 2 },
          { visitType: "deleted", normal: 5 },
        ],
      },
    ],
  });
  expect(visitCapacityValue(draft, days, types, "en")).toEqual([
    { day: 0, normal: 9 },
    {
      day: 1,
      visitTypes: [
        { visitType: "consult", normal: 3 },
        { visitType: "disabled", urgent: 2 },
      ],
    },
  ]);
  expect(draft[0].normal).toBe("9");
});

for (const invalid of ["-1", "1.5", "NaN", "Infinity", "9007199254740992"]) {
  test(`invalid capacity ${invalid} cannot be submitted`, () => {
    const { visitCapacityDrafts, visitCapacityValue } = capacityExports();
    expect(visitCapacityDrafts).toEqual(expect.any(Function));
    const draft = visitCapacityDrafts();
    draft[1].normal = invalid;
    expect(() => visitCapacityValue(draft, days, types, "en")).toThrow(
      /whole|integer/i,
    );
    draft[1].normal = "";
    draft[1].visitTypes = [
      { visitType: "consult", normal: "", urgent: invalid },
    ];
    expect(() => visitCapacityValue(draft, days, types, "ar")).toThrow(/صحيح/);
  });
}

function browserBundle(mode: "setup" | "settings", lang: "ar" | "en") {
  return buildSync({
    stdin: {
      contents: `
        import React, {useState} from "react";
        import {createRoot} from "react-dom/client";
        import {Setup} from "./src/auth";
        import {Settings} from "./src/settings";
        import {AppContext} from "./src/ui";
        import {dictionary} from "./src/i18n";
        import {setLanguage} from "./src/api";
        const lang = ${JSON.stringify(lang)};
        setLanguage(lang);
        function Harness() {
          const [refresh, setRefresh] = useState(0);
          const value = {lang, t:(key)=>dictionary[lang][key]||key,
            actor:${mode === "settings" ? '{id:"test",name:"Test",portal:"staff",permissions:["*"],mustChangePassword:false}' : "null"},
            online:true,refresh,epochs:{},accessRevision:0,clinicalContext:null,
            drafts:{current:{}},notify:(message,error)=>{window.lastNotice={message,error};},
            changed:()=>setRefresh(value=>value+1)};
          return <AppContext.Provider value={value}>${mode === "setup" ? "<Setup development onDone={()=>{window.setupSaved=true;}} />" : "<Settings />"}</AppContext.Provider>;
        }
        createRoot(document.getElementById("root")).render(<Harness/>);
      `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    loader: { ".css": "empty" },
    write: false,
  }).outputFiles[0].text;
}

async function loadBrowserApp(page: Page, bundle: string, lang: "ar" | "en") {
  await page.goto("http://localhost:31893/");
  if (existsSync("src/visit-capacity-fields.css"))
    await page.addStyleTag({
      content: readFileSync("src/visit-capacity-fields.css", "utf8"),
    });
  await page.addScriptTag({ content: bundle });
  await page
    .locator("html")
    .evaluate(
      (element, direction) => element.setAttribute("dir", direction),
      lang === "ar" ? "rtl" : "ltr",
    );
}

test("settings save clinic and portal caps and one shared duration, preserve them through reload and day toggling", async ({
  page,
}) => {
  let settings: any = {
    clinic: { nameAr: "عيادة", nameEn: "Clinic", phone: "01000000000" },
    schedule: {
      days: [1, 4],
      opens: "09:00",
      closes: "15:00",
      visitTypes: types.map((type) => ({
        ...type,
        durationMinutes: 15,
        urgentDurationMinutes: 10,
        priceMinor: 10000,
        urgentPriceMinor: 15000,
      })),
      dailyLimits: [
        { day: 1, visitTypes: [{ visitType: "disabled", normal: 7 }] },
      ],
    },
    _versions: { clinic: 1, schedule: 1 },
  };
  await page.route("http://localhost:31893/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/staff/settings" && request.method() === "GET")
      return route.fulfill({ json: { data: settings } });
    if (
      path === "/api/v1/staff/settings/schedule" &&
      request.method() === "PUT"
    ) {
      settings = {
        ...settings,
        schedule: request.postDataJSON().value,
        _versions: {
          ...settings._versions,
          schedule: settings._versions.schedule + 1,
        },
      };
      return route.fulfill({ json: { data: {} } });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<html><body><div id="root"></div></body></html>',
    });
  });
  const bundle = browserBundle("settings", "ar");
  await loadBrowserApp(page, bundle, "ar");
  await page
    .locator(".tabs")
    .getByRole("button", { name: "المواعيد", exact: true })
    .click();
  const total = page.getByLabel("الحد اليومي للزيارات العادية يوم الاثنين", {
    exact: true,
  });
  await expect(total).toBeVisible();
  await total.fill("12");
  await page
    .getByLabel("الحد اليومي للزيارات العاجلة يوم الاثنين", { exact: true })
    .fill("3");
  await page
    .getByLabel("الحد اليومي للزيارات العادية لنوع الزيارة كشف يوم الاثنين", {
      exact: true,
    })
    .fill("8");
  await page
    .getByLabel("الحد اليومي للزيارات العاجلة لنوع الزيارة كشف يوم الاثنين", {
      exact: true,
    })
    .fill("0");
  const portalDaily = page.getByLabel("الحد اليومي لجميع حجوزات البوابة", {
    exact: true,
  });
  const portalTotal = page.getByLabel("الحد الإجمالي لحجوزات البوابة القادمة", {
    exact: true,
  });
  const portalType = page.getByLabel(
    "الحد اليومي لحجوزات البوابة لنوع الزيارة كشف",
    { exact: true },
  );
  await portalDaily.fill("6");
  await portalTotal.fill("20");
  await portalType.fill("0");
  await page.getByRole("checkbox", { name: "الاثنين", exact: true }).uncheck();
  await expect(total).toHaveCount(0);
  await page.getByRole("checkbox", { name: "الاثنين", exact: true }).check();
  await expect(total).toHaveValue("12");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect
    .poll(() => settings.schedule.dailyLimits)
    .toEqual([
      {
        day: 1,
        normal: 12,
        urgent: 3,
        visitTypes: [
          { visitType: "consult", normal: 8, urgent: 0 },
          { visitType: "disabled", normal: 7 },
        ],
      },
    ]);
  expect(settings.schedule.portalLimits).toEqual({
    daily: 6,
    total: 20,
    visitTypes: [{ visitType: "consult", daily: 0 }],
  });
  expect(settings.schedule.visitTypes[0].durationMinutes).toBe(15);
  expect(settings.schedule.visitTypes[0].urgentDurationMinutes).toBe(15);
  await loadBrowserApp(page, bundle, "ar");
  await page
    .locator(".tabs")
    .getByRole("button", { name: "المواعيد", exact: true })
    .click();
  await expect(total).toHaveValue("12");
  await expect(portalDaily).toHaveValue("6");
  await expect(portalTotal).toHaveValue("20");
  await expect(portalType).toHaveValue("0");
  await expect(
    page.getByLabel(
      "الحد اليومي للزيارات العاجلة لنوع الزيارة كشف يوم الاثنين",
      { exact: true },
    ),
  ).toHaveValue("0");
  await page.getByRole("checkbox", { name: "الاثنين", exact: true }).uncheck();
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect.poll(() => settings.schedule.days).toEqual([4]);
  expect(settings.schedule.dailyLimits).toEqual([
    {
      day: 1,
      normal: 12,
      urgent: 3,
      visitTypes: [
        { visitType: "consult", normal: 8, urgent: 0 },
        { visitType: "disabled", normal: 7 },
      ],
    },
  ]);
  expect(settings.schedule.portalLimits).toEqual({
    daily: 6,
    total: 20,
    visitTypes: [{ visitType: "consult", daily: 0 }],
  });
  await loadBrowserApp(page, bundle, "ar");
  await page
    .locator(".tabs")
    .getByRole("button", { name: "المواعيد", exact: true })
    .click();
  await expect(total).toHaveCount(0);
  await page.getByRole("checkbox", { name: "الاثنين", exact: true }).check();
  await expect(total).toHaveValue("12");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page
      .locator(".visit-capacity-editor")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBeTruthy();
});

test("initial setup sends limits under its automatically generated consultation ID", async ({
  page,
}) => {
  let submitted: any;
  await page.route("http://localhost:31893/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/v1/setup") {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { data: {} } });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<html><body><div id="root"></div></body></html>',
    });
  });
  await loadBrowserApp(page, browserBundle("setup", "en"), "en");
  await page.getByRole("checkbox", { name: "Monday", exact: true }).check();
  await page.getByLabel("Monday opening time", { exact: true }).fill("09:00");
  await page.getByLabel("Monday closing time", { exact: true }).fill("15:00");
  await page
    .getByLabel("Monday daily normal limit", { exact: true })
    .fill("12");
  await page.getByLabel("Monday daily urgent limit", { exact: true }).fill("3");
  await page
    .getByLabel("Monday normal limit: Consultation", { exact: true })
    .fill("8");
  await page
    .getByLabel("Monday urgent limit: Consultation", { exact: true })
    .fill("2");
  for (const [name, value] of Object.entries({
    nameAr: "عيادة اختبار",
    nameEn: "Test clinic",
    specialtyAr: "طب الأطفال",
    specialtyEn: "Pediatrics",
    doctorName: "Doctor",
    physicianNameEn: "Doctor",
    address: "Synthetic address",
    duration: "15",
    price: "100",
    urgentPrice: "150",
    username: "test.doctor",
    password: "Synthetic-Password-2026!",
  }))
    await page.locator(`[name="${name}"]`).fill(value);
  await page
    .getByRole("textbox", { name: "Phone number", exact: true })
    .fill("01000000000");
  await page
    .getByRole("button", { name: "Save and get started", exact: true })
    .click();
  await expect
    .poll(() => submitted?.schedule?.visitTypes?.[0]?.id)
    .toMatch(/^[0-9a-f-]{36}$/);
  await expect
    .poll(() => submitted?.schedule?.dailyLimits)
    .toEqual([
      {
        day: 1,
        normal: 12,
        urgent: 3,
        visitTypes: [
          {
            visitType: submitted.schedule.visitTypes[0].id,
            normal: 8,
            urgent: 2,
          },
        ],
      },
    ]);
  expect(submitted.schedule.visitTypes[0].id).toMatch(/^[0-9a-f-]{36}$/);
});
