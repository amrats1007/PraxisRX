import { RequiredMark } from "./required-mark";
import { useId } from "react";
import type { Row } from "./api";
import { day, useApp } from "./ui";
import { westernDigits } from "./i18n";
import "./patient-birth.css";

export function patientBirthPayload(values: Row, patient?: Row): Row {
  if (values.birthInputMode === "age") {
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
  const dob = westernDigits(patient.dob) || "—";
  return patient.dobEstimated
    ? `${dob} (${lang === "ar" ? "تقريبي" : "estimated"})`
    : dob;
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
  const mode = values.birthInputMode === "age" ? "age" : "dob";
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
          ar ? "إدخال السن أو تاريخ الميلاد" : "Enter age or date of birth"
        }
      >
        {(["dob", "age"] as const).map((value) => (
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
                    : "Use date of birth"
                  : ar
                    ? "إدخال السن"
                    : "Enter age"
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
          <input
            id={id + "-dob"}
            name="dob"
            aria-label={t("dob")}
            type="date"
            lang="en"
            min="1900-01-01"
            max={referenceDay || day()}
            required={required}
            value={values.dob ?? patient?.dob ?? ""}
            onChange={(event) =>
              onChange({ dob: event.target.value, dobEstimated: false })
            }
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
              : "An estimated birth date is calculated from the entered age."}
          </small>
        </div>
      )}
    </div>
  );
}
