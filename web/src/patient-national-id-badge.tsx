import { IdCard } from "lucide-react";
import type { Row } from "./api";
import { westernDigits } from "./i18n";
import { useApp } from "./ui";
import { hasPermission } from "./workspace-model";
import "./patient-national-id-badge.css";

export function patientNationalId(patient?: Row | null) {
  const value = patient?.nationalId ?? patient?.patientNationalId;
  return typeof value === "string" ? westernDigits(value).trim() : "";
}

export function PatientNationalIdBadge({ patient }: { patient?: Row | null }) {
  const { lang, actor, receptionAccessPending } = useApp();
  const value = patientNationalId(patient);
  if (
    !value ||
    receptionAccessPending ||
    !(actor?.portal === "guardian" || hasPermission(actor, "patients.read"))
  )
    return null;
  const label = lang === "ar" ? "الرقم القومى" : "National ID";
  return (
    <span
      className="patient-national-id-badge"
      data-field="nationalId"
      data-tooltip={`${label}: ${value}`}
      aria-description={`${label}: ${value}`}
    >
      <IdCard size={13} aria-hidden="true" />
      <bdi dir="ltr">{value}</bdi>
    </span>
  );
}
