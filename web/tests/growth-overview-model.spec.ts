import { test, expect } from "@playwright/test";
import type { Row } from "../src/shared/api";
import { growthAgeText, growthOverview } from "../src/growth/growth-overview-model";

const dob = "2024-01-01";
const visit = (id: string, observations: Row, extra: Row = {}): Row => ({
  id,
  version: 1,
  status: "completed",
  observations,
  ...extra,
});
const weight = (value: number, measuredAt: string) => ({
  value,
  unit: "kg",
  measuredAt,
});

test("selected historical measurements compare only with strictly earlier saved measurements", () => {
  const current = visit("selected", {
    weight: weight(11.25, "2025-03-01T08:00:00Z"),
  });
  const result = growthOverview(
    [
      visit("future", { weight: weight(14, "2025-04-01T08:00:00Z") }),
      current,
      visit("prior", { weight: weight(10, "2025-02-01T08:00:00Z") }),
      visit("same-time", {
        weight: weight(99, "2025-03-01T10:00:00+02:00"),
      }),
    ],
    dob,
    current,
  ).find((item) => item.metric === "weight")!;
  expect(result.current).toMatchObject({ visitId: "selected", value: 11.25 });
  expect(result.previous).toMatchObject({ visitId: "prior", value: 10 });
  expect(result.difference).toBe(1.25);
  expect(result.elapsedDays).toBe(28);
});

test("a missing selected-visit measurement stays empty instead of borrowing another visit", () => {
  const current = visit("selected", {});
  const result = growthOverview(
    [visit("prior", { weight: weight(10, "2025-02-01T08:00:00Z") })],
    dob,
    current,
  ).find((item) => item.metric === "weight")!;
  expect(result.current).toBeUndefined();
  expect(result.previous).toBeUndefined();
  expect(result.difference).toBeNull();
  expect(result.elapsedDays).toBeNull();
  expect(result.unavailable).toBe(false);
});

test("a saved selected-visit measurement excluded from chart points is unavailable rather than missing", () => {
  for (const observation of [
    { value: 20, unit: "lb", measuredAt: "2025-03-01T08:00:00Z" },
    { value: "not numeric", unit: "kg", measuredAt: "2025-03-01T08:00:00Z" },
    { value: -1, unit: "kg", measuredAt: "2025-03-01T08:00:00Z" },
    { value: 20, unit: "kg", measuredAt: "invalid" },
  ]) {
    const selected = visit("selected", { weight: observation });
    const item = growthOverview(
      [visit("prior", { weight: weight(10, "2025-02-01T08:00:00Z") })],
      dob,
      selected,
    ).find((entry) => entry.metric === "weight")!;
    expect(item.current).toBeUndefined();
    expect(item.unavailable).toBe(true);
    expect(item.previous).toBeUndefined();
    expect(item.difference).toBeNull();
  }
});

test("unavailable state follows the latest selected-visit revision while patient-file mode keeps latest valid values", () => {
  const selected = visit("selected", {
    weight: { value: 20, unit: "lb", measuredAt: "2025-03-01T08:00:00Z" },
  });
  const removed = visit("selected", {}, { version: 2 });
  const missing = growthOverview([removed], dob, selected).find(
    (entry) => entry.metric === "weight",
  )!;
  expect(missing.current).toBeUndefined();
  expect(missing.unavailable).toBe(false);
  const prior = visit("prior", {
    weight: weight(10, "2025-02-01T08:00:00Z"),
  });
  const latestValid = growthOverview([prior, selected], dob).find(
    (entry) => entry.metric === "weight",
  )!;
  expect(latestValid.current?.value).toBe(10);
  expect(latestValid.unavailable).toBe(false);
});

test("patient-file overview uses the latest valid saved revision for each measurement", () => {
  const revisions = [
    visit("latest", { weight: weight(11, "2025-03-01T08:00:00Z") }),
    visit(
      "latest",
      { weight: weight(12, "2025-03-01T08:00:00Z") },
      { version: 2 },
    ),
    visit("prior", { weight: weight(10, "2025-02-01T08:00:00Z") }),
    visit(
      "cancelled",
      { weight: weight(50, "2025-05-01T08:00:00Z") },
      {
        status: "cancelled",
      },
    ),
    visit("wrong-unit", {
      weight: { value: 50, unit: "lb", measuredAt: "2025-05-01T08:00:00Z" },
    }),
  ];
  const original = JSON.stringify(revisions);
  const result = growthOverview(revisions, dob);
  const item = result.find((entry) => entry.metric === "weight")!;
  expect(item.current).toMatchObject({ visitId: "latest", value: 12 });
  expect(item.previous).toMatchObject({ visitId: "prior", value: 10 });
  expect(item.difference).toBe(2);
  expect(
    result.find((entry) => entry.metric === "height")?.current,
  ).toBeUndefined();
  expect(JSON.stringify(revisions)).toBe(original);
});

test("height comparisons use the recorded posture and skip later or incompatible readings", () => {
  const height = (value: number, measuredAt: string, posture?: string) => ({
    value,
    unit: "cm",
    measuredAt,
    ...(posture ? { posture } : {}),
  });
  const current = visit("selected", {
    height: height(82, "2025-03-01T08:00:00Z", "standing"),
  });
  const result = growthOverview(
    [
      visit("same-posture", {
        height: height(80, "2025-01-01T08:00:00Z", "standing"),
      }),
      visit("lying", {
        height: height(81, "2025-02-01T08:00:00Z", "recumbent"),
      }),
      visit("unknown", { height: height(83, "2025-02-28T08:00:00Z") }),
      visit("future", {
        height: height(85, "2025-04-01T08:00:00Z", "standing"),
      }),
    ],
    dob,
    current,
  ).find((item) => item.metric === "height")!;
  expect(result.previous?.visitId).toBe("same-posture");
  expect(result.difference).toBe(2);
  expect(result.elapsedDays).toBe(59);
  const unknown = visit("unknown-current", {
    height: height(84, "2025-04-01T08:00:00Z"),
  });
  const unknownResult = growthOverview([current], dob, unknown).find(
    (item) => item.metric === "height",
  )!;
  expect(unknownResult.current?.posture).toBe("");
  expect(unknownResult.previous).toBeUndefined();
  expect(unknownResult.difference).toBeNull();
});

test("overview shows saved BMI without deriving a value from weight and height", () => {
  const current = visit("selected", {
    weight: weight(12, "2025-03-01T08:00:00Z"),
    height: {
      value: 80,
      unit: "cm",
      measuredAt: "2025-03-01T08:00:00Z",
      posture: "recumbent",
    },
  });
  expect(
    growthOverview([], dob, current).find((item) => item.metric === "bmi")
      ?.current,
  ).toBeUndefined();
  const saved = visit("saved", {
    bmi: { value: 16.7, unit: "kg/m²", measuredAt: "2025-03-01T08:00:00Z" },
  });
  expect(
    growthOverview([current], dob, saved).find((item) => item.metric === "bmi")
      ?.current?.value,
  ).toBe(16.7);
});

test("elapsed days follow Cairo calendar dates and comparisons use actual instants", () => {
  const current = visit("selected", {
    weight: weight(10.2, "2025-03-01T22:30:00Z"),
  });
  const result = growthOverview(
    [
      visit("prior", { weight: weight(10, "2025-03-01T21:30:00Z") }),
      visit("later-offset", {
        weight: weight(99, "2025-03-01T22:45:00+00:00"),
      }),
    ],
    dob,
    current,
  ).find((item) => item.metric === "weight")!;
  expect(result.previous?.visitId).toBe("prior");
  expect(result.difference).toBeCloseTo(0.2, 10);
  expect(result.elapsedDays).toBe(1);
});

test("measurement ages identify months and avoid long decimal precision", () => {
  expect(growthAgeText(18, "en")).toBe("18 months");
  expect(growthAgeText(18.6666667, "en")).toBe("18.7 months");
  expect(growthAgeText(18.6666667, "ar")).toBe("18.7 شهر");
  expect(growthAgeText(1, "en")).toBe("1 month");
});

test("measurement ages use Arabic plural forms and years from age two", () => {
  for (const [age, ar, en] of [
    [0, "0 شهر", "0 months"],
    [1, "شهر واحد", "1 month"],
    [2, "شهران", "2 months"],
    [5, "5 أشهر", "5 months"],
    [5.4, "5.4 شهر", "5.4 months"],
    [11, "11 شهر", "11 months"],
    [23.94, "23.9 شهر", "23.9 months"],
    [24, "سنتان", "2 years"],
    [30.5, "سنتان و6 أشهر", "2 years 6 months"],
    [37, "3 سنوات وشهر واحد", "3 years 1 month"],
    [120.3, "10 سنوات", "10 years"],
    [131.99, "10 سنوات و11 شهر", "10 years 11 months"],
    [12 * 11 + 2, "11 سنة وشهران", "11 years 2 months"],
  ] as const) {
    expect(growthAgeText(age, "ar")).toBe(ar);
    expect(growthAgeText(age, "en")).toBe(en);
  }
});
