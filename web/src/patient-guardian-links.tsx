import { resourceAccess } from "./permissions";
import { type Row } from "./api";
import { useApp, useResource } from "./ui";
import { UsersRound } from "lucide-react";
import { PatientFilePanel } from "./patient-file-panel";
import { hasPermission } from "./workspace-model";
import {
  BindingReview,
  VerifyBinding,
  ChildRequestReview,
  ProvisionGuardian,
  GuardianCredentialRecovery,
} from "./operations";
export function PatientGuardianLinks({
  patient,
  visitId,
}: {
  patient: Row;
  visitId?: string;
}) {
  const { actor, lang } = useApp(),
    ar = lang === "ar",
    allowed = resourceAccess(actor, "guardians.manage");
  const guardians = useResource<Row[]>(
    allowed ? "/staff/guardians?search=&limit=25" : null,
  );
  if (!allowed) return null;
  return (
    <div className="file-family-layout">
      <div className="file-section-stack">
        <PatientFilePanel
          icon={UsersRound}
          title={
            ar
              ? "روابط الأسرة والتحقق الحضوري"
              : "Family Links and In-Person Verification"
          }
        >
          <p className="callout">
            {ar
              ? "التحقق من العلاقة يحتاج حضور المريض فعليًا ومراجعة الهوية في العيادة. طلب الحجز أو الموعد المستقبلي وحده لا يُثبت العلاقة."
              : "Relationship verification requires in-person attendance and identity review at the clinic. A booking request or future appointment alone is insufficient."}
          </p>
          {visitId && (
            <p>
              {ar ? "الزيارة المحددة: " : "Selected Visit: "}
              {visitId}
            </p>
          )}
          <BindingReview patientId={patient.id} />
          {hasPermission(actor, "guardians.create") && (
            <VerifyBinding
              patientId={patient.id}
              guardians={guardians.data || []}
            />
          )}
        </PatientFilePanel>
        <ChildRequestReview patientId={patient.id} />
      </div>
      <div className="file-section-stack">
        <ProvisionGuardian />
        <GuardianCredentialRecovery guardians={guardians.data || []} />
      </div>
    </div>
  );
}
