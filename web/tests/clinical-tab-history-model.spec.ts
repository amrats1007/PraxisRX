import { expect, test } from "@playwright/test";
import { fileDate } from "../src/patients/patient-file-date";
import {
  clinicalHistoryEntries,
  clinicalHistoryRecordedAt,
  clinicalHistorySummary,
  clinicalHistorySummaryFields,
  currentHistoryRecords,
  historyMeasurements,
} from "../src/clinical/clinical-tab-history-model";

const currentVisit = { id: "current", arrivedAt: "2026-10-20T09:00:00Z" };

for (const registrationOrigin of ["booking", "direct"])
  test(`${registrationOrigin} visit keeps its registered date when room entry happens the following day`, () => {
    const visit = {
      id: "registered-visit",
      registrationOrigin,
      ...(registrationOrigin === "booking" ? { bookingDay: "2026-11-01" } : {}),
      slotAt: "2026-11-01T21:00:00+02:00",
      arrivedAt: "2026-11-01T23:30:00+02:00",
      createdAt: "2026-11-01T23:30:00+02:00",
      roomEnteredAt: "2026-11-02T00:15:00+02:00",
      roomSessions: [
        {
          enteredAt: "2026-11-02T00:15:00+02:00",
          exitedAt: "2026-11-02T00:45:00+02:00",
        },
      ],
    };
    const entries = clinicalHistoryEntries({
      tab: "diagnosis",
      currentVisit: { id: "current", arrivedAt: "2026-11-03T10:00:00+02:00" },
      visits: [visit],
      records: [
        {
          id: "next-day-diagnosis",
          kind: "diagnosis",
          visitId: visit.id,
          createdAt: "2026-11-02T00:25:00+02:00",
        },
      ],
    });
    expect(entries).toHaveLength(1);
    expect(fileDate(entries[0].date)).toBe("01/11/2026");
    expect(clinicalHistoryRecordedAt(entries[0], "diagnosis")).toBe(
      "2026-11-02T00:25:00+02:00",
    );
  });

test("previous visit history uses the booked day when attendance is recorded after midnight", () => {
  const previous = {
    id: "booked-previous",
    registrationOrigin: "booking",
    bookingDay: "2026-11-01",
    bookingStartAt: "2026-11-01T18:00:00Z",
    slotAt: "2026-11-01T18:00:00Z",
    arrivedAt: "2026-11-02T00:15:00+02:00",
    createdAt: "2026-11-02T00:15:00+02:00",
  };
  const original = structuredClone(previous);
  for (const tab of [
    "visitIntake",
    "growth",
    "clinicalProfile",
    "medicalExamination",
    "diagnosis",
    "treatmentPlan",
    "prescription",
    "vaccine",
    "followup",
    "test",
  ]) {
    const entries = clinicalHistoryEntries({
      tab,
      currentVisit: { id: "current", arrivedAt: "2026-11-02T10:00:00+02:00" },
      visits: [previous],
      records: [
        {
          id: "diagnosis",
          visitId: previous.id,
          kind: "diagnosis",
          createdAt: "2026-11-02T00:20:00+02:00",
        },
      ],
      includeEmptyVisits: true,
    });
    expect(
      entries.map((entry) => [entry.visitId, entry.date]),
      tab,
    ).toEqual([["booked-previous", "2026-11-01"]]);
    if (tab === "diagnosis")
      expect(clinicalHistoryRecordedAt(entries[0], tab)).toBe(
        "2026-11-02T00:20:00+02:00",
      );
  }
  expect(previous).toEqual(original);
});

test("booked-day labels preserve attendance ordering for visits sharing a booking date", () => {
  const entries = clinicalHistoryEntries({
    tab: "diagnosis",
    currentVisit: { id: "current", arrivedAt: "2026-11-03T10:00:00+02:00" },
    includeEmptyVisits: true,
    visits: [
      {
        id: "a-earlier",
        bookingDay: "2026-11-01",
        arrivedAt: "2026-11-01T23:00:00+02:00",
      },
      {
        id: "z-later",
        bookingDay: "2026-11-01",
        arrivedAt: "2026-11-02T00:15:00+02:00",
      },
    ],
  });
  expect(entries.map((entry) => [entry.visitId, entry.date])).toEqual([
    ["z-later", "2026-11-01"],
    ["a-earlier", "2026-11-01"],
  ]);
});

test("visit history keeps the original booking date for record-backed entries and falls back for legacy visits", () => {
  const entries = clinicalHistoryEntries({
    tab: "diagnosis",
    currentVisit: { id: "current", arrivedAt: "2026-11-03T10:00:00+02:00" },
    visits: [
      {
        id: "schedule",
        bookingStartAt: "2026-11-01T18:00:00Z",
        slotAt: "2026-11-02T00:10:00+02:00",
        arrivedAt: "2026-11-02T00:15:00+02:00",
      },
      {
        id: "slot",
        slotAt: "2026-10-31T18:00:00Z",
        arrivedAt: "2026-11-01T00:15:00+02:00",
      },
      { id: "arrival-only", arrivedAt: "2026-10-30T09:00:00Z" },
      { id: "created-only", createdAt: "2026-10-29T09:00:00Z" },
    ],
    records: ["schedule", "slot", "arrival-only", "created-only"].map(
      (visitId) => ({
        id: visitId + "-record",
        visitId,
        kind: "diagnosis",
        createdAt: "2026-11-02T10:00:00Z",
      }),
    ),
  });
  expect(entries.map((entry) => [entry.visitId, entry.date])).toEqual([
    ["schedule", "2026-11-01T18:00:00Z"],
    ["slot", "2026-10-31T18:00:00Z"],
    ["arrival-only", "2026-10-30T09:00:00Z"],
    ["created-only", "2026-10-29T09:00:00Z"],
  ]);
});

for (const tab of [
  "visitIntake",
  "growth",
  "clinicalProfile",
  "medicalExamination",
  "diagnosis",
  "treatmentPlan",
  "prescription",
  "vaccine",
  "followup",
  "test",
])
  test(`${tab} examination history includes previous visits without section data`, () => {
    const entries = clinicalHistoryEntries({
      tab,
      currentVisit,
      includeEmptyVisits: true,
      visits: [
        currentVisit,
        { id: "empty", arrivedAt: "2026-10-19T09:00:00Z" },
        { id: "older", arrivedAt: "2026-09-01T09:00:00Z" },
        { id: "future", arrivedAt: "2026-10-21T09:00:00Z" },
      ],
      records: [
        {
          id: "late",
          visitId: "older",
          kind: "diagnosis",
          createdAt: "2026-10-22T09:00:00Z",
        },
      ],
    });
    expect(entries.map((entry) => entry.visitId)).toEqual(["empty", "older"]);
    expect(entries[0].records).toEqual([]);
    expect(entries[1].records.map((row) => row.id)).toEqual(
      tab === "diagnosis" ? ["late"] : [],
    );
  });

test("measurement history excludes complaints, complaint-only visits and legacy complaint observations", () => {
  const visit = {
    id: "measurements",
    arrivedAt: "2026-10-10T09:00:00Z",
    chiefComplaint: "Complaint belongs to its own history",
    observations: {
      chiefComplaint: { value: "Legacy complaint observation" },
      weight: { value: 20, unit: "kg" },
      customZero: { value: 0 },
      customFalse: { value: false },
    },
  };
  const original = structuredClone(visit);
  const entries = clinicalHistoryEntries({
    tab: "visitIntake",
    currentVisit,
    visits: [
      visit,
      {
        id: "complaint-only",
        arrivedAt: "2026-10-11T09:00:00Z",
        chiefComplaint: "Complaint only",
      },
      {
        id: "legacy-complaint-only",
        arrivedAt: "2026-10-12T09:00:00Z",
        observations: { chiefComplaint: { value: "Legacy complaint only" } },
      },
    ],
  });
  expect(entries.map((entry) => entry.id)).toEqual(["measurements"]);
  expect(historyMeasurements(visit, "visitIntake").map(([key]) => key)).toEqual(
    ["weight", "customFalse", "customZero"],
  );
  for (const ar of [true, false]) {
    const summary = clinicalHistorySummary(entries[0], "visitIntake", ar);
    expect(summary).not.toContain("Complaint belongs");
    expect(summary).not.toContain("Legacy complaint");
    expect(summary).toContain(ar ? "20 كيلوجرام" : "20 kg");
  }
  expect(visit).toEqual(original);
});
const record = (id: string, visitId: string, extra = {}) => ({
  id,
  visitId,
  kind: "diagnosis",
  status: "saved",
  createdAt: "2026-10-10T09:00:00Z",
  body: { description: id },
  ...extra,
});

test("current history hides replaced versions while retaining independent records and saved data", () => {
  const records = [
    record("original", "old"),
    record("middle", "old", {
      sourceId: "original",
      status: "superseded",
    }),
    record("latest", "old", {
      body: JSON.stringify({
        amendment: { sourceId: "middle" },
        description: "Latest correction",
      }),
    }),
    record("independent", "old"),
    record("removed", "old", { status: "superseded" }),
  ];
  const original = structuredClone(records);
  expect(currentHistoryRecords(records).map((row) => row.id)).toEqual([
    "latest",
    "independent",
  ]);
  expect(records).toEqual(original);
});

test("section recording times use saved records rather than the shared visit arrival", () => {
  const visits = [{ id: "old", arrivedAt: "2026-10-10T09:45:00Z" }];
  const records = [
    record("plan", "old", {
      kind: "treatment_plan",
      createdAt: "2026-10-10T10:04:00Z",
    }),
    record("followup", "old", {
      kind: "followup",
      createdAt: "2026-10-10T10:17:00Z",
    }),
    record("old-diagnosis", "old", {
      createdAt: "2026-10-10T10:05:00Z",
      status: "superseded",
    }),
    record("new-diagnosis", "old", {
      sourceId: "old-diagnosis",
      createdAt: "2026-10-10T10:22:00Z",
    }),
  ];
  for (const [tab, at] of [
    ["treatmentPlan", "10:04"],
    ["followup", "10:17"],
    ["diagnosis", "10:22"],
  ]) {
    const [entry] = clinicalHistoryEntries({
      tab,
      currentVisit,
      visits,
      records,
    });
    expect(entry.date).toBe(visits[0].arrivedAt);
    expect(clinicalHistoryRecordedAt(entry, tab)).toBe(`2026-10-10T${at}:00Z`);
  }
});

test("measurement history uses its own recorded times and intake save history", () => {
  const visit = {
    id: "old",
    arrivedAt: "2026-10-10T09:45:00Z",
    observations: {
      weight: { value: 20, measuredAt: "2026-10-10T10:01:00Z" },
      height: { value: 110, measuredAt: "2026-10-10T10:03:00Z" },
      temperature: { value: 37, measuredAt: "2026-10-10T10:07:00Z" },
    },
    observationHistory: JSON.stringify([
      {
        observations: {
          weight: { value: 19, measuredAt: "2026-10-10T10:01:00Z" },
        },
        createdAt: "2026-10-10T10:10:00Z",
      },
    ]),
  };
  for (const [tab, at] of [
    ["visitIntake", "10:10"],
    ["growth", "10:03"],
  ]) {
    const [entry] = clinicalHistoryEntries({
      tab,
      currentVisit,
      visits: [visit],
    });
    expect(clinicalHistoryRecordedAt(entry, tab)).toBe(`2026-10-10T${at}:00Z`);
  }
});

test("complaint-only saves do not replace the measurement recording time", () => {
  const observations = {
    weight: { value: 20, unit: "kg", measuredAt: "2026-10-10T09:00:00Z" },
  };
  const visit = {
    id: "old",
    arrivedAt: "2026-10-10T08:00:00Z",
    observations,
    observationHistory: [
      {
        observations: {},
        createdAt: "2026-10-10T09:10:00Z",
        chiefComplaint: "Original complaint",
      },
      {
        observations: {
          weight: {
            measuredAt: observations.weight.measuredAt,
            unit: "kg",
            value: 20,
          },
        },
        createdAt: "2026-10-10T11:00:00Z",
        chiefComplaint: "Corrected complaint",
      },
    ],
  };
  const original = structuredClone(visit);
  const [entry] = clinicalHistoryEntries({
    tab: "visitIntake",
    currentVisit,
    visits: [visit],
  });
  expect(clinicalHistoryRecordedAt(entry, "visitIntake")).toBe(
    "2026-10-10T09:10:00Z",
  );
  expect(visit).toEqual(original);
});

test("test history compares actual instants across orders and results, ignoring invalid dates", () => {
  const [entry] = clinicalHistoryEntries({
    tab: "test",
    currentVisit,
    records: [
      record("external", "old", {
        kind: "external_test_result",
        createdAt: "2026-10-10T13:05:00+03:00",
      }),
    ],
    orders: [
      { id: "order", visitId: "old", createdAt: "2026-10-10T11:04:00Z" },
      { id: "invalid", visitId: "old", createdAt: "invalid" },
    ],
  });
  expect(clinicalHistoryRecordedAt(entry, "test")).toBe("2026-10-10T11:04:00Z");
});

test("legacy records without recording metadata do not invent a recording time", () => {
  const [entry] = clinicalHistoryEntries({
    tab: "diagnosis",
    currentVisit,
    visits: [{ id: "old", arrivedAt: "2026-10-10T09:45:00Z" }],
    records: [record("legacy", "old", { createdAt: "invalid" })],
  });
  expect(clinicalHistoryRecordedAt(entry, "diagnosis")).toBe("");
  expect(entry.date).toBe("2026-10-10T09:45:00Z");
});

test("test history includes result saves and corrections after the order was requested", () => {
  const [entry] = clinicalHistoryEntries({
    tab: "test",
    currentVisit,
    visits: [{ id: "old", arrivedAt: "2026-10-10T08:00:00Z" }],
    orders: [
      { id: "order", visitId: "old", createdAt: "2026-10-10T09:00:00Z" },
    ],
    records: [
      record("result", "old", {
        kind: "test_result",
        status: "superseded",
        createdAt: "2026-10-10T10:05:00Z",
        body: { testOrderId: "order", result: { text: "First result" } },
      }),
      record("corrected-result", "old", {
        kind: "test_result",
        sourceId: "result",
        createdAt: "2026-10-10T10:25:00Z",
        body: { testOrderId: "order", result: { text: "Corrected result" } },
      }),
    ],
  });
  expect(clinicalHistoryRecordedAt(entry, "test")).toBe("2026-10-10T10:25:00Z");
});

test("diagnosis history includes its type and complete saved identity, with a legacy category fallback", () => {
  const entry = {
    id: "old",
    date: "2026-10-10",
    records: [
      record("diagnosis", "old", {
        body: {
          diagnosisId: "d1",
          diagnosisType: "final",
          diagnosisNameAr: "تشخيص محفوظ",
          diagnosisNameEn: "Saved diagnosis",
          diagnosisCode: "D-1",
          diagnosisCategory: "Saved category",
          description: "Saved details\nSecond line",
        },
      }),
    ],
    orders: [],
  };
  const catalog = [{ id: "d1", category: "Current category" }];
  expect(clinicalHistorySummary(entry, "diagnosis", true, [], catalog)).toBe(
    "نوع التشخيص: نهائى · التشخيص: تشخيص محفوظ · D-1 · Saved category · الوصف التفصيلي: Saved details\nSecond line",
  );
  expect(clinicalHistorySummary(entry, "diagnosis", false, [], catalog)).toBe(
    "Diagnosis type: Final · Diagnosis: Saved diagnosis · D-1 · Saved category · Detailed description: Saved details\nSecond line",
  );
  const legacy = structuredClone(entry);
  delete (legacy.records[0].body as Record<string, unknown>).diagnosisCategory;
  expect(
    clinicalHistorySummary(legacy, "diagnosis", false, [], catalog),
  ).toContain("Current category");
  expect(clinicalHistorySummary(legacy, "diagnosis", false)).not.toContain(
    "undefined",
  );
  const emptyCategory = structuredClone(entry);
  emptyCategory.records[0].body.diagnosisCategory = "";
  expect(
    clinicalHistorySummary(emptyCategory, "diagnosis", false, [], catalog),
  ).not.toContain("Current category");
  const emptyDescription = structuredClone(entry);
  emptyDescription.records[0].body.description = "  ";
  expect(
    clinicalHistorySummary(emptyDescription, "diagnosis", false),
  ).not.toContain("Detailed Description:");
  const legacyWithoutName = {
    ...entry,
    records: [
      record("legacy-text", "old", {
        body: { description: "Legacy description" },
      }),
    ],
  };
  expect(
    clinicalHistorySummary(legacyWithoutName, "diagnosis", false).match(
      /Legacy description/g,
    ),
  ).toHaveLength(1);
});

test("previous medical history previews every saved narrative field", () => {
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    records: [
      record("history", "old", {
        kind: "longitudinal_history",
        body: {
          profile: {
            birthHistory: "Birth details",
            medicalHistory: "Previous illness details",
            surgicalHistory: "Previous surgery details",
            familyHistory: "Family details",
          },
        },
      }),
    ],
  });
  expect(clinicalHistorySummary(entries[0], "clinicalProfile", false)).toBe(
    "Birth details · Previous illness details · Previous surgery details · Family details",
  );
});

test("previous configured medical history preserves saved labels, options, zero and false", () => {
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    records: [
      record("history", "old", {
        kind: "longitudinal_history",
        body: {
          profile: {
            historyFields: [
              {
                id: "symptoms",
                nameAr: "التاريخ المسجل",
                nameEn: "Recorded history",
                type: "textarea",
              },
              {
                id: "count",
                nameAr: "المرات السابقة",
                nameEn: "Previous count",
                type: "number",
              },
              {
                id: "exposure",
                nameAr: "تعرض سابق",
                nameEn: "Previous exposure",
                type: "checkbox",
              },
              {
                id: "course",
                nameAr: "النمط",
                nameEn: "Course",
                type: "select",
                options: [
                  { id: "episodic", nameAr: "متقطع", nameEn: "Episodic" },
                ],
              },
            ],
            historyAnswers: {
              symptoms: "Saved illness details",
              count: 0,
              exposure: false,
              course: "episodic",
            },
          },
        },
      }),
    ],
  });
  expect(clinicalHistorySummary(entries[0], "clinicalProfile", true)).toBe(
    "التاريخ المسجل: Saved illness details · المرات السابقة: 0 · تعرض سابق: لا · النمط: متقطع",
  );
  expect(
    clinicalHistorySummaryFields(entries[0], "clinicalProfile", true),
  ).toEqual([
    {
      key: "symptoms",
      label: "التاريخ المسجل",
      value: "Saved illness details",
    },
    { key: "count", label: "المرات السابقة", value: "0" },
    { key: "exposure", label: "تعرض سابق", value: "لا" },
    { key: "course", label: "النمط", value: "متقطع" },
  ]);
});

test("previous diagnoses group by visit and retain revision metadata for current selection", () => {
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

test("medical history keeps two visits with identical timestamps and their revisions independent", () => {
  const at = "2026-10-10T09:00:00Z";
  const history = (id: string, visitId: string, extra = {}) =>
    record(id, visitId, {
      kind: "longitudinal_history",
      body: { profile: { familyHistory: id } },
      ...extra,
    });
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit,
    visits: [
      { id: "first", arrivedAt: at },
      { id: "second", arrivedAt: at },
    ],
    records: [
      history("first-original", "first", { status: "superseded" }),
      history("first-correction", "first", { sourceId: "first-original" }),
      history("second-original", "second", { status: "superseded" }),
      history("second-correction", "second", { sourceId: "second-original" }),
      history("current-history", currentVisit.id),
    ],
  });
  expect(entries).toHaveLength(2);
  expect(entries.map((entry) => entry.visitId)).toEqual(["first", "second"]);
  expect(entries[0].date).toBe(entries[1].date);
  for (const entry of entries) {
    expect(entry.records).toHaveLength(2);
    expect(entry.records.every((row) => row.visitId === entry.visitId)).toBe(
      true,
    );
    expect(clinicalHistorySummary(entry, "clinicalProfile", false)).toBe(
      `${entry.visitId}-correction`,
    );
  }
});

test("separate visits at the current visit's exact timestamp retain separate history strips", () => {
  const at = "2026-10-17T09:00:00Z";
  const visits = ["current", "first", "second"].map((id) => ({
    id,
    arrivedAt: at,
  }));
  const entries = clinicalHistoryEntries({
    tab: "clinicalProfile",
    currentVisit: visits[0],
    visits,
    records: visits.map((visit) =>
      record(visit.id + "-history", visit.id, {
        kind: "longitudinal_history",
        body: { profile: { familyHistory: visit.id } },
      }),
    ),
  });
  expect(entries.map((entry) => entry.visitId).sort()).toEqual([
    "first",
    "second",
  ]);
  expect(
    entries.every(
      (entry) =>
        entry.records.length === 1 &&
        entry.records[0].visitId === entry.visitId,
    ),
  ).toBe(true);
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
        status: "saved",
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

test("saved history corrections replace their source in the strip summary without mutating stored versions", () => {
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
