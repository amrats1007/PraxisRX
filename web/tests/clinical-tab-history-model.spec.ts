import { expect, test } from "@playwright/test";
import {
  clinicalHistoryEntries,
  clinicalHistorySummary,
} from "../src/clinical-tab-history-model";

const currentVisit = { id: "current", arrivedAt: "2026-10-20T09:00:00Z" };
const record = (id: string, visitId: string, extra = {}) => ({
  id,
  visitId,
  kind: "diagnosis",
  status: "signed",
  createdAt: "2026-10-10T09:00:00Z",
  body: { description: id },
  ...extra,
});

test("previous diagnoses group by visit and retain every saved revision in details", () => {
  const entries = clinicalHistoryEntries({
    tab: "diagnosis",
    currentVisit,
    visits: [{ id: "old", arrivedAt: "2026-10-01T09:00:00Z" }],
    records: [
      record("current-record", "current"),
      record("old-revision", "old", { status: "superseded" }),
      record("amended", "old", {
        sourceId: "old-revision",
        createdAt: "2026-10-11T09:00:00Z",
      }),
      record("another-visit", "older", { createdAt: "2026-09-01T09:00:00Z" }),
      record("wrong-kind", "old", { kind: "prescription" }),
    ],
  });
  expect(entries.map((entry) => entry.visitId)).toEqual(["old", "older"]);
  expect(entries[0].records.map((item) => item.id)).toEqual([
    "amended",
    "old-revision",
  ]);
  expect(entries[0].date).toBe("2026-10-01T09:00:00Z");
});

test("intake and growth only include previous visits with relevant recorded data", () => {
  const visits = [
    currentVisit,
    { id: "empty", arrivedAt: "2026-10-15T09:00:00Z" },
    {
      id: "future",
      arrivedAt: "2026-10-21T09:00:00Z",
      chiefComplaint: "Future",
    },
    {
      id: "complaint",
      arrivedAt: "2026-10-10T09:00:00Z",
      chiefComplaint: "Old complaint",
      observations: { fasting: { value: false } },
    },
    {
      id: "growth",
      arrivedAt: "2026-10-01T09:00:00Z",
      observations: JSON.stringify({ weight: { value: 18, unit: "kg" } }),
    },
  ];
  expect(
    clinicalHistoryEntries({ tab: "visitIntake", currentVisit, visits }).map(
      (entry) => entry.id,
    ),
  ).toEqual(["complaint", "growth"]);
  expect(
    clinicalHistoryEntries({ tab: "growth", currentVisit, visits }).map(
      (entry) => entry.id,
    ),
  ).toEqual(["growth"]);
});

test("unlinked medical history uses its recorded date without inventing a visit", () => {
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    records: [
      record("past", "", { kind: "longitudinal_history" }),
      record("today", "", {
        kind: "longitudinal_history",
        createdAt: currentVisit.arrivedAt,
      }),
    ],
  });
  expect(entries).toHaveLength(1);
  expect(entries[0].visitId).toBeUndefined();
  expect(entries[0].records[0].id).toBe("past");
});

test("medical history revisions share one strip while independent recordings stay separate", () => {
  const history = (id: string, extra = {}) =>
    record(id, "", {
      kind: "longitudinal_history",
      body: { profile: { familyHistory: id } },
      ...extra,
    });
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    records: [
      history("latest", {
        sourceId: "middle",
        status: "draft",
        createdAt: "2026-10-10T11:00:00Z",
      }),
      history("middle", {
        sourceId: "original",
        status: "superseded",
        createdAt: "2026-10-10T10:00:00Z",
      }),
      history("original", { status: "superseded" }),
      history("independent"),
    ],
  });
  expect(entries).toHaveLength(2);
  const revised = entries.find((entry) =>
    entry.records.some((row) => row.id === "latest"),
  )!;
  expect(revised.visitId).toBeUndefined();
  expect(revised.records.map((row) => row.id)).toEqual([
    "latest",
    "middle",
    "original",
  ]);
  expect(clinicalHistorySummary(revised, "clinicalProfile", false)).toBe(
    "latest",
  );
});

test("signed history corrections replace their source in the strip summary but retain full details", () => {
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    records: [
      record("correction", "", {
        kind: "longitudinal_history",
        sourceId: "original",
        body: { profile: { familyHistory: "Corrected history" } },
      }),
      record("original", "", {
        kind: "longitudinal_history",
        body: { profile: { familyHistory: "Original history" } },
      }),
    ],
  });
  expect(entries).toHaveLength(1);
  expect(entries[0].records).toHaveLength(2);
  expect(clinicalHistorySummary(entries[0], "clinicalProfile", false)).toBe(
    "Corrected history",
  );
});

test("loading an older revision joins its lineage without merging separate visits on the same date", () => {
  const entries = clinicalHistoryEntries({
    tab: "diagnosis",
    currentVisit,
    records: [
      record("latest", "", { sourceId: "middle" }),
      record("original", ""),
      record("visit-one-record", "visit-one"),
      record("visit-two-record", "visit-two"),
      record("middle", "", { sourceId: "original", status: "superseded" }),
    ],
  });
  expect(entries).toHaveLength(3);
  expect(entries.filter((entry) => !entry.visitId)[0].records).toHaveLength(3);
  expect(
    entries.filter((entry) => entry.visitId).map((entry) => entry.visitId),
  ).toEqual(["visit-one", "visit-two"]);
});

test("requested tests group orders and external results from the same prior visit", () => {
  const entries = clinicalHistoryEntries({
    tab: "test",
    currentVisit,
    records: [record("external", "old", { kind: "external_test_result" })],
    orders: [
      { id: "test-1", visitId: "old", createdAt: "2026-10-10T09:00:00Z" },
      { id: "test-2", visitId: "old", createdAt: "2026-10-10T09:00:00Z" },
      { id: "current-test", visitId: "current" },
    ],
  });
  expect(entries).toHaveLength(1);
  expect(entries[0].orders).toHaveLength(2);
  expect(entries[0].records[0].id).toBe("external");
});

test("configured examination summaries include the actual saved answers", () => {
  const entries = clinicalHistoryEntries({
    tab: "medicalExamination",
    currentVisit,
    records: [
      record("exam", "old", {
        kind: "medical_examination",
        body: {
          fields: [{ id: "chest", nameEn: "Chest", type: "textarea" }],
          answers: { chest: "Clear air entry" },
        },
      }),
    ],
  });
  expect(
    clinicalHistorySummary(entries[0], "medicalExamination", false),
  ).toContain("Chest: Clear air entry");
});

test("follow-up history uses the saved visit type names in each language and retains legacy text", () => {
  const entries = clinicalHistoryEntries({
    tab: "followup",
    currentVisit,
    records: [
      record("followup", "old", {
        kind: "followup",
        body: {
          type: "review",
          typeNameAr: "متابعة",
          typeNameEn: "Review visit",
          targetDate: "2026-10-25",
        },
      }),
    ],
  });
  expect(clinicalHistorySummary(entries[0], "followup", true)).toBe(
    "متابعة · 2026-10-25",
  );
  expect(clinicalHistorySummary(entries[0], "followup", false)).toBe(
    "Review visit · 2026-10-25",
  );
  entries[0].records[0].body = {
    type: "Historical review",
    timeframe: "Next week",
    instructions: "Previous instructions",
  };
  expect(clinicalHistorySummary(entries[0], "followup", false)).toBe(
    "Historical review · Previous instructions",
  );
});
