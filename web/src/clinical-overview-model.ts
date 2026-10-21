import { parse, type Row } from "./api";

export const vaccinationKinds = [
  "vaccination",
  "vaccination_administration",
  "vaccination_history",
  "vaccination_recommendation",
  "vaccine_plan",
];
export function vaccinationEntries(records: Row[], today: string) {
  const signed = records.filter((record) => record.status === "signed");
  const replaced = new Set(
    signed.map((record) => record.sourceId).filter(Boolean),
  );
  const current = signed.filter((record) => !replaced.has(record.id));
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
  const doses = entries
    .filter((item) => !item.recommendation)
    .sort((a, b) => b.date.localeCompare(a.date));
  const upcoming = entries
    .filter(
      (item) => item.recommendation && item.days !== null && item.days >= 0,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const previous = entries
    .filter(
      (item) => item.recommendation && item.days !== null && item.days < 0,
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const undated = entries.filter(
    (item) => item.recommendation && item.days === null,
  );
  return [doses[0], upcoming[0] || undated[0], previous[0]].filter(
    (item): item is (typeof entries)[number] => !!item,
  );
}
