import { expect, test, type Locator, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { serveRegistrationBuild } from "./helpers/registration-design-fixture";
import {
  openReceptionFilters,
  receptionFixture,
} from "./helpers/reception-fixture";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => serveRegistrationBuild(page));

async function fixture(
  page: Page,
  options: {
    lang?: "ar" | "en";
    permissions?: string[];
    outcome?: "success" | "delayed" | "uncertain" | "conflict";
  } = {},
) {
  await page.setViewportSize({
    width: page.viewportSize()?.width || 1280,
    height: 1800,
  });
  await page.clock.install({ time: new Date("2026-10-13T09:00:00Z") });
  const permissions = options.permissions || ["*"];
  const f = await receptionFixture(page, {
    permissions,
    lang: options.lang,
  });
  const waiting = ["Nour", "Adam", "Maya"].map((name, index) => ({
    id: `visit:v${index + 1}`,
    kind: "visit",
    patientId: `p${index + 1}`,
    canonicalPatientId: `p${index + 1}`,
    patientName: name,
    dob: "2023-01-01",
    visitId: `v${index + 1}`,
    version: index + 1,
    status: "waiting",
    slotAt: `2026-10-13T10:${index * 15 || "00"}:00Z`,
    operatingDay: "2026-10-13",
    queueOrder: index + 1,
    visitType: "exam",
    priority: "normal",
    source: "staff",
    notes: "",
  }));
  let day: any = {
    ...f.day(),
    rows: [
      ...waiting,
      {
        ...waiting[0],
        id: "old",
        visitId: "old",
        patientName: "Previous child",
        operatingDay: "2026-10-12",
      },
      {
        ...waiting[0],
        id: "room",
        visitId: "room",
        patientName: "Room child",
        status: "in_room",
      },
      {
        ...waiting[0],
        id: "expected",
        visitId: "",
        patientName: "Expected child",
        kind: "expected",
        status: "expected",
      },
    ],
    counts: {
      expected: 1,
      waiting: 4,
      inRoom: 1,
      postConsultation: 0,
      previous: 1,
    },
  };
  let appointments: any[] = waiting.map((row, index) => ({
    id: `a${index + 1}`,
    patientId: row.patientId,
    patientName: `${row.patientName} booking`,
    version: index + 11,
    startAt: row.slotAt.replace("2026-10-13", "2026-10-14"),
    status: "scheduled",
    visitType: "exam",
  }));
  appointments.push(
    {
      ...appointments[0],
      id: "attended",
      patientName: "Attended booking",
      visitId: "attended-visit",
    },
    {
      ...appointments[0],
      id: "confirmed",
      patientName: "Confirmed booking",
      status: "confirmed",
    },
  );
  const writes: { path: string; body: any; key: string }[] = [];
  const applied = new Set<string>();
  let release = () => {};
  let holdReads = false;
  const reading: (() => void)[] = [];
  await page.route("**/api/v1/staff/reception/day?**", async (route) => {
    if (holdReads) await new Promise<void>((resolve) => reading.push(resolve));
    await route.fulfill({
      json: { data: day },
      headers: { "X-Has-More": "false" },
    });
  });
  await page.route("**/api/v1/staff/appointments?**", (route) =>
    route.fulfill({
      json: { data: appointments },
      headers: { "X-Has-More": "false" },
    }),
  );
  await page.route(
    /\/api\/v1\/staff\/(?:visits\/[^/]+\/queue\/reorder|appointments\/[^/]+\/swap)$/,
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname,
        body = request.postDataJSON(),
        key = request.headers()["idempotency-key"];
      writes.push({ path, body, key });
      if (options.outcome === "conflict")
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "conflict",
              message: "Target changed; review the current list",
            },
          },
        });
      if (options.outcome === "delayed")
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      if (!applied.has(key)) {
        applied.add(key);
        if (path.includes("/visits/")) {
          const sourceId = path.split("/")[5],
            source = day.rows.find((row: any) => row.visitId === sourceId),
            rest = day.rows.filter((row: any) => row.visitId !== sourceId),
            anchor = rest.findIndex(
              (row: any) => row.visitId === body.anchorVisitId,
            );
          rest.splice(anchor + (body.placement === "after" ? 1 : 0), 0, source);
          let rank = 0;
          day = {
            ...day,
            rows: rest.map((row: any) =>
              row.operatingDay <= day.day && row.status === "waiting"
                ? { ...row, queueOrder: ++rank, version: row.version + 1 }
                : row,
            ),
          };
        } else {
          const sourceId = path.split("/")[5],
            source = appointments.find((row) => row.id === sourceId),
            target = appointments.find(
              (row) => row.id === body.targetAppointmentId,
            ),
            startAt = source.startAt;
          appointments = appointments
            .map((row) =>
              row.id === sourceId
                ? { ...row, startAt: target.startAt, version: row.version + 1 }
                : row.id === target.id
                  ? { ...row, startAt, version: row.version + 1 }
                  : row,
            )
            .sort((a, b) => a.startAt.localeCompare(b.startAt));
        }
      }
      if (options.outcome === "uncertain" && writes.length === 1)
        return route.abort("failed");
      await route.fulfill({ json: { data: { saved: true } } });
    },
  );
  await page.reload();
  await expect(
    page
      .locator(".reception-queue-panel")
      .locator(".reception-child", { hasText: "Nour" }),
  ).toBeVisible({ timeout: 15000 });
  return {
    writes,
    applied,
    permissions,
    preferences: f.preferences,
    setPreferences: f.setPreferences,
    release: () => release(),
    pushEvent: f.pushEvent,
    setDay: (value: any) => {
      day = value;
    },
    day: () => day,
    appointments: () => appointments,
    holdReads: () => {
      holdReads = true;
    },
    releaseReads: () => {
      holdReads = false;
      for (const resolve of reading.splice(0)) resolve();
    },
  };
}

async function keyboardMove(grip: Locator, direction: "ArrowUp" | "ArrowDown") {
  await expect(grip).toBeEnabled();
  await grip.focus();
  await grip.press("Space");
  await grip.press(direction);
  await grip.press("Enter");
}

async function showFixtureBookingDay(page: Page) {
  await openReceptionFilters(page, "appointments");
  await page
    .locator(".reception-booking-panel")
    .getByLabel("Booking Date", { exact: true })
    .fill("2026-10-14");
}

test("queue keyboard move inserts after its anchor using both versions", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel");
  await keyboardMove(
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
    "ArrowDown",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/visits/v1/queue/reorder",
    body: {
      version: 1,
      operatingDay: "2026-10-13",
      anchorVisitId: "v2",
      anchorVersion: 2,
      placement: "after",
      reason: "Drag and drop reorder",
    },
  });
  expect(f.writes[0].key).toBeTruthy();
  await expect(panel.locator(".reception-child").first()).toHaveText("Adam");
});

test("booking keyboard drop swaps only the source and target times", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-booking-panel");
  await showFixtureBookingDay(page);
  await keyboardMove(
    panel.getByRole("button", {
      name: "Swap appointment time for Nour booking",
      exact: true,
    }),
    "ArrowDown",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/appointments/a1/swap",
    body: {
      version: 11,
      targetAppointmentId: "a2",
      targetVersion: 12,
      day: "2026-10-14",
      reason: "Drag and drop appointment time swap",
    },
  });
  await expect(panel.locator(".reception-child").first()).toHaveText(
    "Adam booking",
  );
  expect(f.appointments().find((row) => row.id === "a1").startAt).toBe(
    "2026-10-14T10:15:00Z",
  );
  expect(f.appointments().find((row) => row.id === "a2").startAt).toBe(
    "2026-10-14T10:00:00Z",
  );
  expect(f.appointments().find((row) => row.id === "a3").startAt).toBe(
    "2026-10-14T10:30:00Z",
  );
});

async function pointerMove(
  page: Page,
  grip: Locator,
  target: Locator,
  placement: "before" | "after" = "before",
) {
  await expect(grip).toBeEnabled();
  const source = (await grip.boundingBox())!;
  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    source.x + source.width / 2 + 8,
    source.y + source.height / 2 + 8,
  );
  await expect(grip).toHaveAttribute("aria-pressed", "true");
  // The visible drag instructions can shift the rows, so follow the target's
  // current position just as a pointer user would.
  let anchor = (await target.boundingBox())!;
  await page.mouse.move(
    anchor.x + anchor.width / 2,
    anchor.y + anchor.height * (placement === "before" ? 0.2 : 0.8),
    { steps: 8 },
  );
  anchor = (await target.boundingBox())!;
  await page.mouse.move(
    anchor.x + anchor.width / 2,
    anchor.y + anchor.height * (placement === "before" ? 0.2 : 0.8),
  );
  await page.mouse.up();
}

for (const lang of ["ar", "en"] as const)
  test(`${lang} narrow pointer drag inserts before its anchor without overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 1800 });
    const f = await fixture(page, { lang }),
      panel = page.locator(".reception-queue-panel");
    const grip = panel.getByRole("button", {
      name: lang === "ar" ? "إعادة ترتيب Maya" : "Reorder Maya",
      exact: true,
    });
    await pointerMove(
      page,
      grip,
      panel.locator("tbody tr").filter({ hasText: "Nour" }),
    );
    await expect.poll(() => f.writes.length).toBe(1);
    expect(f.writes[0].body).toMatchObject({
      version: 3,
      anchorVisitId: "v1",
      anchorVersion: 1,
      placement: "before",
    });
    await expect(panel.locator(".reception-child").first()).toHaveText("Maya");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    expect(
      await grip.evaluate((element) => getComputedStyle(element).touchAction),
    ).toBe("none");
  });

test("queue pointer drop onto an earlier row inserts at its position and shifts every intervening child", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel");
  await pointerMove(
    page,
    panel.getByRole("button", { name: "Reorder Maya", exact: true }),
    panel.locator("tbody tr").filter({ hasText: "Nour" }),
    "after",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/visits/v3/queue/reorder",
    body: {
      version: 3,
      anchorVisitId: "v1",
      anchorVersion: 1,
      placement: "before",
    },
  });
  await expect(
    panel
      .locator("tbody tr")
      .filter({ has: page.locator(".reception-reorder-grip") })
      .locator(".reception-child"),
  ).toHaveText(["Maya", "Nour", "Adam", "Previous child"]);
});

test("queue pointer drop onto a later row inserts at its position and shifts every intervening child", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel");
  await pointerMove(
    page,
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
    panel.locator("tbody tr").filter({ hasText: "Maya" }),
    "before",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/visits/v1/queue/reorder",
    body: {
      version: 1,
      anchorVisitId: "v3",
      anchorVersion: 3,
      placement: "after",
    },
  });
  await expect(
    panel
      .locator("tbody tr")
      .filter({ has: page.locator(".reception-reorder-grip") })
      .locator(".reception-child"),
  ).toHaveText(["Adam", "Maya", "Nour", "Previous child"]);
});

test("grip click and Escape do not mutate; patient action remains usable", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel"),
    grip = panel.getByRole("button", { name: "Reorder Nour", exact: true });
  await expect(grip).toBeEnabled();
  await grip.click();
  await grip.press("Space");
  await grip.press("ArrowDown");
  await expect(panel.locator(".reception-reorder-feedback")).toContainText(
    "Move Nour after Adam",
  );
  await grip.press("Escape");
  expect(f.writes).toHaveLength(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await panel
    .locator("tbody tr")
    .filter({ hasText: "Nour" })
    .getByRole("button", { name: "Enter Room", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(f.writes).toHaveLength(0);
});

test("a pointer released over the other list never creates a move", async ({
  page,
}) => {
  const f = await fixture(page);
  await pointerMove(
    page,
    page.getByRole("button", { name: "Reorder Nour", exact: true }),
    page
      .locator(".reception-booking-panel tbody tr")
      .filter({ hasText: "Maya booking" }),
  );
  expect(f.writes).toHaveLength(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("waiting visits retain grips across midnight and attended bookings stay fixed", async ({
  page,
}) => {
  await fixture(page);
  await showFixtureBookingDay(page);
  await expect(
    page.locator(".reception-queue-panel .reception-reorder-grip"),
  ).toHaveCount(4);
  await expect(
    page.locator(".reception-booking-panel .reception-reorder-grip"),
  ).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: /Reorder (Room|Expected)/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Reorder Previous child", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: /Swap appointment time for (Attended|Confirmed)/,
    }),
  ).toHaveCount(0);
});

test("a previous-day waiting visit moves within the same queue", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel");
  await keyboardMove(
    panel.getByRole("button", { name: "Reorder Previous child", exact: true }),
    "ArrowUp",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  expect(f.writes[0]).toMatchObject({
    path: "/api/v1/staff/visits/old/queue/reorder",
    body: {
      version: 1,
      operatingDay: "2026-10-13",
      anchorVisitId: "v3",
      anchorVersion: 3,
      placement: "before",
    },
  });
  await expect(panel.locator(".reception-child")).toHaveText([
    "Nour",
    "Adam",
    "Previous child",
    "Maya",
    "Room child",
  ]);
});

test("read-only queue accounts expose no drag controls or booking reads", async ({
  page,
}) => {
  const f = await fixture(page, { permissions: ["queue.read"] });
  await expect(page.locator(".reception-reorder-grip")).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});

test("sort changes and live row changes cancel the active gesture", async ({
  page,
}) => {
  const f = await fixture(page),
    panel = page.locator(".reception-queue-panel"),
    grip = panel.getByRole("button", { name: "Reorder Nour", exact: true });
  f.setPreferences({
    ...f.preferences(),
    views: [
      {
        id: "name-sort",
        name: "Sort by name",
        panel: "queue",
        sort: "name",
        filters: {},
      },
      {
        id: "queue-sort",
        name: "Queue Order",
        panel: "queue",
        sort: "queue",
        filters: {},
      },
    ],
  });
  await page.reload();
  await expect(grip).toBeEnabled();
  await grip.press("Space");
  await grip.press("ArrowDown");
  await openReceptionFilters(page, "queue");
  await page.getByRole("button", { name: "Sort by name", exact: true }).click();
  await expect(grip).toBeDisabled();
  await expect(grip).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Queue Order", exact: true }).click();
  await expect(grip).toBeEnabled();
  await grip.press("Space");
  f.setDay({
    ...f.day(),
    rows: f
      .day()
      .rows.map((row: any) => ({ ...row, version: row.version + 1 })),
  });
  await f.pushEvent("visit.queue");
  await expect(grip).toHaveAttribute("aria-pressed", "false");
  expect(f.writes).toHaveLength(0);
});

test("pending moves disable new gestures without changing clinical rows optimistically", async ({
  page,
}) => {
  const f = await fixture(page, { outcome: "delayed" }),
    panel = page.locator(".reception-queue-panel");
  await showFixtureBookingDay(page);
  await keyboardMove(
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
    "ArrowDown",
  );
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(panel.locator(".reception-child").first()).toHaveText("Nour");
  await expect(
    panel.getByRole("button", { name: "Reorder Adam", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Swap appointment time for Adam booking",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(panel.locator(".reception-reorder-feedback")).toContainText(
    "Saving move",
  );
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/staff/visits/v1/queue/reorder"),
  );
  f.release();
  await saved;
  await expect(panel.locator(".reception-child").first()).toHaveText("Adam", {
    timeout: 15000,
  });
  expect(f.writes).toHaveLength(1);
});

test("an uncertain move replays exactly its frozen command and idempotency key", async ({
  page,
}) => {
  const f = await fixture(page, { outcome: "uncertain" }),
    panel = page.locator(".reception-queue-panel");
  await keyboardMove(
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
    "ArrowDown",
  );
  const retry = panel.getByRole("button", {
    name: "Retry Same Move",
    exact: true,
  });
  await expect(retry).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Reorder Adam", exact: true }),
  ).toBeDisabled();
  await retry.click();
  await expect(panel.locator(".reception-child").first()).toHaveText("Adam");
  expect(f.writes).toHaveLength(2);
  expect(f.writes[1]).toEqual(f.writes[0]);
  expect(f.applied.size).toBe(1);
});

test("conflicts preserve the original rows and explain that the list needs review", async ({
  page,
}) => {
  const f = await fixture(page, { outcome: "conflict" }),
    panel = page.locator(".reception-queue-panel");
  await keyboardMove(
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
    "ArrowDown",
  );
  await expect(page.locator(".toast")).toContainText("The list changed");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(panel.locator(".reception-child").first()).toHaveText("Nour");
  await expect(
    panel.getByRole("button", { name: "Reorder Nour", exact: true }),
  ).toBeEnabled();
  expect(f.writes).toHaveLength(1);
});

const recoveryCode = buildSync({
  stdin: {
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QueuePanel} from './src/reception/reception-queue';
import {AppContext,useResource} from './src/shared/ui';
import {sanitizeReceptionDrafts} from './src/reception/reception-state';
import {dictionary} from './src/shared/i18n';
const drafts={current:{}};
function List(){const r=useResource('/staff/reception/day?sort=queue','page');return r.data?<QueuePanel day={r.data} reorderFetching={r.fetching} reorderError={r.error} onReordered={r.reload}/>:<p>Loading current list</p>}
function Fixture(){
 const [actor,setActor]=useState({id:'synthetic-reorder',portal:'staff',permissions:['*']}),[access,setAccess]=useState(0),[refresh,setRefresh]=useState(0);
 const change=permissions=>{const next={...actor,permissions};sanitizeReceptionDrafts(drafts,next);setActor(next);setAccess(value=>value+1)};
 const context={lang:'en',t:key=>dictionary.en[key]||key,actor,online:true,refresh,epochs:{},accessRevision:access,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:false,changed:()=>setRefresh(value=>value+1),notify:()=>{}};
 return <AppContext.Provider value={context}><button onClick={()=>change(['queue.read'])}>Revoke reorder</button><button onClick={()=>change(['*'])}>Regrant reorder</button><output aria-label="Retained draft">{JSON.stringify(drafts.current)}</output><List/></AppContext.Provider>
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

test("revocation drops the old move and regrant requires a completed fresh-list review", async ({
  page,
}) => {
  let day: any = {
    day: "2026-10-13",
    counts: {
      expected: 0,
      waiting: 2,
      inRoom: 0,
      postConsultation: 0,
      previous: 0,
    },
    room: null,
    rows: ["Nour", "Adam"].map((name, index) => ({
      id: `visit:v${index + 1}`,
      visitId: `v${index + 1}`,
      patientId: `p${index + 1}`,
      patientName: name,
      kind: "visit",
      status: "waiting",
      operatingDay: "2026-10-13",
      version: index + 1,
      queueOrder: index + 1,
    })),
  };
  let release = () => {},
    holdReads = false,
    failNextRead = false;
  const reads: (() => void)[] = [],
    writes: any[] = [];
  await page.route(
    "https://reorder-recovery.praxisrx.invalid/**",
    async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div>',
        });
      if (request.method() === "POST") {
        writes.push(request.postDataJSON());
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        day = {
          ...day,
          rows: [...day.rows].reverse().map((row, index) => ({
            ...row,
            queueOrder: index + 1,
            version: row.version + 1,
          })),
        };
        return route.fulfill({ json: { data: { saved: true } } });
      }
      if (failNextRead) {
        failNextRead = false;
        return route.fulfill({
          status: 500,
          json: {
            error: { code: "read_failed", message: "Current list unavailable" },
          },
        });
      }
      if (holdReads) await new Promise<void>((resolve) => reads.push(resolve));
      await route.fulfill({ json: { data: day } });
    },
  );
  await page.goto("https://reorder-recovery.praxisrx.invalid/");
  await page.addScriptTag({ content: recoveryCode });
  await keyboardMove(
    page.getByRole("button", { name: "Reorder Nour", exact: true }),
    "ArrowDown",
  );
  await expect.poll(() => writes.length).toBe(1);
  await page
    .getByRole("button", { name: "Revoke reorder", exact: true })
    .click();
  await expect(page.locator(".reception-reorder-grip")).toHaveCount(0);
  await expect(page.getByLabel("Retained draft")).toContainText(
    '"reviewRequired:visit.queue":1',
  );
  await expect(page.getByLabel("Retained draft")).not.toContainText(
    '"anchorVisitId"',
  );
  const saved = page.waitForResponse(
    (response) => response.request().method() === "POST",
  );
  release();
  await saved;
  await page
    .getByRole("button", { name: "Regrant reorder", exact: true })
    .click();
  const review = page.getByRole("button", {
      name: "Review Current List",
      exact: true,
    }),
    grip = page.getByRole("button", { name: "Reorder Nour", exact: true });
  await expect(review).toBeVisible();
  await expect(grip).toBeDisabled();
  failNextRead = true;
  await review.click();
  await expect(review).toBeEnabled();
  await expect(grip).toBeDisabled();
  await expect(page.getByLabel("Retained draft")).toContainText(
    '"reviewRequired:visit.queue":1',
  );
  holdReads = true;
  await review.click();
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  await expect(grip).toBeDisabled();
  await expect(review).toBeVisible();
  holdReads = false;
  for (const resolve of reads.splice(0)) resolve();
  await expect(review).toHaveCount(0);
  await expect(grip).toBeEnabled();
  expect(writes).toHaveLength(1);
});
