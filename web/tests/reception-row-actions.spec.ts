import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { preparationFixture, row } from "./reception-preparation-fixture";

test.use({ serviceWorkers: "block" });

const actions = [
  ["measurements", "القياسات", "Measurements"],
  ["results", "نتائج الفحوصات", "Test results"],
  ["refund", "استرداد", "Refund"],
  ["cancel", "إلغاء الزيارة", "Cancel visit"],
  ["edit", "تعديل", "Edit"],
] as const;

async function measurementsFixture(page: Page, permissions: string[]) {
  const calls = await preparationFixture(page, permissions);
  let current = structuredClone(row);
  let complaint = "";
  let observations: Record<string, any> = {
    pulse: {
      value: 96,
      unit: "bpm",
      measuredAt: "2030-01-13T09:00:00Z",
    },
  };
  const fields = [
    { key: "weight", nameEn: "Weight", nameAr: "الوزن", unit: "kg" },
    { key: "height", nameEn: "Height", nameAr: "الطول", unit: "cm" },
    {
      key: "temperature",
      nameEn: "Temperature",
      nameAr: "درجة الحرارة",
      unit: "°C",
    },
    { key: "pulse", nameEn: "Pulse", nameAr: "النبض", unit: "bpm" },
  ];
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    async (route) => {
      calls.push({
        path: new URL(route.request().url()).pathname,
        method: "GET",
        body: undefined,
        key: "",
      });
      await route.fulfill({
        json: {
          data: {
            visit: current,
            intake: {
              version: current.version,
              chiefComplaint: complaint,
              observations,
              requirements: ["chiefComplaint"],
              fields,
              observationHistory: [
                {
                  chiefComplaint: "Synthetic old history entry",
                  reason: "Synthetic historical correction",
                  createdAt: "2030-01-13T09:00:00Z",
                  observations: {},
                },
              ],
            },
            payment: current.readiness.payment,
          },
        },
      });
    },
  );
  await page.route(
    "**/api/v1/staff/visits/visit-a/observations",
    async (route) => {
      const req = route.request();
      const body = req.postDataJSON();
      calls.push({
        path: new URL(req.url()).pathname,
        method: req.method(),
        body,
        key: req.headers()["idempotency-key"],
      });
      if (body.observations?.temperature?.value > 45)
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: "invalid_temperature",
              message:
                "Complete the complaint and required observations with units and measurement times before room entry",
            },
          },
        });
      current = { ...current, version: current.version + 1 };
      complaint = body.chiefComplaint;
      observations = body.observations;
      await route.fulfill({ json: { data: current } });
    },
  );
  return calls;
}

async function queueFixture(
  page: Page,
  lang: "ar" | "en",
  permissions: string[] = ["*"],
) {
  const requests: string[] = [];
  await page.route("https://queue-actions.praxisrx.invalid/**", (route) => {
    if (new URL(route.request().url()).pathname.startsWith("/api/")) {
      requests.push(route.request().url());
      return route.fulfill({ json: { data: [] } });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<html><body><div id="root"></div></body></html>',
    });
  });
  await page.goto("https://queue-actions.praxisrx.invalid");
  const code = buildSync({
    stdin: {
      contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {QueuePanel} from './src/reception-queue';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';
const base={kind:'visit',patientId:'source-child',canonicalPatientId:'source-child',patientNumber:'1234',patientName:'Current child',dob:'2020-01-01',version:3,status:'waiting',slotAt:'2030-01-14T09:00:00Z',operatingDay:'2030-01-14',queueOrder:1,visitType:'exam',priority:'normal',source:'staff',notes:''};
const rows=[{...base,id:'current',visitId:'current'}, {...base,id:'previous',visitId:'previous',patientId:'previous-child',canonicalPatientId:'previous-child',patientName:'Previous child',operatingDay:'2030-01-13'}, {...base,id:'room',visitId:'room',patientName:'Room child',status:'in_room'}, {...base,id:'expected',kind:'expected',visitId:undefined,appointmentId:'expected',patientName:'Expected child',status:'expected'}, {...base,id:'finished',visitId:'finished',patientName:'Finished child',status:'completed'}];
window.rowActionCalls=[];window.rowSelectionCalls=[];
function Fixture(){const [actor,setActor]=useState({id:'synthetic',portal:'staff',permissions:${JSON.stringify(permissions)}}),[pending,setPending]=useState(false);window.rowActionPermissions=p=>setActor({...actor,permissions:p});window.rowActionPending=setPending;return <AppContext.Provider value={{actor,lang:${JSON.stringify(lang)},t:k=>dictionary[${JSON.stringify(lang)}][k]||k,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:pending,receptionDrafts:{current:{}},drafts:{current:{}},changed:()=>{},notify:()=>{}}}><QueuePanel day={{day:'2030-01-14',serverNow:'2030-01-14T10:00:00Z',nextDayAt:'2030-01-14T22:00:00Z',rows,room:rows[2],counts:{waiting:2,expected:1,inRoom:1,previous:1},hasMore:false}} onSelect={row=>window.rowSelectionCalls.push(row.visitId||row.id)} onAction={(row,action)=>window.rowActionCalls.push({visitId:row.visitId,patientId:row.patientId,action})}/></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    write: false,
  }).outputFiles[0].text;
  await page.addScriptTag({ content: code });
  await expect(
    page.getByRole("button", { name: "Current child", exact: true }),
  ).toBeVisible();
  return requests;
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} waiting patient action icons have accessible labels and dispatch the exact visit`, async ({
    page,
  }) => {
    const requests = await queueFixture(page, lang);
    const current = page.locator("tbody tr").filter({
      has: page.getByRole("button", { name: "Current child", exact: true }),
    });
    for (const [action, ar, en] of actions) {
      const label = lang === "ar" ? ar : en;
      const button = current.getByRole("button", { name: label, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("title", label);
      await expect(button.locator("svg")).toHaveCount(1);
      await button.click();
      await expect
        .poll(() => page.evaluate(() => (window as any).rowActionCalls.at(-1)))
        .toEqual({
          visitId: "current",
          patientId: "source-child",
          action,
        });
    }
    await expect(
      current.getByRole("button", {
        name:
          lang === "ar" ? "استكمال قبل الكشف" : "Prepare before consultation",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).rowSelectionCalls),
    ).toEqual([]);
    expect(requests).toEqual([]);
  });

  test(`${lang} desk routes each patient icon directly to its section without writing`, async ({
    page,
  }) => {
    const calls = await measurementsFixture(page, [
      "queue.read",
      "queue.manage",
      "visits.intake",
      "visits.manage",
      "results.capture",
      "payments.record",
      "refunds.request",
    ]);
    if (lang === "ar")
      await page.evaluate(() => (window as any).preparationLanguage("ar"));
    const queue = page.locator(".reception-queue-panel");
    await expect(
      queue.getByText("Maya Synthetic", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".reception-work-sections")).toHaveCount(0);
    for (const label of lang === "ar"
      ? ["التجهيز", "التحصيل", "النتائج"]
      : ["Preparation", "Payments", "Results"])
      await expect(
        page.getByRole("button", { name: label, exact: true }),
      ).toHaveCount(0);
    await expect(
      queue.getByRole("button", {
        name:
          lang === "ar" ? "استكمال قبل الكشف" : "Prepare before consultation",
        exact: true,
      }),
    ).toHaveCount(0);
    for (const [action, ar, en] of actions) {
      await queue
        .getByRole("button", { name: lang === "ar" ? ar : en, exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name:
          action === "measurements"
            ? lang === "ar"
              ? "الشكوى والقياسات"
              : "Complaint and measurements"
            : action === "edit"
              ? lang === "ar"
                ? "تعديل الزيارة"
                : "Edit visit"
              : lang === "ar"
                ? ar
                : en,
        exact: true,
      });
      await expect(dialog).toBeVisible();
      if (action === "measurements") {
        const visibleFields = dialog.locator(
          "input:visible, textarea:visible, select:visible",
        );
        await expect(visibleFields).toHaveCount(5);
        for (const label of lang === "ar"
          ? [
              "الشكوى الرئيسية",
              "الوزن · kg",
              "الطول · cm",
              "درجة الحرارة · °C",
              "وضع قياس الطول",
            ]
          : [
              "Chief complaint",
              "Weight · kg",
              "Height · cm",
              "Temperature · °C",
              "Height posture",
            ])
          await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
        await expect(dialog.locator(".reception-dialog-identity")).toHaveCount(
          0,
        );
        await expect(dialog.locator("[data-readiness]")).toHaveCount(0);
        await expect(
          dialog.locator('input[type="datetime-local"]'),
        ).toHaveCount(0);
        await expect(dialog.locator('input[name="reason"]')).toHaveCount(0);
        await expect(
          dialog.getByText(
            /مصدر الشكوى وسجل التعديل|Complaint source and amendment history|Synthetic old history entry|معرّف المريض الحالي|Current patient identifier|يوم التشغيل|Operating day|source record after identity merging/,
          ),
        ).toHaveCount(0);
      } else if (action === "results") {
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar"
                ? "الفحوص والنتائج الخارجية"
                : "Ordered tests and external results",
            exact: true,
          }),
        ).toBeVisible();
      } else if (action === "refund") {
        await expect(
          dialog.getByRole("button", {
            name: lang === "ar" ? "تقديم طلب استرداد" : "Submit refund request",
            exact: true,
          }),
        ).toBeVisible();
      } else if (action === "cancel") {
        await expect(
          dialog.getByLabel(
            lang === "ar" ? "سبب إلغاء الحضور" : "Cancellation reason",
            { exact: true },
          ),
        ).toBeVisible();
      } else {
        await expect(dialog.locator('select[name="visitType"]')).toBeVisible();
      }
      if (action !== "measurements")
        await expect(
          dialog
            .locator(".reception-dialog-identity")
            .getByText("Maya Synthetic", { exact: true }),
        ).toBeVisible();
      if (action !== "measurements")
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar" ? "الشكوى والقياسات" : "Complaint and measurements",
            exact: true,
          }),
        ).toBeHidden();
      if (action !== "results")
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar"
                ? "الفحوص والنتائج الخارجية"
                : "Ordered tests and external results",
            exact: true,
          }),
        ).toBeHidden();
      if (action !== "edit")
        await expect(dialog.locator('select[name="visitType"]')).toBeHidden();
      if (action !== "cancel")
        await expect(
          dialog.getByLabel(
            lang === "ar" ? "سبب إلغاء الحضور" : "Cancellation reason",
            { exact: true },
          ),
        ).toBeHidden();
      if (action !== "refund")
        await expect(
          dialog.getByRole("button", {
            name: lang === "ar" ? "تقديم طلب استرداد" : "Submit refund request",
            exact: true,
          }),
        ).toBeHidden();
      await dialog
        .getByRole("button", {
          name: lang === "ar" ? "إغلاق" : "Close",
          exact: true,
        })
        .click();
    }
    expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
    expect(
      calls.filter((call) => call.path.endsWith("/preparation")),
    ).not.toHaveLength(0);
    expect(
      calls
        .filter((call) => call.path.endsWith("/preparation"))
        .every((call) => call.path.endsWith("/visits/visit-a/preparation")),
    ).toBe(true);
  });
}

test("switching focused patient actions preserves unsaved measurements for the same visit", async ({
  page,
}) => {
  const calls = await measurementsFixture(page, [
    "queue.read",
    "visits.intake",
    "results.capture",
  ]);
  const queue = page.locator(".reception-queue-panel");
  await queue
    .getByRole("button", { name: "Measurements", exact: true })
    .click();
  const measurements = page.getByRole("dialog", {
    name: "Complaint and measurements",
    exact: true,
  });
  await measurements
    .getByLabel("Chief complaint", { exact: true })
    .fill("Synthetic draft retained while checking results");
  await measurements.getByLabel("Weight · kg", { exact: true }).fill("19.5");
  await measurements
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await queue
    .getByRole("button", { name: "Test results", exact: true })
    .click();
  const results = page.getByRole("dialog", {
    name: "Test results",
    exact: true,
  });
  await expect(
    results.getByRole("heading", {
      name: "Ordered tests and external results",
      exact: true,
    }),
  ).toBeVisible();
  await results.getByRole("button", { name: "Close", exact: true }).click();
  await queue
    .getByRole("button", { name: "Measurements", exact: true })
    .click();
  await expect(
    measurements.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Synthetic draft retained while checking results");
  await expect(
    measurements.getByLabel("Weight · kg", { exact: true }),
  ).toHaveValue("19.5");
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("focused measurements save and cancellation confirmation target the current visit version", async ({
  page,
}) => {
  const calls = await measurementsFixture(page, [
    "queue.read",
    "queue.manage",
    "visits.intake",
  ]);
  const queue = page.locator(".reception-queue-panel");
  await queue
    .getByRole("button", { name: "Measurements", exact: true })
    .click();
  const measurements = page.getByRole("dialog", {
    name: "Complaint and measurements",
    exact: true,
  });
  await measurements
    .getByLabel("Chief complaint", { exact: true })
    .fill("Synthetic saved intake");
  await measurements.getByLabel("Weight · kg", { exact: true }).fill("18.5");
  await measurements.getByLabel("Height · cm", { exact: true }).fill("105");
  await measurements.getByLabel("Temperature · °C", { exact: true }).fill("50");
  await measurements
    .getByLabel("Height posture", { exact: true })
    .selectOption("standing");
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
  await measurements.getByRole("button", { name: "Save", exact: true }).click();
  await expect(measurements.getByRole("alert")).toContainText(
    "Temperature must be between 25 and 45 °C.",
  );
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
  await measurements
    .getByLabel("Temperature · °C", { exact: true })
    .fill("37.2");
  await measurements.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() =>
      calls.filter((call) => call.path.endsWith("/visit-a/observations")),
    )
    .toHaveLength(1);
  const intake = calls.find((call) =>
    call.path.endsWith("/visit-a/observations"),
  );
  expect(intake?.body).toMatchObject({
    version: 3,
    chiefComplaint: "Synthetic saved intake",
    reason: "Updated from measurements window",
    observations: {
      weight: { value: 18.5, unit: "kg" },
      height: { value: 105, unit: "cm", posture: "standing" },
      temperature: { value: 37.2, unit: "°C" },
      pulse: { value: 96, unit: "bpm", measuredAt: "2030-01-13T09:00:00Z" },
    },
  });
  expect(intake?.key).toBeTruthy();
  await expect(measurements.getByRole("status")).toHaveText(
    "Complaint and measurements saved.",
  );
  await measurements
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await queue
    .getByRole("button", { name: "Measurements", exact: true })
    .click();
  await expect(
    measurements.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Synthetic saved intake");
  await expect(
    measurements.getByLabel("Correction reason", { exact: true }),
  ).toHaveCount(0);
  await measurements.getByLabel("Weight · kg", { exact: true }).fill("19.5");
  await measurements.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() =>
      calls.filter((call) => call.path.endsWith("/visit-a/observations")),
    )
    .toHaveLength(2);
  const correction = calls.filter((call) =>
    call.path.endsWith("/visit-a/observations"),
  )[1];
  expect(correction.body).toMatchObject({
    version: 4,
    chiefComplaint: "Synthetic saved intake",
    reason: "Updated from measurements window",
    observations: {
      weight: { value: 19.5, unit: "kg" },
    },
  });
  expect(correction.body.observations.pulse).toEqual(
    intake?.body.observations.pulse,
  );
  expect(correction.body.observations.height).toEqual(
    intake?.body.observations.height,
  );
  expect(correction.body.observations.temperature).toEqual(
    intake?.body.observations.temperature,
  );
  expect(correction.key).toBeTruthy();
  expect(correction.key).not.toBe(intake?.key);
  await measurements
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await queue
    .getByRole("button", { name: "Cancel visit", exact: true })
    .click();
  const cancellation = page.getByRole("dialog", {
    name: "Cancel visit",
    exact: true,
  });
  await cancellation
    .getByLabel("Cancellation reason", { exact: true })
    .fill("Synthetic patient left before consultation");
  expect(calls.filter((call) => call.method !== "GET")).toHaveLength(2);
  await cancellation
    .getByRole("button", {
      name: "Confirm attendance cancellation",
      exact: true,
    })
    .click();
  await expect(cancellation).toHaveCount(0);
  const writes = calls.filter((call) => call.method !== "GET");
  expect(writes).toHaveLength(3);
  expect(writes[2].path).toBe("/api/v1/staff/visits/visit-a/cancel");
  expect(writes[2].body).toEqual({
    version: 5,
    reason: "Synthetic patient left before consultation",
  });
  expect(writes[2].key).toBeTruthy();
  expect(new Set(writes.map((call) => call.key)).size).toBe(3);
});

test("previous waiting patients retain row actions while expected and completed rows do not", async ({
  page,
}) => {
  await queueFixture(page, "en");
  const previous = page.locator("tbody tr").filter({
    has: page.getByRole("button", { name: "Previous child", exact: true }),
  });
  for (const [, , label] of actions)
    await expect(
      previous.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  await previous.getByRole("button", { name: "Edit", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).rowActionCalls.at(-1)))
    .toEqual({
      visitId: "previous",
      patientId: "previous-child",
      action: "edit",
    });
  for (const patientName of ["Expected child", "Finished child"]) {
    const row = page.locator("tbody tr").filter({
      has: page.getByRole("button", { name: patientName, exact: true }),
    });
    for (const [, , label] of actions)
      await expect(
        row.getByRole("button", { name: label, exact: true }),
      ).toHaveCount(0);
  }
  const room = page.locator("tbody tr").filter({
    has: page.getByRole("button", { name: "Room child", exact: true }),
  });
  await expect(
    room.getByRole("button", { name: "Cancel visit", exact: true }),
  ).toBeDisabled();
  for (const [, , label] of actions.filter(([action]) => action !== "cancel"))
    await expect(
      room.getByRole("button", { name: label, exact: true }),
    ).toBeEnabled();
});

test("row actions follow permissions and disappear while access is being refreshed", async ({
  page,
}) => {
  await queueFixture(page, "en", ["queue.read"]);
  for (const [, , label] of actions)
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
  await page.evaluate(() =>
    (window as any).rowActionPermissions(["queue.read", "visits.intake"]),
  );
  await expect(
    page.getByRole("button", { name: "Measurements", exact: true }).first(),
  ).toBeVisible();
  for (const [, , label] of actions.filter(
    ([action]) => action !== "measurements",
  ))
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
  await page.evaluate(() =>
    (window as any).rowActionPermissions(["queue.read", "results.capture"]),
  );
  await expect(
    page.getByRole("button", { name: "Test results", exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Measurements", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() =>
    (window as any).rowActionPermissions(["queue.read", "patients.register"]),
  );
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel visit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Test results", exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() => (window as any).rowActionPermissions(["*"]));
  await expect(
    page.getByRole("button", { name: "Refund", exact: true }).first(),
  ).toBeVisible();
  await page.evaluate(() => (window as any).rowActionPending(true));
  for (const [, , label] of actions) {
    const buttons = page.getByRole("button", { name: label, exact: true });
    if (await buttons.count()) {
      for (const button of await buttons.all())
        await expect(button).toBeDisabled();
    }
  }
  expect(await page.evaluate(() => (window as any).rowActionCalls)).toEqual([]);
});
