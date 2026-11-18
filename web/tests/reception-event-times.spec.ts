import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { extname, resolve } from "node:path";
import { openApplicationStates } from "./helpers/application-access-fixture";

test.use({ serviceWorkers: "block" });

async function fixture(
  page: Page,
  lang: string,
  presentation: string,
  statusFilter = "",
) {
  const writes: string[] = [];
  const base = {
    patientId: "p",
    canonicalPatientId: "p",
    patientNumber: "17",
    patientName: "مريض الاختبار",
    dob: "2020-01-01",
    visitType: "exam",
    priority: "normal",
    source: "staff",
    version: 1,
    operatingDay: "2026-10-13",
    registrationOrigin: "direct",
    slotAt: "2026-10-13T08:00:00Z",
    arrivedAt: "2026-10-13T08:30:00Z",
    createdAt: "2026-10-13T08:00:00Z",
    roomEnteredAt: "2026-10-13T09:15:00Z",
    roomExitedAt: "2026-10-13T09:30:00Z",
    cancelledAt: "2026-10-13T09:45:00Z",
    notes: "",
  };
  const rows = ["waiting", "in_room", "post_consultation", "cancelled"].map(
    (status, index) => ({
      ...base,
      id: status,
      visitId: status,
      kind: "visit",
      status,
      queueOrder: index + 1,
      registrationOrigin: index % 2 ? "booking" : "direct",
    }),
  );
  rows.push({
    ...rows[3],
    id: "missing",
    visitId: "missing",
    cancelledAt: "",
    roomEnteredAt: "",
  });
  rows.push({
    ...rows[1],
    id: "invalid",
    visitId: "invalid",
    roomEnteredAt: "invalid",
  });
  const selectedRows =
    statusFilter === "post_consultation"
      ? [
          rows[2],
          {
            ...rows[2],
            id: "exit-missing",
            visitId: "exit-missing",
            roomExitedAt: "",
          },
          {
            ...rows[2],
            id: "exit-invalid",
            visitId: "exit-invalid",
            roomExitedAt: "invalid",
          },
        ]
      : rows;
  const bookings = ["scheduled", "cancelled"].map((status) => ({
    ...base,
    id: `booking-${status}`,
    status,
  }));
  const buildDir = process.env.PRAXISRX_E2E_BUILD_DIR || resolve("dist");
  await page.route("https://event-times.praxisrx.invalid/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (!["GET", "HEAD"].includes(request.method())) writes.push(path);
    if (path.startsWith("/assets/"))
      return route.fulfill({
        body: readFileSync(resolve(buildDir, path.slice(1))),
        contentType:
          extname(path) === ".woff2"
            ? "font/woff2"
            : "application/octet-stream",
      });
    if (!path.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body><div id="root"></div></body></html>`,
      });
    return route.fulfill({
      json: {
        data: path.endsWith("/application-access")
          ? openApplicationStates(["*"])
          : path.endsWith("/appointments")
            ? bookings
            : [],
      },
    });
  });
  await page.goto("https://event-times.praxisrx.invalid");
  await page.addStyleTag({
    content: readFileSync(
      resolve(
        buildDir,
        "assets",
        readdirSync(resolve(buildDir, "assets")).find((name) =>
          name.endsWith(".css"),
        )!,
      ),
      "utf8",
    ),
  });
  const script = buildSync({
    stdin: {
      contents: `import React,{useRef} from 'react'; import {createRoot} from 'react-dom/client'; import {QueuePanel} from './src/reception-queue'; import {AppointmentsPanel} from './src/reception-appointments'; import {AppContext} from './src/ui'; import {ApplicationAccessProvider} from './src/application-access'; import {dictionary} from './src/i18n';
const rows=${JSON.stringify(selectedRows)},lang=${JSON.stringify(lang)},presentation=${JSON.stringify(presentation)},statusFilter=${JSON.stringify(statusFilter)},clinic={visitTypes:[{id:'exam',nameAr:'كشف جديد',nameEn:'New consultation'}]};
function Fixture(){const drafts=useRef({});return <AppContext.Provider value={{actor:{id:'s',portal:'staff',permissions:['*']},lang,t:k=>dictionary[lang][k]||k,online:true,refresh:0,epochs:{},accessRevision:0,receptionAccessPending:false,receptionDrafts:drafts,drafts:{current:{}},changed:()=>{},notify:()=>{}}}><ApplicationAccessProvider><div className="reception-desk" data-layout={presentation==='compact'?'split':'stacked'}><section className="reception-queue-panel" data-event-queue><QueuePanel clinic={clinic} filters={{status:statusFilter}} day={{day:'2026-10-13',serverNow:'2026-10-13T10:00:00Z',nextDayAt:'2026-10-14T00:00:00Z',rows,counts:{waiting:1,inRoom:2,postConsultation:1,cancelled:2},hasMore:false}} presentation={presentation}/></section><section className="reception-booking-panel" data-event-bookings><AppointmentsPanel clinic={clinic} day="2026-10-13" columns={['name','status','slot']} presentation={presentation} onSelect={()=>{}} {...(statusFilter==='cancelled'?{filters:{status:'cancelled'}}:{})}/></section></div></ApplicationAccessProvider></AppContext.Provider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    platform: "browser",
    loader: { ".css": "empty" },
  }).outputFiles[0].text;
  await page.addScriptTag({ content: script });
  await expect(page.locator("[data-event-bookings] tbody tr")).toHaveCount(2);
  return { writes, rows: selectedRows };
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} consulted ledger separates room exit immediately after room entry`, async ({
    page,
  }) => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      const f = await fixture(page, lang, "ledger", "post_consultation");
      const queue = page.locator("[data-event-queue]");
      const columns = await queue
        .locator("thead th")
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getAttribute("data-column")),
        );
      expect(columns).toContain("roomExit");
      expect(columns.indexOf("roomExit")).toBe(
        columns.indexOf("roomEntry") + 1,
      );
      await expect(queue.locator('th[data-column="roomExit"]')).toHaveText(
        lang === "ar" ? "وقت الخروج من الغرفة" : "Room exit time",
      );
      const rows = queue.locator("tbody tr");
      await expect(rows).toHaveCount(3);
      await expect(
        rows.locator('td[data-column="slot"] .reception-event-time-exit'),
      ).toHaveCount(0);
      const registration = rows
        .first()
        .locator('td[data-column="slot"] .reception-visit-time-badge');
      await expect(registration).toHaveCount(1);
      await expect(registration).toContainText("13/10/2026");
      await expect(registration).toContainText("11:00");
      await expect(
        rows.first().locator('td[data-column="roomEntry"] time'),
      ).toHaveAttribute("datetime", f.rows[0].roomEnteredAt);
      await expect(
        rows
          .first()
          .locator(
            'td[data-column="roomExit"] .reception-event-time-exit time',
          ),
      ).toHaveAttribute("datetime", f.rows[0].roomExitedAt);
      for (const index of [1, 2]) {
        const exit = rows.nth(index).locator('td[data-column="roomExit"]');
        await expect(exit).toHaveText("—");
        await expect(exit.locator("time")).toHaveCount(0);
      }
      if (width === 1440) {
        await rows
          .first()
          .locator('td[data-column="roomExit"]')
          .scrollIntoViewIfNeeded();
        await queue.screenshot({
          path: test.info().outputPath(`consulted-room-exit-${lang}.png`),
        });
      }
      expect(f.writes).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    }
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} cancelled ledgers show the cancellation time in its own column`, async ({
    page,
  }) => {
    const heading =
      lang === "ar" ? "وقت إلغاء الزيارة" : "Visit cancellation time";
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      const f = await fixture(page, lang, "ledger", "cancelled");
      const queue = page.locator("[data-event-queue]"),
        bookings = page.locator("[data-event-bookings]");
      for (const [panel, timeColumn] of [
        [queue, "slot"],
        [bookings, "arrival"],
      ] as const) {
        const columns = await panel
          .locator("thead th")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getAttribute("data-column")),
          );
        expect(columns).toContain("cancellation");
        expect(columns).toContain(timeColumn);
        await expect(
          panel.locator('th[data-column="cancellation"]'),
        ).toHaveText(heading);
        await expect(
          panel.locator(
            `td[data-column="${timeColumn}"] .reception-event-time-cancellation`,
          ),
        ).toHaveCount(0);
        await expect(
          panel.locator(
            'td[data-column="cancellation"] .reception-event-time-cancellation',
          ),
        ).not.toHaveCount(0);
      }
      const queueRows = queue.locator("tbody tr");
      await expect(
        queueRows
          .nth(3)
          .locator(
            'td[data-column="cancellation"] .reception-event-time-cancellation time',
          ),
      ).toHaveAttribute("datetime", f.rows[3].cancelledAt);
      await expect(
        queueRows
          .nth(3)
          .locator('td[data-column="slot"] .reception-visit-time-badge'),
      ).toHaveCount(1);
      const missing = queueRows
        .nth(4)
        .locator(
          'td[data-column="cancellation"] .reception-event-time-cancellation',
        );
      await expect(missing).toHaveText("—");
      await expect(missing).toHaveAttribute(
        "data-tooltip",
        new RegExp(lang === "ar" ? "غير مسجل$" : "Not recorded$"),
      );
      await expect(
        queueRows.nth(0).locator('td[data-column="cancellation"]'),
      ).toHaveText("—");
      const bookingRows = bookings.locator("tbody tr");
      await expect(
        bookingRows
          .nth(1)
          .locator(
            'td[data-column="cancellation"] .reception-event-time-cancellation time',
          ),
      ).toHaveAttribute("datetime", "2026-10-13T09:45:00Z");
      await expect(
        bookingRows
          .nth(1)
          .locator('td[data-column="arrival"] .reception-booking-time-badge'),
      ).toHaveCount(1);
      await expect(
        bookingRows.nth(0).locator('td[data-column="cancellation"]'),
      ).toHaveText("—");
      if (width === 1440)
        await page.screenshot({
          path: test.info().outputPath(`cancelled-columns-${lang}.png`),
          fullPage: true,
        });
      expect(f.writes).toEqual([]);
    }
  });
}

for (const [lang, presentation, width] of [
  ["ar", "compact", 390],
  ["ar", "ledger", 1440],
  ["ar", "ledger", 390],
  ["en", "compact", 1440],
  ["en", "ledger", 1440],
  ["en", "ledger", 390],
] as const) {
  test(`${lang} ${presentation} event time badges follow origin time at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1100 });
    const f = await fixture(page, lang, presentation);
    const queueRows = page.locator("[data-event-queue] tbody tr");
    await expect(queueRows).toHaveCount(6);
    if (presentation === "ledger") {
      const queue = page.locator("[data-event-queue]");
      await expect(
        queue.getByRole("columnheader", {
          name: lang === "ar" ? "وقت دخول الغرفة" : "Room entry time",
          exact: true,
          includeHidden: true,
        }),
      ).toHaveCount(1);
      const columns = await queue
        .locator("thead th")
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getAttribute("data-column")),
        );
      expect(columns.indexOf("roomEntry")).toBe(columns.indexOf("slot") + 1);
      for (let index = 0; index < 6; index++) {
        const row = queueRows.nth(index),
          slot = row.locator('[data-column="slot"]'),
          entry = row.locator('[data-column="roomEntry"]');
        await expect(slot.locator(".reception-event-time-entry")).toHaveCount(
          0,
        );
        await expect(slot.locator(".reception-visit-time-badge")).toHaveCount(
          1,
        );
        await expect(entry).toBeVisible();
        if (index < 4)
          await expect(entry.locator("time")).toHaveAttribute(
            "datetime",
            f.rows[index].roomEnteredAt,
          );
        else {
          await expect(entry).toHaveText("—");
          await expect(entry.locator("time")).toHaveCount(0);
        }
      }
    }
    if (presentation === "compact")
      await expect(
        queueRows.nth(0).locator(".reception-event-time-badge"),
      ).toHaveCount(0);
    for (const [index, kind, label, field] of [
      [
        1,
        "entry",
        lang === "ar" ? "وقت دخول الغرفة" : "Room entry time",
        "roomEnteredAt",
      ],
      [
        2,
        "exit",
        lang === "ar" ? "وقت الخروج من الغرفة" : "Room exit time",
        "roomExitedAt",
      ],
      [
        3,
        "cancellation",
        lang === "ar" ? "وقت الالغاء" : "Cancellation time",
        "cancelledAt",
      ],
    ] as const) {
      const row = queueRows.nth(index),
        event = row.locator(`.reception-event-time-${kind}`);
      await expect(event).toHaveCount(1);
      await expect(event).toHaveClass(
        new RegExp(`reception-event-time-${kind}`),
      );
      await expect(event).toHaveAttribute(
        "data-tooltip",
        new RegExp(`^${label}: `),
      );
      await expect(event.locator("time")).toHaveAttribute(
        "datetime",
        f.rows[index][field],
      );
      if (presentation === "compact" || kind !== "entry")
        expect(
          await row.locator(".reception-visit-time-badge").evaluate((el) => {
            const badge = el.closest(".reception-badge-item") || el;
            const next = badge.nextElementSibling;
            return !!(
              next?.matches(".reception-event-time-badge") ||
              next?.querySelector(".reception-event-time-badge")
            );
          }),
        ).toBe(true);
      const expected = await page.evaluate(
        ({ at, lang }) =>
          new Intl.DateTimeFormat(
            lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB-u-nu-latn",
            { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" },
          ).format(new Date(at)),
        { at: f.rows[index][field], lang },
      );
      await expect(event).toContainText(expected);
      if (presentation === "compact") {
        const next = row.getByRole("button", {
          name:
            lang === "ar"
              ? "إظهار الشارات جهة اليسار"
              : "Show badges to the right",
          exact: true,
        });
        const item = event.locator("..");
        for (let step = 0; step < 8; step++) {
          if (
            (await item.getAttribute("data-visible")) === "true" &&
            (await item.getAttribute("data-partial")) !== "true"
          )
            break;
          await next.click();
        }
        await expect(event).toBeVisible();
        await expect(item).not.toHaveAttribute("data-partial", "true");
      }
    }
    for (const index of [4, 5]) {
      const event = queueRows
        .nth(index)
        .locator(
          `.reception-event-time-${index === 4 ? "cancellation" : "entry"}`,
        );
      await expect(event).toHaveText("—");
      await expect(event.locator("time")).toHaveCount(0);
      await expect(event).toHaveAttribute(
        "data-tooltip",
        new RegExp(lang === "ar" ? "غير مسجل$" : "Not recorded$"),
      );
    }
    const bookings = page.locator("[data-event-bookings] tbody tr");
    await expect(
      bookings.nth(0).locator(".reception-event-time-badge"),
    ).toHaveCount(0);
    await expect(
      bookings.nth(1).locator(".reception-event-time-cancellation time"),
    ).toHaveAttribute("datetime", "2026-10-13T09:45:00Z");
    expect(
      await bookings
        .nth(1)
        .locator(".reception-booking-time-badge")
        .evaluate((el) =>
          el.nextElementSibling?.classList.contains(
            "reception-event-time-cancellation",
          ),
        ),
    ).toBe(true);
    if (presentation === "compact") {
      const row = bookings.nth(1);
      const event = row.locator(".reception-event-time-cancellation");
      const item = event.locator(
        "xpath=ancestor::*[contains(concat(' ',normalize-space(@class),' '),' reception-badge-item ')][1]",
      );
      const next = row.getByRole("button", {
        name:
          lang === "ar"
            ? "إظهار الشارات جهة اليسار"
            : "Show badges to the right",
        exact: true,
      });
      for (let step = 0; step < 8; step++) {
        if (
          (await item.getAttribute("data-visible")) === "true" &&
          (await item.getAttribute("data-partial")) !== "true"
        )
          break;
        await next.click();
      }
      await expect(event).toBeVisible();
      await expect(item).not.toHaveAttribute("data-partial", "true");
    }
    expect(f.writes).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(
        `event-times-${lang}-${presentation}-${width}.png`,
      ),
      fullPage: true,
    });
  });
}
