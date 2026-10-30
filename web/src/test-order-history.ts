import { field, type Row } from "./api";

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
  return groupTestOrdersByVisit(
    previousVisitTestOrders(orders, currentVisitId).filter(
      (order) =>
        order.status === "ordered" ||
        (order.status === "resulted" &&
          !!currentVisitId &&
          order.resultVisitId === currentVisitId) ||
        (pendingSaves.has(order.id) && order.status !== "cancelled"),
    ),
  );
}

export function groupTestOrdersByVisit(orders: Row[], visits: Row[] = []) {
  const visitsById = new Map(visits.map((visit) => [visit.id, visit]));
  const groups = new Map<
    string,
    { visitId: string; visitDate: string; orders: Row[] }
  >();
  for (const order of orders) {
    const visitId = field(order, "visitId");
    if (!visitId?.trim()) continue;
    const visit = visitsById.get(visitId);
    const visitDate =
      field(order, "visitDate") || visit?.arrivedAt || visit?.createdAt || "";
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
    (a, b) => (Date.parse(b.visitDate) || 0) - (Date.parse(a.visitDate) || 0),
  );
}
