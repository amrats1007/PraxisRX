import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { bookingRequestFixture } from "./booking-request-fixture";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";

const bundle = buildSync({
  stdin: {
    contents: `import React from "react"; import { createRoot } from "react-dom/client"; import { Appointments, Queue } from "./src/shared/operations"; import { AppContext } from "./src/shared/ui"; import { dictionary } from "./src/shared/i18n";
      const guardian=document.body.dataset.portal==="guardian", walkin=document.body.dataset.mode==="walkin";
      const context={lang:"en",t:key=>dictionary.en[key]||key,actor:{id:"synthetic-actor",portal:guardian?"guardian":"staff",permissions:["*"]},online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:{current:{}},receptionAccessPending:false,changed:()=>{},notify:(message,error=false)=>{const output=document.createElement("p"); output.dataset.notification=String(error); output.textContent=message; document.body.append(output);}};
      createRoot(document.getElementById("root")).render(<AppContext.Provider value={context}>{walkin?<Queue clinic={{visitTypes:[]}}/>:<Appointments guardian={guardian} clinic={{visitTypes:[{id:"examination",nameAr:"كشف",nameEn:"Examination",enabled:true,priceMinor:0}]}}/>}</AppContext.Provider>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
});

async function bookingFixture(
  page: Page,
  { guardian = false, walkin = false, error = "daily_visit_limit" } = {},
) {
  const attempts: Record<string, unknown>[] = [];
  const paths: string[] = [];
  const pendingRequests: Record<string, unknown>[] = [];
  await page.route("http://booking.praxisrx.invalid/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/")) {
      await route.fulfill({
        contentType: "text/html",
        body: `<html><body data-portal="${guardian ? "guardian" : "staff"}" data-mode="${walkin ? "walkin" : "booking"}"><div id="root"></div></body></html>`,
      });
      return;
    }
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      attempts.push(body);
      paths.push(path);
      if (guardian && path.endsWith("/booking-requests")) {
        const pending = {
          ...body,
          id: "pending-request",
          patientName: "Synthetic child",
          guardianName: "Synthetic guardian",
          status: "pending",
          effectiveStatus: "pending",
          version: 1,
        };
        pendingRequests.push(pending);
        return route.fulfill({ json: { data: pending } });
      }
      await route.fulfill(
        body.capacityOverride
          ? { json: { data: { id: "confirmed-booking" } } }
          : {
              status: 409,
              json: {
                error: { code: error, message: "Daily booking limit reached" },
              },
            },
      );
      return;
    }
    const patient = { id: "child", name: "Synthetic child", verified: true };
    let data: unknown = [];
    if (path.endsWith("/booking-requests")) data = pendingRequests;
    else if (path.endsWith("/patients")) data = [patient];
    else if (path.endsWith("/children"))
      data = { patients: [patient], requests: [] };
    else if (path.endsWith("/workflow-settings"))
      data = {
        schedule: {
          visitTypes: [
            {
              id: "examination",
              nameAr: "كشف",
              nameEn: "Examination",
              enabled: true,
              priceMinor: 0,
            },
          ],
        },
        vitals: { fields: [] },
      };
    else if (path.endsWith("/slots"))
      data = [
        {
          startAt: "2030-01-14T09:00:00Z",
          endAt: "2030-01-14T09:15:00Z",
          visitType: "examination",
          priority: "normal",
          priceMinor: 0,
          capacityReached: true,
        },
      ];
    else if (path.endsWith("/dashboard")) data = { queue: [] };
    await route.fulfill({ json: { data } });
  });
  await page.goto("http://booking.praxisrx.invalid/");
  await page.evaluate(() => {
    let key = 0;
    window.crypto.randomUUID ||= () =>
      `synthetic-${++key}` as `${string}-${string}-${string}-${string}-${string}`;
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  if (walkin)
    await page.getByText("Walk-in Attendance", { exact: true }).click();
  await expect(
    page.locator('.patient-picker option[value="child"]'),
  ).toHaveCount(1);
  await page.locator(".patient-picker select").selectOption("child");
  await page
    .locator(
      walkin ? 'select[name="visitType"]' : 'select[aria-label="Visit Type"]',
    )
    .selectOption("examination");
  if (walkin)
    await page.locator('input[name="slotAt"]').fill("2030-01-14T11:00");
  else {
    await page.locator(".slots button").first().click();
    if (!guardian)
      await page.locator('select[name="source"]').selectOption("staff");
  }
  return { attempts, paths };
}

test("staff confirms a full day before booking above its capacity", async ({
  page,
}) => {
  const { attempts, paths } = await bookingFixture(page);
  let confirmations = 0;
  page.on("dialog", async (dialog) => {
    confirmations++;
    await dialog.accept();
  });
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("[data-notification]")).toHaveCount(1);
  expect(confirmations).toBe(1);
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).not.toHaveProperty("capacityOverride");
  expect(attempts[1]).toMatchObject({
    patientId: "child",
    startAt: "2030-01-14T09:00:00Z",
    visitType: "examination",
    capacityOverride: true,
  });
  await expect(page.locator("[data-notification]")).toHaveAttribute(
    "data-notification",
    "false",
  );
});

test("declining capacity confirmation keeps the booking unsaved", async ({
  page,
}) => {
  const { attempts, paths } = await bookingFixture(page);
  let confirmations = 0;
  page.on("dialog", async (dialog) => {
    confirmations++;
    await dialog.dismiss();
  });
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("[data-notification]")).toHaveCount(1);
  expect(confirmations).toBe(1);
  expect(attempts).toHaveLength(1);
  await expect(page.locator("[data-notification]")).toHaveAttribute(
    "data-notification",
    "true",
  );
});

test("a guardian submits an unconfirmed request without a capacity override", async ({
  page,
}) => {
  await serveRegistrationBuild(page);
  const { posts } = await bookingRequestFixture(page, { guardian: true });
  let confirmations = 0;
  page.on("dialog", async (dialog) => {
    confirmations++;
    await dialog.dismiss();
  });
  await page.locator(".patient-picker select").selectOption("child");
  await page.getByLabel("Visit Type", { exact: true }).selectOption("consult");
  await page
    .getByRole("button", { name: "Send Booking Request", exact: true })
    .click();
  await expect.poll(() => posts.length).toBe(1);
  expect(confirmations).toBe(0);
  expect(posts[0].body).not.toHaveProperty("capacityOverride");
  expect(posts[0].path).toBe("/guardian/booking-requests");
  await expect(
    page
      .locator('.guardian-booking-request-item[data-status="pending"]')
      .getByText("نورا محمد", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".guardian-confirmed-bookings")
      .getByText("نورا محمد", { exact: true }),
  ).toHaveCount(0);
});

test("an unavailable interval cannot be bypassed as a capacity override", async ({
  page,
}) => {
  const { attempts, paths } = await bookingFixture(page, {
    error: "slot_unavailable",
  });
  let confirmations = 0;
  page.on("dialog", async (dialog) => {
    confirmations++;
    await dialog.dismiss();
  });
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("[data-notification]")).toHaveCount(1);
  expect(confirmations).toBe(0);
  expect(attempts).toHaveLength(1);
});

test("walk-in attendance requires the same explicit capacity confirmation", async ({
  page,
}) => {
  const { attempts, paths } = await bookingFixture(page, { walkin: true });
  let confirmations = 0;
  page.on("dialog", async (dialog) => {
    confirmations++;
    await dialog.accept();
  });
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("[data-notification]")).toHaveCount(1);
  expect(confirmations).toBe(1);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toMatchObject({
    patientId: "child",
    visitType: "examination",
    capacityOverride: true,
  });
});
