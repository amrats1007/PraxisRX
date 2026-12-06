import type { Row } from "../shared/api";
import { PatientNationalIdBadge } from "../patients/patient-national-id-badge";
import { displayLocale, type Lang } from "../shared/i18n";
import { patientBirthDate } from "../patients/patient-birth";
import { receptionAge, receptionPatientReference } from "../reception/reception-model";

export function doctorBirthDate(patient: Row, lang: Lang) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(patient.dob || ""))
    return patientBirthDate(patient, lang);
  const birth = new Date(patient.dob + "T00:00:00Z");
  if (
    Number.isNaN(birth.getTime()) ||
    birth.toISOString().slice(0, 10) !== patient.dob
  )
    return patientBirthDate(patient, lang);
  const label = new Intl.DateTimeFormat(displayLocale(lang), {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(birth);
  return patient.dobEstimated ? `≈ ${label}` : label;
}

export function doctorAge(patient: Row, referenceDay: string, lang: Lang) {
  return receptionAge(patient.dob, referenceDay, lang);
}

export function DoctorPatientMeta({
  patient,
  referenceDay,
  lang,
}: {
  patient: Row;
  referenceDay: string;
  lang: Lang;
}) {
  return (
    <span className="doctor-patient-meta">
      <span>{doctorAge(patient, referenceDay, lang)}</span>
      <span aria-hidden="true">·</span>
      <span>
        {lang === "ar" ? "ملف" : "Record"}{" "}
        <bdi>{receptionPatientReference(patient)}</bdi>
      </span>
      <PatientNationalIdBadge patient={patient} />
    </span>
  );
}
