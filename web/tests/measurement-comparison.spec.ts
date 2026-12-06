import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Row } from "../src/shared/api";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

const code = buildSync({
  stdin: {
    contents:
      "import React,{useState}from'react';import{createRoot}from'react-dom/client';import{AppContext}from'./src/shared/ui';import{MeasurementComparison}from'./src/measurements/measurement-comparison';function Fixture(){const[patient,setPatient]=useState('p1'),[visit,setVisit]=useState('v1'),[permissions,setPermissions]=useState(['clinical.read']),[revision,setRevision]=useState(0),[value,setValue]=useState('10');const drafts=React.useRef({});window.changePatient=setPatient;window.changeVisit=setVisit;window.revoke=()=>setPermissions([]);window.refreshSaved=()=>setRevision(x=>x+1);const context={lang:window.fixtureLang||'en',t:key=>key,actor:{id:'doctor',portal:'staff',permissions},receptionDrafts:drafts,refresh:0,epochs:{},accessRevision:0};return <AppContext.Provider value={context}><MeasurementComparison patientId={patient} visit={{id:visit,version:1,arrivedAt:'2026-10-01T10:00:00Z',observations:{weight:{value:10,unit:'kg'}}}} draftKey={'draft:'+patient} revision={revision}>{action=><><label>Draft weight<input aria-label='Draft weight' value={value} onChange={e=>{setValue(e.target.value);drafts.current['draft:'+patient]={versions:{'dirty:intake':1},attempts:{}}}}/></label>{action}</>}</MeasurementComparison></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);",
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

function rows(count = 23) {
  return Array.from({ length: count }, (_, i) => ({
    id: "v" + (count - i),
    patientId: i === 2 ? "merged" : "p1",
    version: 2,
    arrivedAt:
      "2026-10-" +
      String(Math.min(28, count - i)).padStart(2, "0") +
      "T10:00:00Z",
    observations: {
      weight: { value: count - i, unit: i === 1 ? "g" : "kg" },
      custom: { value: i === 2 ? false : "saved" },
      retired: { value: 0, unit: "old" },
    },
  }));
}
async function fixture(
  page: Page,
  options: {
    failOffset?: number;
    count?: number;
    denied?: boolean;
    deniedOffset?: number;
    definitionsFail?: boolean;
    delayed?: boolean;
    lang?: "ar" | "en";
    theme?: "light" | "dark";
    visits?: Row[];
    fields?: Row[];
    beforeRead?: (url: URL) => Promise<void>;
  } = {},
) {
  const reads: string[] = [],
    writes: string[] = [];
  let values: Row[] = options.visits ?? rows(options.count);
  let fail = options.failOffset,
    rejection = options.denied || options.deniedOffset !== undefined ? 403 : 0,
    version = 2;
  await page.route("https://comparison.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
    }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    reads.push(url.pathname + url.search);
    if (route.request().method() !== "GET") writes.push(url.pathname);
    await options.beforeRead?.(url);
    if (url.pathname.endsWith("/intake-settings") && options.definitionsFail)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Definitions unavailable" } },
      });
    if (url.pathname.endsWith("/intake-settings"))
      return route.fulfill({
        json: {
          data: {
            fields: options.fields ?? [
              { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
              { key: "custom", nameEn: "Custom", nameAr: "مخصص" },
            ],
          },
        },
      });
    const offset = Number(url.searchParams.get("offset") || 0);
    if (
      rejection &&
      (options.deniedOffset === undefined || offset === options.deniedOffset)
    )
      return route.fulfill({
        status: rejection,
        json: {
          error: {
            code: rejection === 403 ? "forbidden" : "unavailable",
            message:
              rejection === 403
                ? "Current read access denied"
                : "Read retry unavailable",
          },
        },
      });
    if (options.delayed && url.searchParams.get("patientId") === "p1")
      await new Promise((resolve) => setTimeout(resolve, 300));
    if (fail === offset)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Partial history unavailable" } },
      });
    const data = (
      url.searchParams.get("patientId") === "p2"
        ? values.map((v) => ({
            ...v,
            id: "p2-" + v.id,
            observations: {
              ...v.observations,
              weight: { value: 88, unit: "kg" },
            },
          }))
        : values
    )
      .slice(offset, offset + 3)
      .map((v) => ({ ...v, version }));
    return route.fulfill({
      json: { data },
      headers: {
        "X-Has-More": String(offset + 3 < values.length),
        "X-Page-Limit": "3",
      },
    });
  });
  await page.goto("https://comparison.praxisrx.invalid/");
  await page.evaluate(
    ({ lang, theme }) => {
      (window as any).fixtureLang = lang;
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
      document.documentElement.dataset.theme = theme;
    },
    { lang: options.lang || "en", theme: options.theme || "light" },
  );
  await page.addScriptTag({
    content: code,
  });
  return {
    reads,
    writes,
    reject: (status: number) => {
      rejection = status;
    },
    retry: () => {
      fail = undefined;
    },
    update: () => {
      version++;
      values = values.map((v) => ({
        ...v,
        observations: { ...v.observations, weight: { value: 77, unit: "kg" } },
      }));
    },
  };
}
async function open(page: Page) {
  await page
    .getByRole("button", { name: "Compare Measurements", exact: true })
    .click();
}

test("excluded measurements stay out of both comparison columns and the displayed measurement picker", async ({
  page,
}) => {
  await fixture(page, {
    count: 3,
    fields: [
      { key: "weight", nameEn: "Weight", excludeFromComparison: true },
      { key: "custom", nameEn: "Custom" },
    ],
  });
  await open(page);
  const picker = page.getByRole("combobox", { name: "Measurement to Display" });
  await expect(picker).toHaveValue("retired");
  await expect(picker.locator("option")).toHaveCount(1);
  await expect(
    page.getByRole("columnheader", { name: "Weight", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: "Custom", exact: true }),
  ).toBeVisible();
});

test("comparison columns fit their contents and scroll inside the table on phones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await fixture(page, {
    visits: [
      {
        id: "v1",
        arrivedAt: "2026-10-25T09:45:00Z",
        observations: {
          weight: { value: 12, unit: "kg" },
          custom: { value: "A saved measurement with a longer description" },
        },
      },
    ],
  });
  await page.addStyleTag({
    path: resolve(process.cwd(), "src/measurements/measurement-comparison.css"),
  });
  await open(page);
  const content = page.locator(".measurement-comparison-content");
  await expect(content).toHaveAttribute("aria-busy", "false");
  const grid = content.locator(".measurement-comparison-grid");
  const weight = grid.getByRole("columnheader", {
    name: "Weight",
    exact: true,
  });
  const custom = grid.getByRole("columnheader", {
    name: "Custom",
    exact: true,
  });
  const table = grid.getByRole("table");
  expect((await weight.boundingBox())!.width).toBeLessThan(
    (await custom.boundingBox())!.width,
  );
  expect((await grid.boundingBox())!.width).toBeLessThanOrEqual(
    (await content.boundingBox())!.width,
  );
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(table).toBeVisible();
  expect(await grid.evaluate((el) => el.scrollWidth)).toBeGreaterThan(
    await grid.evaluate((el) => el.clientWidth),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("comparison panel lists every visit at full height beside the chart", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await fixture(page, { count: 23 });
  await page.addStyleTag({
    content:
      ":root{--border:#ddd;--surface:white}" +
      readFileSync(
        resolve(process.cwd(), "src/measurements/measurement-comparison.css"),
        "utf8",
      ),
  });
  await open(page);
  const panel = page.locator(".measurement-comparison-panel");
  await expect(
    panel.locator(".measurement-comparison-content"),
  ).toHaveAttribute("aria-busy", "false");
  const grid = panel.locator(".measurement-comparison-grid");
  await expect(grid.locator("tbody tr[data-visit-id]")).toHaveCount(23);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  const overflow = await grid.evaluate((el) => ({
    y: el.scrollHeight - el.clientHeight,
    x: el.scrollWidth - el.clientWidth,
  }));
  expect(overflow).toEqual({ x: 0, y: 0 });
  const gridBox = (await grid.boundingBox())!;
  const chartBox = (await panel
    .locator(".measurement-comparison-chart-area")
    .boundingBox())!;
  expect(chartBox.x).toBeGreaterThanOrEqual(gridBox.x + gridBox.width);
  expect(chartBox.y).toBeCloseTo(gridBox.y);
  await page.screenshot({
    path: testInfo.outputPath("panel.png"),
    fullPage: true,
  });
});

for (const delayed of ["history", "definitions"] as const)
  test(`comparison waits for ${delayed} before showing its first table`, async ({
    page,
  }) => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => (release = resolve));
    let paused = false;
    await fixture(page, {
      count: 6,
      beforeRead: async (url) => {
        if (
          delayed === "definitions"
            ? url.pathname.endsWith("/intake-settings")
            : url.searchParams.get("offset") === "3"
        ) {
          paused = true;
          await pending;
        }
      },
    });
    await page.addStyleTag({
      content:
        ":root{--border:#ddd;--surface:white}" +
        readFileSync(
          resolve(process.cwd(), "src/measurements/measurement-comparison.css"),
          "utf8",
        ),
    });
    await open(page);
    await expect.poll(() => paused).toBe(true);
    try {
      await expect(
        page.locator(".measurement-comparison-content"),
      ).toHaveAttribute("aria-busy", "true");
      await expect(page.locator(".measurement-comparison-grid")).toHaveCount(0);
      await expect(page.locator('[data-empty-state="true"]')).toHaveCount(0);
      await expect(page.locator(".measurement-comparison-panel")).toHaveCSS(
        "border-top-width",
        "0px",
      );
    } finally {
      release();
    }
    await expect(
      page.locator(".measurement-comparison-content"),
    ).toHaveAttribute("aria-busy", "false");
    await expect(page.locator("tr[data-visit-id]")).toHaveCount(6);
    await expect(page.locator(".measurement-comparison-panel")).toHaveCSS(
      "border-top-width",
      "1px",
    );
    await expect(
      page.getByRole("columnheader", { name: "Custom", exact: true }),
    ).toBeVisible();
  });

test("comparison keeps its saved table until every refresh page is ready", async ({
  page,
}) => {
  let refreshing = false;
  let paused = false;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  const f = await fixture(page, {
    count: 6,
    beforeRead: async (url) => {
      if (refreshing && url.searchParams.get("offset") === "3") {
        paused = true;
        await pending;
      }
    },
  });
  await open(page);
  const content = page.locator(".measurement-comparison-content");
  await expect(content).toHaveAttribute("aria-busy", "false");
  const saved = page.locator('tr[data-visit-id="v6"]');
  await expect(saved).toContainText("6 kg");
  refreshing = true;
  f.update();
  await page.evaluate(() => (window as any).refreshSaved());
  await expect.poll(() => paused).toBe(true);
  try {
    await expect(content).toHaveAttribute("aria-busy", "true");
    await expect(page.locator("tr[data-visit-id]")).toHaveCount(6);
    await expect(saved).toContainText("6 kg");
  } finally {
    release();
  }
  await expect(content).toHaveAttribute("aria-busy", "false");
  await expect(saved).toContainText("77 kg");
});

for (const { lang, width, theme } of [
  { lang: "ar", width: 1440, theme: "light" },
  { lang: "ar", width: 390, theme: "dark" },
  { lang: "en", width: 390, theme: "light" },
  { lang: "en", width: 1440, theme: "dark" },
] as const)
  test(`${lang} chart details separate values and dates and stay inside the plot at ${width}px in ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const f = await fixture(page, {
      lang,
      theme,
      visits: [
        {
          id: "v1",
          patientId: "p1",
          arrivedAt: "2026-10-25T09:45:00Z",
          observations: {
            height: { value: 50, unit: "cm", posture: "standing" },
          },
        },
        {
          id: "v2",
          patientId: "p1",
          arrivedAt: "2026-10-26T06:40:00Z",
          observations: {
            height: {
              value: 60,
              unit: "cm",
              posture: theme === "light" ? "recumbent" : "lying",
            },
          },
        },
        {
          id: "v3",
          patientId: "p1",
          arrivedAt: "2026-10-26T13:28:00Z",
          observations: { height: { value: 50, unit: "cm" } },
        },
      ],
    });
    await serveRegistrationBuild(page);
    const build =
      process.env.PRAXISRX_E2E_BUILD_DIR || resolve(process.cwd(), "dist");
    // Vite emits one stylesheet per lazy chunk; load all of them so the shared
    // comparison styles are present regardless of directory iteration order.
    const stylesheets = readdirSync(resolve(build, "assets"))
      .filter((name) => name.endsWith(".css"))
      .sort(
        (a, b) =>
          Number(b.startsWith("index-")) - Number(a.startsWith("index-")),
      );
    await page.addStyleTag({
      content: stylesheets
        .map((name) => readFileSync(resolve(build, "assets", name), "utf8"))
        .join("\n"),
    });
    await page.addStyleTag({
      content:
        "#root{display:block}.measurement-comparison-layout{width:calc(100% - 32px);max-width:1320px;margin:24px auto}",
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "مقارنة القياسات" : "Compare Measurements",
        exact: true,
      })
      .click();
    await expect(
      page.locator(".measurement-comparison-content"),
    ).toHaveAttribute("aria-busy", "false");
    const grid = page.locator(".measurement-comparison-grid");
    await expect(
      grid.locator('tr[data-visit-id="v1"]').getByRole("img", {
        name:
          lang === "ar" ? "وضع قياس الطول: واقف" : "Height Posture: Standing",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(
      grid.locator('tr[data-visit-id="v2"]').getByRole("img", {
        name:
          lang === "ar"
            ? "وضع قياس الطول: مستلقي"
            : "Height Posture: Recumbent",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(
      grid.locator('tr[data-visit-id="v3"]').getByRole("img"),
    ).toHaveCount(0);
    if (width === 1440)
      await grid.screenshot({
        path: testInfo.outputPath(`posture-${lang}-${theme}.png`),
      });
    await page
      .locator(".measurement-comparison-chart-controls select")
      .first()
      .selectOption("height");
    await page.evaluate(() => document.fonts.ready);
    const chart = page.locator(".measurement-comparison-chart");
    const points = chart.locator("circle");
    await expect(points).toHaveCount(3);
    await points.nth(1).hover();
    const tooltip = page.getByRole("tooltip");
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator(".comparison-tooltip-value")).toHaveText(
      lang === "ar" ? "60سنتيمتر" : "60cm",
    );
    await expect(tooltip.locator(".comparison-tooltip-value")).toHaveAttribute(
      "dir",
      lang === "ar" ? "rtl" : "ltr",
    );
    await expect(tooltip.locator(".comparison-visit-date")).toHaveText(
      lang === "ar" ? "2026/10/26" : "26/10/2026",
    );
    await expect(tooltip.locator(".comparison-visit-date")).toHaveCSS(
      "justify-self",
      "start",
    );
    await expect(tooltip.locator("time")).toHaveCount(0);
    await expect(tooltip).not.toContainText(
      lang === "ar" ? "الحضور:" : "Arrival:",
    );
    await expect(chart.locator("circle title")).toHaveCount(0);
    await expect(
      page.getByLabel(
        lang === "ar" ? "القياس المعروض" : "Measurement to Display",
        { exact: true },
      ),
    ).toHaveValue("height");
    for (const index of [0, 1, 2]) {
      await points.nth(index).hover();
      await expect(tooltip).toBeVisible();
      const geometry = await tooltip.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const plot = element
          .closest(".comparison-chart-plot")!
          .getBoundingClientRect();
        return {
          left: box.left - plot.left,
          right: plot.right - box.right,
          top: box.top - plot.top,
          bottom: plot.bottom - box.bottom,
        };
      });
      for (const margin of Object.values(geometry))
        expect(margin).toBeGreaterThanOrEqual(7);
    }
    await points.nth(1).hover();
    await expect(tooltip).toBeVisible();
    await chart.screenshot({
      path: testInfo.outputPath(`chart-${lang}-${theme}-${width}.png`),
    });
    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0);
    await chart
      .locator(".comparison-point-hitarea")
      .last()
      .click({ position: { x: 4, y: 4 } });
    await expect(tooltip).toBeVisible();
    await expect(page.locator('tr[data-visit-id="v3"]')).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
    await points.first().focus();
    await expect(tooltip).toBeVisible();
    await expect(points.first()).toHaveAttribute(
      "aria-describedby",
      (await tooltip.getAttribute("id")) || "",
    );
    await page.keyboard.press("Enter");
    await expect(page.locator('tr[data-visit-id="v1"]')).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
    await expect(page.locator(".measurement-comparison-panel")).toBeVisible();
    expect(f.writes).toEqual([]);
  });
for (const lang of ["ar", "en"] as const)
  test(`${lang} comparison labels use the booked visit day rather than the attendance timestamp`, async ({
    page,
  }) => {
    const arrivedAt = "2026-11-02T00:15:00+02:00";
    const f = await fixture(page, {
      lang,
      visits: [
        {
          id: "booked",
          patientId: "p1",
          bookingDay: "2026-11-01",
          arrivedAt,
          observations: { weight: { value: 12, unit: "kg" } },
        },
      ],
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "مقارنة القياسات" : "Compare Measurements",
        exact: true,
      })
      .click();
    await expect(
      page.locator(
        '.measurement-comparison-grid tr[data-visit-id="booked"] th button',
      ),
    ).toHaveText(lang === "ar" ? "2026/11/01" : "01/11/2026");
    const point = page.locator(".measurement-comparison-chart circle").last();
    await expect(point).toHaveAttribute(
      "aria-label",
      lang === "ar" ? /2026\/11\/01/ : /01\/11\/2026/,
    );
    await point.focus();
    const hint = page.getByRole("tooltip");
    await expect(hint.locator(".comparison-visit-date")).toHaveText(
      lang === "ar" ? "2026/11/01" : "01/11/2026",
    );
    await expect(hint).toBeVisible();
    expect(f.writes).toEqual([]);
  });

test("chart hints close when the mouse leaves a selected point without moving focus", async ({
  page,
}) => {
  await fixture(page, { count: 3 });
  await open(page);
  const point = page.locator(".measurement-comparison-chart circle").first();
  await point.click();
  const hint = page.getByRole("tooltip");
  await expect(hint).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(hint).toHaveCount(0);
  await expect(point).toBeFocused();
  await page.clock.pauseAt(new Date());
  await point.hover();
  await page.clock.runFor(999);
  await expect(hint).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(hint).toBeVisible();
});

test("drawer is closed until requested, loads each page once and preserves the same form draft", async ({
  page,
}) => {
  const f = await fixture(page);
  expect(f.reads).toHaveLength(0);
  await page.getByLabel("Draft weight").fill("99");
  await open(page);
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(f.reads.filter((p) => p.includes("/visits?"))).toHaveLength(8);
  await expect(
    page.locator(".measurement-comparison-heading button"),
  ).toHaveCount(0);
  await expect(page.locator(".measurement-comparison-heading p")).toHaveCount(
    0,
  );
  await expect(page.getByText("23 visits loaded", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.locator(
      ".measurement-comparison-grid details, .measurement-comparison-grid small, .measurement-comparison-grid strong",
    ),
  ).toHaveCount(0);
  await expect(page.locator('tr[data-visit-id="v1"] th button')).toHaveText(
    "01/10/2026",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Save your changes" }),
  ).toBeVisible();
  await expect(page.locator('tr[data-visit-id="v1"]')).toBeVisible();
  await open(page);
  await expect(page.getByLabel("Draft weight")).toHaveValue("99");
  expect(f.writes).toHaveLength(0);
});
test("partial page failure is explicit and retry resumes without refetching completed pages", async ({
  page,
}) => {
  const f = await fixture(page, { failOffset: 3 });
  await open(page);
  await expect(page.getByRole("alert")).toContainText(
    "History refresh is incomplete",
  );
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(4);
  f.retry();
  await page
    .getByRole("button", { name: "Retry History", exact: true })
    .click();
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(
    f.reads.filter((p) => p.includes("/visits?") && !p.includes("offset=")),
  ).toHaveLength(1);
});
test("saved refresh updates chart/table while an unsaved draft is never plotted", async ({
  page,
}) => {
  const f = await fixture(page, { count: 3 });
  await open(page);
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.getByLabel("Draft weight").fill("99");
  await expect(
    page.getByRole("status").filter({ hasText: "Save your changes" }),
  ).toBeVisible();
  await expect(
    page.locator('tr[data-visit-id="v3"] td').filter({ hasText: "99" }),
  ).toHaveCount(0);
  f.update();
  await page.evaluate(() => (window as any).refreshSaved());
  await expect(
    page.locator('tr[data-visit-id="v3"] td').filter({ hasText: "77" }),
  ).toHaveCount(1);
  await expect(page.getByLabel("Draft weight")).toHaveValue("99");
  expect(f.writes).toHaveLength(0);
});
test("patient change closes immediately and read revocation clears comparison", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.evaluate(() => (window as any).changePatient("p2"));
  await expect(page.locator(".measurement-comparison-panel")).toHaveCount(0);
  await open(page);
  await expect(page.locator(".measurement-comparison-panel")).toBeVisible();
  await page.evaluate(() => (window as any).revoke());
  await expect(page.locator(".measurement-comparison-panel")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Compare Measurements", exact: true }),
  ).toHaveCount(0);
});
test("mobile dialog traps focus, closes with Escape and restores trigger focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, { count: 3 });
  await open(page);
  const dialog = page.getByRole("dialog", {
    name: "Measurement and Vital Sign Comparison",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  // The complete comparison is now ready when the dialog opens, so the
  // modal's initial-input focus lands on its measurement selector.
  await expect(dialog.getByLabel("Measurement to Display")).toBeFocused();
  await dialog.locator(".modal-close").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator("circle").last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.locator(".modal-close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Compare Measurements", exact: true }),
  ).toBeFocused();
});
test("switching visits for the same patient keeps the drawer open on the displayed visit page", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.evaluate(() => (window as any).changeVisit("v22"));
  await expect(page.locator(".measurement-comparison-panel")).toBeVisible();
  await expect(page.locator('tr[data-visit-id="v22"]')).toHaveAttribute(
    "data-current",
    "true",
  );
});

for (const lang of ["ar", "en"] as const)
  test(`${lang} chart connects saved measurements across missing visits without inventing points`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: lang === "ar" ? 1440 : 390,
      height: 900,
    });
    const f = await fixture(page, {
      lang,
      visits: [
        {
          id: "v1",
          arrivedAt: "2026-10-01T10:00:00Z",
          observations: { weight: { value: 0, unit: "kg" } },
        },
        { id: "v2", arrivedAt: "2026-10-02T10:00:00Z", observations: {} },
        { id: "v3", arrivedAt: "2026-10-03T10:00:00Z", observations: {} },
        {
          id: "v4",
          arrivedAt: "2026-10-04T10:00:00Z",
          observations: { weight: { value: 8, unit: "kg" } },
        },
        {
          id: "v5",
          arrivedAt: "2026-10-05T10:00:00Z",
          observations: { weight: { value: 3000, unit: "g" } },
        },
        {
          id: "v6",
          arrivedAt: "2026-10-06T10:00:00Z",
          observations: { weight: { value: 10, unit: "kg" } },
        },
      ],
    });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "مقارنة القياسات" : "Compare Measurements",
        exact: true,
      })
      .click();
    const chart = page.locator(".measurement-comparison-chart");
    await expect(chart.locator("circle")).toHaveCount(3);
    const path = await chart.locator(".comparison-line").getAttribute("d");
    expect(path?.match(/[ML]/g)).toEqual(["M", "L", "L"]);
    await expect(page.locator('tr[data-visit-id="v2"]')).toContainText("—");
    await page
      .getByLabel(lang === "ar" ? "وحدة القياس" : "Measurement Unit", {
        exact: true,
      })
      .selectOption("g");
    await expect(chart.locator("circle")).toHaveCount(1);
    expect(f.writes).toEqual([]);
  });

test("unit selection isolates points and chart selection reveals the matching table page", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(
    page.getByLabel("Measurement Unit", { exact: true }),
  ).toHaveValue("kg");
  await page.getByLabel("Measurement Unit", { exact: true }).selectOption("g");
  await expect(
    page.locator(".measurement-comparison-chart circle"),
  ).toHaveCount(1);
  await page.locator(".measurement-comparison-chart circle").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('tr[data-visit-id="v22"]')).toHaveAttribute(
    "data-highlighted",
    "true",
  );
});

test("server read revocation removes even the selected saved snapshot", async ({
  page,
}) => {
  await fixture(page, { count: 3, denied: true });
  await open(page);
  await expect(
    page.getByText("Current read access denied", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(0);
  await expect(page.locator(".measurement-comparison-chart")).toHaveCount(0);
});

test("denied snapshots stay hidden across failed retry, reopening and responsive remount", async ({
  page,
}) => {
  const f = await fixture(page, { count: 3, denied: true });
  await open(page);
  await expect(
    page.getByText("Current read access denied", { exact: true }),
  ).toBeVisible();
  f.reject(503);
  await page
    .getByRole("button", { name: "Retry History", exact: true })
    .click();
  await expect(
    page.getByText("Read retry unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(0);
  await open(page);
  await open(page);
  await expect(
    page.getByText("Read retry unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByText("Read retry unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(0);
});
test("authorized recovery after a later-page denial reloads every cleared page", async ({
  page,
}) => {
  const f = await fixture(page, { count: 6, deniedOffset: 3 });
  await open(page);
  await expect(
    page.getByText("Current read access denied", { exact: true }),
  ).toBeVisible();
  f.reject(0);
  await page
    .getByRole("button", { name: "Retry History", exact: true })
    .click();
  await expect(page.locator(".measurement-comparison-content")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator("tr[data-visit-id]")).toHaveCount(6);
  expect(
    f.reads
      .filter((path) => path.includes("/visits?"))
      .map((path) =>
        Number(
          new URL(path, "https://fixture").searchParams.get("offset") || 0,
        ),
      ),
  ).toEqual([0, 3, 0, 3]);
});
test("missing definitions retain raw saved fields with an explicit retry message", async ({
  page,
}) => {
  await fixture(page, { count: 3, definitionsFail: true });
  await open(page);
  await expect(
    page.getByText(
      "Measurement definitions could not be loaded; saved keys and values are shown.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "retired", exact: true }),
  ).toBeVisible();
  await expect(page.locator('tr[data-visit-id="v3"]')).toContainText("0 old");
});
test("a delayed old-patient response cannot populate the newly selected patient", async ({
  page,
}) => {
  const f = await fixture(page, { count: 3, delayed: true });
  await open(page);
  await expect
    .poll(() => f.reads.some((p) => p.includes("patientId=p1")))
    .toBe(true);
  await page.evaluate(() => (window as any).changePatient("p2"));
  await open(page);
  await expect(page.locator(".measurement-comparison-panel")).toBeVisible();
  await expect(page.locator('tr[data-visit-id="p2-v3"]')).toContainText(
    "88 kg",
  );
  await expect(page.locator('tr[data-visit-id="v3"]')).toHaveCount(0);
});
