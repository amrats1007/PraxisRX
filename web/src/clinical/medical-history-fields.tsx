import type { Row } from "../shared/api";
import { examinationAnswer, examinationTypes } from "./examination-fields";

export const medicalHistoryTypes: Record<string, [string, string]> = {
  allergies: ["قسم الحساسية", "Allergy Section"],
  chronic_conditions: ["قسم الأمراض المزمنة", "Chronic-Condition Section"],
  ...examinationTypes,
};
export const defaultMedicalHistoryFields: Row[] = [
  {
    id: "allergyHistory",
    nameAr: "الحساسية",
    nameEn: "Allergies",
    type: "allergies",
    enabled: true,
    required: false,
  },
  {
    id: "chronicConditionHistory",
    nameAr: "الأمراض المزمنة",
    nameEn: "Chronic Conditions",
    type: "chronic_conditions",
    enabled: true,
    required: false,
  },
  {
    id: "birthHistory",
    nameAr: "تاريخ الولادة",
    nameEn: "Birth History",
    type: "textarea",
    enabled: true,
    required: false,
  },
  {
    id: "medicalHistory",
    nameAr: "التاريخ المرضي",
    nameEn: "Medical History",
    type: "textarea",
    enabled: true,
    required: false,
  },
  {
    id: "surgicalHistory",
    nameAr: "التاريخ الجراحي",
    nameEn: "Surgical History",
    type: "textarea",
    enabled: true,
    required: false,
  },
  {
    id: "familyHistory",
    nameAr: "التاريخ العائلي",
    nameEn: "Family History",
    type: "textarea",
    enabled: true,
    required: false,
  },
];
export const historySection = (field: Row) =>
  ["allergies", "chronic_conditions"].includes(field.type);
export function historyAnswers(profile: Row): Row {
  const result = { ...profile.historyAnswers };
  for (const field of defaultMedicalHistoryFields.filter(
    (f) => !historySection(f),
  ))
    if (result[field.id] === undefined && profile[field.id] !== undefined)
      result[field.id] = profile[field.id];
  return result;
}
export function compatibleHistoryAnswer(field: Row, value: any): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (["select", "radio", "multiselect"].includes(field.type))
    return (
      (field.type === "multiselect"
        ? Array.isArray(value)
        : typeof value === "string") &&
      (Array.isArray(value) ? value : [value]).every((id) =>
        (field.options || []).some((o: Row) => o.id === id),
      )
    );
  if (field.type === "checkbox") return typeof value === "boolean";
  if (field.type === "number")
    return (
      (typeof value === "number" || typeof value === "string") &&
      Number.isFinite(Number(value))
    );
  return typeof value === "string";
}
export function HistoryArchive({
  entries,
  ar,
  title,
}: {
  entries: Row[];
  ar: boolean;
  title?: string;
}) {
  if (!entries.length) return null;
  return (
    <section className="medical-history-archive">
      <h3>
        {title ||
          (ar
            ? "بيانات محفوظة من بنود سابقة"
            : "Saved Data from Previous Fields")}
      </h3>
      <dl>
        {entries.map((entry, i) => (
          <div key={i}>
            <dt>{entry.field[ar ? "nameAr" : "nameEn"] || entry.field.id}</dt>
            <dd>{examinationAnswer(entry.field, entry.value, ar)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
