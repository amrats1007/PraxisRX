import type { Row } from "./api";
import { useApp } from "./ui";

export const examinationTypes: Record<string, [string, string]> = {
  text: ["نص قصير", "Short text"],
  textarea: ["نص طويل / حر", "Long / free text"],
  number: ["رقم", "Number"],
  select: ["قائمة اختيار واحد", "Single-select list"],
  multiselect: ["اختيار متعدد", "Multiple choices"],
  radio: ["اختيار واحد (راديو)", "Radio buttons"],
  checkbox: ["مربع تأشير", "Checkbox"],
  date: ["تاريخ", "Date"],
  time: ["وقت", "Time"],
  "datetime-local": ["تاريخ ووقت", "Date and time"],
  email: ["بريد إلكتروني", "Email"],
  tel: ["رقم هاتف", "Telephone"],
  url: ["رابط", "URL"],
};
export const hasExaminationOptions = (type: string) =>
  ["select", "radio", "multiselect"].includes(type);
export const examinationLabel = (field: Row, ar: boolean) =>
  field[ar ? "nameAr" : "nameEn"] ||
  field.nameAr ||
  field.nameEn ||
  (ar ? "بند جديد" : "New field");

export function ExaminationInput({
  field,
  value,
  onChange,
  disabled = false,
  name: inputName,
}: {
  field: Row;
  value: any;
  onChange: (value: any) => void;
  disabled?: boolean;
  name?: string;
}) {
  const { lang } = useApp(),
    ar = lang === "ar",
    label = examinationLabel(field, ar),
    name = inputName || "examination-" + field.id;
  const title = (
    <>
      {label}
      {field.unit && <small> · {field.unit}</small>}
      {field.required && (
        <b className="required" aria-hidden="true">
          {" "}
          *
        </b>
      )}
    </>
  );
  const help = field[ar ? "helpAr" : "helpEn"];
  const choice = (option: Row) => examinationLabel(option, ar);
  if (field.type === "radio" || field.type === "multiselect")
    return (
      <fieldset className="examination-choice-group" disabled={disabled}>
        <legend>{title}</legend>
        <div className="examination-choices">
          {(field.options || []).map((option: Row) => (
            <label className="check" key={option.id}>
              <input
                type={field.type === "radio" ? "radio" : "checkbox"}
                name={name}
                value={option.id}
                required={field.type === "radio" && field.required}
                checked={
                  field.type === "radio"
                    ? value === option.id
                    : Array.isArray(value) && value.includes(option.id)
                }
                onChange={(e) =>
                  onChange(
                    field.type === "radio"
                      ? option.id
                      : e.target.checked
                        ? [...(Array.isArray(value) ? value : []), option.id]
                        : (value || []).filter(
                            (id: string) => id !== option.id,
                          ),
                  )
                }
              />
              {choice(option)}
            </label>
          ))}
        </div>
        {help && <small className="muted">{help}</small>}
      </fieldset>
    );
  if (field.type === "checkbox")
    return (
      <div className="examination-boolean">
        <label className="check">
          <input
            type="checkbox"
            name={name}
            required={field.required}
            checked={value === true}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
          {title}
        </label>
        {help && <small className="muted">{help}</small>}
      </div>
    );
  return (
    <label
      className={
        "field examination-input " + (field.type === "textarea" ? "wide" : "")
      }
    >
      <span>{title}</span>
      {field.type === "select" ? (
        <select
          aria-label={label}
          name={name}
          value={value ?? ""}
          required={field.required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">—</option>
          {(field.options || []).map((option: Row) => (
            <option key={option.id} value={option.id}>
              {choice(option)}
            </option>
          ))}
        </select>
      ) : field.type === "textarea" ? (
        <textarea
          aria-label={label}
          name={name}
          value={value ?? ""}
          rows={3}
          required={field.required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          aria-label={label}
          name={name}
          type={field.type}
          step={field.type === "number" ? "any" : undefined}
          value={value ?? ""}
          required={field.required}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {help && <small className="muted">{help}</small>}
    </label>
  );
}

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
