import { numericDate, parseNumericDate } from "../src/clinic-settings/clinic-date";
import { sourceAliases } from "./source-bundle";
import { fileDate } from "../src/patients/patient-file-date";
import { expect, test, type Page } from "@playwright/test";
import { buildSync } from "esbuild";
import { allAllowedHolidayAvailability } from "./helpers/holiday-availability-fixture";

test.use({
  serviceWorkers: "block",
  locale: "en-US",
  timezoneId: "America/Los_Angeles",
});
const script = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{AppContext,Field,CommandForm}from'./src/shared/ui';import{dictionary}from'./src/shared/i18n';
    import{PatientBirthFields,patientBirthDate}from'./src/patients/patient-birth';import{LocalizedDateTime}from'./src/shared/localized-date-time';import{PatientSearchResult}from'./src/patients/patient-search';import{Reports}from'./src/reports/reports';
    import{HolidayDateField}from'./src/scheduling/holiday-availability';import{ReceptionBookingRequests}from'./src/reception/reception-booking-requests';import{BookingReview}from'./src/scheduling/booking-review';
    function Fixture(){const[lang,setLang]=useState(document.documentElement.lang),[birth,setBirth]=useState({dob:'2026-11-07'}),[controlled,setControlled]=useState('');
    const context={lang,t:k=>dictionary[lang][k]||k,actor:{id:'reader',portal:'staff',permissions:['*']},online:true,epochs:{},refresh:0,accessRevision:0,notify:()=>{},changed:()=>{}};
    return <AppContext.Provider value={context}><button onClick={()=>setLang(l=>l==='ar'?'en':'ar')}>Language</button>
    <form id="dates" onChange={e=>window.draft=Object.fromEntries(new FormData(e.currentTarget))} onSubmit={e=>{e.preventDefault();window.saved=Object.fromEntries(new FormData(e.currentTarget))}}>
    <Field name="ordinary" type="date" label="Ordinary date" defaultValue="2026-11-07" required/>
    <Field name="controlledTime" type="datetime-local" label="Controlled timestamp" value={controlled} onValue={setControlled}/><Field name="measuredAt" type="datetime-local" label="Measured at" defaultValue="2026-11-07T14:30"/>
    <PatientBirthFields values={birth} onChange={p=>setBirth(b=>({...b,...p}))} referenceDay="2026-12-31"/>
    <HolidayDateField action="followupBooking" label="Follow-Up Date" name="followupDate" defaultValue="2026-11-07" warningOnly allowPast/>
    <HolidayDateField action="guardianRequest" label="Guardian booking date" name="bookingDay" defaultValue="2026-11-07" allowPast/>
    <button type="submit">Save dates</button><button type="reset">Reset dates</button></form><section id="date-displays"><LocalizedDateTime value="2026-11-07T12:00:00Z" lang={lang}/><output>{patientBirthDate({dob:'2026-11-07'},lang)}</output><PatientSearchResult patient={{id:'p',name:'Date patient',dob:'2020-02-01'}}/></section><Reports view="visits"/><ReceptionBookingRequests clinic={{}}/><BookingReview clinic={{}}/>
    <CommandForm editFirst reset={false} draft={{draftDay:'2026-02-01',draftTime:'2026-02-01T09:45'}} onSubmit={async v=>window.commandSaved=v} onDraft={v=>window.commandDraft=v}>
      <Field name="draftDay" label="Draft date" type="date" defaultValue="2026-11-07"/>
      <Field name="draftTime" label="Draft timestamp" type="datetime-local" defaultValue="2026-11-07T14:30"/>
    </CommandForm></AppContext.Provider>}
    createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  alias: sourceAliases,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".css": "empty" },
  write: false,
}).outputFiles[0].text;

async function fixture(page: Page, lang: string) {
  const reads: URL[] = [];
  await page.route("https://date-policy.praxisrx.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><div id="root"></div></html>`,
    }),
  );
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    reads.push(url);
    const data = url.pathname.includes("/holidays/availability")
      ? allAllowedHolidayAvailability(url, "2026-01-01")
      : url.pathname.endsWith("/reports")
        ? { from: url.searchParams.get("from"), to: url.searchParams.get("to") }
        : [];
    return route.fulfill({ json: { data } });
  });
  await page.goto("https://date-policy.praxisrx.invalid/");
  await page.addScriptTag({ content: script });
  return reads;
}

for (const lang of ["ar", "en"]) {
  test(`${lang} numeric dates follow the interface language and submit the same ISO day in every form`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const labels = [
      "Ordinary date",
      lang === "ar" ? "تاريخ الميلاد" : "Date of Birth",
      "Follow-Up Date",
      "Guardian booking date",
    ];
    for (const label of labels) {
      const input = page.getByLabel(label, { exact: true });
      await expect(input).toHaveValue(
        lang === "ar" ? "2026/11/07" : "07/11/2026",
      );
      await expect(input).toHaveAttribute("dir", "ltr");
      await expect(input).toHaveAttribute(
        "placeholder",
        lang === "ar" ? "YYYY/MM/DD" : "DD/MM/YYYY",
      );
    }
    for (const [display, iso] of [
      [lang === "ar" ? "2026/02/01" : "01/02/2026", "2026-02-01"],
      [lang === "ar" ? "2026/07/11" : "11/07/2026", "2026-07-11"],
    ]) {
      for (const label of labels)
        await page.getByLabel(label, { exact: true }).fill(display);
      await page
        .getByRole("button", { name: "Save dates", exact: true })
        .click();
      expect(await page.evaluate(() => (window as any).saved)).toMatchObject({
        ordinary: iso,
        dob: iso,
        followupDate: iso,
        bookingDay: iso,
        measuredAt: "2026-11-07T14:30",
      });
    }
    await page.getByRole("button", { name: "Language", exact: true }).click();
    await expect(page.getByLabel("Ordinary date", { exact: true })).toHaveValue(
      lang === "ar" ? "11/07/2026" : "2026/07/11",
    );
    await page
      .getByRole("button", { name: "Reset dates", exact: true })
      .click();
    await expect(page.getByLabel("Ordinary date", { exact: true })).toHaveValue(
      lang === "ar" ? "07/11/2026" : "2026/11/07",
    );
  });

  test(`${lang} numeric timestamps, birth dates and search results share the language policy`, async ({
    page,
  }) => {
    await fixture(page, lang);
    await expect(page.locator("#date-displays time bdi").first()).toHaveText(
      lang === "ar" ? "2026/11/07" : "07/11/2026",
    );
    await expect(page.locator("#date-displays output")).toHaveText(
      lang === "ar" ? "2026/11/07" : "07/11/2026",
    );
    await expect(page.locator("#date-displays")).toContainText(
      lang === "ar" ? "2020/02/01" : "01/02/2020",
    );
    await page.getByRole("button", { name: "Language", exact: true }).click();
    await expect(page.locator("#date-displays time bdi").first()).toHaveText(
      lang === "ar" ? "07/11/2026" : "2026/11/07",
    );
    await expect(page.locator('[name="ordinary"]')).toHaveValue("2026-11-07");
  });

  test(`${lang} report fields, applied heading and query agree for ambiguous dates`, async ({
    page,
  }) => {
    const reads = await fixture(page, lang);
    for (const [display, iso] of [
      [lang === "ar" ? "2026/02/01" : "01/02/2026", "2026-02-01"],
      [lang === "ar" ? "2026/07/11" : "11/07/2026", "2026-07-11"],
      [lang === "ar" ? "2026/11/07" : "07/11/2026", "2026-11-07"],
    ]) {
      await page
        .getByLabel(lang === "ar" ? "من" : "From", { exact: true })
        .fill(display);
      await page
        .getByLabel(lang === "ar" ? "إلى" : "To", { exact: true })
        .fill(display);
      await page
        .getByRole("button", {
          name: lang === "ar" ? "عرض النتائج" : "Apply Period",
          exact: true,
        })
        .click();
      await expect
        .poll(() =>
          reads.some(
            (url) =>
              url.pathname.endsWith("/reports") &&
              url.searchParams.get("from") === iso &&
              url.searchParams.get("to") === iso,
          ),
        )
        .toBe(true);
      await expect(page.locator(".report-current-period")).toContainText(
        display,
      );
    }
  });

  test(`${lang} booking request filters preserve the intended day and clearing removes the filter`, async ({
    page,
  }) => {
    const reads = await fixture(page, lang);
    for (const [display, iso] of [
      [lang === "ar" ? "2026/02/01" : "01/02/2026", "2026-02-01"],
      [lang === "ar" ? "2026/07/11" : "11/07/2026", "2026-07-11"],
    ]) {
      for (const label of [
        lang === "ar" ? "تاريخ الزيارة" : "Visit Date",
        lang === "ar" ? "تاريخ الوقت المطلوب" : "Requested Date",
      ])
        await page.getByLabel(label, { exact: true }).fill(display);
      for (const endpoint of [
        "/staff/reception/followups",
        "/staff/booking-requests",
      ])
        await expect
          .poll(() =>
            reads.some(
              (url) =>
                url.pathname.endsWith(endpoint) &&
                url.searchParams.get("day") === iso,
            ),
          )
          .toBe(true);
    }
    const filter = page.getByLabel(
      lang === "ar" ? "تاريخ الزيارة" : "Visit Date",
      { exact: true },
    );
    await filter.clear();
    await expect(filter).toHaveValue("");
    await expect
      .poll(() =>
        reads
          .filter((url) => url.pathname.endsWith("/followups"))
          .at(-1)
          ?.searchParams.has("day"),
      )
      .toBe(false);
  });

  test(`${lang} calendar selection and draft restoration preserve the displayed day and canonical form values`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const day = page.getByLabel("Guardian booking date", { exact: true });
    await day.fill(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await page
      .getByRole("button", {
        name:
          lang === "ar"
            ? "فتح تقويم Guardian booking date"
            : "Open Guardian booking date calendar",
        exact: true,
      })
      .click();
    await page.locator('[data-day="2026-02-02"]').click();
    await expect(day).toHaveValue(lang === "ar" ? "2026/02/02" : "02/02/2026");
    await expect
      .poll(() => page.evaluate(() => (window as any).draft?.bookingDay))
      .toBe("2026-02-02");
    const date = page.getByLabel("Draft date", { exact: true });
    await expect(date).toHaveValue(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await expect(
      page.getByLabel("Draft timestamp", { exact: true }),
    ).toHaveValue(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await expect(
      page.getByLabel(`Draft timestamp — ${lang === "ar" ? "الوقت" : "time"}`, {
        exact: true,
      }),
    ).toHaveValue("09:45");
    await page
      .getByRole("button", {
        name: lang === "ar" ? "تعديل" : "Edit",
        exact: true,
      })
      .click();
    await date.fill(lang === "ar" ? "2026/07/11" : "11/07/2026");
    await page
      .getByLabel("Draft timestamp", { exact: true })
      .fill(lang === "ar" ? "2026/07/11" : "11/07/2026");
    await expect
      .poll(() => page.evaluate(() => (window as any).commandDraft))
      .toMatchObject({ draftDay: "2026-07-11", draftTime: "2026-07-11T09:45" });
    await page
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .click();
    await expect(date).toHaveValue(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await expect(
      page.getByLabel("Draft timestamp", { exact: true }),
    ).toHaveValue(lang === "ar" ? "2026/02/01" : "01/02/2026");
  });

  test(`${lang} a blank controlled timestamp can be entered in either order without losing partial input`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const date = page.getByLabel("Controlled timestamp", { exact: true });
    const time = page.getByLabel(
      `Controlled timestamp — ${lang === "ar" ? "الوقت" : "time"}`,
      { exact: true },
    );
    await date.fill(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await expect(date).toHaveValue(lang === "ar" ? "2026/02/01" : "01/02/2026");
    await time.fill("09:45");
    await expect(page.locator('[name="controlledTime"]')).toHaveValue(
      "2026-02-01T09:45",
    );
    await date.clear();
    await time.clear();
    await time.fill("14:30");
    await expect(time).toHaveValue("14:30");
    await date.fill(lang === "ar" ? "2026/07/11" : "11/07/2026");
    await expect(page.locator('[name="controlledTime"]')).toHaveValue(
      "2026-07-11T14:30",
    );
  });

  test(`${lang} invalid calendar dates and birth-date limits cannot be submitted`, async ({
    page,
  }) => {
    await fixture(page, lang);
    const date = page.getByLabel("Ordinary date", { exact: true });
    for (const invalid of [
      lang === "ar" ? "2026/02/31" : "31/02/2026",
      lang === "ar" ? "2026/02/29" : "29/02/2026",
      lang === "ar" ? "2026/13/02" : "02/13/2026",
      "1/2/2026",
      "2026-02-01",
      lang === "ar" ? "01/02/2026" : "2026/02/01",
    ]) {
      await date.fill(invalid);
      expect(
        await date.evaluate((input: HTMLInputElement) => input.checkValidity()),
        invalid,
      ).toBe(false);
      await page
        .getByRole("button", { name: "Save dates", exact: true })
        .click();
      expect(await page.evaluate(() => (window as any).saved)).toBeUndefined();
    }
    await date.fill(lang === "ar" ? "2024/02/29" : "29/02/2024");
    expect(
      await date.evaluate((input: HTMLInputElement) => input.checkValidity()),
    ).toBe(true);
    const birth = page.getByLabel(
      lang === "ar" ? "تاريخ الميلاد" : "Date of Birth",
      { exact: true },
    );
    await birth.fill(lang === "ar" ? "2027/01/01" : "01/01/2027");
    expect(
      await birth.evaluate((input: HTMLInputElement) => input.checkValidity()),
    ).toBe(false);
  });
}

test("language date policies round-trip exact days and keep Cairo timestamps on their civil day", () => {
  for (const [iso, arabic, english] of [
    ["2026-02-01", "2026/02/01", "01/02/2026"],
    ["2026-07-11", "2026/07/11", "11/07/2026"],
    ["2026-11-07", "2026/11/07", "07/11/2026"],
    ["2024-02-29", "2024/02/29", "29/02/2024"],
  ]) {
    expect(numericDate(iso, "ar")).toBe(arabic);
    expect(numericDate(iso, "en")).toBe(english);
    expect(parseNumericDate(arabic, "ar")).toBe(iso);
    expect(parseNumericDate(english, "en")).toBe(iso);
    expect(parseNumericDate(english, "ar")).toBe("");
    expect(parseNumericDate(arabic, "en")).toBe("");
  }
  expect(parseNumericDate("٢٠٢٦/٠٢/٠١", "ar")).toBe("2026-02-01");
  expect(parseNumericDate("2026/02/29", "ar")).toBe("");
  expect(fileDate("2026-11-06T22:30:00Z", "ar")).toBe("2026/11/07");
  expect(fileDate("2026-11-06T22:30:00Z", "en")).toBe("07/11/2026");
});
