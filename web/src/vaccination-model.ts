import type { Row } from "./api";

export type VaccinationMode = "history" | "administration" | "recommendation";
export const vaccinationFieldKey = (mode: VaccinationMode) =>
  mode === "administration"
    ? "vaccinationAdministrationFields"
    : mode === "history"
      ? "vaccinationHistoryFields"
      : "vaccinationRecommendationFields";
export const vaccinationKind = (mode: VaccinationMode) =>
  mode === "administration"
    ? "vaccination_administration"
    : mode === "history"
      ? "vaccination_history"
      : "vaccination_recommendation";

export function configuredVaccinationFields(
  catalog: Row,
  mode: VaccinationMode,
): Row[] {
  const fields = catalog[vaccinationFieldKey(mode)];
  if (Array.isArray(fields)) return fields;
  if (
    mode === "administration" &&
    Array.isArray(catalog.vaccinationHistoryFields)
  )
    return catalog.vaccinationHistoryFields.filter(
      (field: Row) => !["source", "evidenceNote"].includes(field.id),
    );
  return defaultVaccinationFields(mode);
}
export const vaccinationAgeUnits: Record<string, [string, string]> = {
  days: ["يوم", "days"],
  weeks: ["أسبوع", "weeks"],
  months: ["شهر", "months"],
  years: ["سنة", "years"],
};
export function defaultVaccinationFields(mode: VaccinationMode): Row[] {
  if (mode === "administration")
    return defaultVaccinationFields("history")
      .filter((field) => !["source", "evidenceNote"].includes(field.id))
      .map((field) =>
        field.id === "administeredDate"
          ? { ...field, nameAr: "تاريخ الإعطاء", nameEn: "Administration date" }
          : field,
      );
  const field = (
    id: string,
    nameAr: string,
    nameEn: string,
    type = "text",
    required = false,
  ): Row => ({ id, nameAr, nameEn, type, required, enabled: true });
  const common = [
    field("vaccineName", "اسم التطعيم", "Vaccine name", "text", true),
  ];
  const doses = [
    field("doseLabel", "الجرعة / المرحلة", "Dose / stage"),
    field("doseAmount", "مقدار الجرعة", "Dose amount", "number"),
    field("doseUnit", "وحدة الجرعة", "Dose unit"),
  ];
  return mode === "history"
    ? [
        ...common,
        field(
          "administeredDate",
          "تاريخ التطعيم",
          "Vaccination date",
          "date",
          true,
        ),
        ...doses,
        {
          ...field("source", "مصدر المعلومة", "Information source", "select"),
          options: [
            {
              id: "guardian_report",
              nameAr: "ولي الأمر",
              nameEn: "Guardian report",
            },
            { id: "document", nameAr: "وثيقة", nameEn: "Document" },
            {
              id: "other_clinic",
              nameAr: "عيادة أخرى",
              nameEn: "Other clinic",
            },
          ],
        },
        field(
          "evidenceNote",
          "تفاصيل المصدر والتحقق",
          "Source and verification note",
          "textarea",
        ),
        field("site", "موضع التطعيم", "Vaccination site"),
        field("lotNumber", "رقم التشغيلة", "Lot number"),
        field("notes", "ملاحظات", "Notes", "textarea"),
      ]
    : [
        ...common,
        field(
          "targetDate",
          "تاريخ التطعيم القادم",
          "Next vaccination date",
          "date",
          true,
        ),
        ...doses,
        field("instructions", "التعليمات", "Instructions", "textarea"),
      ];
}

export function vaccinationTargetDate(
  birthDate: string | undefined,
  row: Row,
): string {
  if (
    !birthDate ||
    !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
    !Number.isInteger(row.age) ||
    row.age < 0 ||
    !vaccinationAgeUnits[row.ageUnit]
  )
    return "";
  const date = new Date(birthDate + "T00:00:00Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== birthDate
  )
    return "";
  if (row.ageUnit === "days" || row.ageUnit === "weeks")
    date.setUTCDate(
      date.getUTCDate() + row.age * (row.ageUnit === "weeks" ? 7 : 1),
    );
  else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(
      date.getUTCMonth() + row.age * (row.ageUnit === "years" ? 12 : 1),
    );
    const end = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(day, end));
  }
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

export function vaccinationTemplateAnswer(
  field: Row,
  value: any,
  aliases: any[] = [],
): any {
  if (["select", "radio", "multiselect"].includes(field.type)) {
    const values = [
      ...(Array.isArray(value) ? value : [value]),
      ...aliases,
    ].filter((v) => v !== undefined && v !== null && v !== "");
    const option = (field.options || []).find((o: Row) =>
      values.some((v) => o.id === v || o.nameAr === v || o.nameEn === v),
    );
    return field.type === "multiselect"
      ? option
        ? [option.id]
        : []
      : option?.id;
  }
  if (value === undefined || value === null || value === "") return undefined;
  if (field.type === "checkbox")
    return typeof value === "boolean" ? value : undefined;
  if (field.type === "number")
    return Number.isFinite(Number(value)) ? Number(value) : undefined;
  if (["time", "datetime-local", "email", "url"].includes(field.type))
    return undefined;
  if (field.type === "date") {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      return undefined;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
      ? value
      : undefined;
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;
}
