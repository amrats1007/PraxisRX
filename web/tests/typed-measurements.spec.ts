import { expect, test } from "@playwright/test";
import {
  formattedMeasurementValue,
  assertMeasurementAccess,
  initialLinkedMeasurementValues,
  measurementLinkedDetails,
  registrationMeasurements,
} from "../src/intake-measurements";

const fields = [
  { key: "chiefComplaint", type: "textarea" },
  {
    key: "weight",
    unit: "kg",
    linkedFields: [
      {
        key: "method",
        nameEn: "Method",
        nameAr: "الطريقة",
        type: "select",
        required: true,
        options: [{ value: "digital", nameAr: "رقمي", nameEn: "Digital" }],
      },
      { key: "verified", type: "boolean", defaultValue: false },
      { key: "offset", type: "number" },
    ],
  },
  {
    key: "notes",
    type: "textarea",
    linkedFields: [{ key: "date", type: "date" }],
  },
  { key: "fasting", type: "boolean" },
  { key: "score", type: "number", unit: "points" },
];

test("measurement serialization preserves typed primary and linked values, including false and zero", () => {
  const result = registrationMeasurements(fields, {
    chiefComplaint: "Separate complaint",
    weight: "18.5",
    "linked:weight:method": "digital",
    "linked:weight:offset": "0",
    notes: "Patient observations",
    "linked:notes:date": "2026-10-17",
    fasting: "false",
    score: "0",
  });
  expect(result).not.toHaveProperty("chiefComplaint");
  expect(result.weight).toMatchObject({
    value: 18.5,
    unit: "kg",
    linkedValues: { method: "digital", verified: false, offset: 0 },
  });
  expect(result.notes).toMatchObject({
    value: "Patient observations",
    linkedValues: { date: "2026-10-17" },
  });
  expect(result.notes.unit).toBe("");
  expect(result.fasting.value).toBe(false);
  expect(result.score.value).toBe(0);
  expect(Number.isFinite(Date.parse(result.weight.measuredAt))).toBe(true);
});

test("linked required fields apply only when their parent measurement is recorded", () => {
  expect(registrationMeasurements(fields, { notes: "" })).toEqual({});
  expect(() =>
    registrationMeasurements(fields, { weight: "18" }, { lang: "en" }),
  ).toThrow('Complete "Method"');
  expect(() =>
    registrationMeasurements(fields, { weight: "18" }, { lang: "ar" }),
  ).toThrow("الطريقة");
});

test("unchanged typed measurements retain timestamps and retired linked values", () => {
  const previous = {
    weight: {
      value: 18,
      unit: "kg",
      measuredAt: "2026-10-16T10:15:00Z",
      linkedValues: {
        method: "digital",
        verified: false,
        retired: "Original historical detail",
      },
    },
    fasting: { value: false, measuredAt: "2026-10-16T10:15:00Z" },
  };
  const values = {
    weight: "18",
    fasting: "false",
    ...initialLinkedMeasurementValues(fields[1], previous.weight),
  };
  const result = registrationMeasurements(fields, values, { previous });
  expect(result.weight).toBe(previous.weight);
  expect(result.fasting).toBe(previous.fasting);
  const changed = registrationMeasurements(
    fields,
    { ...values, "linked:weight:verified": "true" },
    { previous },
  );
  expect(changed.weight.linkedValues).toMatchObject({
    verified: true,
    retired: "Original historical detail",
  });
  expect(changed.weight.measuredAt).not.toBe(previous.weight.measuredAt);
});

test("historical values remain valid until changed when a linked field becomes required", () => {
  const previous = {
    weight: { value: 18, unit: "kg", measuredAt: "2026-10-16T10:15:00Z" },
  };
  const values = {
    weight: "18",
    ...initialLinkedMeasurementValues(fields[1], previous.weight, false),
  };
  expect(registrationMeasurements(fields, values, { previous }).weight).toBe(
    previous.weight,
  );
  expect(() =>
    registrationMeasurements(fields, { ...values, weight: "19" }, { previous }),
  ).toThrow("Method");
  expect(
    registrationMeasurements(fields, { weight: "" }, { previous }),
  ).toEqual({});
});

test("unchanged historical values retain their stored type after definition changes", () => {
  const previous = {
    score: {
      value: 0,
      measuredAt: "2026-10-16T10:15:00Z",
      linkedValues: { historicalFlag: false },
    },
  };
  const definitions = [
    {
      key: "score",
      type: "text",
      linkedFields: [{ key: "historicalFlag", type: "text" }],
    },
  ];
  const result = registrationMeasurements(
    definitions,
    { score: "0", "linked:score:historicalFlag": "false" },
    { previous },
  );
  expect(result.score).toBe(previous.score);
});

test("backend empty unit fields preserve unchanged text timestamps under create-only permission", () => {
  const previous = {
    notes: {
      value: "Saved text",
      unit: "",
      measuredAt: "2026-10-16T10:15:00Z",
    },
  };
  const result = registrationMeasurements(
    [{ key: "notes", type: "textarea" }],
    { notes: "Saved text" },
    { previous },
  );
  expect(result.notes).toBe(previous.notes);
  expect(() =>
    assertMeasurementAccess(
      previous,
      result,
      "Complaint",
      "Complaint",
      { create: true, edit: false, delete: false },
      "en",
    ),
  ).not.toThrow();
});

test("linked and primary read-only presentation keeps labels, false, zero and historical keys", () => {
  expect(formattedMeasurementValue({ type: "boolean" }, false, "ar")).toBe(
    "لا",
  );
  expect(formattedMeasurementValue({ type: "number" }, 0, "en")).toBe("0");
  expect(
    measurementLinkedDetails(
      fields[1],
      {
        linkedValues: {
          method: "digital",
          verified: false,
          offset: 0,
          retired: "Historical",
        },
      },
      "en",
    ),
  ).toEqual([
    "Method: Digital",
    "verified: No",
    "offset: 0",
    "retired: Historical",
  ]);
});

test("height posture stays compatible with additional linked fields", () => {
  const result = registrationMeasurements(
    [
      {
        key: "height",
        unit: "cm",
        defaultPosture: "recumbent",
        linkedFields: [{ key: "instrument", type: "text" }],
      },
    ],
    { height: "50", "linked:height:instrument": "Infant board" },
  );
  expect(result.height).toMatchObject({
    value: 50,
    unit: "cm",
    posture: "recumbent",
    linkedValues: { instrument: "Infant board" },
  });
  expect(result).not.toHaveProperty("posture");
});

test("measurement create, edit and delete permissions classify linked fields independently", () => {
  const previous = {
    weight: {
      value: 18,
      unit: "kg",
      measuredAt: "2026-10-16T10:15:00Z",
      linkedValues: { verified: false },
    },
  };
  const createOnly = { create: true, edit: false, delete: false };
  const editOnly = { create: false, edit: true, delete: false };
  const deleteOnly = { create: false, edit: false, delete: true };
  const addedLink = {
    weight: {
      ...previous.weight,
      measuredAt: "2026-10-18T10:15:00Z",
      linkedValues: { verified: false, offset: 0 },
    },
  };
  expect(() =>
    assertMeasurementAccess(
      previous,
      addedLink,
      "Complaint",
      "Complaint",
      createOnly,
      "en",
    ),
  ).not.toThrow();
  expect(() =>
    assertMeasurementAccess(
      previous,
      addedLink,
      "Complaint",
      "Complaint",
      editOnly,
      "en",
    ),
  ).toThrow("permission");
  expect(() =>
    assertMeasurementAccess(
      previous,
      { weight: { ...previous.weight, value: 20 } },
      "Complaint",
      "Complaint",
      createOnly,
      "en",
    ),
  ).toThrow("permission");
  expect(() =>
    assertMeasurementAccess(
      previous,
      {},
      "Complaint",
      "Complaint",
      deleteOnly,
      "en",
    ),
  ).not.toThrow();
  expect(() =>
    assertMeasurementAccess(
      previous,
      {},
      "Complaint",
      "Complaint",
      editOnly,
      "en",
    ),
  ).toThrow("permission");
  expect(() =>
    assertMeasurementAccess(
      previous,
      previous,
      "",
      "New complaint",
      editOnly,
      "en",
    ),
  ).toThrow("permission");
  expect(() =>
    assertMeasurementAccess(
      previous,
      previous,
      "Complaint",
      "",
      deleteOnly,
      "en",
    ),
  ).not.toThrow();
});
