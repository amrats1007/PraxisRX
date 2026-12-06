import { test, expect } from "@playwright/test";
import {
  comparisonVisits,
  comparisonColumns,
  comparisonCell,
  comparisonSeries,
} from "../src/measurements/measurement-comparison-model";

test("saved versions replace a whole visit and keep merged-patient and same-time visits distinct", () => {
  const visits = comparisonVisits(
    [
      {
        id: "a",
        patientId: "merged",
        version: 1,
        arrivedAt: "2026-10-01T10:00:00Z",
        observations: { weight: { value: 2 } },
      },
      {
        id: "b",
        version: 1,
        arrivedAt: "2026-10-01T10:00:00Z",
        observations: { weight: { value: 0 } },
      },
      {
        id: "a",
        version: 3,
        arrivedAt: "2026-10-01T10:00:00Z",
        observations: {},
      },
    ],
    { id: "a", version: 2, observations: { weight: { value: 8 } } },
  );
  expect(visits.map((v) => v.id)).toEqual(["a", "b"]);
  expect(visits[0].observations).toEqual({});
});
test("columns retain retired and typed values with saved units, linked data, zero and false", () => {
  const visit = {
    id: "v",
    observations: JSON.stringify({
      retired: {
        value: "old choice",
        unit: "old",
        linkedValues: { mode: false },
      },
      weight: { value: 0, unit: "g", measuredAt: "2026-10-01T10:00:00Z" },
      custom: { value: false },
      empty: { value: "" },
      height: { value: 90, unit: "cm", posture: "standing" },
    }),
  };
  const fields = [
    { key: "weight", nameAr: "الوزن", nameEn: "Weight", unit: "kg" },
    { key: "custom", nameEn: "Custom" },
    { key: "unused" },
  ];
  expect(comparisonColumns([visit], fields).map((f) => f.key)).toEqual([
    "height",
    "weight",
    "custom",
    "retired",
  ]);
  expect(comparisonCell(visit, "weight", fields, "en")).toMatchObject({
    text: "0",
    unit: "g",
    measuredAt: "2026-10-01T10:00:00Z",
  });
  expect(comparisonCell(visit, "custom", fields, "en").text).toBe("No");
  expect(comparisonCell(visit, "absent", fields, "en").text).toBe("—");
  expect(
    comparisonCell(visit, "retired", fields, "en").details.join(" "),
  ).toContain("No");
  expect(
    comparisonCell(visit, "height", fields, "ar").details.join(" "),
  ).toContain("واقف");
});
test("chart keeps ordinal visits and gaps, isolates exact saved units and rejects numeric strings and booleans", () => {
  const visits = [
    {
      id: "a",
      arrivedAt: "2026-10-01T10:00:00Z",
      observations: { weight: { value: 0, unit: "kg" } },
    },
    {
      id: "b",
      arrivedAt: "2026-10-01T10:00:00Z",
      observations: { weight: { value: "5", unit: "kg" } },
    },
    {
      id: "c",
      arrivedAt: "2026-10-02T10:00:00Z",
      observations: { weight: { value: 5000, unit: "g" } },
    },
    {
      id: "d",
      arrivedAt: "2026-10-03T10:00:00Z",
      observations: { weight: { value: false, unit: "kg" } },
    },
    {
      id: "e",
      arrivedAt: "2026-10-04T10:00:00Z",
      observations: { weight: { value: 6, unit: "kg" } },
    },
  ];
  expect(
    comparisonSeries(visits, "weight", "kg").map((p) => [p.visit.id, p.value]),
  ).toEqual([
    ["a", 0],
    ["b", null],
    ["c", null],
    ["d", null],
    ["e", 6],
  ]);
  expect(
    comparisonSeries(visits, "weight", "g").filter((p) => p.value !== null),
  ).toHaveLength(1);
});
