import type { Row } from "../shared/api";

// Matches the fixed catalog shown in administration. Custom definitions retain
// their configured order; retired observations remain visible after the catalog.
export const fixedMeasurementOrder = [
  "height",
  "weight",
  "bmi",
  "headCircumference",
];

export function entriesInDefinitionOrder<T>(
  entries: [string, T][],
  fields: Row[],
): [string, T][] {
  const positions = new Map<string, number>();
  for (const field of fields)
    if (!positions.has(field.key)) positions.set(field.key, positions.size);
  return [...entries].sort(
    ([a], [b]) =>
      (positions.get(a) ?? Infinity) - (positions.get(b) ?? Infinity) ||
      a.localeCompare(b),
  );
}

export function orderedMeasurementEntries<T>(
  entries: [string, T][],
  fields: Row[] = [],
): [string, T][] {
  return entriesInDefinitionOrder(entries, [
    ...fixedMeasurementOrder.map((key) => ({ key })),
    ...fields,
  ]);
}

export function orderedMeasurementFields<T extends Row>(fields: T[]): T[] {
  return orderedMeasurementEntries(
    fields.map((field) => [field.key, field]),
    fields,
  ).map(([, field]) => field);
}
