import { expect, test } from "@playwright/test";
import {
  groupTestOrdersByVisit,
  pendingVisitTestGroups,
} from "../src/investigations/test-order-history";
import { clinicalHistoryEntries } from "../src/clinical/clinical-tab-history-model";
import { fileDate } from "../src/patients/patient-file-date";

test("test result visit headings agree with history strips across midnight and late registration", () => {
  const visits = [
    {
      id: "booked",
      bookingDay: "2026-11-01",
      slotAt: "2026-11-01T18:00:00Z",
      arrivedAt: "2026-11-02T00:15:00+02:00",
    },
    {
      id: "direct",
      slotAt: "2026-10-30T23:50:00+03:00",
      arrivedAt: "2026-10-31T00:15:00+02:00",
    },
  ];
  const orders = visits.map((visit) => ({
    id: `order-${visit.id}`,
    visitId: visit.id,
    visitDate: visit.arrivedAt,
    createdAt: "2026-11-03T09:00:00Z",
  }));
  const groups = groupTestOrdersByVisit(orders, visits);
  const strips = clinicalHistoryEntries({
    tab: "test",
    currentVisit: { id: "current", arrivedAt: "2026-11-05T09:00:00Z" },
    visits,
    orders,
  });
  for (const [id, expected] of [
    ["booked", "01/11/2026"],
    ["direct", "30/10/2026"],
  ]) {
    expect(
      fileDate(groups.find((group) => group.visitId === id)!.visitDate),
    ).toBe(expected);
    expect(fileDate(strips.find((entry) => entry.visitId === id)!.date)).toBe(
      expected,
    );
  }
});

test("canonical projected visit date takes precedence over partial arrival metadata", () => {
  const [group] = groupTestOrdersByVisit(
    [{ id: "order", visitId: "booked", visitDate: "2026-11-01" }],
    [{ id: "booked", arrivedAt: "2026-11-02T00:15:00+02:00" }],
  );
  expect(fileDate(group.visitDate)).toBe("01/11/2026");
});

test("test groups keep actual attendance order when visits share their booked day", () => {
  const orders = [
    {
      id: "first",
      visitId: "earlier",
      visitDate: "2026-11-01",
      visitTime: "2026-11-01T23:30:00+02:00",
    },
    {
      id: "second",
      visitId: "later",
      visitDate: "2026-11-01",
      visitTime: "2026-11-02T00:15:00+02:00",
    },
  ];
  const visits = orders.map((order) => ({
    id: order.visitId,
    bookingDay: "2026-11-01",
    arrivedAt: order.visitTime,
  }));
  for (const metadata of [[], visits]) {
    const groups = groupTestOrdersByVisit(orders, metadata);
    expect(groups.map((group) => group.visitId)).toEqual(["later", "earlier"]);
    expect(groups.map((group) => fileDate(group.visitDate))).toEqual([
      "01/11/2026",
      "01/11/2026",
    ]);
  }
});

test("visit results list this visit's orders and keep earlier saved orders only where captured", () => {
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
    { id: "current-saved", visitId: "current", status: "resulted" },
    { id: "current-cancelled", visitId: "current", status: "cancelled" },
    { id: "unlinked", status: "ordered" },
  ];
  expect(
    pendingVisitTestGroups(orders, "current").map((group) =>
      group.orders.map((row) => row.id),
    ),
  ).toEqual([
    ["current-request", "current-saved"],
    ["pending", "saved-here"],
  ]);
  expect(
    pendingVisitTestGroups(orders, "next")[0].orders.map((row) => row.id),
  ).toEqual(["pending"]);
  expect(
    pendingVisitTestGroups(orders, "next")[1].orders.map((row) => row.id),
  ).toEqual(["current-request"]);
});
