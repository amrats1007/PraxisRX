import { expect, test } from "@playwright/test";
import { scheduleWithDailyCapacity } from "../src/scheduling/daily-capacity-settings-model";

const schedule = {
  weeklyHours: [{ day: 0, opens: "09:00", closes: "17:00" }],
  visitTypes: [{ id: "consult" }, { id: "disabled", enabled: false }],
  portalLimits: { daily: 4 },
  retained: true,
  dailyLimits: [
    {
      day: 0,
      normal: 12,
      urgent: 2,
      extra: { keep: true },
      visitTypes: [
        { visitType: "consult", normal: 5, urgent: 1, extra: "keep" },
        { visitType: "disabled", urgent: 0 },
      ],
    },
    { day: 5, normal: 3, extra: "closed day" },
  ],
};

test("saving one day preserves sibling settings, days and nested limit metadata", () => {
  const before = structuredClone(schedule);
  expect(
    scheduleWithDailyCapacity(
      schedule,
      {
        day: 0,
        normal: "14",
        urgent: "0",
        visitTypes: [
          { visitType: "consult", normal: "6", urgent: "" },
          { visitType: "disabled", normal: "", urgent: "0" },
        ],
      },
      "en",
    ),
  ).toEqual({
    ...schedule,
    dailyLimits: [
      {
        ...schedule.dailyLimits[0],
        normal: 14,
        urgent: 0,
        visitTypes: [
          { visitType: "consult", normal: 6, extra: "keep" },
          { visitType: "disabled", urgent: 0 },
        ],
      },
      schedule.dailyLimits[1],
    ],
  });
  expect(schedule).toEqual(before);
});

test("clearing one day's limits removes only its limits, with no synthetic limits on other days", () => {
  const value = {
    ...schedule,
    dailyLimits: [{ day: 0, normal: 2 }, schedule.dailyLimits[1]],
  };
  expect(
    scheduleWithDailyCapacity(
      value,
      { day: 0, normal: "", urgent: " ", visitTypes: [] },
      "en",
    ),
  ).toEqual({ ...value, dailyLimits: [schedule.dailyLimits[1]] });
  expect(
    scheduleWithDailyCapacity(
      { ...value, dailyLimits: [] },
      { day: 1, normal: "", urgent: "", visitTypes: [] },
      "en",
    ).dailyLimits,
  ).toEqual([]);
});

test("updating a day retains type rows omitted from the draft and adds a zero limit", () => {
  const updated = scheduleWithDailyCapacity(
    schedule,
    { day: 0, normal: "", urgent: "", visitTypes: [] },
    "en",
  );
  expect(updated.dailyLimits[0]).toEqual({
    day: 0,
    extra: { keep: true },
    visitTypes: schedule.dailyLimits[0].visitTypes,
  });
  expect(
    scheduleWithDailyCapacity(
      schedule,
      { day: 1, normal: "0", urgent: "", visitTypes: [] },
      "en",
    ).dailyLimits,
  ).toContainEqual({ day: 1, normal: 0 });
});

for (const value of ["-1", "1.5", "NaN", "Infinity", "9007199254740992"]) {
  test(`rejects invalid daily and per-type limits: ${value}`, () => {
    expect(() =>
      scheduleWithDailyCapacity(
        schedule,
        { day: 0, normal: value, urgent: "", visitTypes: [] },
        "en",
      ),
    ).toThrow(/whole/);
    expect(() =>
      scheduleWithDailyCapacity(
        schedule,
        {
          day: 0,
          normal: "",
          urgent: "",
          visitTypes: [{ visitType: "consult", normal: "", urgent: value }],
        },
        "ar",
      ),
    ).toThrow(/صحيح/);
  });
}
