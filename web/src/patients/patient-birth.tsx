import { numericDate } from "../clinic-settings/clinic-date";
import { NumericDateInput } from "../shared/numeric-date-input";
import { RequiredMark } from "../shared/required-mark";
import { useId } from "react";
import type { Row } from "../shared/api";
import { day, useApp } from "../shared/ui";
import { westernDigits } from "../shared/i18n";
import "./patient-birth.css";

/** Age is the default entry mode; an existing birth date keeps the date mode. */
export function patientBirthInputMode(values: Row, patient?: Row) {
  if (values.birthInputMode === "age" || values.birthInputMode === "dob")
    return values.birthInputMode as "age" | "dob";
  return String(values.dob ?? patient?.dob ?? "").trim() ? "dob" : "age";
}

export function patientBirthPayload(values: Row, patient?: Row): Row {
  if (patientBirthInputMode(values, patient) === "age") {
    const entered = ["ageYears", "ageMonths", "ageDays"].some(
      (key) => String(values[key] ?? "").trim() !== "",
    );
    return entered
      ? {
          dob: "",
          dobEstimated: true,
          age: {
            years: Number(values.ageYears || 0),
            months: Number(values.ageMonths || 0),
            days: Number(values.ageDays || 0),
            asOf: values.ageAsOf || day(),
          },
        }
      : { dob: "", dobEstimated: false };
  }
  const dob = values.dob ?? patient?.dob ?? "";
  const estimated =
    values.dobEstimated ?? (dob === patient?.dob && patient?.dobEstimated);
  return {
    dob,
    ...(estimated === undefined
      ? {}
      : { dobEstimated: estimated === true || estimated === "true" }),
  };
}

export function patientBirthDate(patient: Row, lang: string) {
  const dob = numericDate(westernDigits(patient.dob), lang) || "—";
  return patient.dobEstimated ? `≈ ${dob}` : dob;
}

export function PatientBirthFields({
  values,
  patient,
  onChange,
  required = true,
  referenceDay,
  compactAge = false,
  hideDateLabel = false,
}: {
  values: Row;
  patient?: Row;
  onChange: (patch: Row) => void;
  required?: boolean;
  referenceDay?: string;
  compactAge?: boolean;
  hideDateLabel?: boolean;
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const id = useId();
  const mode = patientBirthInputMode(values, patient);
  const ageEntered = ["ageYears", "ageMonths", "ageDays"].some(
    (key) => String(values[key] ?? "").trim() !== "",
  );
  return (
    <div
      className={`patient-birth-fields wide${compactAge ? " patient-birth-fields--compact-age" : ""}`}
      onChange={(event) => event.stopPropagation()}
    >
      <div
        className="patient-birth-choice"
        role="radiogroup"
        aria-label={
          ar ? "إدخال السن أو تاريخ الميلاد" : "Enter Age or Date of Birth"
        }
      >
        {(["age", "dob"] as const).map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="birthInputMode"
              value={value}
              checked={mode === value}
              aria-label={
                value === "dob"
                  ? ar
                    ? "استخدام تاريخ الميلاد"
                    : "Use Date of Birth"
                  : ar
                    ? "إدخال السن"
                    : "Enter Age"
              }
              onChange={() =>
                onChange(
                  value === "age"
                    ? {
                        birthInputMode: value,
                        ageAsOf: values.ageAsOf || referenceDay || day(),
                      }
                    : { birthInputMode: value, dobEstimated: false },
                )
              }
            />
            <span>
              {value === "dob" ? t("dob") : ar ? "السن" : "Age"}
              <RequiredMark
                required={
                  required &&
                  mode === value &&
                  (mode === "age" || hideDateLabel)
                }
              />
            </span>
          </label>
        ))}
      </div>
      {mode === "dob" ? (
        <label className="field">
          {!hideDateLabel && (
            <span>
              {t("dob")}
              <RequiredMark required={required} />
            </span>
          )}
          <NumericDateInput
            id={id + "-dob"}
            name="dob"
            aria-label={t("dob")}
            min="1900-01-01"
            max={referenceDay || day()}
            required={required}
            value={values.dob ?? patient?.dob ?? ""}
            onValue={(value) => onChange({ dob: value, dobEstimated: false })}
          />
        </label>
      ) : (
        <div
          role="group"
          aria-label={ar ? "السن" : "Age"}
          aria-describedby={compactAge ? id + "-age-hint" : undefined}
        >
          <div className="patient-age-values">
            {[
              ["ageYears", "السنوات", "Years", 150],
              ["ageMonths", "الشهور", "Months", 11],
              ["ageDays", "الأيام", "Days", 31],
            ].map(([key, labelAr, labelEn, max]) => (
              <label className="field" key={key}>
                <span>{ar ? labelAr : labelEn}</span>
                <input
                  name={String(key)}
                  aria-label={String(ar ? labelAr : labelEn)}
                  type="number"
                  inputMode="numeric"
                  lang="en"
                  min={0}
                  max={Number(max)}
                  step={1}
                  required={required && !ageEntered && key === "ageYears"}
                  placeholder={
                    compactAge ? String(ar ? labelAr : labelEn) : "0"
                  }
                  value={values[key] ?? ""}
                  onChange={(event) =>
                    onChange({
                      [key]: event.target.value,
                      ageAsOf: values.ageAsOf || referenceDay || day(),
                    })
                  }
                />
              </label>
            ))}
          </div>
          <small
            id={id + "-age-hint"}
            className={compactAge ? "patient-age-hint-compact" : undefined}
          >
            {ar
              ? "يُحسب تاريخ ميلاد تقريبي من السن المُدخل."
              : "An estimated date of birth is calculated from the entered age."}
          </small>
        </div>
      )}
    </div>
  );
}
