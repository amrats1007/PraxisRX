import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
// Synthetic routes require the same worker isolation as reception-layout tests.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));
const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{RegistrationDialog}from'./src/registration/registration-dialog';import{ExternalResultCard}from'./src/investigations/external-result-form';import{QueuePanel}from'./src/reception/reception-queue';import{AppContext}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';const which=document.body.dataset.case;const actor={id:'synthetic',portal:'staff',permissions:which==='external'?['results.read']:['*']};function Fixture(){const[ready,setReady]=useState(false);window.reviewReady=()=>setReady(true);const context={lang:'en',t:k=>dictionary.en[k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,drafts:{current:{}},receptionDrafts:{current:{}},changed:()=>{},notify:()=>{}};const patient={id:'original-child',name:'Synthetic Child',dob:'2022-01-01',phone:'01000000000'};const appointment={id:'original-appointment',patientId:patient.id,patientName:patient.name,version:3,visitType:'exam',priority:'normal',status:'no_show',startAt:'2020-01-14T09:00:00Z',endAt:'2020-01-14T09:05:00Z',priceMinor:2500};const row={id:'visit:visit-a',kind:'visit',patientId:patient.id,canonicalPatientId:patient.id,patientName:patient.name,dob:patient.dob,visitId:'visit-a',version:1,status:'waiting',operatingDay:'2026-10-14',visitType:'exam',priority:'normal',source:'staff',readiness:{paymentStatus:ready?'settled':'outstanding',preparationStatus:ready?'complete':'incomplete',settled:ready,hasPendingTransfer:false}};return <AppContext.Provider value={context}>{which==='external'?<ExternalResultCard id='external-a'/>:which==='queue'?<QueuePanel day={{day:'2026-10-14',rows:[row],counts:{expected:0,waiting:1,inRoom:0, postConsultation: 0,previous:0},room:null}} columns={['name'] } onSelect={()=>{}}/>:<RegistrationDialog clinic={{visitTypes:[{id:'exam',nameEn:'Examination',enabled:true,priceMinor:2500}]}} patient={patient} appointment={appointment} initialMode='arrival' onClose={()=>{}} onSaved={c=>{window.reviewSaved=c;}}/>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
async function fixture(page: any, kind: string) {
  const calls: any[] = [];
  await page.addInitScript(() => {
    let counter = 0;
    window.crypto.randomUUID ||= () =>
      `synthetic-review-key-${++counter}` as any;
  });
  await page.route("http://review.praxisrx.invalid/**", async (route: any) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html><body data-case="${kind}"><div id="root"></div></body></html>`,
      });
    calls.push({
      path,
      method: request.method(),
      body: request.method() === "POST" ? request.postDataJSON() : null,
    });
    if (path.includes("/attachments/"))
      return route.fulfill({
        contentType: "application/pdf",
        body: Buffer.from("%PDF-1.4 Synthetic report"),
      });
    let data: any = [];
    if (path.endsWith("/holidays/availability"))
      return route.fulfill({
        json: {
          data: allAllowedHolidayAvailability(
            new URL(request.url()),
            "2026-10-23",
          ),
        },
      });
    if (path.endsWith("/application-access"))
      data = openApplicationStates(
        kind === "external" ? ["results.read"] : ["*"],
      );
    if (path.includes("/external-results/"))
      data = {
        id: "external-a",
        patientId: "original-child",
        name: "Synthetic external report",
        category: "laboratory",
        status: "captured",
        version: 2,
        attachmentIds: ["original-file"],
        result: {},
        recordId: "record-a",
        source: "patient",
        sourceId: "",
        restricted: false,
      };
    if (path.includes("/patients/"))
      data = {
        id: "original-child",
        name: "Synthetic Child",
        dob: "2022-01-01",
        phone: "01000000000",
      };
    if (request.method() === "POST")
      data = {
        id: "arrived-visit",
        patientId: "original-child",
        appointmentId: "original-appointment",
      };
    return route.fulfill({ json: { data } });
  });
  await page.goto("http://review.praxisrx.invalid");
  await page.addScriptTag({ content: code });
  return calls;
}
test("late arrival keeps the original appointment and version without requesting a reason", async ({
  page,
}) => {
  const calls = await fixture(page, "late");
  await expect(
    page.getByLabel("Late arrival reason", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: "Confirm Arrival and Queue", exact: true })
      .locator("svg.lucide-user-check"),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Confirm Arrival and Queue", exact: true })
    .click();
  await expect
    .poll(
      () =>
        calls.filter((x) => x.path.endsWith("/visits") && x.method === "POST")
          .length,
    )
    .toBe(1);
  expect(
    calls.find((x) => x.path.endsWith("/visits") && x.method === "POST").body,
  ).toMatchObject({
    patientId: "original-child",
    appointmentId: "original-appointment",
    appointmentVersion: 3,
  });
  expect(
    calls.find((x) => x.path.endsWith("/visits") && x.method === "POST").body,
  ).not.toHaveProperty("lateArrivalReason");
  expect(calls.some((call) => call.path.endsWith("/room-entry"))).toBe(false);
  await expect
    .poll(() => page.evaluate(() => (window as any).reviewSaved))
    .toMatchObject({
      patientId: "original-child",
      appointmentId: "original-appointment",
      visitId: "arrived-visit",
    });
});
test("review fix result-only staff can inspect the exact uploaded report", async ({
  page,
}) => {
  const calls = await fixture(page, "external");
  await page
    .getByRole("button", {
      name: "View / Download Original Document",
      exact: false,
    })
    .click();
  await expect
    .poll(
      () =>
        calls.filter(
          (x) => x.path === "/api/v1/staff/attachments/original-file",
        ).length,
    )
    .toBe(1);
  await expect(
    page.getByRole("button", {
      name: "Review and approve result",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(
    calls.some(
      (x) =>
        x.path === "/api/v1/staff/attachments" || x.path.includes("/patients"),
    ),
  ).toBe(false);
});
test("review fix queue fee remains visible without preparation badges across live changes", async ({
  page,
}) => {
  await fixture(page, "queue");
  await expect(
    page.getByLabel("Outstanding fee", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Preparation incomplete", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Enter Room", exact: true }),
  ).toBeDisabled();
  await page.evaluate(() => (window as any).reviewReady());
  await expect(page.getByLabel("Fees settled", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Preparation complete", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Enter Room", exact: true }),
  ).toBeEnabled();
  await expect(page.getByLabel("Outstanding fee", { exact: true })).toHaveCount(
    0,
  );
});

for (const permission of ["none", "payments.record", "visits.intake"])
  test(`review fix protected filters and columns follow ${permission} authority`, async ({
    page,
  }) => {
    const f = await receptionFixture(page, {
      permissions: [
        "queue.read",
        ...(permission === "none" ? [] : [permission]),
      ],
    });
    f.setPreferences({
      ...f.preferences(),
      columns: ["name", "payment", "preparation"],
    });
    await page.reload();
    await openReceptionFilters(page, "queue");
    const payment = page.getByRole("combobox", {
      name: "Visit fee status",
      exact: true,
    });
    const preparation = page.getByRole("combobox", {
      name: "Preparation Status",
      exact: true,
    });
    await expect(payment).toHaveCount(permission === "payments.record" ? 1 : 0);
    await expect(preparation).toHaveCount(
      permission === "visits.intake" ? 1 : 0,
    );
    if (permission === "payments.record") {
      await payment.selectOption("transfer_pending");
      await expect
        .poll(() =>
          f.requests.some(
            (path) =>
              path.includes("/reception/day?") &&
              new URL(path, "http://fixture.invalid").searchParams.get(
                "payment",
              ) === "transfer_pending",
          ),
        )
        .toBe(true);
    }
    if (permission === "visits.intake") {
      await preparation.selectOption("incomplete");
      await expect
        .poll(() =>
          f.requests.some(
            (path) =>
              path.includes("/reception/day?") &&
              new URL(path, "http://fixture.invalid").searchParams.get(
                "preparation",
              ) === "incomplete",
          ),
        )
        .toBe(true);
    }
    expect(
      f.requests.some((path) =>
        new URL(path, "http://fixture.invalid").searchParams.has(
          permission === "visits.intake" ? "payment" : "preparation",
        ),
      ),
    ).toBe(false);
    const queue = page.locator(".reception-queue-table");
    await expect(
      queue.getByRole("columnheader", { name: "Visit Fee", exact: true }),
    ).toHaveCount(permission === "payments.record" ? 1 : 0);
    await expect(
      queue.getByRole("columnheader", { name: "Preparation", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Customize desk", exact: true }),
    ).toHaveCount(0);
    expect(f.mutations).toHaveLength(0);
  });

test("review fix stored authorized readiness view restores its protected filters", async ({
  page,
}) => {
  const f = await receptionFixture(page, {
    permissions: ["queue.read", "payments.record", "visits.intake"],
  });
  f.setPreferences({
    ...f.preferences(),
    columns: ["name", "payment", "preparation"],
    views: [
      {
        id: "financial",
        name: "Financial readiness",
        panel: "queue",
        sort: "queue",
        filters: {
          payment: "unpaid",
          preparation: "incomplete",
          source: "Custom source",
          fromTime: "08:00",
          toTime: "09:00",
        },
      },
    ],
  });
  await page.reload();
  await openReceptionFilters(page, "queue");
  await page
    .getByRole("button", { name: "Financial readiness", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Payment Status", exact: true }),
  ).toHaveValue("unpaid");
  await expect(
    page.getByRole("combobox", { name: "Preparation Status", exact: true }),
  ).toHaveValue("needs_preparation");
  await expect(
    page.getByRole("combobox", { name: "Registration Source", exact: true }),
  ).toHaveValue("Custom source");
  await expect
    .poll(() =>
      f.requests.some((path) => {
        const q = new URL(path, "http://fixture.invalid").searchParams;
        return (
          q.get("payment") === "unpaid" &&
          q.get("preparation") === "needs_preparation" &&
          q.get("source") === "Custom source" &&
          !q.has("fromTime") &&
          !q.has("toTime")
        );
      }),
    )
    .toBe(true);
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("columnheader", { name: "Payment Method", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("columnheader", { name: "Preparation", exact: true }),
  ).toHaveCount(0);
  expect(f.mutations).toHaveLength(0);
});

test("review fix old protected preferences omit revoked data while retaining permitted filters", async ({
  page,
}) => {
  const f = await receptionFixture(page, { permissions: ["queue.read"] });
  f.setPreferences({
    version: 5,
    layout: "queue",
    queueShare: 55,
    density: "comfortable",
    columns: ["name", "payment", "preparation"],
    views: [
      {
        id: "old-ready",
        name: "Preserved view",
        panel: "queue",
        sort: "queue",
        filters: {
          priority: "urgent",
          payment: "outstanding",
          preparation: "incomplete",
        },
      },
    ],
  });
  await page.reload();
  await openReceptionFilters(page, "queue");
  await expect(
    page.getByRole("button", { name: "Preserved view", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Preserved view", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Visit Priority", exact: true }),
  ).toHaveValue("urgent");
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("columnheader", { name: "Visit Fee", exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .locator(".reception-queue-table")
      .getByRole("columnheader", { name: "Preparation", exact: true }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      f.requests.filter((path) => path.includes("/reception/day?")).at(-1),
    )
    .toContain("priority=urgent");
  await page.reload();
  await openReceptionFilters(page, "queue");
  await page
    .getByRole("button", { name: "Preserved view", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Visit Priority", exact: true }),
  ).toHaveValue("urgent");
  expect(f.mutations).toHaveLength(0);
  expect(
    f.requests.some((path) => {
      const q = new URL(path, "http://fixture.invalid").searchParams;
      return q.has("payment") || q.has("preparation");
    }),
  ).toBe(false);
});
