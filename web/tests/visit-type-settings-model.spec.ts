import { expect, test } from "@playwright/test";
import {
  scheduleWithoutVisitType,
  scheduleWithVisitType,
  visitTypeDraft,
  visitTypeValue,
} from "../src/visits/visit-type-settings-model";

const type = {
  id: "consult",
  nameAr: "كشف",
  nameEn: "Consultation",
  durationMinutes: 15,
  urgentDurationMinutes: 15,
  priceMinor: 27555,
  urgentPriceMinor: 0,
  enabled: true,
  doctorFollowup: true,
  requiredFields: ["weight"],
  imported: { keep: true },
};

test("visit type drafts retain exact cents, zero urgent prices and hidden metadata", () => {
  const draft = visitTypeDraft(type);
  expect(draft.price).toBe("275.55");
  expect(draft.urgentPrice).toBe("0.00");
  expect(
    visitTypeValue(
      { ...draft, nameEn: "  Review  ", price: "0.29", urgentPrice: ".5" },
      "en",
    ),
  ).toEqual({
    ...type,
    nameEn: "Review",
    priceMinor: 29,
    urgentPriceMinor: 50,
  });
  expect(type.priceMinor).toBe(27555);
});

for (const price of [
  "",
  "-1",
  "NaN",
  "Infinity",
  "1e3",
  "10.005",
  "9007199254740991",
])
  test(`visit type fee rejects ${JSON.stringify(price)}`, () => {
    expect(() =>
      visitTypeValue({ ...visitTypeDraft(type), price }, "en"),
    ).toThrow();
  });

for (const durationMinutes of ["", "4", "241", "15.5", "Infinity"])
  test(`visit type duration rejects ${JSON.stringify(durationMinutes)}`, () => {
    expect(() =>
      visitTypeValue({ ...visitTypeDraft(type), durationMinutes }, "en"),
    ).toThrow();
  });

test("editing one visit type leaves all sibling configuration untouched", () => {
  const sibling = { ...type, id: "review", retained: [1, 2] };
  const schedule = {
    visitTypes: [type, sibling],
    weeklyHours: [{ day: 0 }],
    retained: { keep: true },
    dailyLimits: [{ day: 0, normal: 9 }],
  };
  expect(scheduleWithVisitType(schedule, { ...type, priceMinor: 0 })).toEqual({
    ...schedule,
    visitTypes: [{ ...type, priceMinor: 0 }, sibling],
  });
});

test("deleting one visit type removes only its linked capacity entries", () => {
  const schedule = {
    visitTypes: [type, { ...type, id: "review" }],
    retained: { keep: true },
    dailyLimits: [
      {
        day: 0,
        normal: 10,
        retained: true,
        visitTypes: [
          { visitType: "consult", urgent: 2 },
          { visitType: "review", normal: 4, extra: true },
        ],
      },
      { day: 1, urgent: 0 },
    ],
    portalLimits: {
      daily: 8,
      total: 20,
      extra: true,
      visitTypes: [
        { visitType: "consult", daily: 1 },
        { visitType: "review", daily: 3 },
      ],
    },
  };
  expect(scheduleWithoutVisitType(schedule, "consult")).toEqual({
    ...schedule,
    visitTypes: [{ ...type, id: "review" }],
    dailyLimits: [
      {
        ...schedule.dailyLimits[0],
        visitTypes: [{ visitType: "review", normal: 4, extra: true }],
      },
      schedule.dailyLimits[1],
    ],
    portalLimits: {
      ...schedule.portalLimits,
      visitTypes: [{ visitType: "review", daily: 3 }],
    },
  });
  expect(schedule.visitTypes).toHaveLength(2);
});
