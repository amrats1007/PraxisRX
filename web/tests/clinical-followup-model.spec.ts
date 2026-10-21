import { expect, test } from "@playwright/test";
import {
  previousClinicalVisit,
  vaccinationPreview,
} from "../src/clinical-overview-model";

test("next vaccination selects the nearest pending recommendation rather than a given or overdue dose", () => {
  const row = (id: string, kind: string, body: object) => ({
    id,
    kind,
    status: "saved",
    body,
  });
  const records = [
    row("given", "vaccination_history", {
      vaccineName: "Given",
      administeredDate: "2026-10-20",
    }),
    row("overdue", "vaccination_recommendation", { targetDate: "2026-10-19" }),
    row("later", "vaccination_recommendation", { targetDate: "2026-11-01" }),
    row("next", "vaccination_recommendation", { targetDate: "2026-10-22" }),
  ];
  expect(
    vaccinationPreview(records, "2026-10-21").map((entry) => entry.record.id),
  ).toEqual(["next"]);
  expect(vaccinationPreview(records.slice(0, 2), "2026-10-21")).toEqual([]);
});

test("today's vaccine is next and a completed recommendation is not offered again", () => {
  const plan = {
    id: "today",
    status: "saved",
    kind: "vaccination_recommendation",
    body: { targetDate: "2026-10-21" },
  };
  expect(vaccinationPreview([plan], "2026-10-21")[0].days).toBe(0);
  expect(
    vaccinationPreview(
      [
        plan,
        {
          id: "given",
          status: "saved",
          kind: "vaccination",
          body: { doctorOrderId: "today" },
        },
      ],
      "2026-10-21",
    ),
  ).toEqual([]);
});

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
