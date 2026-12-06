import type { Row } from "../shared/api";

export type CollectionVisit = Row & {
  id: string;
  scopeId: string;
  patientId: string;
  patientName: string;
  patientNumber: string;
  arrivedAt: string;
  visitType: string;
  status: string;
  feeKnown: boolean;
  feeMinor: number;
  paidMinor: number;
  unpaidMinor: number;
  refundedMinor: number;
  netMinor: number;
  paymentStatus: string;
  paymentMethod: string;
  paymentBasis: string;
};
export type CollectionReport = {
  visitTypes?: Row[];
  from: string;
  to: string;
  asOf: string;
  visits: CollectionVisit[];
  refunds: Row[];
  movements: Row[];
  movementSummary: Row;
  sourceEventSequence: number;
};
export type CollectionFilters = {
  search: string;
  type: string;
  status: string;
  method: string;
};
export const collectionSum = (rows: Row[], key: string) =>
  rows.reduce((total, row) => total + Number(row[key] || 0), 0);
export function collectionTotals(rows: CollectionVisit[]) {
  const total: Row = {
    visitCount: rows.length,
    patientCount: new Set(rows.map((r) => r.patientId)).size,
  };
  for (const key of [
    "feeMinor",
    "paidMinor",
    "unpaidMinor",
    "refundedMinor",
    "netMinor",
  ])
    total[key] = collectionSum(rows, key);
  total.paidCount = rows.filter((r) => r.paidMinor > 0).length;
  total.unpaidCount = rows.filter((r) => r.unpaidMinor > 0).length;
  total.refundedCount = rows.filter((r) => r.refundedMinor > 0).length;
  total.unknownCount = rows.filter((r) => !r.feeKnown).length;
  return total;
}
export function collectionFilter(
  rows: Row[],
  filter: CollectionFilters,
  _movements = false,
) {
  const normalize = (v: string) =>
    v
      .normalize("NFKC")
      .toLocaleLowerCase()
      .replace(/[أإآٱ]/g, "ا")
      .replace(/[\p{M}\u0640]/gu, "")
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
      .replace(/\s+/g, " ")
      .trim();
  const search = normalize(filter.search);
  return rows.filter(
    (r) =>
      (!search ||
        normalize(r.patientName + " " + r.patientNumber).includes(search)) &&
      (!filter.type || r.visitType === filter.type) &&
      (!filter.status || r.status === filter.status) &&
      (!filter.method || r.paymentMethod === filter.method),
  );
}
export function collectionPeriod(
  which: string,
  today: string,
): [string, string] {
  const date = new Date(today + "T12:00:00Z"),
    asDay = (value: Date) => value.toISOString().slice(0, 10);
  if (which === "yesterday") {
    date.setUTCDate(date.getUTCDate() - 1);
    return [asDay(date), asDay(date)];
  }
  if (which === "week") date.setUTCDate(date.getUTCDate() - 6);
  if (which === "month") date.setUTCDate(1);
  return [asDay(date), today];
}
export function collectionPeriodValid(from: string, to: string) {
  const left = Date.parse(from),
    right = Date.parse(to);
  return (
    !!from &&
    !!to &&
    Number.isFinite(left) &&
    Number.isFinite(right) &&
    left <= right &&
    right - left <= 366 * 86400000
  );
}
