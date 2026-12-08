import { type Row } from "../shared/api";
import { resultText } from "../investigations/result-content";

export type PatientTestStatus = "saved" | "awaiting" | "guardian";

/** One test of the patient, requested by the doctor or captured externally. */
export type PatientTest = {
  id: string;
  source: "requested" | "external";
  name: string;
  category: string;
  /** Requested tests: the requesting visit's day. External: the test day. */
  date: string;
  status: PatientTestStatus;
  /** The saved result, or the guardian's while the test awaits one. */
  result: string;
  fileCount: number;
  row: Row;
};

const text = (value: unknown) => String(value ?? "").trim();

export function patientTests(orders: Row[], external: Row[]): PatientTest[] {
  const requested = orders
    .filter(
      (order) =>
        !order.restricted &&
        (order.status === "ordered" || order.status === "resulted"),
    )
    .map((order): PatientTest => {
      const saved = order.status === "resulted";
      const guardianFiles = Array.isArray(order.guardianResultAttachments)
        ? order.guardianResultAttachments.length
        : 0;
      const guardian =
        !saved && (!!text(order.guardianReportedResult) || guardianFiles > 0);
      return {
        id: "requested:" + order.id,
        source: "requested",
        name: text(order.name),
        category: text(order.category) || "other",
        date: text(order.visitDate || order.createdAt),
        status: saved ? "saved" : guardian ? "guardian" : "awaiting",
        result: saved
          ? text(resultText(order.result))
          : text(order.guardianReportedResult),
        fileCount: saved ? 0 : guardianFiles,
        row: order,
      };
    });
  const captured = external
    .filter((result) => !result.restricted && result.status !== "superseded")
    .map((result): PatientTest => ({
      id: "external:" + result.id,
      source: "external",
      name: text(result.name),
      category: text(result.category) || "other",
      date: text(result.testDate || result.createdAt),
      status: "saved",
      result: text(resultText(result.result)),
      fileCount: Array.isArray(result.attachmentIds)
        ? result.attachmentIds.length
        : 0,
      row: result,
    }));
  // Newest first; same-day tests keep their recorded order.
  return [...requested, ...captured].sort(
    (a, b) =>
      b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)) ||
      text(b.row.createdAt).localeCompare(text(a.row.createdAt)) ||
      a.id.localeCompare(b.id),
  );
}

export function patientTestStatusLabel(status: PatientTestStatus, ar: boolean) {
  const labels: Record<PatientTestStatus, [string, string]> = {
    saved: ["نتيجة محفوظة", "Saved Result"],
    awaiting: ["بانتظار النتيجة", "Awaiting Result"],
    guardian: ["أرسلها ولي الأمر", "Sent by Guardian"],
  };
  return labels[status][ar ? 0 : 1];
}

export type PatientTestPeriod = "all" | "1" | "3" | "6" | "12";

export const patientTestPeriods: PatientTestPeriod[] = [
  "all",
  "1",
  "3",
  "6",
  "12",
];

export function patientTestPeriodLabel(period: PatientTestPeriod, ar: boolean) {
  if (period === "all") return ar ? "كل التواريخ" : "All Dates";
  const months = Number(period);
  if (months === 12) return ar ? "آخر سنة" : "Last Year";
  if (ar)
    return months === 1
      ? "آخر شهر"
      : months === 3
        ? "آخر 3 شهور"
        : `آخر ${months} شهور`;
  return months === 1 ? "Last Month" : `Last ${months} Months`;
}

/** The first day (YYYY-MM-DD) a period covers, counted back from today. */
export function patientTestPeriodStart(
  period: PatientTestPeriod,
  today: string,
) {
  if (period === "all" || !/^\d{4}-\d{2}-\d{2}/.test(today)) return "";
  const [year, month, day] = today.slice(0, 10).split("-").map(Number);
  // Clamp to the target month's length: three months before 31 May is 28/29 Feb.
  const target = new Date(Date.UTC(year, month - 1 - Number(period), 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export type PatientTestFilters = {
  source: "all" | PatientTest["source"];
  /** First day included (YYYY-MM-DD); empty for any date. */
  from: string;
  category: string;
  status: "all" | PatientTestStatus;
  search: string;
};

export function filterPatientTests(
  tests: PatientTest[],
  filters: PatientTestFilters,
) {
  return tests.filter(
    (test) =>
      (filters.source === "all" || test.source === filters.source) &&
      (!filters.from || test.date.slice(0, 10) >= filters.from) &&
      (filters.category === "all" || test.category === filters.category) &&
      (filters.status === "all" || test.status === filters.status) &&
      matchesPatientTest(test, filters.search),
  );
}

export function matchesPatientTest(test: PatientTest, search: string) {
  const query = search.trim().toLocaleLowerCase();
  return (
    !query ||
    test.name.toLocaleLowerCase().includes(query) ||
    test.result.toLocaleLowerCase().includes(query)
  );
}
