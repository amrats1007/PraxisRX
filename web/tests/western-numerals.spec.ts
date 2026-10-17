import { test, expect } from "@playwright/test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import { dictionary, type Lang } from "../src/i18n";

const require = createRequire(import.meta.url);
const bundle = buildSync({
  stdin: {
    contents:
      'export { AppContext, Field, money, date } from "./src/ui"; export { ReceptionPagination } from "./src/reception-pagination"; export { AdministrationHome } from "./src/administration-home"; export { GrowthPlot } from "./src/growth"; export { ClinicPhones } from "./src/clinic-presentation"; export { BookingRequestDialog } from "./src/booking-request-dialog"; export { FollowupBookingDialog } from "./src/followup-booking-dialog";',
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  jsx: "automatic",
  external: ["react", "react/*"],
  loader: { ".css": "empty" },
  write: false,
});
const compiled = { exports: {} as any };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  require,
  compiled,
  compiled.exports,
);
const {
  AppContext,
  Field,
  money,
  date,
  ReceptionPagination,
  AdministrationHome,
  GrowthPlot,
  ClinicPhones,
  BookingRequestDialog,
  FollowupBookingDialog,
} = compiled.exports;
const easternDigits = /[\u0660-\u0669\u06f0-\u06f9]/;

function markup(child: ReactNode, lang: Lang = "ar", permissions = ["*"]) {
  return renderToStaticMarkup(
    createElement(
      AppContext.Provider,
      {
        value: {
          lang,
          t: (key: string) =>
            (dictionary[lang] as Record<string, string>)[key] || key,
          actor: { id: "synthetic", portal: "staff", permissions },
          online: true,
          refresh: 0,
          epochs: {},
          accessRevision: 0,
          clinicalContext: null,
          drafts: { current: {} },
          receptionDrafts: { current: {} },
          receptionAccessPending: false,
          notify: () => {},
          changed: () => {},
        },
      },
      child,
    ),
  );
}

test("Arabic currency retains its Arabic currency label with Western digits", () => {
  const rendered = money(123450, "ar");
  expect(rendered).toContain("1,234.50");
  expect(rendered).toMatch(/ج\.م\./);
  expect(rendered).not.toMatch(easternDigits);
  expect(money(123450, "en")).toContain("1,234.50");
});

test("booking reviewers without patient-read permission see the original numeric patient reference", () => {
  const id = "01a1411b-299e-75f7-8261-947760841052";
  const html = markup(
    createElement(BookingRequestDialog, {
      clinic: {},
      request: {
        id: "synthetic-request",
        patientId: id,
        patientNumber: "12345",
        canonicalPatientNumber: "67890",
        patientName: "طفل للاختبار",
        startAt: "2030-01-14T09:00:00Z",
        status: "pending",
        version: 1,
      },
      onClose: () => {},
      onSaved: () => {},
    }),
    "ar",
    ["appointments.review"],
  );
  expect(html).toContain("12345");
  expect(html).not.toContain(id);
  expect(html).not.toContain("67890");
});

test("follow-up tasks without a patient name use the original numeric reference", () => {
  const id = "01a1411b-299e-75f7-8261-947760841052";
  const html = markup(
    createElement(FollowupBookingDialog, {
      clinic: {},
      task: {
        id: "synthetic-followup",
        patientId: id,
        patientNumber: "12345",
        canonicalPatientNumber: "67890",
        patientName: "",
        source: {},
        status: "pending",
        version: 1,
      },
      onClose: () => {},
      onSaved: () => {},
    }),
    "ar",
    ["tasks.manage", "appointments.manage"],
  );
  expect(html).toContain("12345");
  expect(html).not.toContain(id);
  expect(html).not.toContain("67890");
});

test("Arabic dates retain Cairo time and Arabic day periods with Western digits", () => {
  const rendered = date("2026-10-15T21:35:00Z", "ar");
  expect(rendered.replace(/[\u200e\u200f]/g, "")).toContain("16/10/2026");
  expect(rendered).toContain("12:35");
  expect(rendered).toContain("ص");
  expect(rendered).not.toMatch(easternDigits);
  expect(date("", "ar")).toBe("—");
});

test("Arabic pagination shows Western page digits while retaining Arabic accessible labels", () => {
  const html = markup(
    createElement(ReceptionPagination, {
      page: 12,
      hasMore: true,
      onPrevious: () => {},
      onNext: () => {},
    }),
  );
  expect(html).toContain('aria-label="الصفحة 12"');
  expect(html).not.toMatch(easternDigits);
});

test("Arabic administration tool counts use Western digits", () => {
  const html = markup(createElement(AdministrationHome));
  expect(html).toMatch(/\d+ أداة إدارية/);
  expect(html).not.toMatch(easternDigits);
});

test("administration counts use dual and plural Arabic labels for restricted accounts", () => {
  for (const [permissions, label] of [
    [["users.manage"], "أداتان إداريتان"],
    [["refunds.approve"], "3 أدوات إدارية"],
    [["backup.manage"], "4 أدوات إدارية"],
  ] as const) {
    const html = markup(createElement(AdministrationHome), "ar", [
      ...permissions,
    ]);
    expect(html).toContain(label);
    expect(html).not.toMatch(easternDigits);
  }
});

test("legacy clinic phone numbers display Western digits without changing their descriptions or stored values", () => {
  const clinic = {
    phones: [{ number: "+٢٠١٠ ۱۲۳۴۵۶۷۸", kind: "mobile", labelAr: "حجز ٢" }],
  };
  const html = markup(createElement(ClinicPhones, { clinic, lang: "ar" }));
  expect(html).toContain('<bdi dir="ltr">+2010 12345678</bdi>');
  expect(html).toContain('href="tel:+201012345678"');
  expect(html).toContain("حجز ٢");
  expect(clinic.phones[0].number).toBe("+٢٠١٠ ۱۲۳۴۵۶۷۸");
});

test("Arabic growth axes and percentile legend use Western decimals", () => {
  const html = markup(
    createElement(GrowthPlot, {
      growth: {
        sex: "male",
        currentReference: "synthetic",
        references: [
          {
            packId: "synthetic",
            reference: "synthetic",
            ageMinDays: 0,
            tables: [
              {
                metric: "weight",
                unit: "kg",
                rows: [
                  { age: 0, l: 1, m: 3.5, s: 0.1 },
                  { age: 30, l: 1, m: 4.5, s: 0.1 },
                ],
              },
            ],
          },
        ],
        bands: [{ z: 0, percentile: 50 }],
        points: [
          {
            metric: "weight",
            packId: "synthetic",
            ageDays: 14,
            value: 4.2,
            unit: "kg",
            percentile: 50,
            z: 0.1,
          },
        ],
      },
    }),
  );
  expect(html).toContain('text-anchor="end">4.2</text>');
  expect(html).toContain("50%");
  expect(html).not.toMatch(easternDigits);
});

test("structured number and date fields request English native controls without changing Arabic labels or text fields", () => {
  for (const type of ["number", "date", "time", "datetime-local", "tel"]) {
    const html = markup(
      createElement(Field, { name: "value", label: "قيمة", type }),
    );
    expect(html).toContain('lang="en"');
    expect(html).toContain('aria-label="قيمة"');
  }
  const text = markup(
    createElement(Field, {
      name: "notes",
      label: "ملاحظات",
      defaultValue: "جرعة ٢",
    }),
  );
  expect(text).not.toContain('lang="en"');
  expect(text).toContain("جرعة ٢");
});
