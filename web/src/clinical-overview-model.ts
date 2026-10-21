import { parse, type Row } from "./api";

export const vaccinationKinds = [
  "vaccination",
  "vaccination_administration",
  "vaccination_history",
  "vaccination_recommendation",
  "vaccine_plan",
];
export function vaccinationEntries(records: Row[], today: string) {
  const saved = records.filter((record) => record.status === "saved");
  const replaced = new Set(
    saved.map((record) => record.sourceId).filter(Boolean),
  );
  const current = saved.filter((record) => !replaced.has(record.id));
  const administeredOrders = new Set(
    current
      .filter((record) => record.kind === "vaccination")
      .map((record) => parse(record.body)?.doctorOrderId)
      .filter(Boolean),
  );
  return current
    .filter((record) => !administeredOrders.has(record.id))
    .map((record) => {
      const body = parse(record.body) || {};
      const recommendation = [
        "vaccination_recommendation",
        "vaccine_plan",
      ].includes(record.kind);
      const target = recommendation
        ? body.targetDate || body.date
        : body.administeredDate || body.administeredAt;
      const date = typeof target === "string" ? target.slice(0, 10) : "";
      const valid =
        /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date));
      const days = valid
        ? Math.round(
            (Date.parse(date + "T12:00:00Z") -
              Date.parse(today + "T12:00:00Z")) /
              86400000,
          )
        : null;
      return {
        record,
        body,
        recommendation,
        name: String(
          body.vaccineName ||
            body.productName ||
            record.productName ||
            body.name ||
            "",
        ),
        date: valid ? date : "",
        days,
      };
    });
}
export function vaccinationPreview(records: Row[], today: string) {
  const entries = vaccinationEntries(records, today);
  const upcoming = entries
    .filter(
      (item) => item.recommendation && item.days !== null && item.days >= 0,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const undated = entries.filter(
    (item) => item.recommendation && item.days === null,
  );
  return [upcoming[0] || undated[0]].filter(
    (item): item is (typeof entries)[number] => !!item,
  );
}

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
