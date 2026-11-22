import { RequiredMark } from "./required-mark";
import { type ReactNode, type ChangeEvent } from "react";
import { type Row } from "./api";
import { useApp } from "./ui";
import { fieldPlaceholder } from "./field-placeholder";
import {
  hasMeasurementValue,
  linkedMeasurementFields,
  linkedMeasurementName,
  measurementLabel,
  measurementRanges,
  measurementType,
} from "./intake-measurements";
import "./intake-measurements.css";
import { measurementUnitLabel } from "./measurement-units";

export function MeasurementFieldInput({
  field,
  name = field.key,
  value,
  defaultValue,
  onValueChange,
  required = false,
  requiredIndicator = required,
  label,
  help,
  warning,
  disabled,
}: {
  field: Row;
  name?: string;
  value?: unknown;
  defaultValue?: unknown;
  onValueChange?: (value: string) => void;
  required?: boolean;
  requiredIndicator?: boolean;
  label?: string;
  help?: string;
  /** A non-blocking review prompt; saving remains allowed. */
  warning?: string;
  disabled?: boolean;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const type = measurementType(field);
  const displayedValue = String((onValueChange ? value : defaultValue) ?? "");
  const historicalInput =
    displayedValue !== "" &&
    ((type === "number" &&
      (!displayedValue.trim() || !Number.isFinite(Number(displayedValue)))) ||
      (type === "date" &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(displayedValue) ||
          !Number.isFinite(Date.parse(displayedValue + "T00:00:00Z")) ||
          new Date(displayedValue + "T00:00:00Z").toISOString().slice(0, 10) !==
            displayedValue)));
  const title =
    label ||
    measurementLabel(field, lang) +
      (field.unit ? " · " + measurementUnitLabel(field.unit, lang) : "");
  const props = {
    name,
    "aria-label": label || measurementLabel(field, lang),
    required,
    "aria-required": requiredIndicator || undefined,
    disabled,
    ...(onValueChange
      ? {
          value: String(value ?? ""),
          onChange: (
            event: ChangeEvent<
              HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >,
          ) => onValueChange(event.target.value),
        }
      : { defaultValue: String(defaultValue ?? "") }),
  };
  return (
    <label className="field measurement-field">
      <span>
        {title}
        <RequiredMark required={requiredIndicator} />
      </span>
      {type === "select" || type === "boolean" ? (
        <select {...props}>
          <option value="" data-field-placeholder="true">
            {fieldPlaceholder(title, "select", lang)}
          </option>
          {(type === "select" ||
            (type === "boolean" &&
              !["true", "false"].includes(displayedValue))) &&
            displayedValue &&
            !(field.options || []).some(
              (option: Row) => String(option.value) === displayedValue,
            ) && <option value={displayedValue}>{displayedValue}</option>}
          {type === "boolean" ? (
            <>
              <option value="true">{ar ? "نعم" : "Yes"}</option>
              <option value="false">{ar ? "لا" : "No"}</option>
            </>
          ) : (
            (field.options || []).map((option: Row) => (
              <option key={option.value} value={option.value}>
                {measurementLabel(option, lang)}
              </option>
            ))
          )}
        </select>
      ) : type === "textarea" ? (
        <textarea
          {...props}
          rows={3}
          placeholder={fieldPlaceholder(title, "textarea", lang)}
        />
      ) : (
        <input
          {...props}
          type={
            historicalInput
              ? "text"
              : type === "date"
                ? "date"
                : type === "number"
                  ? "number"
                  : "text"
          }
          lang={type === "number" || type === "date" ? "en" : undefined}
          inputMode={type === "number" ? "decimal" : undefined}
          step={type === "number" ? "any" : undefined}
          min={
            type === "number"
              ? ["weight", "height", "headCircumference", "bmi"].includes(
                  field.key,
                )
                ? 0.01
                : measurementRanges[field.key]?.min
              : undefined
          }
          max={
            type === "number" ? measurementRanges[field.key]?.max : undefined
          }
          placeholder={
            measurementUnitLabel(field.unit, lang) ||
            fieldPlaceholder(title, type, lang)
          }
        />
      )}
      {help && <small>{help}</small>}
      {warning && (
        <small className="measurement-warning" role="status">
          {warning}
        </small>
      )}
    </label>
  );
}

export function MeasurementInputGroup({
  measurement,
  children,
  posture,
  defaultPosture,
  onPostureChange,
  linkedValues = {},
  onLinkedValueChange,
  linkedDisabled,
  onClearLinked,
  canClearLinked,
  postureDisabled,
  postureRequired = true,
}: {
  measurement: Row;
  children: ReactNode;
  posture?: string;
  defaultPosture?: string;
  onPostureChange?: (value: string) => void;
  linkedValues?: Row;
  onLinkedValueChange?: (name: string, value: string) => void;
  linkedDisabled?: (field: Row) => boolean;
  onClearLinked?: (name: string) => void;
  canClearLinked?: (field: Row) => boolean;
  postureDisabled?: boolean;
  postureRequired?: boolean;
}) {
  const { lang } = useApp(),
    ar = lang === "ar";
  const height = measurement.key === "height";
  const linkedFields = linkedMeasurementFields(measurement);
  const fallback = defaultPosture || measurement.defaultPosture || "standing";
  return (
    <div
      className={
        height || linkedFields.length
          ? "measurement-input-group measurement-linked-group" +
            (height ? " measurement-height-group" : "")
          : "measurement-input-group"
      }
      role={height || linkedFields.length ? "group" : undefined}
      aria-label={
        height
          ? ar
            ? "الطول ووضع القياس"
            : "Height and Posture"
          : linkedFields.length
            ? measurementLabel(measurement, lang)
            : undefined
      }
    >
      {children}
      {height && (
        <label className="field height-posture-field">
          <span>
            {ar ? "وضع قياس الطول" : "Height Posture"}
            <RequiredMark required={postureRequired} />
          </span>
          <select
            name="posture"
            aria-label={ar ? "وضع قياس الطول" : "Height Posture"}
            required={postureRequired}
            disabled={postureDisabled}
            {...(onPostureChange
              ? {
                  value: posture ?? fallback,
                  onChange: (event: ChangeEvent<HTMLSelectElement>) =>
                    onPostureChange(event.target.value),
                }
              : { defaultValue: fallback })}
          >
            <option value="" data-field-placeholder="true" hidden disabled>
              {fieldPlaceholder(
                ar ? "وضع قياس الطول" : "Height posture",
                "select",
              )}
            </option>
            <option value="standing">{ar ? "واقف" : "Standing"}</option>
            <option value="recumbent">{ar ? "مستلقي" : "Recumbent"}</option>
          </select>
        </label>
      )}
      {linkedFields.map((linked) => {
        const name = linkedMeasurementName(measurement.key, linked.key);
        return (
          <div className="measurement-linked-control" key={linked.key}>
            <MeasurementFieldInput
              field={linked}
              name={name}
              requiredIndicator={
                !!linked.required &&
                hasMeasurementValue(linkedValues[measurement.key])
              }
              disabled={linkedDisabled?.(linked)}
              defaultValue={linkedValues[name] ?? linked.defaultValue}
              {...(onLinkedValueChange
                ? {
                    value: linkedValues[name] ?? linked.defaultValue,
                    onValueChange: (value: string) =>
                      onLinkedValueChange(name, value),
                  }
                : {})}
              help={
                linked.required
                  ? ar
                    ? "مطلوب مع هذا القياس"
                    : "Required with this measurement"
                  : undefined
              }
            />
            {canClearLinked?.(linked) && (
              <button
                data-action="delete"
                type="button"
                className="measurement-clear"
                onClick={() => onClearLinked?.(name)}
              >
                {ar ? "حذف" : "Delete"} · {measurementLabel(linked, lang)}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
