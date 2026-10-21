import { parse, type Row } from "./api";
import { hasMeasurementValue } from "./intake-measurements";
import { clinicalVisitTime } from "./clinical-tab-history-model";

export function currentSummaryRecords(rows: Row[], kind: string) {
  const matching = rows.filter((row) => row.kind === kind);
  const replaced = new Set(matching.map((row) => row.sourceId).filter(Boolean));
  return matching
    .filter(
      (row) =>
        ["draft", "signed"].includes(row.status) && !replaced.has(row.id),
    )
    .sort(
      (a, b) =>
        String(b.createdAt || "").localeCompare(String(a.createdAt || "")) ||
        String(b.id).localeCompare(String(a.id)),
    );
}

export function summaryMeasurements(visit?: Row): [string, Row][] {
  return Object.entries(parse(visit?.observations) || {})
    .map(
      ([key, value]) =>
        [
          key,
          value !== null && typeof value === "object" ? value : { value },
        ] as [string, Row],
    )
    .filter(([, observation]) => hasMeasurementValue(observation?.value));
}

export function summaryVisits(rows: Row[], current?: Row) {
  const byId = new Map<string, Row>();
  for (const row of [...rows, ...(current ? [current] : [])]) {
    const previous = byId.get(row.id);
    if (!previous || Number(row.version || 0) >= Number(previous.version || 0))
      byId.set(row.id, row);
  }
  return [...byId.values()].sort(
    (a, b) =>
      clinicalVisitTime(b).localeCompare(clinicalVisitTime(a)) ||
      String(b.id).localeCompare(String(a.id)),
  );
}
