import { fieldPlaceholder } from "../shared/field-placeholder";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "../shared/api";
import { westernDigits } from "../shared/i18n";
import { day, useApp } from "../shared/ui";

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
  const { lang, actor } = useApp();
  const ar = lang === "ar",
    today = referenceDay || day();
  const value = String(values.nationalId ?? patient?.nationalId ?? "");
  const normalized = westernDigits(value).trim();
  const canCheck =
    actor?.portal === "staff" &&
    actor.permissions.some((p) =>
      ["*", "patients.create", "patients.register"].includes(p),
    );
  const checkKey = JSON.stringify([actor?.id, patient?.id, normalized]);
  const [checked, setChecked] = useState<{
    key: string;
    duplicate: boolean;
  } | null>(null);
  const duplicate = canCheck && checked?.key === checkKey && checked.duplicate;
  const duplicateMessage = ar
    ? "الرقم القومي مسجل لمريض آخر. لا يمكن تكراره؛ راجع الرقم أو افتح ملف المريض المسجل."
    : "This national ID is registered to another patient. Check the ID or open the existing patient file.";
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!canCheck || !nationalIdBirth(normalized, today)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api(
        "/staff/patients/national-id-check",
        "POST",
        {
          nationalId: normalized,
          ...(patient?.id ? { patientId: patient.id } : {}),
        },
        undefined,
        undefined,
        { signal: controller.signal, background: true },
      ).then(
        () => {
          if (!controller.signal.aborted)
            setChecked({ key: checkKey, duplicate: false });
        },
        (error) => {
          if (!controller.signal.aborted)
            setChecked({
              key: checkKey,
              duplicate:
                error instanceof ApiError &&
                error.code === "duplicate_national_id",
            });
        },
      );
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalized, today, canCheck, checkKey, patient?.id, ar]);
  useEffect(() => {
    input.current?.setCustomValidity(
      value && !nationalIdBirth(value, today)
        ? ar
          ? "راجع الرقم القومي وتاريخ الميلاد المدون به"
          : "Check the national ID and its encoded date of birth"
        : duplicate
          ? duplicateMessage
          : "",
    );
  }, [value, today, ar, duplicate, duplicateMessage]);
  return (
    <label className="field patient-national-id-field">
      <span>
        {ar ? "الرقم القومى" : "National ID"}{" "}
        <small className="muted">({ar ? "اختياري" : "Optional"})</small>
      </span>
      <input
        placeholder={fieldPlaceholder(
          ar ? "الرقم القومى" : "National ID",
          "text",
        )}
        ref={input}
        name="nationalId"
        aria-label={ar ? "الرقم القومى" : "National ID"}
        aria-invalid={duplicate || undefined}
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
