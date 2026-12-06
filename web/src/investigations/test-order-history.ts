import { field, type Row } from "../shared/api";
import { visitDateValue } from "../visits/visit-date";

/** Visit result entry uses earlier visit orders; patient-wide history has no visit filter. */
export function previousVisitTestOrders(
  orders: Row[],
  currentVisitId?: string,
) {
  if (!currentVisitId) return orders;
  return orders.filter((order) => {
    const visitId = field(order, "visitId");
    return (
      typeof visitId === "string" &&
      !!visitId.trim() &&
      visitId !== currentVisitId
    );
  });
}

export function pendingVisitTestGroups(
  orders: Row[],
  currentVisitId?: string,
  pendingSaves: ReadonlySet<string> = new Set(),
) {
  // Tests requested in this visit come first and stay listed once resulted;
  // earlier visits contribute only orders still awaiting a result here.
  const currentOrders = currentVisitId
    ? orders.filter(
        (order) =>
          field(order, "visitId") === currentVisitId &&
          order.status !== "cancelled",
      )
    : [];
  return groupTestOrdersByVisit([
    ...currentOrders,
    ...previousVisitTestOrders(orders, currentVisitId).filter(
      (order) =>
        order.status === "ordered" ||
        (order.status === "resulted" &&
          !!currentVisitId &&
          order.resultVisitId === currentVisitId) ||
        (pendingSaves.has(order.id) && order.status !== "cancelled"),
    ),
  ]);
}

export function groupTestOrdersByVisit(orders: Row[], visits: Row[] = []) {
  const visitsById = new Map(visits.map((visit) => [visit.id, visit]));
  const sortTimes = new Map<string, number>();
  const groups = new Map<
    string,
    { visitId: string; visitDate: string; orders: Row[] }
  >();
  for (const order of orders) {
    const visitId = field(order, "visitId");
    if (!visitId?.trim()) continue;
    const visit = visitsById.get(visitId);
    const visitDate = visitDateValue(visit, field(order, "visitDate"));
    // Display the scheduled day, but retain actual attendance chronology.
    const visitTime =
      visit?.arrivedAt ||
      field(order, "visitTime") ||
      visit?.slotAt ||
      visit?.createdAt ||
      visitDate;
    const sortTime = Date.parse(visitTime);
    if (!sortTimes.has(visitId) && Number.isFinite(sortTime))
      sortTimes.set(visitId, sortTime);
    let group = groups.get(visitId);
    if (!group) {
      group = {
        visitId,
        visitDate,
        orders: [],
      };
      groups.set(visitId, group);
    }
    if (!group.visitDate) group.visitDate = visitDate;
    group.orders.push(order);
  }
  return [...groups.values()].sort(
    (a, b) => (sortTimes.get(b.visitId) || 0) - (sortTimes.get(a.visitId) || 0),
  );
}
