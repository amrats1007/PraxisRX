import { test, expect } from "@playwright/test";
import {
  vaccinationTargetDate,
  vaccinationTemplateAnswer,
  configuredVaccinationFields,
} from "../src/vaccination-model";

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
