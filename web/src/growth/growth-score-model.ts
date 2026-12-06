import packageData from "./growth-score-data.json" with { type: "json" };
import { ageMonths, type GrowthMetric } from "./growth-model";

type LMS = [number, number, number];
type Reason =
  "inputs" | "estimatedDob" | "custom" | "whoAge" | "domain" | "posture";
export type GrowthScore =
  | { status: "unavailable"; reason: Reason }
  | (ScoreProvenance & {
      status: "available";
      z: number;
      percentile: number;
      review: boolean;
    })
  | (ScoreProvenance & { status: "above95"; z: null; percentile: null });
type ScoreProvenance = {
  edition: string;
  algorithm: string;
  url: string;
  sha256: string;
  ageDays: number;
  ageAxis: number;
  lms: LMS;
  legacy: boolean;
};
export type GrowthScoreInput = {
  reference: string;
  metric: GrowthMetric;
  sex: string;
  dob: string;
  dobEstimated?: boolean;
  measuredAt: string;
  value: number;
  posture: string;
};

// expm1 preserves precision around L=0 and values close to the median.
export function lmsZScore(value: number, [l, m, s]: LMS): number {
  if (
    ![value, l, m, s].every(Number.isFinite) ||
    value <= 0 ||
    m <= 0 ||
    s <= 0
  )
    return NaN;
  const log = Math.log(value / m);
  return l === 0 ? log / s : Math.expm1(l * log) / (l * s);
}

// Abramowitz & Stegun 26.2.17; absolute CDF error < 7.5e-8.
export function normalPercentile(z: number): number {
  if (!Number.isFinite(z)) return NaN;
  if (z === 0) return 50;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const tail =
    (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return 100 * (z < 0 ? tail : 1 - tail);
}

export function interpolateLMS(rows: number[][], axis: number): LMS | null {
  if (
    !rows.length ||
    !Number.isFinite(axis) ||
    axis < rows[0][0] ||
    axis > rows[rows.length - 1][0]
  )
    return null;
  let low = 0,
    high = rows.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid][0] < axis) low = mid + 1;
    else high = mid;
  }
  const upper = rows[low];
  if (upper[0] === axis) return upper.slice(1, 4) as LMS;
  const lower = rows[low - 1];
  const f = (axis - lower[0]) / (upper[0] - lower[0]);
  return [1, 2, 3].map((i) => lower[i] + f * (upper[i] - lower[i])) as LMS;
}

const cairoDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Called only after ageMonths validates both dates and their chronological order.
function ageDays(dob: string, measuredAt: string): number {
  const parts = cairoDate.formatToParts(new Date(measuredAt));
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return (
    (Date.UTC(part("year"), part("month") - 1, part("day")) -
      Date.parse(dob + "T00:00:00Z")) /
    86400000
  );
}

function measurementAtZ(z: number, [l, m, s]: LMS) {
  return l === 0 ? m * Math.exp(s * z) : m * Math.pow(1 + l * s * z, 1 / l);
}

export function growthScore(input: GrowthScoreInput): GrowthScore {
  const unavailable = (reason: Reason): GrowthScore => ({
    status: "unavailable",
    reason,
  });
  if (
    !Number.isFinite(input.value) ||
    input.value <= 0 ||
    !["male", "female"].includes(input.sex)
  )
    return unavailable("inputs");
  if (input.dobEstimated) return unavailable("estimatedDob");
  const months = ageMonths(input.dob, input.measuredAt);
  if (months === null) return unavailable("inputs");
  const days = ageDays(input.dob, input.measuredAt);
  if (!["who", "cdc"].includes(input.reference)) return unavailable("custom");
  // Source SAS program explicitly restricts WHO day calculations to age <731.
  // Calendar birthdays select the family first; the numeric axis is never clamped.
  if (input.reference === "who" && (months >= 24 || days >= 731))
    return unavailable("whoAge");
  if (
    input.reference === "cdc" &&
    (months >= 240 ||
      (input.metric === "headCircumference" && months >= 36) ||
      (input.metric === "bmi" && months < 24))
  )
    return unavailable("domain");
  // CDC's program selects infant/child tables on its own age axis
  // (days / 30.4375). On a second birthday reached in 730 days that axis is
  // still 23.98, below the child tables' first knot, so a calendar birthday
  // would leave a one-day gap; the infant tables continue to 36 months.
  const cdcAxis = days / (365.25 / 12);
  const infant = cdcAxis < 24 || input.metric === "headCircumference";
  const table = packageData.tables.find(
    (t) =>
      t.reference === input.reference &&
      t.metric === input.metric &&
      t.sex === input.sex &&
      (t.reference === "who" ||
        ("family" in t && t.family === (infant ? "infant" : "child"))),
  );
  if (!table) return unavailable("domain");
  if (input.metric === "height" && input.posture !== table.posture)
    return unavailable("posture");
  const axis = input.reference === "who" ? days : cdcAxis;
  const lms =
    input.reference === "who"
      ? (table.data[days]?.slice(1, 4) as LMS | undefined)
      : interpolateLMS(table.data, axis);
  if (!lms) return unavailable("domain");
  const provenance: ScoreProvenance = {
    edition: table.edition,
    algorithm:
      input.reference === "who" ? "WHO-Source-Day-v1" : "CDC-LMS-Linear-v1",
    url: table.url,
    sha256: table.sha256,
    ageDays: days,
    ageAxis: axis,
    lms,
    legacy: input.reference === "cdc" && cdcAxis < 24,
  };
  if (
    input.reference === "cdc" &&
    input.metric === "bmi" &&
    input.value > measurementAtZ(1.6448536269514722, lms)
  )
    return { ...provenance, status: "above95", z: null, percentile: null };
  let z = lmsZScore(input.value, lms);
  if (
    input.reference === "who" &&
    ["weight", "bmi"].includes(input.metric) &&
    Math.abs(z) >= 3
  ) {
    const sign = z > 0 ? 1 : -1;
    const sd3 = measurementAtZ(sign * 3, lms);
    const distance = Math.abs(sd3 - measurementAtZ(sign * 2, lms));
    z = sign * 3 + (input.value - sd3) / distance;
  }
  if (!Number.isFinite(z)) return unavailable("inputs");
  // Published WHO source BIV thresholds; a review prompt, never a diagnosis.
  const review =
    input.reference === "who" &&
    (input.metric === "weight"
      ? z < -6 || z >= 5
      : input.metric === "height"
        ? z < -6 || z >= 6
        : z < -5 || z > 5);
  return {
    ...provenance,
    status: "available",
    z,
    percentile: normalPercentile(z),
    review,
  };
}

export function growthScoreReason(reason: Reason, ar: boolean): string {
  const messages: Record<Reason, [string, string]> = {
    inputs: [
      "يلزم قياس موجب وتاريخ ميلاد ووقت قياس صحيحان وجنس مرجعي مسجل.",
      "A positive measurement, valid birth and measurement dates, and recorded reference sex are required.",
    ],
    estimatedDob: [
      "تاريخ الميلاد تقديري؛ يلزم تاريخ موثوق لحساب المئين والدرجة المعيارية.",
      "Date of birth is estimated; a reliable date is required for percentile and Z-score.",
    ],
    custom: [
      "المرجع الخاص يحتوي على خطوط مئينية فقط؛ لا تتوفر معاملات LMS لحساب نتيجة دقيقة.",
      "This custom reference contains percentile curves only; LMS coefficients for an exact score are unavailable.",
    ],
    whoAge: [
      "الحساب اليومي المتحقق لمرجع WHO متاح قبل عمر سنتين فقط؛ اختر CDC للأعمار الأكبر ضمن نطاقه.",
      "Verified daily WHO scoring is available only before age two; select CDC for older ages within its domain.",
    ],
    domain: [
      "العمر الدقيق خارج نطاق بيانات المرجع لهذا القياس؛ لا يتم استكمال البيانات خارج حدودها.",
      "Exact age is outside this metric's source domain; no extrapolation is performed.",
    ],
    posture: [
      "وضعية قياس الطول لا تطابق المرجع؛ راجع الاستلقاء أو الوقوف في القياس المسجل.",
      "Recorded length/height posture does not match the reference; review lying or standing posture.",
    ],
  };
  return messages[reason][ar ? 0 : 1];
}

export function growthPercentileText(value: number): string {
  return value < 0.1 ? "<0.1" : value > 99.9 ? ">99.9" : value.toFixed(1);
}
