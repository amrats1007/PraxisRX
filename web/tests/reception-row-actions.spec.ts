import { test, expect, type Locator, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { preparationFixture, row } from "./reception-preparation-fixture";

test.use({ serviceWorkers: "block" });

const actions = [
  ["measurements", "الشكوى والقياسات", "Complaint and Measurements"],
  ["results", "نتائج الفحوصات", "Test Results"],
  ["cancel", "إلغاء الزيارة", "Cancel Visit"],
  ["edit", "تعديل الزيارة", "Edit Visit"],
] as const;

async function beginEdit(dialog: Locator, lang: "ar" | "en" = "en") {
  for (const control of await dialog
    .locator("form")
    .first()
    .locator("input,select,textarea")
    .all())
    await expect(control).toBeDisabled();
  const label = lang === "ar" ? "تعديل" : "Edit";
  const inline = dialog
    .locator("form")
    .first()
    .getByRole("button", { name: label, exact: true });
  const button = (await inline.count())
    ? inline
    : dialog
        .locator(".reception-preparation-footer")
        .getByRole("button", { name: label, exact: true });
  await button.click();
}

async function rowAction(
  page: Page,
  scope: Locator,
  action: string,
  label: string,
) {
  if (
    ["measurements", "results", "payment", "cancel", "edit"].includes(action)
  ) {
    const menu = scope.locator("details.reception-action-menu").first();
    if (!(await menu.evaluate((node: HTMLDetailsElement) => node.open)))
      await menu.locator(":scope > summary").click();
    return page
      .locator(".reception-action-menu-items")
      .getByRole("button", { name: label, exact: true });
  }
  return scope.getByRole("button", { name: label, exact: true });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} waiting patient name and visit row do not open a general preparation dialog`, async ({
    page,
  }) => {
    const calls = await preparationFixture(page);
    await page.evaluate(
      (value) => (window as any).preparationLanguage(value),
      lang,
    );
    const visit = page.locator(".reception-queue-panel tbody tr").first();
    await visit.locator(".reception-child").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await visit
      .locator("td")
      .nth(1)
      .click({ position: { x: 5, y: 5 } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(calls.filter((call) => call.path.endsWith("/preparation"))).toEqual(
      [],
    );
    expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
    const measurements = await rowAction(
      page,
      visit,
      "measurements",
      lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
    );
    await measurements.click();
    await expect(
      page.getByRole("dialog", {
        name: lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
        exact: true,
      }),
    ).toBeVisible();
  });
}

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
  entryReadiness?: Record<string, unknown>,
) {
  const requests: string[] = [];
  await page.route("https://queue-actions.praxisrx.invalid/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    // The panel reads the clinic's rules to disable switched-off actions.
    if (path === "/api/v1/staff/reception/registration-policy")
      return route.fulfill({ json: { data: {} } });
    if (path.startsWith("/api/")) {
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
      contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {QueuePanel} from './src/reception/reception-queue';import {AppContext} from './src/shared/ui';import {dictionary} from './src/shared/i18n';
const base={kind:'visit',patientId:'source-child',canonicalPatientId:'source-child',patientNumber:'1234',patientName:'Current child',dob:'2020-01-01',version:3,status:'waiting',slotAt:'2030-01-14T09:00:00Z',operatingDay:'2030-01-14',queueOrder:1,visitType:'exam',priority:'normal',source:'staff',notes:'',...${JSON.stringify(entryReadiness ? { readiness: entryReadiness } : {})}};
const rows=[{...base,id:'current',visitId:'current'}, {...base,id:'previous',visitId:'previous',patientId:'previous-child',canonicalPatientId:'previous-child',patientName:'Previous child',operatingDay:'2030-01-13'}, {...base,id:'room',visitId:'room',patientName:'Room child',status:'in_room'}, {...base,id:'expected',kind:'expected',visitId:undefined,appointmentId:'expected',patientName:'Expected child',status:'expected'}, {...base,id:'finished',visitId:'finished',patientName:'Finished child',status:'completed'}];
window.rowActionCalls=[];window.rowSelectionCalls=[];
function Fixture(){const [actor,setActor]=useState({id:'synthetic',portal:'staff',permissions:${JSON.stringify(permissions)}}),[pending,setPending]=useState(false);window.rowActionPermissions=p=>setActor({...actor,permissions:p});window.rowActionPending=setPending;return <AppContext.Provider value={{actor,lang:${JSON.stringify(lang)},t:k=>dictionary[${JSON.stringify(lang)}][k]||k,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:pending,receptionDrafts:{current:{}},drafts:{current:{}},changed:()=>{},notify:()=>{}}}><QueuePanel day={{day:'2030-01-14',serverNow:'2030-01-14T10:00:00Z',nextDayAt:'2030-01-14T22:00:00Z',rows,room:rows[2],counts:{waiting:2,expected:1,inRoom:1, postConsultation: 0,previous:1},hasMore:false}} onAction={(row,action)=>window.rowActionCalls.push({visitId:row.visitId,patientId:row.patientId,action})}/></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
  await page.addScriptTag({ content: code });
  await expect(
    page.locator(".reception-child", { hasText: "Current child" }),
  ).toBeVisible();
  return requests;
}

for (const lang of ["ar", "en"] as const) {
  for (const canEnterRoom of [true, false]) {
    test(`${lang} incomplete measurements use current room entry eligibility ${canEnterRoom}`, async ({
      page,
    }) => {
      await queueFixture(page, lang, ["*"], {
        preparationStatus: "incomplete",
        paymentStatus: "unpaid",
        canEnterRoom,
      });
      const current = page.locator("tbody tr").filter({
        has: page.locator(".reception-child", { hasText: "Current child" }),
      });
      const button = current.getByRole("button", {
        name: lang === "ar" ? "دخول الغرفة" : "Enter Room",
        exact: true,
      });
      if (canEnterRoom) {
        await expect(button).toBeEnabled();
        await button.click();
        await expect
          .poll(() =>
            page.evaluate(() => (window as any).rowActionCalls.at(-1)),
          )
          .toEqual({
            visitId: "current",
            patientId: "source-child",
            action: "entry",
          });
      } else {
        await expect(button).toBeDisabled();
      }
    });
  }

  test(`${lang} waiting patient menu actions have accessible labels and dispatch the exact visit`, async ({
    page,
  }) => {
    const requests = await queueFixture(page, lang);
    const current = page.locator("tbody tr").filter({
      has: page.locator(".reception-child", { hasText: "Current child" }),
    });
    for (const [, ar, en] of actions.slice(0, 2))
      await expect(
        current.getByRole("button", {
          name: lang === "ar" ? ar : en,
          exact: true,
        }),
      ).toHaveCount(0);
    for (const [action, ar, en] of actions) {
      const label = lang === "ar" ? ar : en;
      const button = await rowAction(page, current, action, label);
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("data-tooltip", label);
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

  test(`${lang} room exit shortcut is enabled only for an authorized in-room visit`, async ({
    page,
  }) => {
    await queueFixture(page, lang);
    const label = lang === "ar" ? "خروج من الغرفة" : "Exit Room";
    const waiting = page.locator("tbody tr").filter({
      has: page.locator(".reception-child", { hasText: "Current child" }),
    });
    const room = page.locator("tbody tr").filter({
      has: page.locator(".reception-child", { hasText: "Room child" }),
    });
    await expect(
      waiting.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
    const exit = room.getByRole("button", { name: label, exact: true });
    await expect(exit).toBeEnabled();
    await expect(exit.locator("svg")).toHaveCount(1);
    await exit.click();
    await expect
      .poll(() => page.evaluate(() => (window as any).rowActionCalls.at(-1)))
      .toEqual({ visitId: "room", patientId: "source-child", action: "exit" });
    for (const patientName of ["Expected child", "Finished child"])
      await expect(
        page
          .locator("tbody tr")
          .filter({
            has: page.locator(".reception-child", { hasText: patientName }),
          })
          .getByRole("button", { name: label, exact: true }),
      ).toHaveCount(0);
    await page.evaluate(() => (window as any).rowActionPending(true));
    await expect(exit).toBeDisabled();
    await page.evaluate(() => {
      (window as any).rowActionPending(false);
      (window as any).rowActionPermissions([
        "queue.read",
        "visits.intake",
        "results.capture",
      ]);
    });
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).rowSelectionCalls),
    ).toEqual([]);
  });

  test(`${lang} desk routes each patient icon directly to its section without writing`, async ({
    page,
  }) => {
    const calls = await measurementsFixture(page, [
      "queue.read",
      "queue.manage",
      "visits.intake",
      "visits.manage",
      "visits.delete",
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
      await (
        await rowAction(page, queue, action, lang === "ar" ? ar : en)
      ).click();
      const dialog = page.getByRole("dialog", {
        name:
          action === "measurements"
            ? lang === "ar"
              ? "الشكوى والقياسات"
              : "Complaint and Measurements"
            : action === "edit"
              ? lang === "ar"
                ? "تعديل الزيارة"
                : "Edit Visit"
              : lang === "ar"
                ? ar
                : en,
        exact: true,
      });
      await expect(dialog).toBeVisible();
      if (["measurements", "edit"].includes(action))
        await beginEdit(dialog, lang);
      if (action === "measurements") {
        const visibleFields = dialog.locator(
          "input:visible, textarea:visible, select:visible",
        );
        await expect(visibleFields).toHaveCount(6);
        for (const label of lang === "ar"
          ? [
              "الشكوى الرئيسية",
              "الوزن · كيلوجرام",
              "الطول · سنتيمتر",
              "درجة الحرارة · درجة مئوية",
              "النبض · نبضة/دقيقة",
              "وضع قياس الطول",
            ]
          : [
              "Chief Complaint",
              "Weight · kg",
              "Height · cm",
              "Temperature · °C",
              "Pulse · bpm",
              "Height Posture",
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
            /مصدر الشكوى وسجل التعديل|Complaint Source and Amendment History|Synthetic old history entry|معرّف المريض الحالي|Current patient identifier|يوم التشغيل|Operating Day|source record after identity merging/,
          ),
        ).toHaveCount(0);
      } else if (action === "results") {
        await expect(dialog.locator(".reception-dialog-identity")).toHaveCount(
          0,
        );
        await expect(dialog.locator("[data-readiness]")).toHaveCount(0);
        await expect(
          dialog.locator(".registration-results-details"),
        ).toHaveCount(0);
        await expect(
          dialog.getByText(
            /معرّف المريض الحالي|Current patient identifier|يوم التشغيل|Operating Day|نتائج الفحوصات والمرفقات|Test results and attachments/,
          ),
        ).toHaveCount(0);
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar" ? "فحوصات طلبها الطبيب" : "Doctor-Ordered Tests",
            exact: true,
          }),
        ).toBeVisible();
      } else if (action === "cancel") {
        await expect(
          dialog.getByLabel(
            lang === "ar" ? "سبب إالغاء الزيارة" : "Cancellation Reason",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(dialog.locator(".reception-dialog-identity")).toHaveCount(
          0,
        );
        await expect(dialog.locator("details, [data-readiness]")).toHaveCount(
          0,
        );
        const footer = dialog.locator(".reception-preparation-footer");
        await expect(
          footer.getByRole("button", {
            name: lang === "ar" ? "حفظ" : "Save",
            exact: true,
          }),
        ).toBeVisible();
        await footer
          .getByRole("button", {
            name: lang === "ar" ? "إلغاء" : "Cancel",
            exact: true,
          })
          .click();
        await expect(dialog).toHaveCount(0);
        expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
        await (
          await rowAction(page, queue, action, lang === "ar" ? ar : en)
        ).click();
      } else {
        await expect(dialog.locator('select[name="visitType"]')).toBeVisible();
        await expect(dialog.locator("input, select, textarea")).toHaveCount(5);
        await expect(dialog.locator('[name="paymentMode"]')).toBeVisible();
        await expect(
          dialog.locator(
            ".reception-dialog-identity, details, [data-readiness]",
          ),
        ).toHaveCount(0);
        await expect(
          dialog.getByRole("button", {
            name:
              lang === "ar" ? "الهوية والتسجيل" : "Identity and registration",
            exact: true,
          }),
        ).toHaveCount(0);
      }
      if (action !== "measurements")
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar" ? "الشكوى والقياسات" : "Complaint and Measurements",
            exact: true,
          }),
        ).toBeHidden();
      if (action !== "results")
        await expect(
          dialog.getByRole("heading", {
            name:
              lang === "ar" ? "فحوصات طلبها الطبيب" : "Doctor-Ordered Tests",
            exact: true,
          }),
        ).toBeHidden();
      if (action !== "edit")
        await expect(dialog.locator('select[name="visitType"]')).toBeHidden();
      if (action !== "cancel")
        await expect(
          dialog.getByLabel(
            lang === "ar" ? "سبب إالغاء الزيارة" : "Cancellation Reason",
            { exact: true },
          ),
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

test("room entry opens only its confirmation and requires reviewed retry after a version conflict", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["queue.read", "queue.manage"]);
  let version = 8;
  const writes: { body: any; key: string | undefined }[] = [];
  const waiting = {
    ...row,
    canonicalPatientId: row.patientId,
    readiness: {
      ...row.readiness,
      paymentStatus: "settled",
      preparationStatus: "complete",
    },
  };
  await page.route(/\/api\/v1\/staff\/reception\/day(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: {
          day: row.operatingDay,
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows: [waiting],
          counts: {
            waiting: 1,
            inRoom: 1,
            expected: 0,
            postConsultation: 0,
            previous: 0,
          },
          room: {
            ...waiting,
            visitId: "other-occupant",
            patientId: "other-patient",
            status: "in_room",
          },
          hasMore: false,
        },
      },
    }),
  );
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: { ...waiting, version },
            entryWarnings: ["out_of_turn"],
          },
        },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/room-entry", (route) => {
    writes.push({
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    if (writes.length === 1) {
      version = 9;
      return route.fulfill({
        status: 409,
        json: {
          error: { code: "conflict", message: "Record version changed" },
        },
      });
    }
    return route.fulfill({
      json: { data: { ...waiting, status: "in_room", version: 10 } },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  const queue = page.locator(".reception-queue-panel");
  await queue.getByRole("button", { name: "Enter Room", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Enter Room", exact: true });
  await expect(
    dialog.getByText(row.patientName, { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("Allow the patient to enter the consultation room?", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.locator(
      "input, textarea, select, details, .reception-dialog-identity",
    ),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
  const confirm = dialog.getByRole("button", {
    name: "Enter Room",
    exact: true,
  });
  await expect(dialog).toContainText(
    "This visit is not next in the queue. You can continue to admit the patient.",
  );
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(
    dialog.getByRole("alert").filter({ hasText: "Record version changed" }),
  ).toContainText("Record version changed");
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toEqual({ version: 8 });
  expect(writes[0].key).toBeTruthy();
  await page.evaluate(() => (window as any).preparationRefresh());
  await dialog
    .getByRole("button", { name: "Use Reviewed Current Version", exact: true })
    .click();
  expect(writes).toHaveLength(1);
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1].body).toEqual({ version: 9 });
  expect(writes[1].key).not.toBe(writes[0].key);
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("room exit shortcut confirms the exact visit and requires reviewed retry after a version conflict", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["queue.read", "queue.manage"]);
  let version = 8,
    finished = false;
  const writes: { body: any; key: string }[] = [];
  const inRoom = {
    ...row,
    canonicalPatientId: row.patientId,
    status: "in_room",
    version: 7,
  };
  await page.route(/\/api\/v1\/staff\/reception\/day(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        data: {
          day: row.operatingDay,
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows:
            !finished &&
            new URL(route.request().url()).searchParams.get("status") ===
              "in_room"
              ? [inRoom]
              : [],
          room: finished ? null : inRoom,
          counts: {
            waiting: 0,
            inRoom: finished ? 0 : 1,
            postConsultation: finished ? 1 : 0,
            expected: 0,
            previous: 0,
          },
          hasMore: false,
        },
      },
    }),
  );
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({ json: { data: { visit: { ...inRoom, version } } } }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/room-exit", (route) => {
    writes.push({
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    if (writes.length === 1) {
      version = 9;
      return route.fulfill({
        status: 409,
        json: {
          error: { code: "conflict", message: "Record version changed" },
        },
      });
    }
    finished = true;
    return route.fulfill({
      json: { data: { ...inRoom, status: "post_consultation", version: 10 } },
    });
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await page
    .locator(".reception-queue-counts")
    .getByRole("button", { name: /In Room/ })
    .click();
  const queue = page.locator(".reception-queue-panel");
  await queue.getByRole("button", { name: "Exit Room", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Exit Room", exact: true });
  await expect(
    dialog.getByText("Maya Synthetic", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText(
      "After the patient leaves the room, mark the visit as consulted or return it to waiting?",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(dialog.locator("input, textarea")).toHaveCount(0);
  expect(writes).toEqual([]);
  const confirm = dialog.getByRole("button", {
    name: "Exit Room",
    exact: true,
  });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Record version changed",
  );
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toEqual({ version: 8, status: "post_consultation" });
  expect(writes[0].key).toBeTruthy();
  await page.evaluate(() => (window as any).preparationRefresh());
  const review = dialog.getByRole("button", {
    name: "Use Reviewed Current Version",
    exact: true,
  });
  await expect(review).toBeVisible();
  expect(writes).toHaveLength(1);
  await review.click();
  expect(writes).toHaveLength(1);
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    queue.getByRole("button", { name: "Exit Room", exact: true }),
  ).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1].body).toEqual({ version: 9, status: "post_consultation" });
  expect(writes[1].key).not.toBe(writes[0].key);
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("switching focused patient actions preserves unsaved measurements for the same visit", async ({
  page,
}) => {
  const calls = await measurementsFixture(page, [
    "queue.read",
    "visits.intake",
    "visits.intake.create",
    "results.capture",
  ]);
  const queue = page.locator(".reception-queue-panel");
  await (
    await rowAction(page, queue, "measurements", "Complaint and Measurements")
  ).click();
  const measurements = page.getByRole("dialog", {
    name: "Complaint and Measurements",
    exact: true,
  });
  await beginEdit(measurements);
  await measurements
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Synthetic draft retained while checking results");
  await measurements.getByLabel("Weight · kg", { exact: true }).fill("19.5");
  await measurements
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await (await rowAction(page, queue, "results", "Test Results")).click();
  const results = page.getByRole("dialog", {
    name: "Test Results",
    exact: true,
  });
  await expect(
    results.getByRole("heading", {
      name: "Doctor-Ordered Tests",
      exact: true,
    }),
  ).toBeVisible();
  await results.getByRole("button", { name: "Close", exact: true }).click();
  await (
    await rowAction(page, queue, "measurements", "Complaint and Measurements")
  ).click();
  await expect(
    measurements.getByLabel("Chief Complaint", { exact: true }),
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
    "visits.intake.create",
    "visits.delete",
  ]);
  const queue = page.locator(".reception-queue-panel");
  await (
    await rowAction(page, queue, "measurements", "Complaint and Measurements")
  ).click();
  const measurements = page.getByRole("dialog", {
    name: "Complaint and Measurements",
    exact: true,
  });
  await beginEdit(measurements);
  await measurements
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Synthetic saved intake");
  await measurements.getByLabel("Weight · kg", { exact: true }).fill("18.5");
  await measurements.getByLabel("Height · cm", { exact: true }).fill("105");
  await measurements.getByLabel("Temperature · °C", { exact: true }).fill("50");
  await measurements
    .getByLabel("Height Posture", { exact: true })
    .selectOption("standing");
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
  await measurements.getByRole("button", { name: "Save", exact: true }).click();
  // The range failure is handed to the application-wide validation toast and
  // is never repeated as an inline alert inside the measurements window.
  await expect(
    measurements.getByLabel("Temperature · °C", { exact: true }),
  ).toHaveJSProperty(
    "validationMessage",
    "Temperature must be between 25 and 45 °C.",
  );
  await expect(measurements.locator("p[role=alert]")).toHaveCount(0);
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
  await expect(measurements).toHaveCount(0);
  await (
    await rowAction(page, queue, "measurements", "Complaint and Measurements")
  ).click();
  await expect(
    measurements.getByLabel("Chief Complaint", { exact: true }),
  ).toHaveValue("Synthetic saved intake");
  await expect(
    measurements.getByLabel("Correction Reason", { exact: true }),
  ).toHaveCount(0);
  await beginEdit(measurements);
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
  await expect(measurements).toHaveCount(0);
  await (
    await rowAction(page, queue, "measurements", "Complaint and Measurements")
  ).click();
  await expect(
    measurements.getByLabel("Weight · kg", { exact: true }),
  ).toHaveValue("19.5");
  await measurements
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await (await rowAction(page, queue, "cancel", "Cancel Visit")).click();
  const cancellation = page.getByRole("dialog", {
    name: "Cancel Visit",
    exact: true,
  });
  await cancellation
    .getByLabel("Cancellation Reason", { exact: true })
    .fill("Synthetic patient left before consultation");
  expect(calls.filter((call) => call.method !== "GET")).toHaveLength(2);
  await cancellation
    .getByRole("button", {
      name: "Confirm Cancellation",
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

test("focused measurements remain open while saving and after a rejected save", async ({
  page,
}) => {
  await measurementsFixture(page, [
    "queue.read",
    "visits.intake",
    "visits.intake.create",
  ]);
  await page.evaluate(() => (window as any).preparationLanguage("ar"));
  const queue = page.locator(".reception-queue-panel");
  await (
    await rowAction(page, queue, "measurements", "الشكوى والقياسات")
  ).click();
  const dialog = page.getByRole("dialog", {
    name: "الشكوى والقياسات",
    exact: true,
  });
  let finish: ((accepted: boolean) => Promise<void>) | undefined;
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    finish = (accepted) =>
      accepted
        ? route.fallback()
        : route.fulfill({
            status: 400,
            json: {
              error: {
                code: "invalid_input",
                message: "تعذر حفظ بيانات الاختبار",
              },
            },
          });
  });
  await beginEdit(dialog, "ar");
  await dialog
    .getByLabel("الشكوى الرئيسية", { exact: true })
    .fill("شكوى اختبار");
  await dialog.getByLabel("الوزن · كيلوجرام", { exact: true }).fill("18.5");
  const save = dialog.getByRole("button", { name: "حفظ", exact: true });
  await save.click();
  await expect.poll(() => !!finish).toBe(true);
  await expect(dialog).toBeVisible();
  await expect(save).toBeDisabled();
  await finish!(false);
  await expect(dialog.getByRole("alert")).toHaveText(
    "تعذر حفظ بيانات الاختبار",
  );
  await expect(
    dialog.getByLabel("الوزن · كيلوجرام", { exact: true }),
  ).toHaveValue("18.5");
  await expect(save).toBeEnabled();
  finish = undefined;
  await save.click();
  await expect.poll(() => !!finish).toBe(true);
  await expect(dialog).toBeVisible();
  await finish!(true);
  await expect(dialog).toHaveCount(0);
  await (
    await rowAction(page, queue, "measurements", "الشكوى والقياسات")
  ).click();
  await expect(
    dialog.getByLabel("الشكوى الرئيسية", { exact: true }),
  ).toHaveValue("شكوى اختبار");
  await expect(
    dialog.getByLabel("الوزن · كيلوجرام", { exact: true }),
  ).toHaveValue("18.5");
});

test("previous waiting patients retain row actions while expected and completed rows do not", async ({
  page,
}) => {
  await queueFixture(page, "en");
  const previous = page.locator("tbody tr").filter({
    has: page.locator(".reception-child", { hasText: "Previous child" }),
  });
  for (const [action, , label] of actions)
    await expect(await rowAction(page, previous, action, label)).toBeVisible();
  await (await rowAction(page, previous, "edit", "Edit Visit")).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).rowActionCalls.at(-1)))
    .toEqual({
      visitId: "previous",
      patientId: "previous-child",
      action: "edit",
    });
  for (const patientName of ["Expected child", "Finished child"]) {
    const row = page.locator("tbody tr").filter({
      has: page.locator(".reception-child", { hasText: patientName }),
    });
    for (const [, , label] of actions)
      await expect(
        row.getByRole("button", { name: label, exact: true }),
      ).toHaveCount(0);
  }
  const room = page.locator("tbody tr").filter({
    has: page.locator(".reception-child", { hasText: "Room child" }),
  });
  await expect(
    await rowAction(page, room, "cancel", "Cancel Visit"),
  ).toBeDisabled();
  for (const [action, , label] of actions.filter(
    ([action]) => action !== "cancel",
  )) {
    const button = await rowAction(page, room, action, label);
    await expect(button).toBeEnabled();
  }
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
    await rowAction(
      page,
      page.locator("tbody tr").first(),
      "measurements",
      "Complaint and Measurements",
    ),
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
    await rowAction(
      page,
      page.locator("tbody tr").first(),
      "results",
      "Test Results",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Complaint and Measurements",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.evaluate(() =>
    (window as any).rowActionPermissions(["queue.read", "patients.register"]),
  );
  await expect(
    page.getByRole("button", { name: "Edit Visit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cancel Visit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Test Results", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window as any).rowActionPermissions(["*"]));
  await expect(
    await rowAction(
      page,
      page.locator("tbody tr").first(),
      "edit",
      "Edit Visit",
    ),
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
