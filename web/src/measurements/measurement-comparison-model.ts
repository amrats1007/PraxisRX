import { parse, type Row } from "../shared/api";
import { clinicalVisitTime } from "../clinical/clinical-tab-history-model";
import { orderedMeasurementFields } from "./measurement-order";
import {
  formattedMeasurementValue,
  hasMeasurementValue,
  measurementLinkedDetails,
} from "./intake-measurements";

const known: Record<string, [string, string]> = {
  weight: ["الوزن", "Weight"],
  height: ["الطول / القامة", "Height / Length"],
  headCircumference: ["محيط الرأس", "Head Circumference"],
  bmi: ["مؤشر كتلة الجسم", "Body Mass Index"],
  temperature: ["الحرارة", "Temperature"],
  pulse: ["النبض", "Pulse"],
  respiratoryRate: ["معدل التنفس", "Respiratory Rate"],
  oxygenSaturation: ["تشبع الأكسجين", "Oxygen Saturation"],
};
export const comparisonObservations = (visit: Row): Row => {
  const value = parse(visit.observations);
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
};
const time = (visit: Row) => {
  const value = Date.parse(clinicalVisitTime(visit));
  return Number.isFinite(value) ? value : -Infinity;
};
export function comparisonVisits(visits: Row[], selected?: Row): Row[] {
  const byId = new Map<string, Row>();
  for (const visit of [...(selected?.id ? [selected] : []), ...visits]) {
    if (!visit.id) continue;
    const previous = byId.get(visit.id);
    if (
      !previous ||
      Number(visit.version || 0) >= Number(previous.version || 0)
    )
      byId.set(visit.id, visit);
  }
  return [...byId.values()].sort((a, b) =>
    time(b) > time(a)
      ? 1
      : time(b) < time(a)
        ? -1
        : String(a.id).localeCompare(String(b.id)),
  );
}
export function comparisonColumns(visits: Row[], fields: Row[]): Row[] {
  const keys = new Set<string>();
  for (const visit of visits)
    for (const [key, observation] of Object.entries<Row>(
      comparisonObservations(visit),
    ))
      if (observation && hasMeasurementValue(observation.value)) keys.add(key);
  const result = fields.filter(
    (field) => keys.delete(field.key) && field.excludeFromComparison !== true,
  );
  return orderedMeasurementFields([
    ...result,
    ...[...keys].sort().map((key) => ({ key })),
  ]);
}
export function comparisonLabel(field: Row, lang: string): string {
  return (
    field[lang === "ar" ? "nameAr" : "nameEn"] ||
    known[field.key]?.[lang === "ar" ? 0 : 1] ||
    field.key
  );
}
export function comparisonCell(
  visit: Row,
  key: string,
  fields: Row[],
  lang: string,
) {
  const observation = comparisonObservations(visit)[key];
  const field = fields.find((field) => field.key === key) || { key };
  if (!observation || !hasMeasurementValue(observation.value))
    return { text: "—", unit: "", measuredAt: "", details: [] as string[] };
  const details = measurementLinkedDetails(field, observation, lang);
  if (observation.posture) {
    const posture =
      (
        {
          standing: ["واقف", "Standing"],
          recumbent: ["مستلقي", "Recumbent"],
          lying: ["مستلقي", "Recumbent"],
        } as Record<string, string[]>
      )[observation.posture]?.[lang === "ar" ? 0 : 1] || observation.posture;
    details.unshift(
      `${lang === "ar" ? "وضع قياس الطول" : "Height Posture"}: ${posture}`,
    );
  }
  return {
    text: formattedMeasurementValue(field, observation.value, lang),
    unit: String(observation.unit || ""),
    measuredAt: observation.measuredAt || "",
    details,
  };
}
export function comparisonUnits(visits: Row[], key: string): string[] {
  return [
    ...new Set(
      visits.flatMap((visit) => {
        const observation = comparisonObservations(visit)[key];
        return typeof observation?.value === "number" &&
          Number.isFinite(observation.value)
          ? [String(observation.unit || "")]
          : [];
      }),
    ),
  ].sort();
}
export function comparisonSeries(visits: Row[], key: string, unit: string) {
  return [...visits]
    .sort((a, b) =>
      time(a) > time(b)
        ? 1
        : time(a) < time(b)
          ? -1
          : String(a.id).localeCompare(String(b.id)),
    )
    .map((visit) => {
      const observation = comparisonObservations(visit)[key];
      const value =
        typeof observation?.value === "number" &&
        Number.isFinite(observation.value) &&
        String(observation.unit || "") === unit
          ? (observation.value as number)
          : null;
      return { visit, value, measuredAt: observation?.measuredAt || "", unit };
    });
}
