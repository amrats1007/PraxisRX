import type { Row } from "../shared/api";
import { clinicDateTimeInputValue, clinicDateTimeInstant } from "../shared/date-time";
import { entriesInDefinitionOrder } from "./measurement-order";
import { measurementUnitLabel } from "./measurement-units";

export const measurementRanges: Record<
  string,
  { min: number; max: number; unit: string }
> = {
  weight: { min: 0, max: 300, unit: "kg" },
  height: { min: 0, max: 250, unit: "cm" },
  headCircumference: { min: 0, max: 100, unit: "cm" },
  bmi: { min: 0, max: 100, unit: "kg/m²" },
  temperature: { min: 25, max: 45, unit: "°C" },
};

// BMI is captured as its own observation, never derived. When the same visit
// records weight (kg) and length/height (cm), a BMI further than this from
// weight / height² is flagged for review; nothing is recalculated or saved.
// Rounding weight to 0.1 kg and height to 0.5 cm moves BMI by about 0.2.
export const BMI_REVIEW_TOLERANCE = 0.5;

const positiveNumber = (raw: unknown) => {
  if (raw === "" || raw === null || raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
};

/** The BMI implied by weight and height when the recorded BMI disagrees. */
export function bmiMismatch(
  weight: unknown,
  height: unknown,
  bmi: unknown,
): number | null {
  const kg = positiveNumber(weight),
    cm = positiveNumber(height),
    recorded = positiveNumber(bmi);
  if (kg === null || cm === null || recorded === null) return null;
  const expected = kg / (cm / 100) ** 2;
  return Math.abs(recorded - expected) > BMI_REVIEW_TOLERANCE ? expected : null;
}

export function bmiMismatchText(expected: number, lang: string) {
  const value = `${expected.toFixed(1)} ${measurementUnitLabel("kg/m²", lang)}`;
  return lang === "ar"
    ? `مؤشر كتلة الجسم لا يطابق الوزن والطول المسجلين في الزيارة نفسها (المحسوب منهما ${value})؛ راجع القيم.`
    : `BMI does not match the weight and height recorded in the same visit (they give ${value}); review the values.`;
}

export function measurementLabel(field: Row, lang: string) {
  return field[lang === "ar" ? "nameAr" : "nameEn"] || field.key;
}

export const measurementType = (field: Row) => field.type || "number";
export const hasMeasurementValue = (value: unknown) =>
  value !== "" && value !== undefined && value !== null;
export const linkedMeasurementName = (key: string, linkedKey: string) =>
  `linked:${key}:${linkedKey}`;
export const linkedMeasurementFields = (field: Row): Row[] =>
  Array.isArray(field.linkedFields)
    ? field.linkedFields.filter(
        (linked: Row) => !(field.key === "height" && linked.key === "posture"),
      )
    : [];

export function typedMeasurementValue(field: Row, raw: unknown) {
  switch (measurementType(field)) {
    case "number": {
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error("Invalid measurement value");
      return value;
    }
    case "boolean":
      if (raw === true || raw === "true") return true;
      if (raw === false || raw === "false") return false;
      throw new Error("Invalid measurement value");
    default:
      return String(raw);
  }
}

export function formattedMeasurementValue(
  field: Row,
  value: unknown,
  lang: string,
) {
  if (!hasMeasurementValue(value)) return "—";
  if (typeof value === "boolean")
    return value
      ? lang === "ar"
        ? "نعم"
        : "Yes"
      : lang === "ar"
        ? "لا"
        : "No";
  if (measurementType(field) === "select") {
    const choice = (field.options || []).find(
      (option: Row) => option.value === value,
    );
    if (choice) return measurementLabel(choice, lang);
  }
  return String(value);
}

export function initialLinkedMeasurementValues(
  field: Row,
  observation?: Row,
  includeDefaults = true,
) {
  return Object.fromEntries(
    linkedMeasurementFields(field).map((linked) => [
      linkedMeasurementName(field.key, linked.key),
      observation?.linkedValues?.[linked.key] ??
        (includeDefaults ? linked.defaultValue : undefined) ??
        "",
    ]),
  );
}

export function formattedMeasurementResult(
  field: Row,
  value: unknown,
  unit: string | undefined,
  lang: string,
) {
  if (!hasMeasurementValue(value)) return "—";
  return [
    formattedMeasurementValue(field, value, lang),
    measurementUnitLabel(unit, lang),
  ]
    .filter(Boolean)
    .join(" ");
}

export function measurementLinkedDetails(
  field: Row,
  observation: Row,
  lang: string,
  includeLabels = true,
) {
  return entriesInDefinitionOrder(
    Object.entries(observation.linkedValues || {}),
    linkedMeasurementFields(field),
  ).map(([key, value]) => {
    const linked = linkedMeasurementFields(field).find(
      (item) => item.key === key,
    ) || { key };
    return `${includeLabels ? `${measurementLabel(linked, lang)}: ` : ""}${formattedMeasurementResult(linked, value, linked.unit, lang)}`;
  });
}

function serializedLinkedValues(
  field: Row,
  values: Row,
  old: Row | undefined,
  lang: string,
  validateRequired = true,
) {
  const linkedValues = { ...old?.linkedValues };
  for (const linked of linkedMeasurementFields(field)) {
    const name = linkedMeasurementName(field.key, linked.key);
    const raw = Object.prototype.hasOwnProperty.call(values, name)
      ? values[name]
      : (old?.linkedValues?.[linked.key] ??
        (!old ? linked.defaultValue : undefined));
    if (!hasMeasurementValue(raw)) {
      delete linkedValues[linked.key];
      if (linked.required && validateRequired)
        throw new Error(
          lang === "ar"
            ? `أكمل الحقل المرتبط «${measurementLabel(linked, lang)}» للقياس «${measurementLabel(field, lang)}».`
            : `Complete "${measurementLabel(linked, lang)}" for "${measurementLabel(field, lang)}".`,
        );
    } else
      linkedValues[linked.key] =
        old &&
        hasMeasurementValue(old.linkedValues?.[linked.key]) &&
        String(raw) === String(old.linkedValues[linked.key])
          ? old.linkedValues[linked.key]
          : typedMeasurementValue(linked, raw);
  }
  return linkedValues;
}

export type MeasurementAccess = {
  create: boolean;
  edit: boolean;
  delete: boolean;
};
export function measurementAccess(
  can: (permission: string) => boolean,
  clinical: boolean,
): MeasurementAccess {
  return {
    create:
      can("clinical.create") || (!clinical && can("visits.intake.create")),
    edit: can("clinical.write") || (!clinical && can("visits.intake")),
    delete:
      can("clinical.delete") || (!clinical && can("visits.intake.delete")),
  };
}

export function assertMeasurementAccess(
  previous: Row,
  next: Row,
  oldComplaint: string,
  nextComplaint: string,
  access: MeasurementAccess,
  lang: string,
) {
  const check = (before: unknown, after: unknown) => {
    const action =
      !hasMeasurementValue(before) && hasMeasurementValue(after)
        ? "create"
        : hasMeasurementValue(before) && !hasMeasurementValue(after)
          ? "delete"
          : hasMeasurementValue(before) && before !== after
            ? "edit"
            : null;
    if (action && !access[action])
      throw new Error(
        lang === "ar"
          ? "لا تملك صلاحية إضافة هذه البيانات أو تعديلها أو حذفها."
          : "You do not have permission to add, edit or delete this data.",
      );
  };
  check(oldComplaint, nextComplaint);
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    const before = previous[key],
      after = next[key];
    check(before?.value, after?.value);
    if (before && !after) continue;
    if (
      before &&
      after &&
      (before.unit || "") !== (after.unit || "") &&
      !access.edit
    )
      throw new Error(
        lang === "ar"
          ? "لا تملك صلاحية تعديل وحدة القياس."
          : "You do not have permission to edit the measurement unit.",
      );
    check(before?.posture, after?.posture);
    for (const linkedKey of new Set([
      ...Object.keys(before?.linkedValues || {}),
      ...Object.keys(after?.linkedValues || {}),
    ]))
      check(
        before?.linkedValues?.[linkedKey],
        after?.linkedValues?.[linkedKey],
      );
  }
}

export function registrationMeasurements(
  fields: Row[],
  values: Row,
  options: { previous?: Row; automaticMetadata?: boolean; lang?: string } = {},
) {
  const previous = options.previous || {};
  const lang = options.lang || "en";
  return Object.fromEntries(
    fields
      .filter(
        (field) =>
          field.key !== "chiefComplaint" &&
          hasMeasurementValue(values[field.key]),
      )
      .map((field) => {
        const old = previous[field.key];
        const value =
          old && String(values[field.key]) === String(old.value)
            ? old.value
            : typedMeasurementValue(field, values[field.key]);
        const linkedValues = serializedLinkedValues(
          field,
          values,
          old,
          lang,
          false,
        );
        const posture =
          values.posture ??
          (old ? old.posture || "" : field.defaultPosture || "standing");
        const oldLocal = old?.measuredAt
          ? clinicDateTimeInputValue(old.measuredAt)
          : "";
        const sameLinked =
          JSON.stringify(Object.entries(linkedValues).sort()) ===
          JSON.stringify(Object.entries(old?.linkedValues || {}).sort());
        if (
          old &&
          value === old.value &&
          (field.unit || "") === (old.unit || "") &&
          sameLinked &&
          (options.automaticMetadata !== false ||
            values[field.key + "Time"] === oldLocal) &&
          (field.key !== "height" || posture === (old.posture || ""))
        )
          return [field.key, old];
        if (
          field.key === "height" &&
          !["standing", "recumbent"].includes(posture) &&
          (!old || value !== old.value || old.posture)
        )
          throw Error(
            lang === "ar"
              ? "حدد وضع قياس الطول الفعلي."
              : "Choose the posture used to measure height.",
          );
        serializedLinkedValues(field, values, old, lang);
        return [
          field.key,
          {
            value,
            unit: field.unit || "",
            // Automatic timestamps are assigned by the server inside the save
            // command; a workstation clock may be ahead of the clinic server.
            ...(options.automaticMetadata === false &&
            values[field.key + "Time"]
              ? {
                  measuredAt: clinicDateTimeInstant(values[field.key + "Time"]),
                }
              : {}),
            ...(field.key === "height" && posture ? { posture } : {}),
            ...(Object.keys(linkedValues).length ? { linkedValues } : {}),
          },
        ];
      }),
  );
}
