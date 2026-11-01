import type { ReactNode } from "react";
import { HeartHandshake, UsersRound } from "lucide-react";
import type { Row } from "./api";
import { PatientName, PatientNameIcon } from "./patient-name";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { useApp } from "./ui";
import { guardianPageAccess } from "./guardian-permissions";

export function GuardianPatientSummary({
  patient,
  children,
}: {
  patient?: Row;
  children?: ReactNode;
}) {
  const { lang } = useApp();
  if (!patient?.id || !patient.name) return null;
  return (
    <section
      className="guardian-patient-summary"
      aria-label={lang === "ar" ? "المريض المختار" : "Selected patient"}
    >
      <PatientNameIcon className="guardian-context-avatar" />
      <div className="guardian-context-identity">
        <span className="guardian-context-label">
          {lang === "ar" ? "الرعاية الخاصة بـ" : "Care for"}
        </span>
        <strong>
          <PatientName>{patient.name}</PatientName>
        </strong>
        <PatientNationalIdBadge patient={patient} />
      </div>
      {children && <div className="guardian-context-actions">{children}</div>}
    </section>
  );
}

export function GuardianSelectionEmpty() {
  const { actor, lang, navigate } = useApp();
  return (
    <div className="guardian-selection-empty" data-empty-state="true">
      <span className="guardian-empty-icon">
        <HeartHandshake size={30} aria-hidden="true" />
      </span>
      <h2>
        {lang === "ar"
          ? "اختر المريض لمتابعة رعايته"
          : "Choose a patient to continue"}
      </h2>
      <p>
        {lang === "ar"
          ? "اختر من المرضى المرتبطين بحسابك لعرض البيانات والخدمات الخاصة به."
          : "Choose a patient linked to your account to view their information and services."}
      </p>
      {navigate && guardianPageAccess(actor, "children") && (
        <button type="button" onClick={() => navigate("children")}>
          <UsersRound size={18} aria-hidden="true" />
          {lang === "ar" ? "المرضى المرتبطون" : "Linked patients"}
        </button>
      )}
    </div>
  );
}
