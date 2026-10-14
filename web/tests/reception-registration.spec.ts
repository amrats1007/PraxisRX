import { test, expect, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {RegistrationDialog} from './src/registration-dialog';import {AppContext} from './src/ui';import {dictionary} from './src/i18n';import {sanitizeReceptionDrafts} from './src/reception-state';
const drafts={current:{}};const clinic={visitTypes:[{id:'exam',nameEn:'Examination',nameAr:'كشف',enabled:true,priceMinor:2500,urgentPriceMinor:document.body.dataset.zerofee==='true'?0:4500}]};
function Fixture(){const [open,setOpen]=useState(false),[mode,setMode]=useState('arrival'),[actor,setActor]=useState({id:'synthetic',portal:'staff',permissions:document.body.dataset.registeronly==='true'?['patients.register','queue.manage']:document.body.dataset.queueonly==='true'?['queue.manage']:['*']}),[selected,setSelected]=useState(null),[pending,setPending]=useState(false);const context={lang:'en',t:k=>dictionary.en[k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:pending,changed:()=>{},notify:()=>{}};return <AppContext.Provider value={context}><button onClick={()=>{setMode('arrival');setOpen(true)}}>Register arrival</button><button onClick={()=>{setMode('booking');setOpen(true)}}>Register booking</button><button onClick={()=>{const next={...actor,permissions:['appointments.manage','patients.read']};sanitizeReceptionDrafts(drafts,next);setActor(next)}}>Revoke arrival</button><button onClick={()=>{drafts.current={};setActor({...actor,id:'other-actor'});}}>Change actor</button><button onClick={()=>{const next={...actor,permissions:["queue.read"]};sanitizeReceptionDrafts(drafts,next);setActor(next);}}>Limit to queue</button><button onClick={()=>{const next={...actor,permissions:["patients.register","appointments.manage","queue.manage"]};sanitizeReceptionDrafts(drafts,next);setActor(next);}}>Revoke patient read</button><button onClick={()=>{setActor({...actor,permissions:["*"]});}}>Restore full access</button><button onClick={()=>setPending(true)}>Start access refresh</button><button onClick={()=>{setSelected({id:'appt',patientId:'child-a',patientName:'Maya Hassan',version:3,visitType:'exam',priority:document.body.dataset.pinnedfee?'urgent':'normal',...(document.body.dataset.pinnedfee?{priceMinor:Number(document.body.dataset.pinnedfee)}:{}),startAt:'2030-01-14T09:00:00Z',notes:'Reviewed original'});setMode('arrival');setOpen(true)}}>Appointment arrival</button>{open&&<RegistrationDialog clinic={clinic} appointment={selected} initialMode={mode} onClose={()=>setOpen(false)} onSaved={c=>{window.saved=c;setOpen(false)}}/>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);window.drafts=drafts;window.offlineEvents=0;window.addEventListener('praxisrx-connection',e=>{if(e.detail===false)window.offlineEvents++});`,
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
const children = [
  {
    id: "child-a",
    name: "Maya Hassan",
    dob: "2020-05-12",
    gender: "female",
    phone: "01000000000",
    address: "Synthetic Garden Street",
  },
  {
    id: "child-b",
    name: "Omar Hassan",
    dob: "2022-03-04",
    phone: "01000000000",
    address: "Synthetic Garden Street",
  },
];
async function fixture(
  page: Page,
  {
    bookingFail = false,
    uncertain = false,
    stale = false,
    pagedRecovery = false,
    delayArrival = false,
    queueOnly = false,
    registerOnly = false,
    capacityDelay = false,
    zeroFee = false,
    slotPrice = 2500,
    uncertainEdit = false,
    pinnedFee = undefined as string | undefined,
  } = {},
) {
  const posts: { path: string; key: string; body: any }[] = [];
  let bookingFailed = false,
    arrivalFailed = false;
  await page.route("http://registration.praxisrx.invalid/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html><body data-queueonly="${queueOnly}" data-registeronly="${registerOnly}" data-zerofee="${zeroFee}" data-pinnedfee="${pinnedFee ?? ""}"><div id="root"></div></body></html>`,
      });
    if (req.method() === "POST" || req.method() === "PUT") {
      posts.push({
        path,
        key: req.headers()["idempotency-key"],
        body: req.postDataJSON(),
      });
      if (path.endsWith("/patients/child-a") && req.method() === "PUT") {
        if (uncertainEdit && !arrivalFailed) {
          arrivalFailed = true;
          return route.abort("failed");
        }
        return route.fulfill({
          json: { data: { ...req.postDataJSON(), id: "child-a", version: 8 } },
        });
      }
      if (path.endsWith("/visits") && capacityDelay && !arrivalFailed) {
        arrivalFailed = true;
        await new Promise((r) => setTimeout(r, 900));
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "daily_visit_limit",
              message: "Daily capacity reached",
            },
          },
        });
      }
      if (path.endsWith("/visits") && delayArrival)
        await new Promise((r) => setTimeout(r, 2200));
      if (path.endsWith("/patients"))
        return route.fulfill({
          json: { data: { ...req.postDataJSON(), id: "new-child" } },
        });
      if (path.endsWith("/appointments") && bookingFail && !bookingFailed) {
        bookingFailed = true;
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "slot_unavailable",
              message: "Selected time unavailable",
            },
          },
        });
      }
      if (path.endsWith("/visits") && uncertain && !arrivalFailed) {
        arrivalFailed = true;
        return route.abort("failed");
      }
      if (path.endsWith("/visits") && stale)
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "conflict", message: "Review changed appointment" },
          },
        });
      return route.fulfill({
        json: {
          data: {
            id: path.endsWith("/visits") ? "visit-created" : "booking-created",
            patientId: req.postDataJSON().patientId,
          },
        },
      });
    }
    let data: any = [];
    if (path.endsWith("/patients")) {
      const q = u.searchParams.get("search") || "";
      if (q === "old") await new Promise((r) => setTimeout(r, 650));
      data =
        q === "old" ? [{ ...children[0], name: "OLD RESPONSE" }] : children;
    } else if (path.includes("/patients/"))
      data = {
        ...children[0],
        version: 7,
        temporary: false,
        identityReason: "",
        guardians: [
          {
            name: "Synthetic guardian",
            relationship: "parent",
            phone: "01000000000",
          },
        ],
        contacts: [
          {
            name: "Synthetic contact",
            phone: "01000000002",
            relationship: "aunt",
          },
        ],
      };
    else if (path.endsWith("/slots"))
      data = [{ startAt: "2030-01-14T09:00:00Z", priceMinor: slotPrice }];
    else if (path.endsWith("/visits"))
      data = [
        {
          id: "existing-visit",
          patientId: "child-a",
          version: 2,
          status: "waiting",
          slotAt: "2030-01-14T09:00:00Z",
          visitType: "exam",
        },
      ];
    else if (path.endsWith("/appointments"))
      data = [
        {
          id: "appt",
          version: 4,
          visitType: "exam",
          priority: "urgent",
          startAt: "2030-01-14T10:00:00Z",
          notes: "Changed remotely",
        },
      ];
    if (path.endsWith("/reception/day"))
      data = {
        day: "2030-01-15",
        serverNow: "2030-01-15T09:00:00Z",
        nextDayAt: "2030-01-15T22:00:00Z",
        rows: queueOnly
          ? [
              {
                id: "appointment:appt",
                kind: "expected",
                appointmentId: "appt",
                patientId: "child-a",
                patientName: "Maya Hassan",
                version: 4,
                visitType: "exam",
                priority: "urgent",
                slotAt: "2030-01-14T10:00:00Z",
                notes: "Changed remotely",
              },
            ]
          : [],
        counts: { expected: 0, waiting: 0, inRoom: 0 },
      };
    let more = false;
    if (path.endsWith("/visits") && pagedRecovery) {
      if (
        u.searchParams.get("id") === "existing-visit" ||
        Number(u.searchParams.get("offset") || 0) > 0
      )
        data = [
          {
            id: "existing-visit",
            patientId: "child-a",
            version: 4,
            status: "post_consultation",
            slotAt: "2030-01-14T09:00:00Z",
            visitType: "exam",
          },
        ];
      else {
        data = [
          {
            id: "recent-visit",
            patientId: "child-a",
            status: "completed",
            slotAt: "2030-01-15T09:00:00Z",
          },
        ];
        more = true;
      }
    }
    await route.fulfill({
      json: { data },
      headers: { "X-Has-More": String(more), "X-Page-Limit": "1" },
    });
  });
  await page.goto("http://registration.praxisrx.invalid/");
  await page.evaluate(() => {
    let n = 0;
    window.crypto.randomUUID ||= () => ("synthetic-key-" + ++n) as any;
  });
  await page.addScriptTag({ content: code });
  return posts;
}
async function select(page: Page) {
  await page.getByRole("combobox", { name: "Search child" }).fill("Hassan");
  await page
    .getByRole("listbox")
    .getByRole("option")
    .filter({ hasText: "Maya Hassan" })
    .click();
}
async function visitFields(page: Page) {
  await page.getByLabel("Visit type", { exact: true }).selectOption("exam");
  await page.getByLabel("Time", { exact: true }).fill("2030-01-14T11:00");
}
test("search ignores late response and aborts previous request", async ({
  page,
}) => {
  await fixture(page);
  const aborted: string[] = [];
  page.on("requestfailed", (r) => aborted.push(r.url()));
  await page.getByText("Register arrival", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search child" }).fill("old");
  await page.waitForTimeout(300);
  await page.getByRole("combobox", { name: "Search child" }).fill("Hassan");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(2);
  await page.waitForTimeout(700);
  await expect(page.getByText("OLD RESPONSE")).toHaveCount(0);
  expect(aborted.some((u) => u.includes("search=old"))).toBe(true);
  expect(await page.evaluate(() => (window as any).offlineEvents)).toBe(0);
});
test("horizontal match includes identity age phone address; siblings share phone without automatic merge", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Search child" })
    .fill("01000000000");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(2);
  const row = page.getByRole("listbox").getByRole("option").first();
  await expect(row).toContainText("child-a");
  await expect(row).toContainText("years");
  await expect(row).toContainText("01000000000");
  await expect(row).toContainText("Synthetic Garden Street");
  expect(posts).toHaveLength(0);
  await row.click();
  await expect(page.getByText("Selected child: Maya Hassan")).toBeVisible();
});
test("new registration contains gender contacts temporary identity reason", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await page.getByText("New child", { exact: true }).click();
  await expect(page.locator('[name="gender"]')).toBeVisible();
  await page.locator('[name="temporary"]').selectOption("true");
  await expect(page.locator('[name="identityReason"]')).toHaveAttribute(
    "required",
    "",
  );
  await page.getByText("Add contact person").click();
  await expect(page.getByText("Contact persons")).toBeVisible();
  await expect(page.locator('[name="duplicateReason"]')).toBeVisible();
});
test("patient creation succeeds before unavailable booking and retry reuses patient", async ({
  page,
}) => {
  const posts = await fixture(page, { bookingFail: true });
  await page.getByText("Register booking", { exact: true }).click();
  await page.getByText("New child", { exact: true }).click();
  await page.locator('[name="name"]').fill("Synthetic New Child");
  await page.locator('[name="dob"]').fill("2021-04-02");
  await page.locator('[name="phone"]').fill("01000000001");
  await page.getByRole("button", { name: "Save child", exact: true }).click();
  await expect(
    page.getByText("Selected child: Synthetic New Child"),
  ).toBeVisible();
  await page.getByLabel("Visit type", { exact: true }).selectOption("exam");
  await page.locator(".slots button").first().click();
  await page.getByRole("button", { name: "Save booking", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.getByRole("button", { name: "Save booking", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts.filter((p) => p.path.endsWith("/patients"))).toHaveLength(1);
  expect(posts.filter((p) => p.path.endsWith("/appointments"))).toHaveLength(2);
  expect(posts[2].body.patientId).toBe("new-child");
  expect(
    await page.evaluate(() => (window as any).saved.paymentConfirmed),
  ).toBeUndefined();
});
test("uncertain arrival response replays same key after closing and reopening", async ({
  page,
}) => {
  const posts = await fixture(page, { uncertain: true });
  await page.getByText("Register arrival", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await expect(
    page.getByText("Retry same request", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByText("Register arrival", { exact: true }),
  ).toBeFocused();
  await page.getByText("Register arrival", { exact: true }).click();
  await page.getByText("Retry same request", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[0].key).toBe(posts[1].key);
  expect(posts[0].body).toEqual(posts[1].body);
});
test("permission change retains only still authorized drafts", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.keyboard.press("Escape");
  await page.getByText("Revoke arrival").click();
  const drafts = await page.evaluate(() => (window as any).drafts.current);
  expect(Object.values(drafts).some((d: any) => d.sections.arrival)).toBe(
    false,
  );
  await page.getByText("Register booking", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save arrival", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("Selected child: Maya Hassan")).toBeVisible();
});
test("selected appointment version remains pinned until explicit review", async ({
  page,
}) => {
  const posts = await fixture(page, { stale: true });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("changed");
  expect(posts[0].body.appointmentVersion).toBe(3);
  await expect(
    page.getByRole("button", {
      name: "Review latest appointment",
      exact: true,
    }),
  ).toBeVisible();
});

test("actor change cannot resurrect an open registration draft", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() =>
    document
      .querySelector<HTMLButtonElement>("body > #root button:nth-of-type(4)")
      ?.click(),
  );
  expect(
    await page.evaluate(() => Object.keys((window as any).drafts.current)),
  ).toEqual([]);
});

test("regrant cannot silently duplicate a completed sanitized arrival", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.completedStages = ["visit.arrive"];
    d.context.visitId = "already-arrived";
    d.attempts = {};
  });
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("already completed");
  expect(posts).toHaveLength(0);
});

test("sanitized unresolved attempts require authoritative review before regrant", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.attempts["visit.arrive"] = {
      idempotencyKey: "old-private-nonce",
      path: "/staff/visits",
      method: "POST",
      body: { private: "secret" },
      status: "uncertain",
    };
    document
      .querySelector<HTMLButtonElement>("body > #root button:nth-of-type(3)")
      ?.click();
  });
  const d = await page.evaluate(
    () => (window as any).drafts.current["registration:new"],
  );
  expect(d.attempts).not.toHaveProperty(["visit.arrive"]);
  expect(d.versions["reviewRequired:visit.arrive"]).toBe(1);
});

test("revoked confirmed arrival recovery adopts authoritative visit without another POST", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.completedStages = ["visit.arrive"];
    d.context.visitId = "existing-visit";
    d.attempts = {};
    d.versions["reviewRequired:visit.arrive"] = 1;
  });
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Use existing record existing-visit",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(0);
  expect(await page.evaluate(() => (window as any).saved.visitId)).toBe(
    "existing-visit",
  );
});
test("unresolved revoked arrival remains guarded after current-record review", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.versions["reviewRequired:visit.arrive"] = 1;
  });
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  expect(posts).toHaveLength(0);
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await expect(page.getByText("existing-visit", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Reviewed records — start a new request",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  expect(posts).toHaveLength(0);
  expect(
    await page.evaluate(
      () =>
        (window as any).drafts.current["registration:new"].versions[
          "reviewRequired:visit.arrive"
        ],
    ),
  ).toBe(1);
});

test("known confirmed arrival uses server-filtered id beyond the first page after room exit", async ({
  page,
}) => {
  const posts = await fixture(page, { pagedRecovery: true });
  const reads: string[] = [];
  page.on("request", (r) => reads.push(r.url()));
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.completedStages = ["visit.arrive"];
    d.context.visitId = "existing-visit";
    d.versions["reviewRequired:visit.arrive"] = 1;
  });
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Use existing record existing-visit",
      exact: true,
    })
    .click();
  expect(
    reads.some(
      (u) => u.includes("/visits?") && u.includes("id=existing-visit"),
    ),
  ).toBe(true);
  expect(posts).toHaveLength(0);
});
test("unresolved recovery pages authoritative history without treating the first page as absence", async ({
  page,
}) => {
  const posts = await fixture(page, { pagedRecovery: true });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.versions["reviewRequired:visit.arrive"] = 1;
  });
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await expect(page.getByText("recent-visit", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Load older current records", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Use existing record existing-visit",
      exact: true,
    })
    .click();
  expect(posts).toHaveLength(0);
});
test("limited queue review preserves unresolved marker across Cairo day change and room exit", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.attempts["visit.arrive"] = {
      path: "/staff/visits",
      method: "POST",
      body: { patientId: "child-a" },
      idempotencyKey: "revoked",
      status: "uncertain",
    };
    Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
      .find((b) => b.textContent === "Limit to queue")
      ?.click();
  });
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await expect(page.getByText(/Absence from today's projection/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /start a new request/ }),
  ).toHaveCount(0);
  expect(posts).toHaveLength(0);
  expect(
    await page.evaluate(
      () =>
        (window as any).drafts.current["registration:new"].versions[
          "reviewRequired:visit.arrive"
        ],
    ),
  ).toBe(1);
});

test("reopened pending arrival locks body edits and joins the same command", async ({
  page,
}) => {
  const posts = await fixture(page, { delayArrival: true });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByText("Register arrival", { exact: true }).click();
  await expect(page.getByLabel("Time", { exact: true })).toBeDisabled({
    timeout: 800,
  });
  await page.getByText("Retry same request", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

test("adopting revoked created identity resolves its review marker and retains booking access", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register booking", { exact: true }).click();
  await select(page);
  await page.evaluate(() => {
    const d = (window as any).drafts.current["registration:new"];
    d.completedStages = ["patient.create"];
    d.versions["reviewRequired:patient.create"] = 1;
  });
  await page.getByLabel("Visit type", { exact: true }).selectOption("exam");
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use existing record child-a", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Review current records", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save booking", exact: true }),
  ).toBeVisible();
});

test("queue manager reviews stale appointment through authorized day projection", async ({
  page,
}) => {
  const posts = await fixture(page, { stale: true, queueOnly: true });
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET") reads.push(r.url());
  });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page
    .getByRole("button", { name: "Review latest appointment", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use reviewed appointment", exact: true })
    .click();
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].body.appointmentVersion).toBe(4);
  expect(reads.some((u) => u.includes("/appointments?"))).toBe(false);
  expect(reads.some((u) => u.includes("/reception/day?"))).toBe(true);
});

for (const change of [
  "Revoke arrival",
  "Change actor",
  "Start access refresh",
  "Escape",
])
  test(`capacity continuation rejects delayed ${change}`, async ({ page }) => {
    const posts = await fixture(page, { capacityDelay: true });
    let dialogs = 0;
    page.on("dialog", async (d) => {
      dialogs++;
      await d.accept();
    });
    await page.getByText("Register arrival", { exact: true }).click();
    await select(page);
    await visitFields(page);
    await page
      .getByRole("button", { name: "Save arrival", exact: true })
      .click();
    await expect.poll(() => posts.length).toBe(1);
    if (change === "Escape") await page.keyboard.press("Escape");
    else
      await page.evaluate(
        (label) =>
          Array.from(
            document.querySelectorAll<HTMLButtonElement>("#root > button"),
          )
            .find((b) => b.textContent === label)
            ?.click(),
        change,
      );
    await page.waitForTimeout(1100);
    expect(posts).toHaveLength(1);
    expect(dialogs).toBe(0);
    const drafts = await page.evaluate(() => (window as any).drafts.current);
    if (change === "Change actor") expect(Object.keys(drafts)).toHaveLength(0);
    if (change === "Revoke arrival")
      expect(drafts["registration:new"].attempts).not.toHaveProperty(
        "visit.arrive",
      );
  });
test("capacity continuation rechecks authority after confirmation resolves", async ({
  page,
}) => {
  const posts = await fixture(page, { capacityDelay: true });
  await page.evaluate(() => {
    window.confirm = (async () => {
      Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
        .find((b) => b.textContent === "Revoke arrival")
        ?.click();
      await new Promise((r) => setTimeout(r, 20));
      return true;
    }) as any;
  });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page.waitForTimeout(1100);
  expect(posts).toHaveLength(1);
  expect(
    await page.evaluate(
      () => (window as any).drafts.current["registration:new"].attempts,
    ),
  ).not.toHaveProperty(["visit.arrive"]);
});
test("capacity continuation rejects actor replacement after confirmation resolves", async ({
  page,
}) => {
  const posts = await fixture(page, { capacityDelay: true });
  await page.evaluate(() => {
    window.confirm = (async () => {
      Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
        .find((b) => b.textContent === "Change actor")
        ?.click();
      await new Promise((r) => setTimeout(r, 20));
      return true;
    }) as any;
  });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await page.waitForTimeout(1100);
  expect(posts).toHaveLength(1);
  expect(
    await page.evaluate(() => Object.keys((window as any).drafts.current)),
  ).toHaveLength(0);
});
test("existing child edits use complete current version reason and preserve operational anchors", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit child identity", exact: true })
    .click();
  await expect(page.locator('[name="name"]')).toHaveValue("Maya Hassan");
  await expect(page.locator('[name="gender"]')).toHaveValue("female");
  await expect(page.locator('input[value="Synthetic contact"]')).toBeVisible();
  await expect(page.locator('[name="reason"]')).toHaveAttribute("required", "");
  await page.locator('[name="address"]').fill("Updated synthetic address");
  await page.locator('[name="reason"]').fill("Corrected address");
  await page.getByRole("button", { name: "Save child", exact: true }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].body).toMatchObject({
    version: 7,
    reason: "Corrected address",
    name: "Maya Hassan",
    gender: "female",
    phone: "01000000000",
    address: "Updated synthetic address",
    temporary: false,
    contacts: [
      { name: "Synthetic contact", phone: "01000000002", relationship: "aunt" },
    ],
    guardians: [
      {
        name: "Synthetic guardian",
        relationship: "parent",
        phone: "01000000000",
      },
    ],
  });
  expect(posts[0].path).toContain("/patients/child-a");
  const d = await page.evaluate(
    () => (window as any).drafts.current["registration:appointment:appt"],
  );
  expect(d.context).toMatchObject({
    patientId: "child-a",
    appointmentId: "appt",
  });
  expect(d.attempts["patient.update"].method).toBe("PUT");
  await expect(page.getByRole("dialog")).toBeVisible();
});
test("register-only existing edit stays visible explains missing read and sends no GET or PUT", async ({
  page,
}) => {
  const posts = await fixture(page, { registerOnly: true });
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET") reads.push(r.url());
  });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit child identity", exact: true })
    .click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Patient-read access is required/ }),
  ).toBeVisible();
  expect(reads.filter((u) => u.includes("/patients/"))).toHaveLength(0);
  expect(posts).toHaveLength(0);
  await expect(page.locator('[name="name"]')).toHaveCount(0);
});
test("uncertain existing child update replays its original complete PUT and key", async ({
  page,
}) => {
  const posts = await fixture(page, { uncertainEdit: true });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit child identity", exact: true })
    .click();
  await page.locator('[name="reason"]').fill("Synthetic correction");
  await page.getByRole("button", { name: "Save child", exact: true }).click();
  await page.getByText("Retry same request", { exact: true }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[0]).toEqual(posts[1]);
  expect(posts[0].body.version).toBe(7);
});
test("unbooked arrival shows urgent configured price and preserves valid zero urgent fee", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await expect(page.getByText(/45[.,]00/)).toBeVisible();
  await fixture(page, { zeroFee: true });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await expect(page.getByText(/^EGP\s*0[.,]00$/)).toBeVisible();
});
test("booking fee uses the selected effective slot price", async ({ page }) => {
  await fixture(page, { slotPrice: 6600 });
  await page.getByText("Register booking", { exact: true }).click();
  await select(page);
  await page.getByLabel("Visit type", { exact: true }).selectOption("exam");
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await page.locator(".slots button").first().click();
  await expect(page.getByText(/66[.,]00/)).toBeVisible();
});

test("read revocation with register retained destroys uncertain edit payload and requires fresh review", async ({
  page,
}) => {
  const posts = await fixture(page, { uncertainEdit: true });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit child identity", exact: true })
    .click();
  await page.locator('[name="reason"]').fill("Sensitive synthetic correction");
  await page.getByRole("button", { name: "Save child", exact: true }).click();
  await expect(
    page.getByText("Retry same request", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
      .find((b) => b.textContent === "Revoke patient read")
      ?.click(),
  );
  await expect(
    page.getByText("Retry same request", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[name="name"]')).toHaveCount(0);
  let draft = await page.evaluate(
    () => (window as any).drafts.current["registration:appointment:appt"],
  );
  expect(draft.sections).not.toHaveProperty("patientEdit");
  expect(draft.attempts).not.toHaveProperty(["patient.update"]);
  expect(draft.versions["reviewRequired:patient.update"]).toBe(1);
  expect(posts).toHaveLength(1);
  await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
      .find((b) => b.textContent === "Restore full access")
      ?.click(),
  );
  draft = await page.evaluate(
    () => (window as any).drafts.current["registration:appointment:appt"],
  );
  expect(draft.attempts).not.toHaveProperty(["patient.update"]);
  await page
    .getByRole("button", { name: "Review current records", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use existing record child-a", exact: true })
    .click();
  expect(posts).toHaveLength(1);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Use existing record child-a",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Edit child identity", exact: true })
    .click();
  await page.locator('input[name="name"]').fill("Later edited identity");
  await expect(
    page.getByRole("button", {
      name: "Use existing record child-a",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.locator('input[name="name"]')).toHaveValue(
    "Later edited identity",
  );
});

test("authorized capacity override keeps the original child and creates a distinct confirmed override command", async ({
  page,
}) => {
  const posts = await fixture(page, { capacityDelay: true });
  page.on("dialog", (d) => d.accept());
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save arrival", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[1].body).toMatchObject({
    patientId: "child-a",
    capacityOverride: true,
  });
  expect(posts[1].key).not.toBe(posts[0].key);
});
test("urgent booked fee remains pinned including a valid zero fee", async ({
  page,
}) => {
  await fixture(page, { pinnedFee: "3100" });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await expect(page.getByText(/31[.,]00/)).toBeVisible();
  await fixture(page, { pinnedFee: "0" });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await expect(page.getByText(/^EGP\s*0[.,]00$/)).toBeVisible();
});
