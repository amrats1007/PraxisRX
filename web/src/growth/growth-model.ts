import bundled from "./growth-reference-data.json" with { type: "json" };
import { parse, type Row } from "../shared/api";
import { measurementRanges } from "../measurements/intake-measurements";

export type GrowthMetric = "weight" | "height" | "headCircumference" | "bmi";
export type GrowthReference = string;
export type GrowthTable = {
  reference: GrowthReference;
  edition: string;
  metric: GrowthMetric;
  sex: string;
  min: number;
  max: number;
  posture: string;
  url: string;
  sha256: string;
  format?: "lms" | "percentiles";
  data: number[][];
};
export const growthMetrics: Record<
  GrowthMetric,
  { ar: string; en: string; unit: string; step: number }
> = {
  height: {
    ar: "الطول / القامة",
    en: "Length / Height",
    unit: "cm",
    step: 0.1,
  },
  weight: { ar: "الوزن", en: "Weight", unit: "kg", step: 0.01 },
  bmi: { ar: "مؤشر كتلة الجسم", en: "BMI", unit: "kg/m²", step: 0.01 },
  headCircumference: {
    ar: "محيط الرأس",
    en: "Head Circumference",
    unit: "cm",
    step: 0.1,
  },
};
export const growthPercentiles = [3, 10, 50, 90, 97];
const zValues: Record<number, number> = {
  3: -1.880793608151251,
  5: -1.6448536269514722,
  10: -1.2815515655446004,
  50: 0,
  90: 1.2815515655446004,
  97: 1.880793608151251,
};

export function percentileValue(
  row: number[],
  percentile: number,
  format: "lms" | "percentiles" = "lms",
) {
  if (format === "percentiles") {
    const index = growthPercentiles.indexOf(percentile);
    return index < 0 ? NaN : row[index + 1];
  }
  const [, l, m, s] = row;
  const z = zValues[percentile];
  return l === 0 ? m * Math.exp(s * z) : m * Math.pow(1 + l * s * z, 1 / l);
}

export function growthCurveRows(
  table: GrowthTable,
  min: number,
  max: number,
): number[][] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || table.data.length < 2)
    return [];
  const rows = table.data.map((row) => [
    row[0],
    ...growthPercentiles.map((p) => percentileValue(row, p, table.format)),
  ]);
  const start = Math.max(min, table.min, rows[0][0]);
  const end = Math.min(max, table.max, rows.at(-1)![0]);
  if (!(start < end)) return [];
  const boundary = (age: number) => {
    const exact = rows.find((row) => row[0] === age);
    if (exact) return exact;
    const upperIndex = rows.findIndex((row) => row[0] > age);
    const lower = rows[upperIndex - 1];
    const upper = rows[upperIndex];
    const fraction = (age - lower[0]) / (upper[0] - lower[0]);
    // Interpolate the displayed centiles, preserving straight segments between
    // published nodes rather than changing their geometry via LMS coefficients.
    return [
      age,
      ...lower
        .slice(1)
        .map((value, i) => value + (upper[i + 1] - value) * fraction),
    ];
  };
  return [
    boundary(start),
    ...rows.filter((row) => row[0] > start && row[0] < end),
    boundary(end),
  ];
}

export function growthTables(
  reference: GrowthReference,
  metric: GrowthMetric,
  sex: string,
): GrowthTable[] {
  const tables = (bundled.tables as GrowthTable[]).filter(
    (t) => t.reference === reference && t.metric === metric && t.sex === sex,
  );
  return tables.map((table) => {
    const previous = tables.find(
      (p) => p.max + 1 === table.min && p.posture === table.posture,
    );
    // Connect the last WHO 2006 monthly node (60) to the first WHO 2007 node
    // (61), using both official nodes rather than extrapolating either table.
    return previous
      ? {
          ...table,
          min: previous.max,
          edition: `${previous.edition} / ${table.edition}`,
          data: [previous.data.at(-1)!, ...table.data],
        }
      : table;
  });
}

// Use clinic calendar dates and monthly birthdays, including end-of-month births.
// This makes the 24-month chart boundary coincide with the second birthday.
export function ageMonths(dob: string, measuredAt: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || "")) return null;
  const birth = new Date(dob + "T00:00:00Z");
  if (
    !Number.isFinite(birth.getTime()) ||
    birth.toISOString().slice(0, 10) !== dob
  )
    return null;
  const measured = new Date(measuredAt);
  if (!Number.isFinite(measured.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(measured);
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  const day = Date.UTC(part("year"), part("month") - 1, part("day"));
  if (day < birth.getTime()) return null;
  const anniversary = (months: number) => {
    const first = new Date(
      Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth() + months, 1),
    );
    const lastDay = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    return Date.UTC(
      first.getUTCFullYear(),
      first.getUTCMonth(),
      Math.min(birth.getUTCDate(), lastDay),
    );
  };
  let months =
    (part("year") - birth.getUTCFullYear()) * 12 +
    part("month") -
    1 -
    birth.getUTCMonth();
  if (anniversary(months) > day) months--;
  return (
    months +
    (day - anniversary(months)) /
      (anniversary(months + 1) - anniversary(months))
  );
}

export type GrowthPoint = {
  visitId: string;
  value: number;
  age: number;
  measuredAt: string;
  posture: string;
};
export function growthPoints(
  visits: Row[],
  dob: string,
  metric: GrowthMetric,
): GrowthPoint[] {
  const latest = new Map<string, Row>();
  for (const visit of visits) {
    const prior = latest.get(visit.id);
    if (!prior || Number(visit.version) >= Number(prior.version))
      latest.set(visit.id, visit);
  }
  return [...latest.values()]
    .flatMap((visit) => {
      if (visit.status === "cancelled") return [];
      const observation = parse(visit.observations)?.[metric];
      if (
        !observation ||
        observation.unit !== growthMetrics[metric].unit ||
        typeof observation.value !== "number" ||
        !Number.isFinite(observation.value) ||
        observation.value <= 0
      )
        return [];
      const age = ageMonths(dob, observation.measuredAt);
      return age === null
        ? []
        : [
            {
              visitId: visit.id,
              value: observation.value,
              age,
              measuredAt: observation.measuredAt,
              posture: observation.posture || "",
            },
          ];
    })
    .sort(
      (a, b) =>
        a.age - b.age ||
        a.measuredAt.localeCompare(b.measuredAt) ||
        a.visitId.localeCompare(b.visitId),
    );
}

// Same limits as intake and the server; a value outside them cannot be saved.
export function validGrowthValue(metric: GrowthMetric, value: number) {
  return (
    Number.isFinite(value) &&
    value > 0 &&
    value <= measurementRanges[metric].max
  );
}

export function measurementUpdate(
  visit: Row,
  metric: GrowthMetric,
  value: number,
  posture?: string,
) {
  const observations = parse(visit.observations) || {};
  const previous = observations[metric];
  if (previous && previous.unit !== growthMetrics[metric].unit)
    throw new Error("incompatible_measurement_unit");
  if (!validGrowthValue(metric, value)) throw new Error("invalid_measurement");
  return {
    version: visit.version,
    chiefComplaint: visit.chiefComplaint || "",
    observations: {
      ...observations,
      [metric]: {
        ...previous,
        value,
        unit: growthMetrics[metric].unit,
        measuredAt: previous?.measuredAt || visit.arrivedAt,
        ...(metric === "height"
          ? { posture: posture || previous?.posture }
          : {}),
      },
    },
  };
}
