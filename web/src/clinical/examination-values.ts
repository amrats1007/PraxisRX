import type { Row } from "../shared/api";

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

/** Field types whose answer may decide whether another field is shown. */
export const conditionControllerTypes = [
  "select",
  "radio",
  "multiselect",
  "checkbox",
];
export const canControlVisibility = (type: string) =>
  conditionControllerTypes.includes(type);

function conditionMet(controller: Row, value: any, values: string[]) {
  if (controller.type === "checkbox")
    return values.includes(value === true ? "checked" : "unchecked");
  if (controller.type === "multiselect")
    return Array.isArray(value) && value.some((id) => values.includes(id));
  return typeof value === "string" && values.includes(value);
}

/**
 * Fields shown for these answers. A field with `showWhen` appears only while
 * its (earlier) controlling field is shown and holds one of the listed values,
 * so chains of linked fields open and close together.
 */
export function visibleExaminationFields(fields: Row[], answers: Row = {}) {
  const shown = new Map<string, Row>();
  for (const field of fields) {
    const condition = field.showWhen;
    const controller = condition && shown.get(condition.fieldId);
    if (
      !condition ||
      (controller &&
        conditionMet(
          controller,
          answers?.[controller.id],
          condition.values || [],
        ))
    )
      shown.set(field.id, field);
  }
  return fields.filter((field) => shown.has(field.id));
}

/** Enabled fields; a field linked to an inactive field can never appear. */
export function activeExaminationFields(fields: Row[] = []) {
  const kept = new Set<string>();
  return fields.filter((field) => {
    if (!field.enabled || (field.showWhen && !kept.has(field.showWhen.fieldId)))
      return false;
    kept.add(field.id);
    return true;
  });
}

/** Explains why a field's display condition cannot be saved, if it cannot. */
export function examinationConditionProblem(
  fields: Row[],
  field: Row,
  ar: boolean,
): string {
  const condition = field.showWhen;
  if (!condition) return "";
  const index = fields.findIndex((item) => item.id === field.id);
  const position = fields.findIndex((item) => item.id === condition.fieldId);
  const controller = fields[position];
  const label = examinationLabel(field, ar);
  if (!controller)
    return ar
      ? `البند «${label}» مرتبط ببند لم يعد موجودًا. اختر بندًا آخر أو أزل الربط.`
      : `“${label}” is linked to a field that no longer exists. Choose another field or remove the link.`;
  const name = examinationLabel(controller, ar);
  if (position >= index)
    return ar
      ? `يجب أن يأتي البند «${name}» قبل البند المرتبط به «${label}».`
      : `“${name}” must come before the field linked to it, “${label}”.`;
  if (!canControlVisibility(controller.type))
    return ar
      ? `البند «${name}» لم يعد من نوع اختيار أو مربع تأشير، فلا يمكن ربط «${label}» به.`
      : `“${name}” is no longer a choice or checkbox field, so “${label}” cannot depend on it.`;
  const values: string[] = condition.values || [];
  const allowed =
    controller.type === "checkbox"
      ? ["checked", "unchecked"]
      : (controller.options || []).map((option: Row) => option.id);
  if (
    !values.length ||
    (controller.type === "checkbox" && values.length !== 1) ||
    values.some((value) => !allowed.includes(value))
  )
    return ar
      ? `حدد الإجابة التي تُظهر البند «${label}».`
      : `Choose the answer that shows “${label}”.`;
  return "";
}
