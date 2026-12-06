import { expect, test } from "@playwright/test";
import {
  currentSummaryRecords,
  summaryMeasurements,
  summaryVisits,
} from "../src/clinical/clinical-summary-history-model";

test("patient summaries use current record revisions and sort by recording time across visits", () => {
  const record = (id: string, date: string, extra = {}) => ({
    id,
    kind: "diagnosis",
    status: "saved",
    createdAt: date,
    ...extra,
  });
  const rows = [
    record("original", "2026-10-10", { visitId: "current" }),
    record("revised", "2026-10-20", {
      sourceId: "original",
      status: "saved",
      visitId: "older",
    }),
    record("separate", "2026-10-15"),
    record("superseded", "2026-10-21", { status: "superseded" }),
    record("wrong-kind", "2026-10-22", { kind: "prescription" }),
  ];
  expect(currentSummaryRecords(rows, "diagnosis").map((r) => r.id)).toEqual([
    "revised",
    "separate",
  ]);
  expect(rows[0].id).toBe("original");
});

test("a superseded child prevents its saved ancestor from reappearing in a summary", () => {
  expect(
    currentSummaryRecords(
      [
        { id: "signed", kind: "treatment_plan", status: "saved" },
        {
          id: "removed-child",
          kind: "treatment_plan",
          sourceId: "signed",
          status: "superseded",
        },
      ],
      "treatment_plan",
    ),
  ).toEqual([]);
});

test("summary visits reconcile fresh versions and do not duplicate the current visit", () => {
  const current = {
    id: "current",
    version: 3,
    arrivedAt: "2026-10-20",
    chiefComplaint: "Current complaint",
  };
  expect(
    summaryVisits(
      [
        { ...current, version: 1, chiefComplaint: "Stale" },
        { id: "previous", version: 1, arrivedAt: "2026-10-10" },
      ],
      current,
    ),
  ).toEqual([current, { id: "previous", version: 1, arrivedAt: "2026-10-10" }]);
  expect(
    summaryVisits(
      [{ ...current, version: 4, chiefComplaint: "Newer" }],
      current,
    )[0].chiefComplaint,
  ).toBe("Newer");
});

test("measurement history includes false and zero while ignoring unrecorded values", () => {
  const entries = summaryMeasurements({
    observations: JSON.stringify({
      weight: { value: 0, unit: "kg" },
      fasting: { value: false },
      legacy: 0,
      empty: { value: "" },
      absent: null,
    }),
  });
  expect(entries.map(([key]) => key)).toEqual(["weight", "fasting", "legacy"]);
  expect(entries[1][1].value).toBe(false);
  expect(summaryMeasurements(undefined)).toEqual([]);
});
