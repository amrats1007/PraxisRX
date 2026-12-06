import { expect, test, type Locator, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";

test.use({ serviceWorkers: "block" });
const code = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReceptionDesk} from './src/reception/reception-desk';
import {AppContext} from './src/shared/ui';
import {dictionary} from './src/shared/i18n';
const drafts={current:{}};window.legacyReceptionDrafts=drafts;
const actor={id:'synthetic-reception',portal:'staff',permissions:document.body.dataset.queueonly==='true'?['patients.read','patients.register','queue.read','queue.manage']:['*']};
const clinic={visitTypes:[{id:'exam',nameEn:'Examination',nameAr:'كشف',enabled:true,priceMinor:2500}]};
function Fixture(){
  const [refresh,setRefresh]=useState(0),[workflow,setWorkflow]=useState(null);
  const context={actor,lang:'en',t:k=>dictionary.en[k]||k,online:true,refresh,epochs:{},accessRevision:0,clinicalContext:null,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},workflowContext:workflow,updateWorkflowContext:setWorkflow,navigate:()=>{},changed:()=>setRefresh(x=>x+1),notify:()=>{}};
  return <AppContext.Provider value={context}><ReceptionDesk clinic={clinic}/></AppContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>);`,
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

type Write = { path: string; key: string; body: any };
async function fixture(
  page: Page,
  outcome:
    | "success"
    | "known-rejection"
    | "uncertain"
    | "uncertain-patient" = "success",
  {
    arrivalAvailability = "available",
    queueOnly = false,
  }: {
    arrivalAvailability?: "available" | "empty" | "failed";
    queueOnly?: boolean;
  } = {},
) {
  const writes: Write[] = [];
  const patients = new Map<string, any>(),
    visits = new Map<string, any>();
  let firstArrival = true;
  await page.clock.install({ time: new Date("2030-01-15T09:00:00Z") });
  await page.route(
    "https://create-intent.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html lang="en"><body data-queueonly="${queueOnly}"><div id="root"></div></body></html>`,
        });
      if (req.method() !== "GET") {
        const body = req.postDataJSON(),
          key = req.headers()["idempotency-key"];
        writes.push({ path, key, body });
        if (path.endsWith("/patients")) {
          // Let the creation response rerender the dialog before arrival continues.
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (!patients.has(key))
            patients.set(key, {
              ...body,
              id: "created-child-" + (patients.size + 1),
              patientNumber: String(patients.size + 1),
              version: 1,
            });
          if (outcome === "uncertain-patient" && writes.length === 1)
            return route.abort("failed");
          return route.fulfill({ json: { data: patients.get(key) } });
        }
        if (path.endsWith("/visits")) {
          const first = firstArrival;
          firstArrival = false;
          if (first && outcome === "known-rejection")
            return route.fulfill({
              status: 409,
              json: {
                error: {
                  code: "slot_unavailable",
                  message: "Selected arrival time is unavailable",
                },
              },
            });
          if (!visits.has(key)) {
            const patient = [...patients.values()].find(
              (patient) => patient.id === body.patientId,
            );
            visits.set(key, {
              ...body,
              id: "created-visit-" + (visits.size + 1),
              visitId: "created-visit-" + (visits.size + 1),
              kind: "visit",
              canonicalPatientId: body.patientId,
              patientName: patient?.name,
              dob: patient?.dob,
              operatingDay: "2030-01-15",
              status: "waiting",
              version: 1,
              queueOrder: visits.size + 1,
            });
          }
          if (first && outcome === "uncertain") return route.abort("failed");
          return route.fulfill({ json: { data: visits.get(key) } });
        }
        return route.fulfill({ json: { data: { ...body, version: 2 } } });
      }
      let data: any = [];
      if (path === "/api/v1/staff/reception/slots") {
        if (arrivalAvailability === "failed")
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "availability_failed",
                message: "Cannot check today's clinic availability",
              },
            },
          });
        return route.fulfill({
          json: {
            data:
              arrivalAvailability === "empty"
                ? []
                : [{ startAt: "2030-01-15T09:00:00Z", priceMinor: 2500 }],
          },
        });
      }
      if (path.endsWith("/reception/preferences"))
        data = {
          version: 0,
          layout: "split",
          queueShare: 55,
          density: "comfortable",
          columns: ["name", "status", "visitType"],
          views: [],
        };
      if (path.endsWith("/reception/day"))
        data = {
          day: "2030-01-15",
          serverNow: "2030-01-15T09:00:00Z",
          nextDayAt: "2030-01-15T22:00:00Z",
          rows: [...visits.values()],
          counts: {
            expected: 0,
            waiting: visits.size,
            inRoom: 0,
            postConsultation: 0,
            previous: 0,
          },
          room: null,
          hasMore: false,
        };
      if (path.endsWith("/workflow-settings"))
        data = {
          schedule: {
            visitTypes: [{ id: "exam", nameEn: "Examination", enabled: true }],
          },
        };
      if (path.endsWith("/slots"))
        data = [{ startAt: "2030-01-15T09:00:00Z", priceMinor: 2500 }];
      if (path.endsWith("/patients")) {
        const query = (url.searchParams.get("search") || "").toLowerCase();
        data = [...patients.values()].filter(
          (patient) =>
            patient.name.toLowerCase().includes(query) ||
            patient.phone.includes(query),
        );
      } else if (path.includes("/patients/"))
        data = [...patients.values()].find(
          (patient) => patient.id === path.split("/").at(-1),
        );
      await route.fulfill({ json: { data } });
    },
  );
  await page.goto("https://create-intent.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  return { writes, patients, visits };
}

async function openRegistration(page: Page) {
  await page
    .getByRole("button", { name: "Register / Book Visit", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

// Older saved generic-registration drafts may contain a creation intent. The
// removed new-child button is not needed to recover those drafts safely.
async function beginNewChild(dialog: Locator, query: string) {
  const page = dialog.page();
  await expect(
    dialog.getByRole("button", { name: "New Patient", exact: true }),
  ).toHaveCount(0);
  await dialog.press("Escape");
  await page.evaluate(() => {
    const current = (window as any).legacyReceptionDrafts.current;
    current["registration:new"] = {
      key: "registration:new",
      context: {},
      completedStages: [],
      versions: {},
      attempts: {},
      sections: { patient: { name: "", dob: "", phone: "", gender: "" } },
    };
  });
  await openRegistration(page);
  await expect(dialog.locator('[name="name"]')).toBeVisible();
}

async function fillIdentity(dialog: Locator, name: string, phone: string) {
  await dialog.locator('[name="name"]').fill(name);
  await dialog.locator('[name="dob"]').fill("2023-02-15");
  await dialog.locator('[data-phone-name="phone"]').fill(phone);
  await dialog.locator(`input[name="gender"][value="female"]`).check();
}

async function newChildFromSearch(page: Page, name: string) {
  await page
    .getByRole("combobox", { name: "Find the Patient First", exact: true })
    .fill(name);
  await page
    .getByRole("option", { name: "Register New Patient", exact: true })
    .click();
  return page.getByRole("dialog");
}

async function registerFromSearch(page: Page) {
  const dialog = await newChildFromSearch(page, "New synthetic arrival");
  await fillIdentity(dialog, "New synthetic arrival", "01000000007");
  return dialog;
}

for (const entry of ["generic", "search"] as const)
  test(`${entry} inline another registration clears the previous created patient and saves a distinct next patient`, async ({
    page,
  }) => {
    const f = await fixture(page);
    const first =
      entry === "generic"
        ? await openRegistration(page)
        : await newChildFromSearch(page, "First inline child");
    if (entry === "generic") await beginNewChild(first, "First inline child");
    await fillIdentity(first, "First inline child", "01000000003");
    await first
      .getByLabel("Payment Method", { exact: true })
      .selectOption("cash");
    await first.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      first.getByRole("heading", { name: "First inline child", exact: true }),
    ).toBeVisible();
    await expect(
      first.locator('.reception-registration-identity [data-field="file"] bdi'),
    ).toHaveText("1");
    await expect(first.locator("input[type=file]")).toHaveCount(0);
    await first
      .getByRole("button", {
        name: "Register Another Visit / Booking",
        exact: true,
      })
      .click();
    await expect(first.locator(".reception-registration-identity")).toHaveCount(
      0,
    );
    await expect(
      first.getByRole("combobox", { name: "Search Patient", exact: true }),
    ).toBeVisible();
    await expect(first.locator("input[type=file]")).toHaveCount(0);
    await expect(
      first.getByRole("button", { name: "Save", exact: true }),
    ).toBeDisabled();
    expect(f.patients.size).toBe(1);
    expect(f.visits.size).toBe(1);
    await beginNewChild(first, "Second inline child");
    await expect(first.locator('[name="name"]')).toHaveValue("");
    await expect(
      first.getByLabel("Payment Method", { exact: true }),
    ).toHaveValue("later");
    await fillIdentity(first, "Second inline child", "01000000004");
    await first.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.patients.size).toBe(2);
    expect([...f.visits.values()].map((visit) => visit.patientId)).toEqual([
      "created-child-1",
      "created-child-2",
    ]);
    expect(f.writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
    ]);
    expect(new Set(f.writes.map((write) => write.key)).size).toBe(4);
  });

test("search registration leaves arrival time to the server without booking permission or the device clock", async ({
  page,
}) => {
  const f = await fixture(page, "success", { queueOnly: true });
  await page.clock.setFixedTime(new Date("2031-01-15T22:02:00Z"));
  const dialog = await registerFromSearch(page);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".reception-queue-panel tbody")).toContainText(
    "New synthetic arrival",
  );
  expect(f.writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/visits",
  ]);
  expect(f.writes[1].body).not.toHaveProperty("slotAt");
  expect(f.patients.size).toBe(1);
  expect(f.visits.size).toBe(1);
});

for (const availability of ["empty", "failed"] as const)
  test(`search registration ignores ${availability} schedule availability when saving a new patient and visit`, async ({
    page,
  }) => {
    const f = await fixture(page, "success", {
      arrivalAvailability: availability,
      queueOnly: true,
    });
    const dialog = await registerFromSearch(page);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(f.writes.map((write) => write.path)).toEqual([
      "/api/v1/staff/patients",
      "/api/v1/staff/visits",
    ]);
    expect(f.writes[1].body).not.toHaveProperty("slotAt");
    expect(f.patients.size).toBe(1);
    expect(f.visits.size).toBe(1);
  });

test("a completed legacy generic new-child arrival does not become the next registration intent", async ({
  page,
}) => {
  const f = await fixture(page);
  const first = await openRegistration(page);
  await beginNewChild(first, "First synthetic child");
  await fillIdentity(first, "First synthetic child", "01000000001");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first).toHaveCount(0);
  expect(f.writes.map((write) => write.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/visits",
  ]);
  expect(f.writes[1].body.patientId).toBe("created-child-1");
  await expect(page.locator(".reception-queue-panel tbody")).toContainText(
    "First synthetic child",
  );

  const next = await openRegistration(page);
  await expect(next).not.toContainText("Selected child: First synthetic child");
  await beginNewChild(next, "Second synthetic child");
  await expect(next.locator('[name="name"]')).toHaveValue("");
  await fillIdentity(next, "Second synthetic child", "01000000002");
  await next.getByRole("button", { name: "Save", exact: true }).click();
  await expect(next).toHaveCount(0);
  expect(f.patients.size).toBe(2);
  expect([...f.visits.values()].map((visit) => visit.patientId)).toEqual([
    "created-child-1",
    "created-child-2",
  ]);
});

test("explicit new-patient search starts blank after a patient succeeded and its arrival was rejected", async ({
  page,
}) => {
  const f = await fixture(page, "known-rejection");
  const first = await openRegistration(page);
  await beginNewChild(first, "First synthetic child");
  await fillIdentity(first, "First synthetic child", "01000000001");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first.getByRole("alert")).toContainText(
    "Selected arrival time is unavailable",
  );
  expect(f.patients.size).toBe(1);
  expect(f.visits.size).toBe(0);
  await page.keyboard.press("Escape");

  const continuation = await openRegistration(page);
  await expect(
    continuation.getByRole("heading", {
      name: "First synthetic child",
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const next = await newChildFromSearch(page, "Second synthetic child");
  await expect(next.locator('[name="name"]')).toHaveValue("");
  await expect(next.locator('[data-phone-name="phone"]')).toHaveValue("");
  await expect(next).not.toContainText("First synthetic child");
  await fillIdentity(next, "Second synthetic child", "01000000002");
  await next.getByRole("button", { name: "Save", exact: true }).click();
  await expect(next).toHaveCount(0);
  expect(f.patients.size).toBe(2);
  expect([...f.visits.values()].map((visit) => visit.patientId)).toEqual([
    "created-child-2",
  ]);
});

test("reopening a known rejected arrival continues its confirmed patient until fresh intent is chosen", async ({
  page,
}) => {
  const f = await fixture(page, "known-rejection");
  const first = await openRegistration(page);
  await beginNewChild(first, "Continuation synthetic child");
  await fillIdentity(first, "Continuation synthetic child", "01000000003");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first.getByRole("alert")).toContainText(
    "Selected arrival time is unavailable",
  );
  await page.keyboard.press("Escape");
  const continuation = await openRegistration(page);
  await expect(
    continuation.getByRole("heading", {
      name: "Continuation synthetic child",
      exact: true,
    }),
  ).toBeVisible();
  await expect(continuation.locator('[name="name"]')).toHaveCount(0);
  await continuation.locator(".registration-arrival-time > summary").click();
  await continuation
    .getByLabel("Time", { exact: true })
    .fill("2030-01-15T12:15");
  await continuation.getByRole("button", { name: "Save", exact: true }).click();
  await expect(continuation).toHaveCount(0);
  expect(
    f.writes.filter((write) => write.path.endsWith("/patients")),
  ).toHaveLength(1);
  const arrivals = f.writes.filter((write) => write.path.endsWith("/visits"));
  expect(arrivals).toHaveLength(2);
  expect(arrivals[1].body.patientId).toBe("created-child-1");
  expect(arrivals[1].key).not.toBe(arrivals[0].key);
  expect(f.visits.size).toBe(1);
});

test("an uncertain new-child arrival reopens its exact command without creating another patient", async ({
  page,
}) => {
  const f = await fixture(page, "uncertain");
  const first = await openRegistration(page);
  await beginNewChild(first, "Uncertain synthetic child");
  await fillIdentity(first, "Uncertain synthetic child", "01000000004");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      () => f.writes.filter((write) => write.path.endsWith("/visits")).length,
    )
    .toBe(1);
  await expect(first.getByRole("alert")).toBeVisible();
  await expect(
    first.getByRole("button", { name: "Retry Same Request", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const continuation = await openRegistration(page);
  await expect(
    continuation.getByRole("heading", {
      name: "Uncertain synthetic child",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    continuation.getByRole("button", {
      name: "Save",
      exact: true,
    }),
  ).toBeDisabled();
  await continuation
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(continuation).toHaveCount(0);
  expect(
    f.writes.filter((write) => write.path.endsWith("/patients")),
  ).toHaveLength(1);
  const arrivals = f.writes.filter((write) => write.path.endsWith("/visits"));
  expect(arrivals).toHaveLength(2);
  expect(arrivals[1]).toEqual(arrivals[0]);
  expect(f.visits.size).toBe(1);
});

test("an unsaved legacy generic new-child intent reopens its entered identity before saving", async ({
  page,
}) => {
  const f = await fixture(page);
  const first = await openRegistration(page);
  await beginNewChild(first, "Unsaved synthetic child");
  await fillIdentity(first, "Unsaved synthetic child", "01000000005");
  await first.locator('[name="name"]').focus();
  await page.keyboard.press("Escape");
  const continuation = await openRegistration(page);
  await expect(continuation.locator('[name="name"]')).toBeVisible();
  await expect(continuation.locator('[name="name"]')).toHaveValue(
    "Unsaved synthetic child",
  );
  await expect(continuation.locator('[data-phone-name="phone"]')).toHaveValue(
    "01000000005",
  );
  expect(f.writes).toHaveLength(0);
  await continuation.getByRole("button", { name: "Save", exact: true }).click();
  await expect(continuation).toHaveCount(0);
  expect(f.patients.size).toBe(1);
  expect(f.visits.size).toBe(1);
});

test("exact patient-create recovery does not silently create a visit until registration continues", async ({
  page,
}) => {
  const f = await fixture(page, "uncertain-patient");
  const first = await openRegistration(page);
  await beginNewChild(first, "Recovered synthetic child");
  await fillIdentity(first, "Recovered synthetic child", "01000000006");
  await first.getByRole("button", { name: "Save", exact: true }).click();
  await expect(first.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  const continuation = await openRegistration(page);
  await expect(continuation.locator('[name="name"]')).toBeDisabled();
  await continuation
    .getByRole("button", { name: "Retry Same Request", exact: true })
    .click();
  await expect(
    continuation.getByRole("heading", {
      name: "Recovered synthetic child",
      exact: true,
    }),
  ).toBeVisible();
  const creations = f.writes.filter((write) =>
    write.path.endsWith("/patients"),
  );
  expect(creations).toHaveLength(2);
  expect(creations[1]).toEqual(creations[0]);
  expect(f.patients.size).toBe(1);
  expect(f.visits.size).toBe(0);
  await continuation.getByRole("button", { name: "Save", exact: true }).click();
  await expect(continuation).toHaveCount(0);
  expect(f.visits.size).toBe(1);
  expect(
    f.writes.filter((write) => write.path.endsWith("/patients")),
  ).toHaveLength(2);
});
