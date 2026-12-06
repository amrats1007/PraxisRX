import { test, expect } from "@playwright/test";
import {
  growthCurveRows,
  growthTables,
  percentileValue,
  type GrowthTable,
} from "../src/growth/growth-model";
import {
  availableGrowthReferences,
  cloneGrowthReference,
  customGrowthTables,
  defaultGrowthStandards,
  growthStandardsError,
  type GrowthCustomReference,
  type GrowthCustomTable,
  type GrowthStandards,
} from "../src/growth/growth-standards-model";

function table(id = "table-1", start = 0, end = 12): GrowthCustomTable {
  return {
    id,
    metric: "weight",
    sex: "male",
    posture: "",
    rows: [
      { id: `${id}-row-1`, age: start, p3: 2, p10: 3, p50: 4, p90: 5, p97: 6 },
      {
        id: `${id}-row-2`,
        age: end,
        p3: 7.5,
        p10: 8.2,
        p50: 9.6,
        p90: 11.4,
        p97: 12.8,
      },
    ],
  };
}

function reference(id = "custom-1"): GrowthCustomReference {
  return {
    id,
    nameAr: "مرجع العيادة",
    nameEn: "Clinic reference",
    source: "Clinic measurements",
    edition: "2026",
    enabled: true,
    tables: [table(`${id}-table`)],
  };
}

function settings(): GrowthStandards {
  return {
    defaultReference: "custom-1",
    defaultMetric: "weight",
    references: [reference()],
  };
}

test("editable percentile rows return the entered centile without applying LMS", () => {
  const row = [12, 7.5, 8.2, 9.6, 11.4, 12.8];
  expect(percentileValue(row, 3, "percentiles")).toBe(7.5);
  expect(percentileValue(row, 10, "percentiles")).toBe(8.2);
  expect(percentileValue(row, 50, "percentiles")).toBe(9.6);
  expect(percentileValue(row, 90, "percentiles")).toBe(11.4);
  expect(percentileValue(row, 97, "percentiles")).toBe(12.8);
  expect(percentileValue(row, 5, "percentiles")).toBeNaN();
});

function sparseCurve(): GrowthTable {
  return {
    reference: "custom-sparse",
    metric: "weight",
    sex: "male",
    edition: "2026",
    posture: "",
    url: "Clinic measurements",
    sha256: "",
    min: 0,
    max: 60,
    format: "percentiles",
    data: [
      [0, 2, 2.5, 3, 3.5, 4],
      [60, 14, 16, 20, 24, 26],
    ],
  };
}

function expectCurveRows(actual: number[][], expected: number[][]) {
  expect(actual.map((row) => row[0])).toEqual(expected.map((row) => row[0]));
  for (let i = 0; i < expected.length; i++)
    for (let j = 1; j < expected[i].length; j++)
      expect(actual[i][j]).toBeCloseTo(expected[i][j], 10);
}

test("a sparse custom curve reaches the visible 24-month boundary", () => {
  expectCurveRows(growthCurveRows(sparseCurve(), 0, 24), [
    [0, 2, 2.5, 3, 3.5, 4],
    [24, 6.8, 7.9, 9.8, 11.7, 12.8],
  ]);
});

test("a viewport between sparse nodes includes both interpolated boundaries", () => {
  expectCurveRows(growthCurveRows(sparseCurve(), 12, 24), [
    [12, 4.4, 5.2, 6.4, 7.6, 8.4],
    [24, 6.8, 7.9, 9.8, 11.7, 12.8],
  ]);
});

test("clipping retains interior custom nodes and does not change the stored rows", () => {
  const curve = sparseCurve();
  curve.data.splice(1, 0, [12, 5, 6, 7, 8, 9]);
  const rows = growthCurveRows(curve, 6, 36);
  expectCurveRows(rows, [
    [6, 3.5, 4.25, 5, 5.75, 6.5],
    [12, 5, 6, 7, 8, 9],
    [36, 9.5, 11, 13.5, 16, 17.5],
  ]);
  rows[1][1] = 100;
  expect(curve.data[1]).toEqual([12, 5, 6, 7, 8, 9]);
});

test("clipping never extrapolates beyond the available curve interval", () => {
  const curve = sparseCurve();
  expect(growthCurveRows(curve, -24, 120)).toEqual([
    [0, 2, 2.5, 3, 3.5, 4],
    [60, 14, 16, 20, 24, 26],
  ]);
  expect(growthCurveRows(curve, -24, -1)).toEqual([]);
  expect(growthCurveRows(curve, 61, 120)).toEqual([]);
  expect(growthCurveRows(curve, 60, 120)).toEqual([]);
  expect(growthCurveRows(curve, 24, 24)).toEqual([]);
  expect(growthCurveRows(curve, 24, 0)).toEqual([]);
  expect(growthCurveRows({ ...curve, data: [] }, 0, 24)).toEqual([]);
});

test("LMS clipping interpolates computed centiles rather than interpolating coefficients", () => {
  const curve: GrowthTable = {
    ...sparseCurve(),
    reference: "who",
    format: "lms",
    max: 20,
    data: [
      [0, 1, 10, 0.1],
      [20, 1, 30, 0.3],
    ],
  };
  expectCurveRows(growthCurveRows(curve, 5, 15), [
    [
      5, 9.357619175546247, 11.1553453033662, 15, 18.8446546966338,
      20.64238082445375,
    ],
    [
      15, 11.834444742941244, 16.0291390411878, 25, 33.9708609588122,
      38.16555525705876,
    ],
  ]);
});

test("official clipping keeps published nodes between the interpolated boundaries", () => {
  const curve = growthTables("who", "weight", "male")[0];
  const rows = growthCurveRows(curve, 0.5, 2.5);
  expect(rows.map((row) => row[0])).toEqual([0.5, 1, 2, 2.5]);
  for (const [index, median] of [3.90865, 4.4709, 5.5675, 5.97185].entries())
    expect(rows[index][3]).toBeCloseTo(median, 10);
  expect(rows.every((row) => row.length === 6)).toBe(true);
});

test("absent settings use WHO weight without sharing a mutable reference list", () => {
  const first = defaultGrowthStandards();
  expect(first).toEqual({
    defaultReference: "who",
    defaultMetric: "weight",
    references: [],
  });
  expect(growthStandardsError(first)).toBe("");
  first.references.push(reference());
  expect(defaultGrowthStandards().references).toEqual([]);
});

test("custom choices include only enabled references after both official choices", () => {
  const value = settings();
  value.references.push({ ...reference("custom-disabled"), enabled: false });
  const choices = availableGrowthReferences(value);
  expect(choices.map(({ id, official }) => ({ id, official }))).toEqual([
    { id: "who", official: true },
    { id: "cdc", official: true },
    { id: "custom-1", official: false },
  ]);
  expect(choices[2]).toMatchObject({
    nameAr: "مرجع العيادة",
    nameEn: "Clinic reference",
  });
});

test("custom curve conversion preserves entered ages, centiles, sex and posture", () => {
  const value = reference();
  value.tables.push({ ...table("female"), sex: "female" });
  value.tables.push({
    ...table("height"),
    metric: "height",
    posture: "standing",
  });
  const [curve] = customGrowthTables(value, "weight", "male");
  expect(curve).toMatchObject({
    reference: "custom-1",
    metric: "weight",
    sex: "male",
    posture: "",
    edition: "2026",
    url: "Clinic measurements",
    format: "percentiles",
    min: 0,
    max: 12,
    data: [
      [0, 2, 3, 4, 5, 6],
      [12, 7.5, 8.2, 9.6, 11.4, 12.8],
    ],
  });
  expect(customGrowthTables(value, "weight", "male")).toHaveLength(1);
  expect(customGrowthTables(value, "weight", "other")).toEqual([]);
  curve.data[0][1] = 100;
  expect(value.tables[0].rows[0].p3).toBe(2);
});

test("WHO cloning preserves every sex, metric and posture including the age-five bridge", () => {
  const clone = cloneGrowthReference("who", "نسخة العيادة", "Clinic copy");
  expect(clone).toMatchObject({
    nameAr: "نسخة العيادة",
    nameEn: "Clinic copy",
    enabled: true,
  });
  expect(clone.id).toMatch(/^custom-/);
  expect(clone.source).toContain("https://www.who.int/");
  expect(clone.tables).toHaveLength(18);
  const maleBirth = clone.tables.find(
    (t) => t.metric === "weight" && t.sex === "male",
  )!.rows[0];
  expect(maleBirth).toMatchObject({
    age: 0,
    p3: 2.507275,
    p10: 2.757621,
    p50: 3.3464,
    p90: 4.011499,
    p97: 4.349896,
  });
  const laterHeight = clone.tables.find(
    (t) =>
      t.metric === "height" && t.sex === "female" && t.rows.at(-1)!.age === 228,
  )!;
  expect(laterHeight).toMatchObject({ posture: "standing" });
  expect(laterHeight.rows.slice(0, 2).map((r) => r.age)).toEqual([60, 61]);
  expect(laterHeight.rows).toHaveLength(169);
  expect(
    growthStandardsError({
      ...defaultGrowthStandards(),
      defaultReference: clone.id,
      references: [clone],
    }),
  ).toBe("");
});

test("CDC cloning retains infant and child endpoints without altering the official bundle", () => {
  const before = JSON.stringify(growthTables("cdc", "weight", "male"));
  const clone = cloneGrowthReference("cdc");
  expect(clone.source).toContain("https://www.cdc.gov/");
  expect(clone.source.length).toBeLessThanOrEqual(1000);
  expect(clone.tables).toHaveLength(12);
  const weights = clone.tables.filter(
    (t) => t.metric === "weight" && t.sex === "male",
  );
  expect(
    weights.map((t) => [t.rows[0].age, t.rows.at(-1)!.age, t.rows.length]),
  ).toEqual([
    [0, 24, 26],
    [24, 240, 218],
  ]);
  weights[0].rows[0].p50 = 100;
  expect(JSON.stringify(growthTables("cdc", "weight", "male"))).toBe(before);
  const again = cloneGrowthReference("cdc");
  expect(
    again.tables.find((t) => t.metric === "weight" && t.sex === "male")!.rows[0]
      .p50,
  ).toBe(3.530203);
  const ids = [
    clone.id,
    ...clone.tables.flatMap((t) => [t.id, ...t.rows.map((r) => r.id)]),
    again.id,
    ...again.tables.flatMap((t) => [t.id, ...t.rows.map((r) => r.id)]),
  ];
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every((id) => id.length <= 80)).toBe(true);
});

test("an enabled custom default is accepted and a missing or disabled default is rejected", () => {
  const value = settings();
  expect(growthStandardsError(value)).toBe("");
  value.defaultReference = "custom-missing";
  expect(growthStandardsError(value, "en")).toMatch(
    /default.*reference|reference.*default/i,
  );
  value.defaultReference = "custom-1";
  value.references[0].enabled = false;
  expect(growthStandardsError(value, "en")).toMatch(
    /default.*reference|reference.*default/i,
  );
  value.defaultReference = "cdc";
  expect(growthStandardsError(value)).toBe("");
});

const invalidRows: [string, (value: GrowthStandards) => void][] = [
  [
    "zero p3",
    (v) => {
      v.references[0].tables[0].rows[0].p3 = 0;
    },
  ],
  [
    "negative centile",
    (v) => {
      v.references[0].tables[0].rows[0].p10 = -1;
    },
  ],
  [
    "descending centiles",
    (v) => {
      v.references[0].tables[0].rows[0].p90 = 3;
    },
  ],
  [
    "non-finite centile",
    (v) => {
      v.references[0].tables[0].rows[0].p97 = Infinity;
    },
  ],
  [
    "blank draft centile",
    (v) => {
      v.references[0].tables[0].rows[0].p50 = NaN;
    },
  ],
  [
    "null centile",
    (v) => {
      v.references[0].tables[0].rows[0].p50 = null as unknown as number;
    },
  ],
  [
    "negative age",
    (v) => {
      v.references[0].tables[0].rows[0].age = -1;
    },
  ],
  [
    "age above 240 months",
    (v) => {
      v.references[0].tables[0].rows[1].age = 240.1;
    },
  ],
  [
    "blank draft age",
    (v) => {
      v.references[0].tables[0].rows[0].age = NaN;
    },
  ],
  [
    "null age",
    (v) => {
      v.references[0].tables[0].rows[0].age = null as unknown as number;
    },
  ],
  [
    "duplicate age",
    (v) => {
      v.references[0].tables[0].rows[1].age = 0;
    },
  ],
  [
    "descending ages",
    (v) => {
      v.references[0].tables[0].rows.reverse();
    },
  ],
  [
    "one row",
    (v) => {
      v.references[0].tables[0].rows.pop();
    },
  ],
];

for (const [name, mutate] of invalidRows)
  test(`validation rejects ${name} before a custom curve can be saved`, () => {
    const value = settings();
    mutate(value);
    expect(growthStandardsError(value, "en")).toMatch(/age|centile|row/i);
    expect(growthStandardsError(value)).toMatch(/[\u0600-\u06ff]/);
  });

const invalidMetadata: [string, (value: GrowthStandards) => void][] = [
  [
    "both names blank",
    (v) => {
      v.references[0].nameAr = " ";
      v.references[0].nameEn = "";
    },
  ],
  [
    "name over 120 characters",
    (v) => {
      v.references[0].nameEn = "x".repeat(121);
    },
  ],
  [
    "source over 1000 characters",
    (v) => {
      v.references[0].source = "x".repeat(1001);
    },
  ],
  [
    "edition over 120 characters",
    (v) => {
      v.references[0].edition = "x".repeat(121);
    },
  ],
  [
    "official reference id",
    (v) => {
      v.references[0].id = "who";
    },
  ],
  [
    "reference id over 80 characters",
    (v) => {
      v.references[0].id = "custom-" + "x".repeat(74);
    },
  ],
  [
    "blank table id",
    (v) => {
      v.references[0].tables[0].id = "";
    },
  ],
  [
    "row id over 80 characters",
    (v) => {
      v.references[0].tables[0].rows[0].id = "x".repeat(81);
    },
  ],
  [
    "duplicate ids across levels",
    (v) => {
      v.references[0].tables[0].id = v.references[0].id;
    },
  ],
  [
    "duplicate row id",
    (v) => {
      const rows = v.references[0].tables[0].rows;
      rows[1].id = rows[0].id;
    },
  ],
  [
    "no tables",
    (v) => {
      v.references[0].tables = [];
    },
  ],
  [
    "unknown metric",
    (v) => {
      v.references[0].tables[0].metric = "waist" as "weight";
    },
  ],
  [
    "unknown sex",
    (v) => {
      v.references[0].tables[0].sex = "other" as "male";
    },
  ],
  [
    "height without posture",
    (v) => {
      v.references[0].tables[0].metric = "height";
    },
  ],
  [
    "height with unsupported posture",
    (v) => {
      v.references[0].tables[0].metric = "height";
      v.references[0].tables[0].posture = "sitting" as "standing";
    },
  ],
  [
    "weight with posture",
    (v) => {
      v.references[0].tables[0].posture = "standing";
    },
  ],
  [
    "unknown default metric",
    (v) => {
      v.defaultMetric = "waist" as "weight";
    },
  ],
];

for (const [name, mutate] of invalidMetadata)
  test(`validation rejects ${name}`, () => {
    const value = settings();
    mutate(value);
    expect(growthStandardsError(value, "en")).not.toBe("");
    expect(growthStandardsError(value)).toMatch(/[\u0600-\u06ff]/);
  });

test("name and metadata limits, fractional age and equal adjacent centiles remain valid", () => {
  const value = settings();
  Object.assign(value.references[0], {
    nameAr: "",
    nameEn: "x".repeat(120),
    source: "x".repeat(1000),
    edition: "x".repeat(120),
  });
  Object.assign(value.references[0].tables[0].rows[1], {
    age: 240,
    p3: 10,
    p10: 10,
    p50: 10,
    p90: 10,
    p97: 10,
  });
  value.references[0].tables[0].rows[0].age = 0.5;
  expect(growthStandardsError(value)).toBe("");
});

test("same-key tables may meet at one endpoint but cannot cover the same age interval", () => {
  const value = settings();
  value.references[0].tables.push(table("later", 12, 24));
  expect(growthStandardsError(value)).toBe("");
  value.references[0].tables[1].rows[0].age = 11.5;
  expect(growthStandardsError(value, "en")).toMatch(/overlap/i);
  value.references[0].tables[1].sex = "female";
  expect(growthStandardsError(value)).toBe("");
  value.references[0].tables = [
    { ...table("length", 0, 24), metric: "height", posture: "recumbent" },
    { ...table("stature", 12, 36), metric: "height", posture: "standing" },
  ];
  expect(growthStandardsError(value)).toBe("");
});

test("validation enforces reference and per-reference table caps", () => {
  const value = settings();
  value.references = Array.from({ length: 20 }, (_, i) =>
    reference(`custom-${i + 1}`),
  );
  expect(growthStandardsError(value)).toBe("");
  value.references.push(reference("custom-21"));
  expect(growthStandardsError(value, "en")).toMatch(/20/);
  value.references = [reference()];
  value.references[0].tables = Array.from({ length: 32 }, (_, i) =>
    table(`table-${i}`, i * 2, i * 2 + 1),
  );
  expect(growthStandardsError(value)).toBe("");
  value.references[0].tables.push(table("table-33", 100, 101));
  expect(growthStandardsError(value, "en")).toMatch(/32/);
});

test("validation enforces per-table and total row caps without rejecting their boundaries", () => {
  const value = settings();
  value.references = Array.from({ length: 10 }, (_, refIndex) => {
    const item = reference(`custom-${refIndex + 1}`);
    item.tables[0].rows = Array.from({ length: 1000 }, (_, i) => ({
      id: `row-${refIndex}-${i}`,
      age: i * 0.2,
      p3: 1,
      p10: 2,
      p50: 3,
      p90: 4,
      p97: 5,
    }));
    return item;
  });
  expect(growthStandardsError(value)).toBe("");
  value.references[0].tables[0].rows.push({
    id: "extra",
    age: 240,
    p3: 1,
    p10: 2,
    p50: 3,
    p90: 4,
    p97: 5,
  });
  expect(growthStandardsError(value, "en")).toMatch(/1000/);
  value.references[0].tables[0].rows.pop();
  value.references.push(reference("custom-extra"));
  expect(growthStandardsError(value, "en")).toMatch(/10000/);
});
