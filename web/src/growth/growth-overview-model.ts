import { parse, type Row } from "../shared/api";
import { formatQuantity } from "../shared/i18n";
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

// Under two years the decimal month matches the chart's month axis; from two
// years completed years and months read as clinicians state age. Arabic
// counts use the shared plural rules (شهر واحد، شهران، 5 أشهر، 1.5 شهر).
export function growthAgeText(age: number, lang: "ar" | "en") {
  if (age < 24) return formatQuantity(Math.round(age * 10) / 10, "month", lang);
  // Exact monthly birthdays are whole numbers; the epsilon only absorbs float noise.
  const completed = Math.floor(age + 1e-9);
  const months = completed % 12;
  return [
    formatQuantity(Math.floor(completed / 12), "year", lang),
    months ? formatQuantity(months, "month", lang) : "",
  ]
    .filter(Boolean)
    .join(lang === "ar" ? " و" : " ");
}
