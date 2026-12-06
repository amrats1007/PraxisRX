import { expect, test } from "@playwright/test";
import { previousClinicalVisit } from "../src/clinical/clinical-overview-model";

test("previous visit uses attendance instants and keeps same-day visits distinct", () => {
  const current = { id: "current", arrivedAt: "2026-10-21T10:00:00+03:00" };
  expect(
    previousClinicalVisit(
      [
        current,
        {
          id: "older",
          arrivedAt: "2026-10-20T20:00:00Z",
          createdAt: "2026-10-22T00:00:00Z",
        },
        {
          id: "previous",
          arrivedAt: "2026-10-21T06:00:00Z",
          createdAt: "2026-10-20T00:00:00Z",
        },
        { id: "future", arrivedAt: "2026-10-21T08:00:00Z" },
        {
          id: "cancelled",
          arrivedAt: "2026-10-21T06:30:00Z",
          status: "cancelled",
        },
      ],
      current,
    )?.id,
  ).toBe("previous");
  expect(previousClinicalVisit([{ id: "undated" }], current)).toBeUndefined();
  expect(
    previousClinicalVisit([{ id: "older", arrivedAt: "2026-10-20" }], {
      id: "unknown",
    }),
  ).toBeUndefined();
});
