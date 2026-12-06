import { test, expect } from "@playwright/test";
import {
  growthScore,
  lmsZScore,
  normalPercentile,
  interpolateLMS,
} from "../src/growth/growth-score-model";
import scoreData from "../src/growth/growth-score-data.json" with { type: "json" };

const input = {
  reference: "who",
  metric: "weight" as const,
  sex: "male",
  dob: "2024-01-01",
  measuredAt: "2024-01-01T09:00:00Z",
  value: 3.3464000225,
  posture: "",
};

test("CDC published nine-month boy example and normal quantiles", () => {
  // CDC data-files page: L/M/S at 9.5 months, 9.7 kg -> z 0.207 (~58th).
  const z = lmsZScore(9.7, [-0.1600954, 9.476500305, 0.11218624]);
  expect(z).toBeCloseTo(0.207, 3);
  expect(normalPercentile(z)).toBeCloseTo(58.2, 1);
  expect(normalPercentile(0)).toBe(50);
  expect(normalPercentile(-1.95996398454)).toBeCloseTo(2.5, 4);
  expect(normalPercentile(1.95996398454)).toBeCloseTo(97.5, 4);
  expect(lmsZScore(Math.E, [0, 1, 1])).toBe(1);
  expect(lmsZScore(Math.E, [1e-12, 1, 1])).toBeCloseTo(1, 10);
});

test("exact knots and parameter midpoints never use month bins or extrapolate", () => {
  const rows = [
    [8.5, -0.2, 9, 0.1],
    [9.5, -0.16, 10, 0.12],
  ];
  expect(interpolateLMS(rows, 9)).toEqual([-0.18, 9.5, 0.11]);
  expect(interpolateLMS(rows, 9.5)).toEqual([-0.16, 10, 0.12]);
  expect(interpolateLMS(rows, 8)).toBeNull();
  expect(interpolateLMS(rows, 10)).toBeNull();
  const source = scoreData.tables.find(
    (t) =>
      t.reference === "cdc" &&
      t.metric === "weight" &&
      t.sex === "male" &&
      "family" in t &&
      t.family === "infant",
  )!;
  // Independently evaluated midpoint of original CDC 8.5/9.5 month rows.
  expect(interpolateLMS(source.data, 9)).toEqual([
    -0.14675225, 9.278810061, 0.1127017015,
  ]);
  expect(interpolateLMS(source.data, 9.5)).toEqual([
    -0.1600954, 9.476500305, 0.11218624,
  ]);
});

test("WHO daily medians remain sex-specific for all four metrics", () => {
  // Original daily CSV sex=2, age=547 (2024-01-01 to 2025-07-01).
  for (const [metric, value, posture] of [
    ["weight", 10.225500107, ""],
    ["height", 80.678497314, "recumbent"],
    ["headCircumference", 46.237300873, ""],
    ["bmi", 15.728599548, ""],
  ] as const) {
    const score = growthScore({
      ...input,
      metric,
      value,
      posture,
      sex: "female",
      measuredAt: "2025-07-01T09:00:00Z",
    });
    expect(score).toMatchObject({
      status: "available",
      z: 0,
      percentile: 50,
      ageDays: 547,
    });
    const male = growthScore({
      ...input,
      metric,
      value,
      posture,
      measuredAt: "2025-07-01T09:00:00Z",
    });
    expect(male.status).toBe("available");
    if (male.status === "available") expect(male.z).not.toBe(0);
  }
});

test("WHO tail behavior preserves negative tails, unadjusted height and birthday boundaries", () => {
  expect(growthScore({ ...input, value: 1 })).toMatchObject({
    status: "available",
  });
  const low = growthScore({ ...input, value: 1 });
  if (low.status === "available")
    expect(low.z).toBeCloseTo(-5.850381803872894, 10);
  const height = growthScore({
    ...input,
    metric: "height",
    value: 70,
    posture: "recumbent",
  });
  if (height.status !== "available")
    throw new Error("Expected supported height");
  expect(height.z).toBeCloseTo(
    lmsZScore(70, [1, 49.88420105, 0.0379500017]),
    10,
  );
  expect(
    growthScore({
      ...input,
      dob: "2022-01-01",
      measuredAt: "2023-12-31T09:00:00Z",
    }).status,
  ).toBe("available");
  expect(
    growthScore({
      ...input,
      dob: "2022-01-01",
      measuredAt: "2024-01-01T09:00:00Z",
    }),
  ).toMatchObject({ status: "unavailable", reason: "whoAge" });
  expect(
    growthScore({
      ...input,
      dob: "2024-02-29",
      measuredAt: "2026-02-27T09:00:00Z",
    }),
  ).toMatchObject({ status: "available", ageDays: 729 });
  expect(
    growthScore({
      ...input,
      dob: "2024-02-29",
      measuredAt: "2026-02-28T09:00:00Z",
    }),
  ).toMatchObject({ status: "unavailable", reason: "whoAge" });
});

test("WHO daily source median, Cairo day boundary and source-specific tails", () => {
  expect(growthScore(input)).toMatchObject({
    status: "available",
    z: 0,
    percentile: 50,
    ageDays: 0,
    algorithm: "WHO-Source-Day-v1",
  });
  const next = growthScore({ ...input, measuredAt: "2024-01-01T22:30:00Z" });
  expect(next).toMatchObject({ status: "available", ageDays: 1 });
  if (next.status === "available") expect(next.z).not.toBe(0);
  // Independent Python evaluation of pinned source: SD2=4.4193537941,
  // SD3=5.0306392276; extended score = 3 + (7-SD3)/(SD3-SD2).
  const tail = growthScore({ ...input, value: 7 });
  expect(tail.status).toBe("available");
  if (tail.status === "available") {
    expect(tail.z).toBeCloseTo(6.22167135749374, 10);
    expect(tail.review).toBe(true);
    expect(tail.z).not.toBeCloseTo(
      lmsZScore(7, [0.3486999869, 3.3464000225, 0.1460199952]),
      2,
    );
  }
});

test("refuse missing/estimated inputs, posture mismatch, custom quantiles and unsupported domains", () => {
  for (const patch of [
    { dob: "" },
    { dob: "2024-02-30" },
    { sex: "unknown" },
    { value: NaN },
    { value: 0 },
    { dobEstimated: true },
    { measuredAt: "2023-12-31T00:00:00Z" },
  ])
    expect(growthScore({ ...input, ...patch }).status).toBe("unavailable");
  expect(
    growthScore({ ...input, metric: "height", value: 50, posture: "standing" }),
  ).toMatchObject({ status: "unavailable", reason: "posture" });
  expect(growthScore({ ...input, reference: "custom-one" })).toMatchObject({
    status: "unavailable",
    reason: "custom",
  });
  expect(
    growthScore({ ...input, measuredAt: "2026-01-01T09:00:00Z" }),
  ).toMatchObject({ status: "unavailable", reason: "whoAge" });
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      metric: "headCircumference",
      value: 50,
      measuredAt: "2027-01-01T09:00:00Z",
    }).status,
  ).toBe("unavailable");
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      measuredAt: "2044-01-01T09:00:00Z",
    }).status,
  ).toBe("unavailable");
});

test("CDC uses elapsed days axis for family selection and high BMI limit", () => {
  const cdc = growthScore({
    ...input,
    reference: "cdc",
    measuredAt: "2027-01-01T09:00:00Z",
    value: 14,
  });
  expect(cdc.status).toBe("available");
  if (cdc.status === "available") {
    expect(cdc.ageAxis).toBeCloseTo(1096 / (365.25 / 12), 12);
    expect(cdc.algorithm).toBe("CDC-LMS-Linear-v1");
    expect(cdc.edition).toBe("CDC 2000");
    expect(cdc.sha256).toMatch(/^[a-f0-9]{64}$/);
  }
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      metric: "bmi",
      value: 40,
      measuredAt: "2027-01-01T09:00:00Z",
    }),
  ).toMatchObject({ status: "above95", z: null, percentile: null });
  expect(
    growthScore({ ...input, reference: "cdc", metric: "bmi", value: 17 }),
  ).toMatchObject({ status: "unavailable", reason: "domain" });
  // A second birthday reached in 730 days is 23.98 on CDC's axis: the infant
  // table (to 36 months) scores it, as CDC's program does, without extrapolating
  // the child table below its first knot.
  const infantTable = scoreData.tables.find(
    (t) =>
      t.reference === "cdc" &&
      t.metric === "weight" &&
      t.sex === "male" &&
      "family" in t &&
      t.family === "infant",
  )!;
  const birthday = growthScore({
    ...input,
    reference: "cdc",
    dob: "2022-01-01",
    measuredAt: "2024-01-01T09:00:00Z",
    value: 12.5,
  });
  expect(birthday).toMatchObject({
    status: "available",
    ageDays: 730,
    legacy: true,
    url: infantTable.url,
  });
  if (birthday.status === "available")
    expect(birthday.lms).toEqual(
      interpolateLMS(infantTable.data, 730 / (365.25 / 12)),
    );
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      dob: "2022-01-01",
      measuredAt: "2024-01-02T09:00:00Z",
      value: 12.5,
    }),
  ).toMatchObject({ status: "available", ageDays: 731, legacy: false });
  // CDC BMI begins at 24.0 on its own axis, so it still starts the next day.
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      metric: "bmi",
      dob: "2022-01-01",
      measuredAt: "2024-01-01T09:00:00Z",
      value: 16.5,
    }),
  ).toMatchObject({ status: "unavailable", reason: "domain" });
  expect(
    growthScore({
      ...input,
      reference: "cdc",
      metric: "bmi",
      dob: "2022-01-01",
      measuredAt: "2024-01-02T09:00:00Z",
      value: 16.5,
    }).status,
  ).toBe("available");
});
