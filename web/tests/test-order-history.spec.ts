import { expect, test } from "@playwright/test";
import { pendingVisitTestGroups } from "../src/test-order-history";

test("visit results keep saved orders only in the visit where their results were captured", () => {
  const orders = [
    { id: "pending", visitId: "old", status: "ordered" },
    {
      id: "saved-here",
      visitId: "old",
      status: "resulted",
      resultVisitId: "current",
    },
    {
      id: "saved-before",
      visitId: "old",
      status: "resulted",
      resultVisitId: "earlier",
    },
    { id: "legacy", visitId: "old", status: "resulted" },
    {
      id: "cancelled",
      visitId: "old",
      status: "cancelled",
      resultVisitId: "current",
    },
    { id: "current-request", visitId: "current", status: "ordered" },
    { id: "unlinked", status: "ordered" },
  ];
  expect(
    pendingVisitTestGroups(orders, "current")[0].orders.map((row) => row.id),
  ).toEqual(["pending", "saved-here"]);
  expect(
    pendingVisitTestGroups(orders, "next")[0].orders.map((row) => row.id),
  ).toEqual(["pending"]);
  expect(
    pendingVisitTestGroups(orders, "next")[1].orders.map((row) => row.id),
  ).toEqual(["current-request"]);
});
