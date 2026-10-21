import type { Row } from "./api";

export const hasExaminationOptions = (type: string) =>
  ["select", "radio", "multiselect"].includes(type);
export const examinationLabel = (field: Row, ar: boolean) =>
  field[ar ? "nameAr" : "nameEn"] ||
  field.nameAr ||
  field.nameEn ||
  (ar ? "بند جديد" : "New field");

export function examinationAnswer(field: Row, value: any, ar: boolean): string {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && !value.length)
  )
    return "—";
  if (field.type === "checkbox")
    return value === true ? (ar ? "نعم" : "Yes") : ar ? "لا" : "No";
  if (hasExaminationOptions(field.type))
    return (Array.isArray(value) ? value : [value])
      .map((id) =>
        examinationLabel(
          (field.options || []).find((o: Row) => o.id === id) || { id },
          ar,
        ),
      )
      .join(ar ? "، " : ", ");
  return String(value) + (field.unit ? " " + field.unit : "");
}
