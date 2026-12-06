import { test, expect, type Page } from "@playwright/test";
import { sourceAliases } from "./source-bundle";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

const code = buildSync({
  stdin: {
    contents: `import React,{useState} from 'react'; import {createRoot} from 'react-dom/client'; import {AppContext} from './src/shared/ui'; import {HolidayDateField,HolidayDateTimeField,requireHolidayAvailability} from './src/scheduling/holiday-availability';
function Fixture(){const [epochs,setEpochs]=useState({}),[error,setError]=useState('');const guardian=location.search.includes('guardian');const context={lang:location.search.includes('arabic')?'ar':'en',actor:{id:'test',portal:guardian?'guardian':'staff',permissions:['*']},epochs,refresh:0,accessRevision:0};return <AppContext.Provider value={context}><button onClick={()=>setEpochs({'holiday-availability':Date.now()})}>Policy changed</button><button onClick={()=>window.dispatchEvent(new Event('focus'))}>Focus refresh</button><button onClick={async()=>{try{await requireHolidayAvailability(guardian?'guardianRequest':'bookingApproval','2030-01-15','en',guardian?'guardian':'staff',{startAt:'2030-01-15T08:00:00Z',visitType:'consult',priority:'normal'});window.preflight=true}catch(error){setError(error.message)}}}>Fresh submit</button><p role="alert">{error}</p><form onChange={e=>window.draft=Object.fromEntries(new FormData(e.currentTarget))} onSubmit={e=>{e.preventDefault();window.saved=Object.fromEntries(new FormData(e.currentTarget))}}><HolidayDateField action={guardian?'guardianRequest':'receptionBooking'} label="Booking day" name="bookingDay" defaultValue="2030-01-14" required/>{!guardian&&<><HolidayDateField action="followupBooking" label="Documentation day" name="followupDate" defaultValue="2030-01-15" warningOnly required/><HolidayDateTimeField action="directVisit" label="Registration time" name="slotAt" defaultValue="2030-01-14T10:30" required/></>}<textarea name="notes" aria-label="Notes" defaultValue="Keep this draft"/><button type="submit">Save form</button></form></AppContext.Provider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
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

async function fixture(page: Page, guardian = false, overnightWorkday = false) {
  let blocked = true,
    fail = false;
  const reads: URL[] = [];
  await page.route("https://holiday.praxisrx.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          error: { code: "unavailable", message: "Availability unavailable" },
        },
      });
    const data = allAllowedHolidayAvailability(url, "2030-01-14");
    if (overnightWorkday)
      Object.assign(data, {
        today: "2030-01-15",
        operatingDay: "2030-01-14",
        dayBasis: "workday",
        workdayConfigured: true,
      });
    data.days = data.days.map((entry) => ({
      ...entry,
      holiday: entry.date === "2030-01-15",
      allowed: entry.date !== "2030-01-15" || !blocked,
    }));
    if (data.interval) data.interval.allowed = !blocked;
    return route.fulfill({ json: { data } });
  });
  await page.goto(
    `https://holiday.praxisrx.invalid/${guardian ? "?guardian" : ""}`,
  );
  await page.addScriptTag({ content: code });
  await expect(page.getByLabel("Booking Day", { exact: true })).toBeVisible();
  await expect(page.getByText("Loading data...", { exact: true })).toHaveCount(
    0,
  );
  return {
    reads,
    allow: () => {
      blocked = false;
    },
    fail: () => {
      fail = true;
    },
  };
}

test("booking calendar keeps Cairo today as its minimum during the previous operating day", async ({
  page,
}) => {
  await fixture(page, false, true);
  const input = page.getByLabel("Booking Day", { exact: true });
  await expect(input).toHaveAttribute("min", "2030-01-15");
  expect(
    await input.evaluate((node: HTMLInputElement) => node.checkValidity()),
  ).toBe(false);
  await page.getByRole("button", { name: "Save form", exact: true }).click();
  expect(await page.evaluate(() => (window as any).saved)).toBeUndefined();
  await page
    .getByRole("button", { name: "Open Booking day calendar", exact: true })
    .click();
  await expect(page.locator('[data-day="2030-01-14"]')).toBeDisabled();
  await expect(page.locator('[data-day="2030-01-16"]')).toBeEnabled();
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue(
    "Keep this draft",
  );
});

test("shared calendar disables holiday and past days while named native form values survive selection", async ({
  page,
}) => {
  await fixture(page);
  await page
    .getByRole("button", { name: "Open Booking day calendar", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "15/01/2030, holiday, unavailable",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "13/01/2030, unavailable", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "16/01/2030", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).draft?.bookingDay))
    .toBe("2030-01-16");
  await page.getByRole("button", { name: "Save form", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).saved))
    .toEqual({
      bookingDay: "2030-01-16",
      followupDate: "2030-01-15",
      slotAt: "2030-01-14T10:30",
      notes: "Keep this draft",
    });
});

test("typed forbidden days block form submission while medical documentation remains editable", async ({
  page,
}) => {
  await fixture(page);
  await page.getByLabel("Booking Day", { exact: true }).fill("15/01/2030");
  await expect(page.getByLabel("Booking Day", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.getByRole("button", { name: "Save form", exact: true }).click();
  expect(await page.evaluate(() => (window as any).saved)).toBeUndefined();
  await page.getByLabel("Booking Day", { exact: true }).fill("14/01/2030");
  await page
    .getByLabel("Documentation day", { exact: true })
    .fill("15/01/2030");
  await expect(
    page.getByText(/Follow-up documentation can be saved/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save form", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).saved?.followupDate))
    .toBe("2030-01-15");
});

test("native form reset restores date and time together", async ({ page }) => {
  await fixture(page);
  await page
    .getByLabel("Registration Time — date", { exact: true })
    .fill("17/01/2030");
  await page.getByLabel("Registration Time", { exact: true }).fill("12:45");
  await page.locator("form").evaluate((form: HTMLFormElement) => form.reset());
  await expect(
    page.getByLabel("Registration Time — date", { exact: true }),
  ).toHaveValue("14/01/2030");
  await expect(
    page.getByLabel("Registration Time", { exact: true }),
  ).toHaveValue("10:30");
  await expect(page.locator('input[name="slotAt"]')).toHaveValue(
    "2030-01-14T10:30",
  );
});

test("policy invalidation enables newly allowed dates and focus failure preserves draft", async ({
  page,
}) => {
  const api = await fixture(page);
  await page
    .getByLabel("Notes", { exact: true })
    .fill("Unsaved clinical and reception context");
  await page.getByLabel("Booking Day", { exact: true }).fill("15/01/2030");
  await expect(page.getByLabel("Booking Day", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  api.allow();
  await page
    .getByRole("button", { name: "Policy changed", exact: true })
    .click();
  await expect(
    page.getByLabel("Booking Day", { exact: true }),
  ).not.toHaveAttribute("aria-invalid", "true");
  api.fail();
  await page
    .getByRole("button", { name: "Focus refresh", exact: true })
    .click();
  await expect(
    page.getByText(/Day availability could not be refreshed/).first(),
  ).toBeVisible();
  await expect(page.getByLabel("Booking Day", { exact: true })).toHaveValue(
    "15/01/2030",
  );
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue(
    "Unsaved clinical and reception context",
  );
});

test("fresh approval validates its own current action and timed duration inputs", async ({
  page,
}) => {
  const api = await fixture(page);
  await page.getByRole("button", { name: "Fresh submit", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "booking approval is unavailable",
  );
  expect(await page.evaluate(() => (window as any).preflight)).toBeUndefined();
  expect(
    api.reads.some(
      (url) =>
        url.searchParams.get("action") === "bookingApproval" &&
        url.searchParams.get("visitType") === "consult" &&
        url.searchParams.get("priority") === "normal",
    ),
  ).toBe(true);
  api.allow();
  await page.getByRole("button", { name: "Fresh submit", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).preflight))
    .toBe(true);
});

test("guardian calendar and fresh submission only read guardianRequest availability", async ({
  page,
}) => {
  const api = await fixture(page, true);
  await page.getByRole("button", { name: "Fresh submit", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "booking requests is unavailable",
  );
  expect(
    api.reads.every(
      (url) =>
        url.pathname === "/api/v1/guardian/holidays/availability" &&
        url.searchParams.get("action") === "guardianRequest",
    ),
  ).toBe(true);
  await expect(
    page.getByText(/follow-up|attendance|reception booking|booking approval/i),
  ).toHaveCount(0);
});
