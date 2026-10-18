import { useEffect, useRef } from "react";
import type { Row } from "./api";
import { westernDigits } from "./i18n";
import { day, useApp } from "./ui";

export function nationalIdBirth(value: string, referenceDay: string) {
  const id = westernDigits(value).trim();
  if (!/^[23][0-9]{13}$/.test(id)) return null;
  const year = 1700 + Number(id[0]) * 100 + Number(id.slice(1, 3));
  const month = Number(id.slice(3, 5)),
    date = Number(id.slice(5, 7));
  const parsed = new Date(Date.UTC(year, month - 1, date));
  const dob = `${year}-${id.slice(3, 5)}-${id.slice(5, 7)}`;
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== date ||
    dob > referenceDay
  )
    return null;
  return {
    dob,
    gender: Number(id[12]) % 2 ? "male" : "female",
    dobEstimated: false,
    birthInputMode: "dob",
  };
}

export function PatientNationalIdField({
  values,
  patient,
  onChange,
  referenceDay,
}: {
  values: Row;
  patient?: Row;
  onChange: (patch: Row) => void;
  referenceDay?: string;
}) {
  const { lang } = useApp();
  const ar = lang === "ar",
    today = referenceDay || day();
  const value = String(values.nationalId ?? patient?.nationalId ?? "");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.setCustomValidity(
      value && !nationalIdBirth(value, today)
        ? ar
          ? "راجع الرقم القومي وتاريخ الميلاد المدون به"
          : "Check the national ID and its encoded birth date"
        : "",
    );
  }, [value, today, ar]);
  return (
    <label className="field patient-national-id-field">
      <span>
        {ar ? "الرقم القومى" : "National ID"}{" "}
        <small className="muted">({ar ? "اختياري" : "Optional"})</small>
      </span>
      <input
        ref={input}
        name="nationalId"
        aria-label={ar ? "الرقم القومى" : "National ID"}
        type="text"
        inputMode="numeric"
        dir="ltr"
        lang="en"
        maxLength={14}
        value={value}
        onChange={(event) => {
          event.stopPropagation();
          const nationalId = westernDigits(event.target.value).trim();
          onChange({
            nationalId,
            ...(nationalIdBirth(nationalId, today) || {}),
          });
        }}
      />
    </label>
  );
}
