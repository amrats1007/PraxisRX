import { test, expect } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AppContext,timestamp}from'./src/shared/ui';import{HolidayDateField,HolidayDateTimeField,requireHolidayAvailability}from'./src/scheduling/holiday-availability';function Fixture(){const[error,setError]=useState('');const context={lang:'en',actor:{id:'staff',portal:'staff',permissions:['*']},epochs:{},refresh:0,accessRevision:0};return <AppContext.Provider value={context}><HolidayDateField action="bookingApproval" label="Approval day" defaultValue="2026-10-07" timed/><form onSubmit={async event=>{event.preventDefault();const value=new FormData(event.currentTarget).get('slotAt');try{await requireHolidayAvailability('directVisit',value.slice(0,10),'en','staff',{startAt:timestamp(value),visitType:'exam',priority:'normal'});window.accepted=(window.accepted||0)+1;setError('')}catch(error){setError(error.message)}}}><HolidayDateTimeField action="directVisit" name="slotAt" label="Visit Time" defaultValue="2026-10-07T01:00" required/><button type="submit">Save timed visit</button></form><p role="alert">{error}</p></AppContext.Provider>}createRoot(document.getElementById('root')).render(<Fixture/>);`,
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

test("timed datepicker retains the allowed early part of a holiday civil day and rejects its later forbidden interval", async ({
  page,
}) => {
  const reads: URL[] = [];
  await page.route("https://holiday-timed.praxisrx.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    const data = allAllowedHolidayAvailability(url, "2026-10-07");
    Object.assign(data, {
      dayBasis: "workday",
      workdayConfigured: true,
      operatingDay: "2026-10-06",
    });
    data.days = data.days.map((entry) => ({
      ...entry,
      holiday: ["2026-10-07", "2026-10-08"].includes(entry.date),
      allowed:
        entry.date === "2026-10-08"
          ? false
          : entry.date === "2026-10-07"
            ? url.searchParams.get("mode") === "timed"
            : true,
    }));
    if (data.interval)
      data.interval.allowed =
        Date.parse(url.searchParams.get("startAt")!) <
        Date.parse("2026-10-07T09:00:00Z");
    return route.fulfill({ json: { data } });
  });
  await page.goto("https://holiday-timed.praxisrx.invalid/");
  await page.addScriptTag({ content: code });
  await page
    .getByRole("button", { name: "Open Approval day calendar", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "07/10/2026, holiday", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: "08/10/2026, holiday, unavailable",
      exact: true,
    }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "07/10/2026, holiday", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Open Visit time — date calendar",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "07/10/2026, holiday", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "07/10/2026, holiday", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save timed visit", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).accepted))
    .toBe(1);
  await page.getByLabel("Visit Time", { exact: true }).fill("13:00");
  await page
    .getByRole("button", { name: "Save timed visit", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "direct registration is unavailable",
  );
  expect(await page.evaluate(() => (window as any).accepted)).toBe(1);
  expect(reads.every((url) => url.searchParams.get("mode") === "timed")).toBe(
    true,
  );
  expect(
    reads.some(
      (url) => url.searchParams.get("startAt") === "2026-10-06T22:00:00.000Z",
    ),
  ).toBe(true);
  expect(
    reads.some(
      (url) => url.searchParams.get("startAt") === "2026-10-07T10:00:00.000Z",
    ),
  ).toBe(true);
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.append(document.getElementById("root")!);
    dialog.showModal();
  });
  await page
    .getByRole("button", {
      name: "Open Visit time — date calendar",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "07/10/2026, holiday", exact: true })
    .focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveJSProperty("open", true);
  await expect(
    page.getByRole("button", {
      name: "Open Visit time — date calendar",
      exact: true,
    }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByLabel("Visit Time — date", { exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", {
      name: "Open Visit time — date calendar",
      exact: true,
    })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveJSProperty("open", true);
  await expect(
    page.getByLabel("Visit Time — date", { exact: true }),
  ).toBeFocused();
});
