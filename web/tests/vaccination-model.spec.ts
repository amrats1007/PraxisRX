import { test, expect } from "@playwright/test";
import {
  vaccinationTargetDate,
  vaccinationTemplateAnswer,
  configuredVaccinationFields,
} from "../src/vaccination/vaccination-model";
import * as vaccinationModel from "../src/vaccination/vaccination-model";

test("latest recorded vaccination uses registration time, saved snapshots and actual answers", () => {
  const records = [
    {
      id: "older",
      kind: "vaccination_administration",
      status: "saved",
      createdAt: "2026-10-16T09:00:00Z",
      body: {
        administeredDate: "2026-10-16",
        vaccineName: "Older registration",
      },
    },
    {
      id: "latest",
      kind: "vaccination_history",
      status: "saved",
      createdAt: "2026-10-17T09:00:00Z",
      body: JSON.stringify({
        administeredDate: "2026-01-01",
        scheduleDoseId: "retired",
        scheduleDose: {
          id: "retired",
          nameAr: "اسم محفوظ",
          nameEn: "Saved name",
          doseAr: "أولى",
          doseEn: "First",
          age: 2,
          ageUnit: "months",
          doseAmount: 0.5,
          doseUnit: "ml",
          site: "Original site",
          enabled: false,
        },
        answers: { doseAmount: 0, site: "Recorded site" },
      }),
    },
    {
      id: "future",
      kind: "note",
      status: "saved",
      createdAt: "2026-10-18T09:00:00Z",
      body: {},
    },
    {
      id: "draft",
      kind: "vaccination_administration",
      status: "draft",
      createdAt: "2026-10-19T09:00:00Z",
      body: {},
    },
  ];
  const before = structuredClone(records);
  const dose = vaccinationModel.latestRecordedVaccination(
    records,
    [{ id: "retired", nameEn: "Later catalog name", age: 5, ageUnit: "years" }],
    "2025-11-01",
  );
  expect(dose?.record.id).toBe("latest");
  expect(dose?.nameEn).toBe("Saved name");
  expect(dose?.doseAmount).toBe(0);
  expect(dose?.site).toBe("Recorded site");
  expect(dose?.targetDate).toBe("2026-01-01");
  expect(dose?.hasTargetAge).toBe(true);
  expect(records).toEqual(before);
});

test("latest recorded vaccination excludes replaced rows and supports legacy records without a birth date", () => {
  const old = {
    id: "old",
    kind: "vaccination",
    status: "saved",
    createdAt: "2026-10-20T09:00:00Z",
    body: { vaccineName: "Replaced vaccine" },
  };
  const revised = {
    id: "revision",
    sourceId: "old",
    kind: "vaccination",
    status: "saved",
    createdAt: "2026-10-19T09:00:00Z",
    body: {
      answers: {
        vaccineName: "Retained legacy vaccine",
        doseLabel: "Booster",
        doseAmount: 5,
        doseUnit: "mg",
        site: "Left arm",
      },
    },
  };
  const dose = vaccinationModel.latestRecordedVaccination(
    [old, revised],
    [],
    "",
  );
  expect(dose?.record.id).toBe("revision");
  expect(dose?.nameAr).toBe("Retained legacy vaccine");
  expect(dose?.doseEn).toBe("Booster");
  expect(dose?.doseAmount).toBe(5);
  expect(dose?.hasTargetAge).toBe(false);
  expect(dose?.targetDate).toBe("");
  expect(
    vaccinationModel.latestRecordedVaccination(
      [{ ...old, kind: "note" }],
      [],
      "",
    ),
  ).toBeUndefined();
  expect(
    vaccinationModel.latestRecordedVaccination(
      [{ ...old, status: "superseded" }],
      [],
      "",
    ),
  ).toBeUndefined();
});

test("vaccination dose units match the administration labels and preserve custom units", () => {
  for (const [code, arabic] of [
    ["ml", "ملليلتر"],
    ["mg", "مليجرام"],
    ["mcg", "ميكروجرام"],
    ["IU", "وحدة دولية"],
    ["unit", "وحدة"],
    ["drop", "نقطة"],
    ["dose", "جرعة"],
    ["cm", "سنتيمتر"],
    ["Legacy custom unit", "Legacy custom unit"],
  ]) {
    expect(vaccinationModel.vaccinationDoseUnitLabel(code, true)).toBe(arabic);
    expect(vaccinationModel.vaccinationDoseUnitLabel(code, false)).toBe(code);
  }
  expect(vaccinationModel.vaccinationDoseUnitLabel(" MG ", true)).toBe(
    "مليجرام",
  );
  expect(vaccinationModel.vaccinationDoseUnitLabel(undefined, true)).toBe("");
});

test("vaccination location uses recorded answers and keeps unknown places unspecified", () => {
  const cases = [
    [undefined, "—", "—"],
    [
      { body: { administrationLocation: "clinic" } },
      "داخل العيادة",
      "Inside Clinic",
    ],
    [
      {
        kind: "vaccination_administration",
        body: JSON.stringify({
          answers: { administrationLocation: "outside" },
        }),
      },
      "خارج العيادة",
      "Outside Clinic",
    ],
    [
      { kind: "vaccination_administration", body: {} },
      "داخل العيادة",
      "Inside Clinic",
    ],
    [{ kind: "vaccination_history", body: {} }, "—", "—"],
    [
      {
        kind: "vaccination_administration",
        body: { administrationLocation: "unknown" },
      },
      "—",
      "—",
    ],
  ] as const;
  for (const [record, arabic, english] of cases) {
    expect(vaccinationModel.vaccinationLocationLabel(record, true)).toBe(
      arabic,
    );
    expect(vaccinationModel.vaccinationLocationLabel(record, false)).toBe(
      english,
    );
  }
});

test("the next schedule vaccination starts today or later and skips overdue unrecorded doses", () => {
  const rows = [
    { id: "past", age: 0, ageUnit: "days" },
    { id: "off", age: 1, ageUnit: "days", enabled: false },
    { id: "today", age: 16, ageUnit: "days" },
    { id: "future-a", age: 1, ageUnit: "months" },
    { id: "future-b", targetAge: { years: 0, months: 1, days: 0 } },
  ];
  const given = (doseId: string) => ({
    id: "given-" + doseId,
    kind: "vaccination_administration",
    status: "saved",
    body: { scheduleDoseId: doseId },
  });
  const next = (birth: string, today: string, records: any[] = []) =>
    vaccinationModel
      .nextScheduledVaccinations(rows, birth, today, records)
      .map((dose) => dose.id);
  expect(next("2026-10-01", "2026-10-17")).toEqual(["today"]);
  // Doses sharing the earliest remaining target date are all the next vaccination.
  expect(next("2026-10-01", "2026-10-17", [given("today")])).toEqual([
    "future-a",
    "future-b",
  ]);
  expect(
    next("2026-10-01", "2026-10-17", [given("today"), given("future-a")]),
  ).toEqual(["future-b"]);
  expect(
    next("2026-10-01", "2026-10-17", [
      given("today"),
      given("future-a"),
      given("future-b"),
    ]),
  ).toEqual([]);
  expect(next("2026-10-01", "2026-11-02")).toEqual([]);
  for (const birth of ["", "2026-02-30", "2027-01-01"])
    expect(next(birth, "2026-10-17")).toEqual([]);
  const summary = vaccinationModel.nextVaccinationSummary(
    vaccinationModel.nextScheduledVaccinations(
      [
        {
          id: "a",
          nameEn: "Alpha",
          doseEn: "First",
          age: 1,
          ageUnit: "months",
          doseAmount: 0.5,
          doseUnit: "ml",
        },
        {
          id: "b",
          nameEn: "Beta",
          doseEn: "First",
          targetAge: { years: 0, months: 1, days: 0 },
        },
      ],
      "2026-10-01",
      "2026-10-17",
      [],
    ),
    false,
  );
  expect(summary).toEqual({
    name: "Alpha / Beta",
    dose: "First",
    age: "1 month",
    targetDate: "2026-11-01",
    amount: "0.5 ml",
    site: "—",
    notes: "—",
  });
});

test("schedule rows sort composite and legacy ages chronologically with stable ties and no source mutation", () => {
  const rows = [
    { id: "year", age: 1, ageUnit: "years" },
    { id: "fourteen", age: 14, ageUnit: "months" },
    { id: "six-days", targetAge: { years: 0, months: 0, days: 42 } },
    { id: "month", targetAge: { years: 0, months: 1, days: 0 } },
    { id: "six-weeks", age: 6, ageUnit: "weeks" },
    { id: "birth", age: 0, ageUnit: "days" },
    { id: "two", age: 2, ageUnit: "months" },
  ];
  const before = structuredClone(rows);
  for (const birthDate of ["2026-08-31", ""]) {
    const result = vaccinationModel.vaccinationScheduleRows(
      rows,
      birthDate,
      "2026-10-17",
      [],
    );
    expect(result.map((row) => row.id)).toEqual([
      "birth",
      "month",
      "six-days",
      "six-weeks",
      "two",
      "year",
      "fourteen",
    ]);
  }
  expect(rows).toEqual(before);
  expect(
    vaccinationModel
      .sortVaccinationDoses([
        { id: "draft", targetAge: { years: "", months: 0, days: 0 } },
        { id: "large", targetAge: { years: 50000, months: 11, days: 350000 } },
        ...rows,
      ])
      .map((row) => row.id),
  ).toEqual([
    "birth",
    "month",
    "six-days",
    "six-weeks",
    "two",
    "year",
    "fourteen",
    "large",
    "draft",
  ]);
});

test("clinical sorting uses actual calendar target dates when month and day ages cross", () => {
  const rows = [
    { id: "days", targetAge: { years: 0, months: 0, days: 31 } },
    { id: "month", targetAge: { years: 0, months: 1, days: 1 } },
  ];
  expect(
    vaccinationModel
      .vaccinationScheduleRows(rows, "2026-02-01", "2026-10-17", [])
      .map((row) => row.id),
  ).toEqual(["month", "days"]);
});

test("visit vaccination fields keep clinic customization and omit legacy historical source fields", () => {
  const legacy = [
    { id: "vaccineName", nameAr: "اسم مخصص", type: "text", enabled: true },
    { id: "source", type: "select", enabled: true },
    { id: "evidenceNote", type: "textarea", enabled: true },
    { id: "route", type: "text", enabled: true },
  ];
  expect(
    configuredVaccinationFields(
      { vaccinationHistoryFields: legacy },
      "administration",
    ).map((field) => field.id),
  ).toEqual(["vaccineName", "route"]);
  expect(legacy).toHaveLength(4);
  expect(
    configuredVaccinationFields(
      { vaccinationAdministrationFields: [], vaccinationHistoryFields: legacy },
      "administration",
    ),
  ).toEqual([]);
});

test("doctor-entered vaccine ages use calendar months and years without rolling past month end", () => {
  for (const [birth, age, ageUnit, expected] of [
    ["2026-08-31", 2, "months", "2026-10-31"],
    ["2026-01-31", 1, "months", "2026-02-28"],
    ["2024-02-29", 1, "years", "2025-02-28"],
    ["2026-12-30", 1, "weeks", "2027-01-06"],
    ["2026-01-01", 0, "days", "2026-01-01"],
    ["2026-02-30", 2, "months", ""],
    ["", 2, "months", ""],
  ] as const)
    expect(vaccinationTargetDate(birth, { age, ageUnit })).toBe(expected);
});

test("schedule prefill omits values incompatible with the configured input type", () => {
  for (const type of ["time", "datetime-local", "email", "url"])
    expect(
      vaccinationTemplateAnswer({ type }, "Synthetic vaccine notes"),
    ).toBeUndefined();
  expect(
    vaccinationTemplateAnswer({ type: "date" }, "2026-02-30"),
  ).toBeUndefined();
  expect(
    vaccinationTemplateAnswer({ type: "number" }, "Not a number"),
  ).toBeUndefined();
  expect(
    vaccinationTemplateAnswer(
      { type: "select", options: [{ id: "a", nameAr: "أ", nameEn: "A" }] },
      "B",
    ),
  ).toBeUndefined();
});

test("composite vaccination ages clamp months before adding exact days and retain legacy weeks", () => {
  const mixedAge = { targetAge: { years: 3, months: 0, days: 3 } };
  expect(vaccinationModel.vaccinationAgeLabel(mixedAge, true, true)).toBe(
    "3 سنوات و3 أيام",
  );
  expect(vaccinationModel.vaccinationAgeLabel(mixedAge, false, true)).toBe(
    "3 years · 3 days",
  );
  expect(
    vaccinationModel.vaccinationAgeLabel(
      { targetAge: { years: 3, months: 5, days: 3 } },
      true,
      true,
    ),
  ).toBe("3 سنوات و5 شهور و3 أيام");
  expect(
    vaccinationTargetDate("2024-02-29", {
      targetAge: { years: 1, months: 1, days: 2 },
    }),
  ).toBe("2025-03-31");
  expect(
    vaccinationTargetDate("2026-01-31", {
      targetAge: { years: 0, months: 1, days: 2 },
    }),
  ).toBe("2026-03-02");
  expect(vaccinationModel.vaccinationAge({ age: 6, ageUnit: "weeks" })).toEqual(
    { years: 0, months: 0, days: 42 },
  );
  expect(
    vaccinationModel.vaccinationAge({ age: 14, ageUnit: "months" }),
  ).toEqual({ years: 1, months: 2, days: 0 });
  expect(
    vaccinationTargetDate("2026-01-01", {
      targetAge: { years: 0, months: 1.5, days: 0 },
    }),
  ).toBe("");
});

test("the next vaccination row group is the earliest unrecorded target date today or later, including all same-date rows", () => {
  const rows = [
    { id: "birth", age: 0, ageUnit: "days", enabled: true },
    { id: "two-a", targetAge: { years: 0, months: 2, days: 0 }, enabled: true },
    { id: "two-b", age: 2, ageUnit: "months", enabled: true },
    { id: "four", age: 4, ageUnit: "months", enabled: true },
    { id: "off", age: 3, ageUnit: "months", enabled: false },
  ];
  const records = [
    {
      id: "given",
      status: "saved",
      kind: "vaccination_administration",
      body: { scheduleDoseId: "two-a" },
    },
  ];
  const result = vaccinationModel.vaccinationScheduleRows(
    rows,
    "2026-01-31",
    "2026-04-10",
    records,
  );
  expect(result.map((row) => [row.id, row.current, !!row.record])).toEqual([
    ["birth", false, false],
    ["two-a", false, true],
    ["two-b", false, false],
    ["four", true, false],
  ]);
  // Before the two-month date, both two-month rows are next, minus recorded ones.
  expect(
    vaccinationModel
      .vaccinationScheduleRows(rows, "2026-01-31", "2026-03-01", [])
      .filter((row) => row.current)
      .map((row) => row.id),
  ).toEqual(["two-a", "two-b"]);
  expect(
    vaccinationModel
      .vaccinationScheduleRows(rows, "", "2026-04-10", records)
      .some((row) => row.current),
  ).toBe(false);
  expect(
    vaccinationModel
      .vaccinationScheduleRows(rows, "2027-01-01", "2026-04-10", records)
      .some((row) => row.current),
  ).toBe(false);
});
