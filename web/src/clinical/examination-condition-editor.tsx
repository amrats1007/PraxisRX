import { GitBranch } from "lucide-react";
import type { Row } from "../shared/api";
import {
  canControlVisibility,
  examinationConditionProblem,
  examinationLabel,
} from "./examination-values";

/** Short description of when a linked field appears, for lists and previews. */
export function examinationConditionSummary(
  fields: Row[],
  field: Row,
  ar: boolean,
): string {
  const condition = field.showWhen;
  if (!condition) return "";
  const controller = fields.find((item) => item.id === condition.fieldId);
  if (!controller)
    return ar ? "مرتبط ببند غير متاح" : "Linked to a Missing Field";
  const name = examinationLabel(controller, ar);
  const values: string[] = condition.values || [];
  if (controller.type === "checkbox")
    return values[0] === "unchecked"
      ? ar
        ? `يظهر عند عدم تفعيل «${name}»`
        : `Shown when “${name}” is not checked`
      : ar
        ? `يظهر عند تفعيل «${name}»`
        : `Shown when “${name}” is checked`;
  const answers = (controller.options || [])
    .filter((option: Row) => values.includes(option.id))
    .map((option: Row) => examinationLabel(option, ar))
    .join(ar ? " أو " : " or ");
  return ar
    ? `يظهر عند اختيار ${answers ? `«${answers}»` : "إجابة محددة"} فى «${name}»`
    : `Shown when “${name}” is ${answers ? `“${answers}”` : "a chosen answer"}`;
}

/**
 * Lets an administrator show a field only after a particular answer to an
 * earlier choice or checkbox field. Chained links ("and so on") work because
 * any earlier field, including a linked one, may control a later field.
 */
export function ExaminationConditionEditor({
  fields,
  field,
  ar,
  disabled,
  onChange,
}: {
  fields: Row[];
  field: Row;
  ar: boolean;
  disabled: boolean;
  onChange: (showWhen: Row | undefined) => void;
}) {
  const index = fields.findIndex((item) => item.id === field.id);
  const candidates = fields
    .slice(0, Math.max(index, 0))
    .filter((item) => canControlVisibility(item.type));
  const condition = field.showWhen;
  const controller =
    condition && fields.find((item) => item.id === condition.fieldId);
  const values: string[] = condition?.values || [];
  const problem = examinationConditionProblem(fields, field, ar);
  const label = examinationLabel(field, ar);
  const linkLabel = ar ? "يظهر هذا البند" : "Show This Field";
  const choose = (id: string) => {
    if (!id) return onChange(undefined);
    const next = fields.find((item) => item.id === id);
    onChange({
      fieldId: id,
      values: next?.type === "checkbox" ? ["checked"] : [],
    });
  };
  return (
    <div className="examination-condition-editor">
      <h3>
        <GitBranch size={17} aria-hidden="true" />
        {ar ? "ربط البند وشرط ظهوره" : "Field Link and Display Condition"}
      </h3>
      <label className="field">
        <span>{linkLabel}</span>
        <select
          aria-label={`${linkLabel}: ${label}`}
          disabled={disabled || (!candidates.length && !condition)}
          value={condition?.fieldId || ""}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="">
            {ar ? "دائمًا (غير مرتبط ببند آخر)" : "Always (Not Linked)"}
          </option>
          {candidates.map((item) => (
            <option key={item.id} value={item.id}>
              {(ar ? "حسب إجابة: " : "Depending on: ") +
                examinationLabel(item, ar)}
            </option>
          ))}
          {condition && !candidates.includes(controller as Row) && (
            <option value={condition.fieldId}>
              {controller
                ? examinationLabel(controller, ar)
                : ar
                  ? "بند غير متاح"
                  : "Unavailable Field"}
            </option>
          )}
        </select>
      </label>
      {!candidates.length && !condition && (
        <small className="muted">
          {ar
            ? "لربط هذا البند ببند آخر، أضف قبله بند اختيار (قائمة، راديو، اختيار متعدد) أو مربع تأشير."
            : "To link this field, place a choice field (list, radio, multiple choice) or a checkbox before it."}
        </small>
      )}
      {controller && controller.type === "checkbox" && (
        <fieldset className="examination-condition-values">
          <legend>
            {ar
              ? `عندما يكون «${examinationLabel(controller, ar)}»`
              : `When “${examinationLabel(controller, ar)}” is`}
          </legend>
          {(
            [
              ["checked", ar ? "مفعّل" : "Checked"],
              ["unchecked", ar ? "غير مفعّل" : "Not Checked"],
            ] as const
          ).map(([value, text]) => (
            <label className="check" key={value}>
              <input
                type="radio"
                name={"examination-condition-" + field.id}
                value={value}
                disabled={disabled}
                checked={values[0] === value}
                onChange={() =>
                  onChange({ fieldId: controller.id, values: [value] })
                }
              />
              {text}
            </label>
          ))}
        </fieldset>
      )}
      {controller &&
        canControlVisibility(controller.type) &&
        controller.type !== "checkbox" && (
          <fieldset className="examination-condition-values">
            <legend>
              {ar
                ? `عند اختيار أي من إجابات «${examinationLabel(controller, ar)}» التالية`
                : `When “${examinationLabel(controller, ar)}” has any of these answers`}
            </legend>
            {(controller.options || []).map((option: Row, position: number) => (
              <label className="check" key={option.id}>
                <input
                  type="checkbox"
                  value={option.id}
                  disabled={disabled}
                  checked={values.includes(option.id)}
                  onChange={(event) =>
                    onChange({
                      fieldId: controller.id,
                      values: (controller.options || [])
                        .map((item: Row) => item.id)
                        .filter((id: string) =>
                          id === option.id
                            ? event.target.checked
                            : values.includes(id),
                        ),
                    })
                  }
                />
                {examinationLabel(option, ar) ||
                  (ar ? `اختيار ${position + 1}` : `Choice ${position + 1}`)}
              </label>
            ))}
          </fieldset>
        )}
      {condition && !problem && (
        <p className="examination-condition-summary">
          {examinationConditionSummary(fields, field, ar)}
          {field.required &&
            (ar
              ? "، ويكون مطلوبًا فقط أثناء ظهوره."
              : "; it is required only while shown.")}
        </p>
      )}
      {problem && (
        <p className="examination-condition-problem" role="status">
          {problem}
        </p>
      )}
    </div>
  );
}
