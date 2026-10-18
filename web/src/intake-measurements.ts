import type { Row } from "./api";

export const measurementRanges: Record<
  string,
  { min: number; max: number; unit: string }
> = {
  weight: { min: 0, max: 300, unit: "kg" },
  height: { min: 0, max: 250, unit: "cm" },
  temperature: { min: 25, max: 45, unit: "°C" },
};

export function measurementLabel(field: Row, lang: string) {
  return field[lang === "ar" ? "nameAr" : "nameEn"] || field.key;
}

export function registrationMeasurements(fields: Row[], values: Row) {
  return Object.fromEntries(
    fields
      .filter(
        (field) => values[field.key] !== "" && values[field.key] !== undefined,
      )
      .map((field) => [
        field.key,
        {
          value: Number(values[field.key]),
          unit: field.unit,
          measuredAt: new Date().toISOString(),
          ...(field.key === "height"
            ? { posture: values.posture || "standing" }
            : {}),
        },
      ]),
  );
}
