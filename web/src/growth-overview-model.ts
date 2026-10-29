import { parse, type Row } from "./api";
import {
  growthPoints,
  type GrowthMetric,
  type GrowthPoint,
} from "./growth-model";

export type GrowthOverviewItem = {
  metric: GrowthMetric;
  current?: GrowthPoint;
  previous?: GrowthPoint;
  unavailable: boolean;
  difference: number | null;
  elapsedDays: number | null;
};

export function growthOverview(
  visits: Row[],
  dob: string,
  visit?: Row,
): GrowthOverviewItem[] {
  const rows = visit ? [...visits, visit] : visits;
  const selected = visit
    ? rows.reduce<Row | undefined>(
        (latest, row) =>
          row.id === visit.id &&
          (!latest || Number(row.version) >= Number(latest.version))
            ? row
            : latest,
        undefined,
      )
    : undefined;
  const saved = parse(selected?.observations);
  const metrics: GrowthMetric[] = [
    "weight",
    "height",
    "headCircumference",
    "bmi",
  ];
  return metrics.map((metric) => {
    const points = growthPoints(rows, dob, metric).sort(
      (a, b) =>
        Date.parse(a.measuredAt) - Date.parse(b.measuredAt) ||
        a.visitId.localeCompare(b.visitId),
    );
    const current = visit
      ? points.find((point) => point.visitId === visit.id)
      : points.at(-1);
    const comparablePosture =
      metric !== "height" ||
      current?.posture === "standing" ||
      current?.posture === "recumbent";
    const previous =
      current && comparablePosture
        ? points
            .slice()
            .reverse()
            .find(
              (point) =>
                Date.parse(point.measuredAt) < Date.parse(current.measuredAt) &&
                (metric !== "height" || point.posture === current.posture),
            )
        : undefined;
    return {
      metric,
      current,
      previous,
      unavailable:
        !!visit && !current && !!saved && Object.hasOwn(saved, metric),
      difference: current && previous ? current.value - previous.value : null,
      elapsedDays:
        current && previous
          ? (cairoCalendarDay(current.measuredAt) -
              cairoCalendarDay(previous.measuredAt)) /
            86_400_000
          : null,
    };
  });
}

const calendarDate = new Intl.DateTimeFormat("en", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function cairoCalendarDay(measuredAt: string) {
  const parts = calendarDate.formatToParts(new Date(measuredAt));
  const part = (type: string) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"));
}

export function growthAgeText(age: number, lang: "ar" | "en") {
  const months = new Intl.NumberFormat("en", {
    maximumFractionDigits: 1,
  }).format(age);
  return `${months} ${lang === "ar" ? "شهرًا" : "months"}`;
}
