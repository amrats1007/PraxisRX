import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { defaultIntakeSettings } from "./helpers/reception-fixture";
import { openApplicationStates } from "./helpers/application-access-fixture";
import {
  allAllowedHolidayAvailability,
  fillRegistrationTime,
} from "./helpers/holiday-availability-fixture";
const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {RegistrationDialog} from './src/registration/registration-dialog';import {AppContext} from './src/shared/ui';import {dictionary} from './src/shared/i18n';import {sanitizeReceptionDrafts} from './src/reception/reception-state';
const drafts={current:{}};const clinic={visitTypes:[{id:'exam',nameEn:'Examination',nameAr:'كشف',enabled:true,priceMinor:2500,urgentPriceMinor:document.body.dataset.zerofee==='true'?0:4500}]};
function Fixture(){const [open,setOpen]=useState(false),[mode,setMode]=useState('arrival'),[actor,setActor]=useState({id:'synthetic',portal:'staff',permissions:document.body.dataset.registeronly==='true'?['patients.register','queue.manage']:document.body.dataset.queueonly==='true'?['queue.manage','visits.create']:['*']}),[selected,setSelected]=useState(null),[pending,setPending]=useState(false),[newPatient,setNewPatient]=useState(false);const context={lang:'en',t:k=>dictionary.en[k]||k,actor,online:true,refresh:0,epochs:{},accessRevision:0,clinicalContext:null,drafts:{current:{}},receptionDrafts:drafts,receptionAccessPending:pending,changed:()=>{},notify:()=>{}};return <AppContext.Provider value={context}><button onClick={()=>{setNewPatient(false);setMode('arrival');setOpen(true)}}>Register arrival</button><button onClick={()=>{setNewPatient(false);setMode('booking');setOpen(true)}}>Register booking</button><button onClick={()=>{setNewPatient(true);setMode('arrival');setOpen(true)}}>Register new arrival</button><button onClick={()=>{setNewPatient(true);setMode('booking');setOpen(true)}}>Register new booking</button><button onClick={()=>{const next={...actor,permissions:['appointments.manage','patients.read']};sanitizeReceptionDrafts(drafts,next);setActor(next)}}>Revoke arrival</button><button onClick={()=>{drafts.current={};setActor({...actor,id:'other-actor'});}}>Change actor</button><button onClick={()=>{const next={...actor,permissions:["queue.read"]};sanitizeReceptionDrafts(drafts,next);setActor(next);}}>Limit to queue</button><button onClick={()=>{const next={...actor,permissions:["patients.register","appointments.manage","queue.manage"]};sanitizeReceptionDrafts(drafts,next);setActor(next);}}>Revoke patient read</button><button onClick={()=>{setActor({...actor,permissions:["*"]});}}>Restore full access</button><button onClick={()=>setPending(true)}>Start access refresh</button><button onClick={()=>{setSelected({id:'appt',patientId:'child-a',patientName:'Maya Hassan',version:3,...(document.body.dataset.historicalpayment==='true'?{paymentMode:'transfer',transferType:'wallet'}:{}),visitType:'exam',priority:document.body.dataset.pinnedfee?'urgent':'normal',...(document.body.dataset.pinnedfee?{priceMinor:Number(document.body.dataset.pinnedfee)}:{}),startAt:'2030-01-14T09:00:00Z',notes:'Reviewed original',doctorNote:'Original booking doctor note'});setMode('arrival');setOpen(true)}}>Appointment arrival</button>{open&&<RegistrationDialog clinic={clinic} appointment={selected} newPatient={newPatient} initialMode={mode} onClose={()=>setOpen(false)} onSaved={c=>{window.saved=c;setOpen(false)}}/>}</AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);window.drafts=drafts;window.offlineEvents=0;window.addEventListener('praxisrx-connection',e=>{if(e.detail===false)window.offlineEvents++});`,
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
const children = [
  {
    id: "child-a",
    patientNumber: "1234",
    name: "Maya Hassan",
    dob: "2020-05-12",
    gender: "female",
    phone: "01000000000",
    address: "Synthetic Garden Street",
  },
  {
    id: "child-b",
    patientNumber: "5678",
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
    doctorOrderPatientId = undefined as string | undefined,
    uncertainResultUpload = false,
    historicalPayment = false,
  } = {},
) {
  const posts: { path: string; key: string; body: any }[] = [];
  let bookingFailed = false,
    arrivalFailed = false,
    resultUploadFailed = false,
    orderVersion = 1;
  const doctorOrder = {
    id: "doctor-order",
    patientId: doctorOrderPatientId,
    visitId: "previous-visit",
    name: "Synthetic doctor result",
    version: 1,
    status: "ordered",
  };
  await page.route(
    "https://registration.praxisrx.invalid/**",
    async (route) => {
      const req = route.request(),
        u = new URL(req.url()),
        path = u.pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          contentType: "text/html",
          body: `<html><body data-queueonly="${queueOnly}" data-registeronly="${registerOnly}" data-zerofee="${zeroFee}" data-pinnedfee="${pinnedFee ?? ""}" data-historicalpayment="${historicalPayment}"><div id="root"></div></body></html>`,
        });
      if (req.method() === "POST" || req.method() === "PUT") {
        posts.push({
          path,
          key: req.headers()["idempotency-key"],
          body: req.headers()["content-type"]?.includes("multipart/form-data")
            ? req.postData()
            : req.postDataJSON(),
        });
        if (path.endsWith("/patients/child-a") && req.method() === "PUT") {
          if (uncertainEdit && !arrivalFailed) {
            arrivalFailed = true;
            return route.abort("failed");
          }
          return route.fulfill({
            json: {
              data: { ...req.postDataJSON(), id: "child-a", version: 8 },
            },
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
        if (path.endsWith("/registration") || path.endsWith("/queue"))
          return route.fulfill({
            json: {
              data: {
                id: "visit-created",
                version: req.postDataJSON().version + 1,
                queueOrder: req.postDataJSON().queueOrder || 1,
              },
            },
          });
        if (path.endsWith("/external-results"))
          return route.fulfill({
            json: {
              data: {
                id: "external-created",
                ...req.postDataJSON(),
                version: 1,
              },
            },
          });
        if (path.endsWith("/test-orders/doctor-order/result")) {
          orderVersion++;
          return route.fulfill({
            json: {
              data: {
                ...doctorOrder,
                version: orderVersion,
                status: "result_received",
                result: req.postDataJSON().result,
              },
            },
          });
        }
        if (
          path.endsWith("/attachments") &&
          uncertainResultUpload &&
          !resultUploadFailed
        ) {
          resultUploadFailed = true;
          return route.abort("failed");
        }
        if (path.endsWith("/attachments"))
          return route.fulfill({
            json: {
              data: {
                id:
                  "document-" +
                  posts.filter((post) => post.path.endsWith("/attachments"))
                    .length,
              },
            },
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
              error: {
                code: "conflict",
                message: "Review changed appointment",
              },
            },
          });
        if (path.endsWith("/appointments"))
          return route.fulfill({
            json: {
              data: {
                ...req.postDataJSON(),
                id: "booking-created",
                bookingDay: req.postDataJSON().day,
                bookingOrder: req.postDataJSON().bookingOrder || 3,
                startAt: "",
                status: "scheduled",
                version: 1,
              },
            },
          });
        return route.fulfill({
          json: {
            data: {
              id: path.endsWith("/visits")
                ? "visit-created"
                : "booking-created",
              patientId: req.postDataJSON().patientId,
              version: 1,
              queueOrder: 1,
            },
          },
        });
      }
      let data: any = [];
      if (path.endsWith("/holidays/availability"))
        return route.fulfill({
          json: {
            data: allAllowedHolidayAvailability(
              u,
              await page.evaluate(() =>
                new Intl.DateTimeFormat("en-CA", {
                  timeZone: "Africa/Cairo",
                  year: "numeric",
                  month: "2-digit",
                  day: "2-digit",
                }).format(new Date()),
              ),
            ),
          },
        });
      if (path.endsWith("/application-access"))
        data = openApplicationStates([]);
      if (path.endsWith("/reception/intake-settings"))
        data = defaultIntakeSettings;
      if (path.endsWith("/reception/booking-position"))
        data = {
          day: u.searchParams.get("day") || "2030-01-15",
          nextBookingOrder: 3,
        };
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
      else if (path.endsWith("/test-orders/doctor-order"))
        data = {
          ...doctorOrder,
          version: orderVersion,
          status: orderVersion === 1 ? "ordered" : "result_received",
        };
      else if (path.endsWith("/test-orders"))
        data =
          doctorOrderPatientId &&
          u.searchParams.get("patientId") === "child-a" &&
          (!u.searchParams.get("visitId") ||
            u.searchParams.get("visitId") === doctorOrder.visitId)
            ? [doctorOrder]
            : [];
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
          counts: { expected: 0, waiting: 0, inRoom: 0, postConsultation: 0 },
        };
      let more = false;
      if (
        path.endsWith("/test-orders") &&
        doctorOrderPatientId &&
        u.searchParams.get("patientId") === "child-a" &&
        u.searchParams.get("limit") === "200" &&
        Number(u.searchParams.get("offset") || 0) === 0
      ) {
        data = [{ ...doctorOrder, id: "another-order" }];
        more = true;
      }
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
    },
  );
  await page.goto("https://registration.praxisrx.invalid/");
  await page.evaluate(() => {
    let n = 0;
    window.crypto.randomUUID ||= () => ("synthetic-key-" + ++n) as any;
  });
  await page.addScriptTag({ content: code });
  return posts;
}
async function select(page: Page) {
  await page.getByRole("combobox", { name: "Search Patient" }).fill("Hassan");
  await page
    .getByRole("listbox")
    .getByRole("option")
    .filter({ hasText: "Maya Hassan" })
    .click();
}
async function visitFields(page: Page) {
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  const timeDetails = page.locator(".registration-arrival-time");
  if ((await timeDetails.getAttribute("open")) === null)
    await timeDetails.locator("summary").click();
  await fillRegistrationTime(timeDetails, "2030-01-14T11:00");
}
async function bookingFields(page: Page) {
  await page.getByLabel("Date", { exact: true }).fill("2030-01-14");
  await expect(
    page.getByLabel("Booking Position", { exact: true }),
  ).toHaveCount(0);
}
test.describe("booking calendar", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  for (const target of ["2030-01-15", "2030-01-16"]) {
    test(`blocks past Cairo dates and permits booking on ${target}`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date("2030-01-14T22:30:00Z") });
      const posts = await fixture(page);
      await page.getByText("Register booking", { exact: true }).click();
      await select(page);
      const input = page.getByLabel("Date", { exact: true });
      await input.fill("2030-01-14");
      await expect(input).toHaveAttribute("min", "2030-01-15");
      expect(
        await input.evaluate((node: HTMLInputElement) => !node.checkValidity()),
      ).toBe(true);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(posts).toHaveLength(0);

      await input.fill(target);
      expect(
        await input.evaluate((node: HTMLInputElement) => node.checkValidity()),
      ).toBe(true);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(posts).toHaveLength(1);
      expect(posts[0].body.day).toBe(target);
    });
  }

  test("advances the earliest booking date while the dialog stays open overnight", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2030-01-14T21:59:50Z") });
    const posts = await fixture(page);
    await page.getByText("Register booking", { exact: true }).click();
    await select(page);
    const input = page.getByLabel("Date", { exact: true });
    await input.fill("2030-01-14");
    await expect(input).toHaveAttribute("min", "2030-01-14");
    await page.clock.fastForward(31000);
    await expect(input).toHaveAttribute("min", "2030-01-15");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(posts).toHaveLength(0);
  });
});

test("booking ignores a removed manual rank retained in an older draft", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register booking", { exact: true }).click();
  await select(page);
  await bookingFields(page);
  await page.evaluate(() => {
    for (const draft of Object.values((window as any).drafts.current) as any[])
      if (draft.sections.booking) draft.sections.booking.bookingOrder = "99";
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(1);
  expect(posts[0].path).toBe("/api/v1/staff/appointments");
  expect(posts[0].body).toMatchObject({
    patientId: "child-a",
    day: "2030-01-14",
  });
  expect(posts[0].body).not.toHaveProperty("bookingOrder");
});
test("search ignores late response and aborts previous request", async ({
  page,
}) => {
  await fixture(page);
  const aborted: string[] = [];
  page.on("requestfailed", (r) => aborted.push(r.url()));
  await page.getByText("Register arrival", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search Patient" }).fill("old");
  await page.waitForTimeout(300);
  await page.getByRole("combobox", { name: "Search Patient" }).fill("Hassan");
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
    .getByRole("combobox", { name: "Search Patient" })
    .fill("01000000000");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(2);
  const row = page.getByRole("listbox").getByRole("option").first();
  await expect(row.locator('bdi[dir="ltr"]').first()).toHaveText("1234");
  await expect(row).not.toContainText("child-a");
  await expect(row).toContainText("years");
  await expect(row).toContainText("01000000000");
  await expect(row).toContainText("Synthetic Garden Street");
  expect(posts).toHaveLength(0);
  await row.click();
  await expect(
    page
      .locator(".reception-registration-identity")
      .getByRole("heading", { name: "Maya Hassan", exact: true }),
  ).toBeVisible();
});
test("new registration exposes contact addresses without an identity selector", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register new arrival", { exact: true }).click();
  await expect(page.locator('input[name="gender"]')).toHaveCount(2);
  await expect(page.locator('[name="temporary"]')).toHaveCount(0);
  await expect(page.locator('[name="identityReason"]')).toHaveCount(0);
  await expect(page.locator(".registration-contact-details")).toHaveAttribute(
    "open",
    "",
  );
  await expect(page.getByText("Contact Persons")).toBeVisible();
  await expect(
    page
      .locator(".registration-contact-details")
      .getByLabel("Address 1", { exact: true }),
  ).toBeVisible();
  await page.locator('[name="name"]').fill("Synthetic New Child");
  await page.locator('[data-phone-name="phone"]').fill("01000000000");
  await expect(page.locator(".registration-duplicates")).toHaveCount(0);
  await expect(page.getByText(/Similar records/)).toHaveCount(0);
  await expect(page.locator('[name="duplicateReason"]')).toHaveCount(0);
});
test("patient creation succeeds before unavailable booking and retry reuses patient", async ({
  page,
}) => {
  const posts = await fixture(page, { bookingFail: true });
  await page.getByText("Register new booking", { exact: true }).click();
  await page.locator('[name="name"]').fill("Synthetic New Child");
  await page.locator('[name="dob"]').fill("2021-04-02");
  await page.locator('[data-phone-name="phone"]').fill("01000000001");
  await page.locator(`input[name="gender"][value="male"]`).check();
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  await bookingFields(page);
  await page
    .getByRole("button", {
      name: /^(Save|Save booking changes|Continue Registration)$/,
      exact: true,
    })
    .click();
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await expect(
    page
      .locator(".reception-registration-identity")
      .getByRole("heading", { name: "Synthetic New Child", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: /^(Save|Save booking changes|Continue Registration)$/,
      exact: true,
    })
    .click();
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Retry Same Request", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByText("Register arrival", { exact: true }),
  ).toBeFocused();
  await page.getByText("Register arrival", { exact: true }).click();
  await page.getByText("Retry Same Request", { exact: true }).click();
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
    page.getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    }),
  ).toBeDisabled();
  await expect(page.locator(".reception-registration-identity")).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toBeVisible();
});
test("generic registration retains a doctor-note draft and blocks patient replacement", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await page
    .getByLabel("Note to Doctor", { exact: true })
    .fill("First child visit only");
  await page.getByRole("dialog").press("Escape");
  await page.getByText("Register arrival", { exact: true }).click();
  await expect(page.getByLabel("Note to Doctor", { exact: true })).toHaveValue(
    "First child visit only",
  );
  await page.getByRole("combobox", { name: "Search Patient" }).fill("Hassan");
  await page.getByRole("option").filter({ hasText: "Omar Hassan" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "data linked to the selected patient",
  );
  await expect(page.locator(".reception-registration-identity")).toContainText(
    "Maya Hassan",
  );
  await expect(page.getByLabel("Note to Doctor", { exact: true })).toHaveValue(
    "First child visit only",
  );
});

for (const clear of [false, true])
  test(`booked arrival doctor note ${clear ? "clears explicitly" : "inherits when untouched"} through registration continuation`, async ({
    page,
  }) => {
    const posts = await fixture(page);
    await page.getByText("Appointment arrival", { exact: true }).click();
    const note = page.getByLabel("Note to Doctor", { exact: true });
    await expect(note).toHaveValue("Original booking doctor note");
    if (clear) await note.fill("");
    await page
      .getByLabel("Organizational Notes", { exact: true })
      .fill("Separate administrative change");
    await page
      .getByRole("button", { name: "Confirm Arrival and Queue", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(posts.map((post) => post.path)).toEqual([
      "/api/v1/staff/visits",
      "/api/v1/staff/visits/visit-created/registration",
    ]);
    expect(posts[1].body.notes).toBe("Separate administrative change");
    for (const post of posts)
      if (clear) expect(post.body.doctorNote).toBe("");
      else expect(post.body).not.toHaveProperty("doctorNote");
  });

test("selected appointment version remains pinned until explicit review", async ({
  page,
}) => {
  const posts = await fixture(page, { stale: true });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await expect(page.getByRole("alert")).toContainText("changed");
  expect(posts[0].body.appointmentVersion).toBe(3);
  await expect(
    page.getByRole("button", {
      name: "Review Latest Appointment",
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
    Array.from(
      document.querySelectorAll<HTMLButtonElement>("body > #root > button"),
    )
      .find((button) => button.textContent === "Change actor")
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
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
    Array.from(
      document.querySelectorAll<HTMLButtonElement>("body > #root > button"),
    )
      .find((button) => button.textContent === "Revoke arrival")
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Review Current Records", exact: true })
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  expect(posts).toHaveLength(0);
  await page
    .getByRole("button", { name: "Review Current Records", exact: true })
    .click();
  await expect(page.getByText("existing-visit", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Reviewed records — start a new request",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Review Current Records", exact: true })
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Review Current Records", exact: true })
    .click();
  await expect(page.getByText("recent-visit", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Load Older Current Records", exact: true })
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
    .getByRole("button", { name: "Review Current Records", exact: true })
    .click();
  await expect(page.getByText(/absence from today's list/)).toBeVisible();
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

test("pending arrival does not report an uncertain outcome before the server responds", async ({
  page,
}) => {
  const posts = await fixture(page);
  let finish: (() => Promise<void>) | undefined;
  await page.route("**/api/v1/staff/visits", (route) => {
    finish = () => route.fallback();
  });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  try {
    await page
      .getByRole("button", {
        name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
        exact: true,
      })
      .click();
    await expect.poll(() => !!finish).toBe(true);
    await expect(
      page.getByText(
        "The save outcome is uncertain. Replay the same request before editing.",
        { exact: true },
      ),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Retry Same Request", exact: true }),
    ).toHaveCount(0);
  } finally {
    await finish?.();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

test("reopened pending arrival locks body edits and joins the same command", async ({
  page,
}) => {
  const posts = await fixture(page, { delayArrival: true });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await page.keyboard.press("Escape");
  await page.getByText("Register arrival", { exact: true }).click();
  await expect(page.getByLabel("Time", { exact: true })).toBeDisabled({
    timeout: 800,
  });
  await page.getByText("Retry Same Request", { exact: true }).click();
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
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  await page
    .getByRole("button", { name: "Review Current Records", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use Existing Record 1234", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Review Current Records", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: /^(Save|Save booking changes|Continue Registration)$/,
      exact: true,
    }),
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
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Review Latest Appointment", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use Reviewed Appointment", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
      exact: true,
    })
    .click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].body.appointmentVersion).toBe(4);
  expect(posts[1].body.priority).toBe("urgent");
  expect(reads.some((u) => u.includes("/appointments?"))).toBe(false);
  expect(reads.some((u) => u.includes("/reception/day?"))).toBe(true);
});

for (const change of [
  "Revoke arrival",
  "Change actor",
  "Start access refresh",
  "Escape",
])
  test(`registration rejection never continues after delayed ${change}`, async ({
    page,
  }) => {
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
      .getByRole("button", {
        name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
        exact: true,
      })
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
test("a server registration rejection shows feedback without a capacity confirmation or automatic second command", async ({
  page,
}) => {
  const posts = await fixture(page, { capacityDelay: true });
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.accept();
  });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Daily capacity reached");
  expect(posts).toHaveLength(1);
  expect(posts[0].body).not.toHaveProperty("capacityOverride");
  expect(dialogs).toBe(0);
});

test("existing child edits use complete current version reason and preserve operational anchors", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit Patient Details", exact: true })
    .click();
  await expect(page.locator('[name="name"]')).toHaveValue("Maya Hassan");
  await expect(
    page.locator('input[name="gender"][value="female"]'),
  ).toBeChecked();
  await expect(page.locator('input[value="Synthetic contact"]')).toBeVisible();
  await expect(page.locator('[name="reason"]')).toHaveAttribute("required", "");
  await page.locator('[name="address"]').fill("Updated synthetic address");
  await page.locator('[name="reason"]').fill("Corrected address");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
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
    .getByRole("button", { name: "Edit Patient Details", exact: true })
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
    .getByRole("button", { name: "Edit Patient Details", exact: true })
    .click();
  await page.locator('[name="reason"]').fill("Synthetic correction");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await page.getByText("Retry Same Request", { exact: true }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[0]).toEqual(posts[1]);
  expect(posts[0].body.version).toBe(7);
});
test("unbooked arrival hides fees for both urgent and zero-fee configuration", async ({
  page,
}) => {
  await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await expect(page.getByText(/45[.,]00/)).toHaveCount(0);
  await fixture(page, { zeroFee: true });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await expect(page.getByText(/^EGP\s*0[.,]00$/)).toHaveCount(0);
});
test("manual booking records a method without fees or slot quotes", async ({
  page,
}) => {
  await fixture(page, { slotPrice: 6600 });
  const slotReads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/appointments/slots"))
      slotReads.push(request.url());
  });
  await page.getByText("Register booking", { exact: true }).click();
  await select(page);
  await page.getByLabel("Visit Type", { exact: true }).selectOption("exam");
  await page.getByLabel("Priority", { exact: true }).selectOption("urgent");
  await bookingFields(page);
  await expect(page.getByText(/45[.,]00/)).toHaveCount(0);
  expect(slotReads).toEqual([]);
});

test("read revocation with register retained destroys uncertain edit payload and requires fresh review", async ({
  page,
}) => {
  const posts = await fixture(page, { uncertainEdit: true });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await page
    .getByRole("button", { name: "Edit Patient Details", exact: true })
    .click();
  await page.locator('[name="reason"]').fill("Sensitive synthetic correction");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(
    page.getByText("Retry Same Request", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("#root > button"))
      .find((b) => b.textContent === "Revoke patient read")
      ?.click(),
  );
  await expect(
    page.getByText("Retry Same Request", { exact: true }),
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
    .getByRole("button", { name: "Review Current Records", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Use Existing Record 1234", exact: true })
    .click();
  expect(posts).toHaveLength(1);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Use Existing Record 1234",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Edit Patient Details", exact: true })
    .click();
  await page.locator('input[name="name"]').fill("Later edited identity");
  await expect(
    page.getByRole("button", {
      name: "Use Existing Record 1234",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.locator('input[name="name"]')).toHaveValue(
    "Later edited identity",
  );
});

test("an explicit retry after rejection keeps the original patient and never adds a capacity override", async ({
  page,
}) => {
  const posts = await fixture(page, { capacityDelay: true });
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.accept();
  });
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  const save = page.getByRole("button", {
    name: "Save",
    exact: true,
  });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("Daily capacity reached");
  expect(posts).toHaveLength(1);
  await save.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[1].body).toMatchObject({ patientId: "child-a" });
  expect(posts[1].body).not.toHaveProperty("capacityOverride");
  expect(posts[1]).toEqual(posts[0]);
  expect(dialogs).toBe(0);
});

test("appointment arrival hides historical fees including zero", async ({
  page,
}) => {
  await fixture(page, { pinnedFee: "3100" });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await expect(page.getByText(/31[.,]00/)).toHaveCount(0);
  await fixture(page, { pinnedFee: "0" });
  await page.getByText("Appointment arrival", { exact: true }).click();
  await expect(page.getByText(/^EGP\s*0[.,]00$/)).toHaveCount(0);
});

// Result capture, upload replay and revoked-access coverage lives in
// reception-results.spec.ts; results are no longer entered in this dialog.

test("one registration saves identity intake and source without overriding the automatic queue", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register new arrival", { exact: true }).click();
  await page.locator('[name="name"]').fill("Synthetic New Patient");
  await page.locator('[name="dob"]').fill("2021-04-02");
  await page.locator('[data-phone-name="phone"]').fill("01000000099");
  await page.locator(`input[name="gender"][value="male"]`).check();
  await visitFields(page);
  await page
    .getByLabel("Registration / Booking Source", { exact: true })
    .selectOption("phone");
  await expect(page.getByLabel("Queue Position", { exact: true })).toHaveCount(
    0,
  );
  await page
    .getByLabel("Organizational Notes", { exact: true })
    .fill("Family arriving together");
  await page.locator(".registration-intake-details > summary").click();
  await page
    .getByLabel("Chief Complaint", { exact: true })
    .fill("Synthetic complaint from guardian");

  await page.getByLabel("Weight", { exact: true }).fill("14.2");
  await page.evaluate(() => {
    for (const draft of Object.values((window as any).drafts.current) as any[])
      if (draft.sections.arrival) draft.sections.arrival.queueOrder = "99";
  });
  await expect(page.locator(".registration-results-details")).toHaveCount(0);
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts.map((post) => post.path)).toEqual([
    "/api/v1/staff/patients",
    "/api/v1/staff/visits",
    "/api/v1/staff/visits/visit-created/registration",
  ]);
  expect(posts[1].body).toMatchObject({
    patientId: "new-child",
    chiefComplaint: "Synthetic complaint from guardian",
    observations: { weight: { value: 14.2, unit: "kg" } },
  });
  expect(posts[2].body).toMatchObject({
    version: 1,
    source: "phone",
    notes: "Family arriving together",
  });
  expect(posts[1].body).not.toHaveProperty("queueOrder");
  expect(
    posts.filter((post) =>
      /\/(result|external-results|attachments)$/.test(post.path),
    ),
  ).toHaveLength(0);
  expect(new Set(posts.map((post) => post.key)).size).toBe(3);
});

test("a completed registration requires fresh patient selection before another booking", async ({
  page,
}) => {
  const posts = await fixture(page);
  await page.getByText("Register arrival", { exact: true }).click();
  await select(page);
  await visitFields(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByText("Register arrival", { exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Search Patient", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".reception-registration-identity")
      .getByRole("heading", { name: "Maya Hassan", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  expect(posts).toHaveLength(1);
  await select(page);
  await page.getByRole("button", { name: "Book Visit", exact: true }).click();
  await bookingFields(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts.map((post) => post.path)).toEqual([
    "/api/v1/staff/visits",
    "/api/v1/staff/appointments",
  ]);
  expect(posts[1].body.patientId).toBe("child-a");
  expect(posts[1].key).not.toBe(posts[0].key);
});

for (const replacement of [undefined, "cash", "later"] as const)
  test(`booked arrival preserves archived transfer unless ${replacement || "unchanged"} is selected`, async ({
    page,
  }) => {
    const posts = await fixture(page, { historicalPayment: true });
    await page.getByText("Appointment arrival", { exact: true }).click();
    const payment = page.getByRole("combobox", {
      name: "Payment Method",
      exact: true,
    });
    const initialMode = await payment.inputValue();
    if (replacement) await payment.selectOption(replacement);
    await page
      .getByLabel("Organizational Notes", { exact: true })
      .fill("Arrival notes updated without changing historical receipt");
    await page
      .getByRole("button", {
        name: /^(Save|Confirm Arrival and Queue|Continue Registration)$/,
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const arrival = posts.find((post) => post.path === "/api/v1/staff/visits");
    expect(arrival?.body).toMatchObject({
      appointmentId: "appt",
      appointmentVersion: 3,
    });
    expect(arrival?.body).not.toHaveProperty("transferType");
    if (replacement) expect(arrival?.body.paymentMode).toBe(replacement);
    else expect(arrival?.body).not.toHaveProperty("paymentMode");
    expect(initialMode).toBe("transfer");
  });
