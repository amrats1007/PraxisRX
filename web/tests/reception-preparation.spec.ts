import { buildSync as buildTaskLabelFixture } from "esbuild";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { preparationFixture, row } from "./reception-preparation-fixture";
import { openReceptionFilters } from "./helpers/reception-fixture";

test("preparation displays numeric patient references without requiring registry access", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await expect(dialog.locator(".reception-dialog-identity bdi")).toHaveText(
    "2468",
  );
  const identifiers = dialog.locator("details").filter({
    has: page.locator("summary", { hasText: "Current patient identifier" }),
  });
  await identifiers.locator("summary").click();
  await expect(identifiers.locator("bdi")).toHaveText(["2468", "1234"]);
  expect(calls.some((call) => call.path.includes("/staff/patients"))).toBe(
    false,
  );
  expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
});

test("row preparation allows partial save then completion", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.locator(".reception-preparation-registration"),
  ).toHaveAttribute("open", "");
  await expect(dialog.getByLabel("Visit type", { exact: true })).toBeVisible();
  await expect(
    dialog.getByLabel("Queue position", { exact: true }),
  ).toBeVisible();
  const footer = dialog.locator(".reception-preparation-footer");
  await expect(
    footer.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveAttribute("form", "reception-intake-visit-a");
  await expect(
    dialog
      .locator(".registration-intake-details")
      .getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.locator("details").filter({
      has: page.locator("summary", { hasText: "Register and cash receipt" }),
    }),
  ).not.toHaveAttribute("open", "");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Synthetic cough");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect(
    dialog.getByText("Preparation complete", { exact: true }),
  ).toBeVisible();
  expect(
    calls.some(
      (x) => x.path === "/api/v1/staff/reception/visits/visit-a/preparation",
    ),
  ).toBeTruthy();
  expect(
    calls.some(
      (x) => x.path.includes("/patients") || x.path.includes("/records"),
    ),
  ).toBeFalsy();
  await dialog.getByRole("button", { name: "Enter room", exact: true }).click();
  await expect(
    dialog.getByText("Visit payment is incomplete", { exact: true }),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
});
test("preparation footer preserves pending-command and revoked-access guards", async ({
  page,
}) => {
  await preparationFixture(page);
  let finish: (() => Promise<void>) | undefined;
  let submissions = 0;
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    submissions++;
    finish = () => route.fulfill({ json: { data: { ...row, version: 4 } } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Owned partial intake");
  const save = dialog
    .locator(".reception-preparation-footer")
    .getByRole("button", { name: "Save intake", exact: true });
  await save.click();
  await expect.poll(() => submissions).toBe(1);
  await expect(save).toBeDisabled();
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read"]),
  );
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  await finish!();
  await page.evaluate(() =>
    (window as any).preparationPermissions(["queue.read", "visits.intake"]),
  );
  await expect(
    dialog.getByText(
      "Review and adopt an existing record to resolve the previous command. Absence from this page does not prove it failed.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
  expect(submissions).toBe(1);
});

test("read-only preparation has no footer write action", async ({ page }) => {
  await preparationFixture(page, ["queue.read", "clinical.read"]);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.locator(".reception-preparation-footer button"),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Save intake", exact: true }),
  ).toHaveCount(0);
});

test("unverified transfer is not paid", async ({ page }) => {
  await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Payment outstanding", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog
      .locator(".reception-counts")
      .getByText("Transfer awaiting verification", { exact: true }),
  ).toBeVisible();
});

test("live intake keeps edited version and other section drafts", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Local draft");
  await dialog
    .getByRole("combobox", { name: "Payment treatment", exact: true })
    .selectOption("cash");
  await dialog
    .getByLabel("Receipt reference", { exact: true })
    .fill("Keep financial draft");
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: { ...row, version: 9 },
            intake: {
              version: 9,
              chiefComplaint: "Server update",
              observations: {},
              requirements: ["chiefComplaint"],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    dialog
      .locator("section")
      .filter({
        has: page.getByRole("heading", { name: "Complaint and measurements" }),
      })
      .getByRole("alert")
      .filter({ hasText: "Record changed." }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Local draft");
  await dialog
    .getByLabel("Correction reason", { exact: true })
    .fill("Review concurrent correction");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((x) => x.path.endsWith("/observations")).length)
    .toBe(1);
  expect(
    calls.find((x) => x.path.endsWith("/observations"))?.body.version,
  ).toBe(3);
  await expect(
    dialog.getByLabel("Receipt reference", { exact: true }),
  ).toHaveValue("Keep financial draft");
});

test("optional external result never blocks server room entry and unavailable fee stays explicit", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let unavailable = true;
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: {
              ...row,
              readiness: unavailable
                ? {
                    paymentStatus: "unavailable",
                    reason: "consultation_charge_missing",
                    hasPendingTransfer: false,
                    preparationStatus: "complete",
                  }
                : {
                    paymentStatus: "settled",
                    settled: true,
                    hasPendingTransfer: true,
                    preparationStatus: "complete",
                  },
            },
          },
        },
      }),
  );
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await expect(
    page.getByText(
      "Financial readiness unavailable — financial review required",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Visit fee settled", { exact: true }),
  ).toHaveCount(0);
  unavailable = false;
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByText("Visit fee settled", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".reception-counts")
      .getByText("Transfer awaiting verification", { exact: true }),
  ).toBeVisible();
  await page.route("**/api/v1/staff/visits/visit-a/room-entry", (route) => {
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    return route.fulfill({
      json: { data: { ...row, status: "in_room", version: 4 } },
    });
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Enter room", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/room-entry")).length)
    .toBe(1);
  expect(
    calls.some(
      (c) =>
        c.method === "POST" && /external|test-orders|attachments/.test(c.path),
    ),
  ).toBeFalsy();
});
test("queue urgency and display sorting never submit queue mutations", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let current = [
    {
      ...row,
      id: "first",
      visitId: "first",
      patientName: "First manual",
      priority: "normal",
      queueOrder: 1,
    },
    {
      ...row,
      id: "urgent",
      visitId: "urgent",
      patientName: "Urgent manual",
      priority: "urgent",
      queueOrder: 2,
    },
  ];
  await page.route("**/api/v1/staff/reception/day?*", (route) =>
    route.fulfill({
      json: {
        data: {
          day: "2030-01-14",
          serverNow: "2030-01-14T10:00:00Z",
          nextDayAt: "2030-01-14T22:00:00Z",
          rows: current,
          counts: {
            waiting: current.length,
            expected: 0,
            inRoom: 0,
            postConsultation: 0,
            previous: 0,
          },
        },
      },
    }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(page.locator("tbody tr").first()).toContainText("First manual");
  await expect(page.locator("tbody tr").nth(1)).toContainText("Urgent");
  current.push({
    ...row,
    id: "later",
    visitId: "later",
    patientName: "Later arrival",
    queueOrder: 3,
  });
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(page.locator("tbody tr").last()).toContainText("Later arrival");
  await openReceptionFilters(page, "queue");
  await page.getByLabel("Queue sort").selectOption("name");
  await page.locator(".reception-queue-search-filters > summary").click();
  await page.getByLabel("Queue priority").selectOption("urgent");
  expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
});
test("mobile preparation internal scroll focus Escape and bilingual themes", async ({
  page,
}) => {
  await preparationFixture(page);
  const css = readdirSync(resolve("dist/assets")).find((n) =>
    n.endsWith(".css"),
  )!;
  await page.addStyleTag({
    content: readFileSync(resolve("dist/assets", css), "utf8"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const target = resolve(
    "../.superpowers/sdd/2026-10-13-reception-02-preparation/screenshots",
  );
  mkdirSync(target, { recursive: true });
  for (const lang of ["en", "ar"]) {
    await page.evaluate((l) => {
      (window as any).preparationLanguage(l);
      document.documentElement.lang = l;
      document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
    }, lang);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await page
        .getByRole("button", { name: "Maya Synthetic", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect
        .poll(() =>
          dialog
            .locator(".modal-content")
            .evaluate((el) => el.scrollHeight > el.clientHeight),
        )
        .toBeTruthy();
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBeTruthy();
      await page.screenshot({
        path: resolve(
          target,
          "preparation-mobile-" + lang + "-" + theme + ".png",
        ),
      });
      await dialog
        .locator(".modal-content")
        .evaluate((el) => (el.scrollTop = el.scrollHeight));
      await page.screenshot({
        path: resolve(
          target,
          "preparation-mobile-" + lang + "-" + theme + "-bottom.png",
        ),
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Maya Synthetic", exact: true }),
      ).toBeFocused();
    }
  }
});
test("measurement definitions and saved provenance remain pinned during live updates", async ({
  page,
}) => {
  const calls = await preparationFixture(page, ["visits.intake"]);
  let unit = "mg/L";
  const observation = {
    value: 7,
    unit: "mg/L",
    measuredAt: "2026-10-01T09:30:27Z",
    source: "lab",
  };
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: row,
            intake: {
              version: 3,
              chiefComplaint: "Original",
              observations: { marker: observation },
              requirements: ["marker"],
              fields: [
                {
                  key: "marker",
                  nameEn: "Custom marker",
                  nameAr: "مؤشر مخصص",
                  unit,
                },
              ],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByLabel("Chief complaint", { exact: true })
    .fill("Updated complaint");
  unit = "g/L";
  await page.evaluate(() => (window as any).preparationRefresh());
  await expect(
    page.getByLabel("Custom marker · mg/L", { exact: true }),
  ).toHaveValue("7");
  await page
    .getByLabel("Correction reason", { exact: true })
    .fill("Complaint correction only");
  await page.getByRole("button", { name: "Save intake", exact: true }).click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/observations")).length)
    .toBe(1);
  expect(
    calls.find((c) => c.path.endsWith("/observations"))?.body.observations
      .marker,
  ).toEqual(observation);
  expect(calls.some((c) => c.path.includes("workflow-settings"))).toBeFalsy();
});
test("preparation retains explicit manual queue and room-exit commands", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").locator(".reception-preparation-queue"),
  ).toHaveAttribute("open", "");
  await page
    .getByRole("dialog")
    .getByLabel("Queue position", { exact: true })
    .fill("2");
  await page
    .getByLabel("Queue change reason", { exact: true })
    .fill("Keep family sequence");
  await page
    .getByRole("button", { name: "Save queue order", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/queue")).length)
    .toBe(1);
  expect(calls.find((c) => c.path.endsWith("/queue"))?.body).toEqual({
    version: 3,
    queueOrder: 2,
    reason: "Keep family sequence",
  });
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: { data: { visit: { ...row, status: "in_room", version: 4 } } },
      }),
  );
  await page.evaluate(() => (window as any).preparationRefresh());
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Exit room", exact: true })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/room-exit")).length)
    .toBe(1);
  expect(calls.find((c) => c.path.endsWith("/room-exit"))?.body.version).toBe(
    4,
  );
});
test("registration priority and carry-forward refresh preserve dirty intake and never auto-reorder", async ({
  page,
}) => {
  const calls = await preparationFixture(page);
  let current: any = {
    ...row,
    operatingDay: "2030-01-13",
    queueOrder: 2,
    source: "Legacy clinic source",
  };
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: {
          data: {
            visit: current,
            intake: {
              version: current.version,
              chiefComplaint: "",
              observations: {},
              requirements: ["chiefComplaint"],
              fields: [],
              observationHistory: [],
            },
          },
        },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/registration", (route) => {
    const body = route.request().postDataJSON();
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body,
      key: route.request().headers()["idempotency-key"],
    });
    current = { ...current, priority: body.priority, version: 4 };
    return route.fulfill({ json: { data: current } });
  });
  await page.route("**/api/v1/staff/visits/visit-a/carry-forward", (route) => {
    calls.push({
      path: new URL(route.request().url()).pathname,
      method: "POST",
      body: route.request().postDataJSON(),
      key: route.request().headers()["idempotency-key"],
    });
    current = {
      ...current,
      version: 5,
      operatingDay: "2030-01-14",
      queueOrder: 3,
    };
    return route.fulfill({ json: { data: current } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByLabel("Chief complaint", { exact: true })
    .fill("Keep original intake");
  await expect(
    page.getByRole("dialog").locator(".reception-preparation-registration"),
  ).toHaveAttribute("open", "");
  const source = page.getByRole("dialog").getByRole("combobox", {
    name: "Source",
    exact: true,
  });
  await expect(source).toHaveValue("Legacy clinic source");
  await expect(source.locator('option[value="staff"]')).toHaveText("Reception");
  await page
    .getByRole("dialog")
    .getByLabel("Priority", { exact: true })
    .selectOption("urgent");
  await page.getByLabel("Registration change reason").fill("Clinical urgency");
  await page
    .getByRole("button", { name: "Save registration", exact: true })
    .click();
  await expect(
    page.getByText("Urgent — queue order retained", { exact: true }),
  ).toBeVisible();
  expect(calls.find((c) => c.path.endsWith("/registration"))?.body.source).toBe(
    "Legacy clinic source",
  );
  await expect(source).toHaveValue("Legacy clinic source");
  await expect(page.getByLabel("Chief complaint", { exact: true })).toHaveValue(
    "Keep original intake",
  );
  await page
    .getByText("Carry forward a waiting visit", { exact: true })
    .click();
  await page.getByLabel("Carry-forward reason").fill("Returned today");
  await page
    .getByRole("button", { name: "Carry waiting visit to today" })
    .click();
  await expect
    .poll(() => calls.filter((c) => c.path.endsWith("/carry-forward")).length)
    .toBe(1);
  expect(
    calls.find((c) => c.path.endsWith("/carry-forward"))?.body.version,
  ).toBe(4);
  expect(
    await page.evaluate(
      () =>
        (window as any).preparationDrafts.current["preparation:visit-a"]
          .versions.intake,
    ),
  ).toBe(3);
  await page.keyboard.press("Escape");
  await openReceptionFilters(page, "queue");
  await page.getByLabel("Queue sort").selectOption("arrival");
  expect(
    calls.filter((c) => c.path.endsWith("/queue") && c.method === "POST"),
  ).toHaveLength(0);
});

test("known room-exit version rejection requires explicit reviewed retry without editable fields", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 4;
  const exits: { key: string; body: any }[] = [];
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    (route) =>
      route.fulfill({
        json: { data: { visit: { ...row, status: "in_room", version } } },
      }),
  );
  await page.route("**/api/v1/staff/visits/visit-a/room-exit", (route) => {
    exits.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    if (exits.length === 1) {
      version = 5;
      return route.fulfill({
        status: 409,
        json: {
          error: { code: "conflict", message: "Record version changed" },
        },
      });
    }
    return route.fulfill({
      json: {
        data: { id: "visit-a", status: "post_consultation", version: 6 },
      },
    });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Exit room", exact: true })
    .click();
  await expect.poll(() => exits.length).toBe(1);
  await page.evaluate(() => (window as any).preparationRefresh());
  const review = page.getByRole("button", {
    name: "Use reviewed current version",
    exact: true,
  });
  await expect(review).toBeVisible();
  expect(exits).toHaveLength(1);
  await review.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Exit room", exact: true })
    .click();
  await expect.poll(() => exits.length).toBe(2);
  expect(exits[0].body).toEqual({ version: 4 });
  expect(exits[1].body).toEqual({ version: 5 });
  expect(exits[1].key).not.toBe(exits[0].key);
});

test("confirmed intake shows saved measurements after an asynchronous current-version refresh", async ({
  page,
}) => {
  await preparationFixture(page);
  let version = 3,
    complaint = "";
  let observations: any = {};
  await page.route(
    "**/api/v1/staff/reception/visits/visit-a/preparation",
    async (route) => {
      if (version === 4)
        await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fulfill({
        json: {
          data: {
            visit: { ...row, version },
            intake: {
              patientId: "source-child",
              version,
              chiefComplaint: complaint,
              observations,
              requirements: ["chiefComplaint", "weight"],
              fields: [
                {
                  key: "weight",
                  nameAr: "الوزن",
                  nameEn: "Weight",
                  unit: "kg",
                },
              ],
            },
          },
        },
      });
    },
  );
  await page.route("**/api/v1/staff/visits/visit-a/observations", (route) => {
    const body = route.request().postDataJSON();
    observations = body.observations;
    complaint = body.chiefComplaint;
    version = 4;
    return route.fulfill({ json: { data: { ...row, version } } });
  });
  await page
    .getByRole("button", { name: "Maya Synthetic", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Complete pre-visit details",
  });
  await dialog
    .getByLabel("Chief complaint", { exact: true })
    .fill("Reviewed synthetic cough");
  await dialog.getByLabel("Weight · kg", { exact: true }).fill("17.5");
  await dialog
    .getByRole("button", { name: "Save intake", exact: true })
    .click();
  await expect.poll(() => version).toBe(4);
  await expect(dialog.getByLabel("Weight · kg", { exact: true })).toHaveValue(
    "17.5",
  );
  await expect(
    dialog.getByLabel("Chief complaint", { exact: true }),
  ).toHaveValue("Reviewed synthetic cough");
});

test("shared task completion has readable Arabic and English labels for general and vaccine work", async ({
  page,
}) => {
  for (const lang of ["ar", "en"]) {
    await page.setContent(
      `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
    );
    const code = buildTaskLabelFixture({
      stdin: {
        contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {TaskCompletion} from './src/clinical';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';const lang=${JSON.stringify(lang)};createRoot(document.getElementById('root')).render(<AppContext.Provider value={{lang,t:key=>dictionary[lang][key]||key,actor:{id:'synthetic',portal:'staff',permissions:['tasks.manage']},online:true,refresh:0,changed:()=>{},notify:()=>{}}}><TaskCompletion task={{id:'synthetic-general',kind:'check',version:1}} stock={{}}/><TaskCompletion task={{id:'synthetic-vaccine',kind:'vaccination',version:1,body:{doseAmount:0,doseUnit:'ml',quantity:0}}} stock={{containers:[]}}/></AppContext.Provider>);`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      loader: { ".css": "empty" },
    }).outputFiles[0].text;
    await page.addScriptTag({ content: code });
    await expect(
      page.getByLabel(lang === "ar" ? "توثيق التنفيذ" : "Completion record", {
        exact: true,
      }),
    ).toHaveCount(2);
    for (const label of lang === "ar"
      ? [
          "العبوة",
          "موضع الإعطاء",
          "طريقة الإعطاء",
          "كمية الجرعة المعطاة",
          "وحدة الجرعة المعطاة",
        ]
      : [
          "Container",
          "Site",
          "Route",
          "Administered dose amount",
          "Administered dose unit",
        ])
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("ï؟½");
    await expect(page.locator("body")).not.toContainText("�");
  }
});
