import type { Row } from "../shared/api";

export type ReportView = "visits" | "queue" | "clinical";
export type ReportPeriod = { from: string; to: string };
export type ReportPreset = "today" | "yesterday" | "week" | "month" | "30days";
export const reportPresets: [ReportPreset, string, string][] = [
  ["today", "اليوم", "Today"],
  ["yesterday", "أمس", "Yesterday"],
  ["week", "هذا الأسبوع", "This Week"],
  ["month", "هذا الشهر", "This Month"],
  ["30days", "آخر 30 يومًا", "Last 30 Days"],
];

export function reportToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (name: string) =>
    parts.find((part) => part.type === name)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function reportDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const instant = new Date(value + "T12:00:00Z");
  return Number.isFinite(instant.getTime()) &&
    instant.toISOString().slice(0, 10) === value
    ? instant
    : null;
}

export function reportPeriodError(period: ReportPeriod) {
  const from = reportDay(period.from),
    to = reportDay(period.to);
  if (!from || !to) return "missing";
  if (to < from) return "order";
  if ((to.getTime() - from.getTime()) / 86400000 > 365) return "range";
  return null;
}

export function reportPresetPeriod(
  preset: ReportPreset,
  today: string,
): ReportPeriod {
  const date = reportDay(today)!;
  const shift = (days: number) => {
    const result = new Date(date);
    result.setUTCDate(result.getUTCDate() + days);
    return result.toISOString().slice(0, 10);
  };
  if (preset === "yesterday") return { from: shift(-1), to: shift(-1) };
  if (preset === "week")
    return { from: shift(-((date.getUTCDay() + 1) % 7)), to: today };
  if (preset === "month") return { from: today.slice(0, 7) + "-01", to: today };
  if (preset === "30days") return { from: shift(-29), to: today };
  return { from: today, to: today };
}

export const reportSearchText = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .toLocaleLowerCase()
    .trim();

export function reportNumber(value: unknown, ar: boolean, places = 0) {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
        maximumFractionDigits: places,
      }).format(value)
    : "—";
}

export function reportDiagnosisLabel(row: Row, ar: boolean) {
  return (
    row[ar ? "labelAr" : "labelEn"] ||
    row.label ||
    row.labelAr ||
    row.labelEn ||
    "—"
  );
}

export function reportStageLabel(value: string, ar: boolean) {
  const labels: Record<string, [string, string]> = {
    provisional: ["مبدئي", "Provisional"],
    final: ["نهائي", "Final"],
    assessment: ["تقييم", "Assessment"],
    saved: ["محفوظ", "Saved"],
  };
  return labels[value]?.[ar ? 0 : 1] || value || "—";
}

export function reportStatusLabel(
  value: string,
  ar: boolean,
  fallback = value,
) {
  const labels: Record<string, [string, string]> = {
    arrived: ["حضر", "Arrived"],
    scheduled: ["محجوز", "Scheduled"],
    waiting: ["ينتظر", "Waiting"],
    in_room: ["في غرفة الكشف", "In Consultation"],
    post_consultation: ["بعد الكشف", "After Consultation"],
    completed: ["مكتمل", "Completed"],
    cancelled: ["ملغي", "Cancelled"],
    no_show: ["لم يحضر", "No-Show"],
    noshow: ["لم يحضر", "No-Show"],
  };
  return labels[value]?.[ar ? 0 : 1] || fallback;
}

export function reportTypeLabel(value: string, ar: boolean, fallback = value) {
  const labels: Record<string, [string, string]> = {
    consultation: ["كشف", "Consultation"],
    consult: ["كشف", "Consultation"],
    followup: ["متابعة", "Follow-Up"],
    review: ["متابعة", "Follow-Up"],
    urgent: ["طارئ", "Urgent"],
  };
  return labels[value]?.[ar ? 0 : 1] || fallback;
}
