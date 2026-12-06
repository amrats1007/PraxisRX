import { test, expect } from "@playwright/test";
import {
  ageMonths,
  growthPoints,
  growthTables,
  percentileValue,
  measurementUpdate,
  validGrowthValue,
} from "../src/growth/growth-model";

test("growth ages use the measurement date and exact calendar month boundaries", () => {
  expect(ageMonths("2024-01-01", "2025-07-01T08:55:00Z")).toBe(18);
  expect(ageMonths("2024-01-01", "2023-12-31T20:00:00Z")).toBeNull();
  expect(ageMonths("2024-02-31", "2025-01-01T00:00:00Z")).toBeNull();
  expect(ageMonths("2024-02-29", "2026-02-28T08:00:00Z")).toBe(24);
});

test("official LMS anchors reproduce WHO birth medians and CDC published percentile example", () => {
  const who = growthTables("who", "weight", "male")[0];
  expect(percentileValue(who.data[0], 50)).toBeCloseTo(3.3464, 4);
  const cdc = growthTables("cdc", "weight", "male")[0];
  const nineMonths = cdc.data.find((row) => row[0] === 9.5)!;
  expect(percentileValue(nineMonths, 5)).toBeCloseTo(7.9, 2);
  expect(growthTables("who", "headCircumference", "female").at(-1)?.max).toBe(
    60,
  );
  expect(growthTables("who", "weight", "male").at(-1)?.max).toBe(120);
  expect(growthTables("who", "height", "male").at(-1)?.max).toBe(228);
});

test("points use the latest visit revision, exclude absent measurements and retain raw height posture", () => {
  const base = {
    id: "a",
    version: 1,
    observations: {
      weight: { value: 10, unit: "kg", measuredAt: "2025-01-01T08:00:00Z" },
    },
  };
  const rows = [
    base,
    {
      ...base,
      version: 2,
      observations: { weight: { ...base.observations.weight, value: 11 } },
    },
    { id: "missing", observations: {} },
  ];
  expect(growthPoints(rows, "2024-01-01", "weight")).toMatchObject([
    { visitId: "a", value: 11, age: 12 },
  ]);
  expect(growthPoints(rows, "2024-01-01", "height")).toEqual([]);
});

test("a chart correction updates one value and preserves all observation metadata", () => {
  const weight = {
    value: 10,
    unit: "kg",
    measuredAt: "2025-01-01T08:00:00Z",
    linkedValues: { historical: "retained" },
  };
  const visit = {
    id: "a",
    version: 2,
    chiefComplaint: "Review",
    observations: {
      weight,
      custom: { value: false, unit: "", measuredAt: weight.measuredAt },
    },
  };
  const next = measurementUpdate(visit, "weight", 11.25);
  expect(next).toMatchObject({
    version: 2,
    chiefComplaint: "Review",
    observations: {
      ...visit.observations,
      weight: { ...weight, value: 11.25 },
    },
  });
  expect(visit.observations.weight.value).toBe(10);
});

test("WHO charts bridge monthly reference nodes at age five without losing an editable month", () => {
  for (const metric of ["weight", "height", "bmi"] as const) {
    const tables = growthTables("who", metric, "female");
    expect(tables.some((t) => t.min <= 60.5 && t.max >= 60.5)).toBe(true);
  }
});

test("CDC infant reference curves include the supported 24 month endpoint", () => {
  for (const metric of ["weight", "height"] as const)
    for (const sex of ["male", "female"]) {
      const infant = growthTables("cdc", metric, sex)[0];
      expect(infant.data.at(-1)![0]).toBe(infant.max);
    }
});

test("a historical observation in a different unit is never silently relabelled", () => {
  expect(() =>
    measurementUpdate(
      {
        version: 1,
        observations: {
          weight: { value: 20, unit: "lb", measuredAt: "2025-01-01T08:00:00Z" },
        },
      },
      "weight",
      21,
    ),
  ).toThrow("incompatible_measurement_unit");
});

test("chart saves use the intake and server limits for every growth metric", () => {
  const visit = { version: 1, arrivedAt: "2025-01-01T08:00:00Z" };
  for (const [metric, max] of [
    ["weight", 300],
    ["height", 250],
    ["headCircumference", 100],
    ["bmi", 100],
  ] as const) {
    expect(validGrowthValue(metric, max)).toBe(true);
    expect(validGrowthValue(metric, max + 0.01)).toBe(false);
    expect(validGrowthValue(metric, 0)).toBe(false);
    expect(() =>
      measurementUpdate(visit, metric, max * 10, "standing"),
    ).toThrow("invalid_measurement");
  }
});
