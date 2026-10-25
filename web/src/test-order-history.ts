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
