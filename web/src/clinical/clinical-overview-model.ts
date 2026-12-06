import { type Row } from "../shared/api";

export const vaccinationKinds = [
  "vaccination",
  "vaccination_administration",
  "vaccination_history",
];
/** Dates identify the preceding visit, never the most recently entered order. */
export function previousClinicalVisit(visits: Row[], current?: Row) {
  const time = (visit: Row) =>
    Date.parse(visit.arrivedAt || visit.slotAt || visit.createdAt || "");
  if (!current || !Number.isFinite(time(current))) return undefined;
  return visits
    .filter(
      (visit) =>
        visit.id !== current.id &&
        !["cancelled", "no_show"].includes(visit.status) &&
        Number.isFinite(time(visit)) &&
        time(visit) < time(current),
    )
    .sort(
      (a, b) => time(b) - time(a) || String(b.id).localeCompare(String(a.id)),
    )[0];
}
