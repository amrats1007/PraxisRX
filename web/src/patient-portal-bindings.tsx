import { UsersRound } from "lucide-react";
import { type Row } from "./api";
import { resourceAccess } from "./permissions";
import { PatientFilePanel, PatientFileEmpty } from "./patient-file-panel";
import { State, useApp, useResource, date } from "./ui";

export function PatientPortalBindings({ patientId }: { patientId: string }) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const allowed = resourceAccess(actor, "guardians.manage");
  const resource = useResource<Row[]>(
    allowed
      ? `/staff/bindings?patientId=${encodeURIComponent(patientId)}&limit=100`
      : null,
  );
  if (!allowed) return null;
  return (
    <PatientFilePanel
      icon={UsersRound}
      title={ar ? "حسابات البوابة المرتبطة" : "Linked portal accounts"}
    >
      <State resource={resource}>
        {resource.data?.length ? (
          <ul>
            {resource.data.map((binding) => {
              const revoked = binding.revokedAt || binding.revoked_at;
              const verified = binding.verifiedAt || binding.verified_at;
              return (
                <li key={binding.id}>
                  <strong>
                    {binding.guardianName ||
                      binding.guardian_name ||
                      (ar ? "حساب ولي الأمر" : "Guardian account")}
                  </strong>
                  <p>
                    {revoked
                      ? ar
                        ? "ارتباط ملغى"
                        : "Revoked link"
                      : verified
                        ? ar
                          ? "ارتباط موثّق بالعيادة"
                          : "Clinic-verified link"
                        : ar
                          ? "بانتظار التحقق"
                          : "Awaiting verification"}
                    {verified ? ` · ${date(verified, lang)}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <PatientFileEmpty>
            {ar
              ? "لا توجد حسابات بوابة مرتبطة بهذا المريض."
              : "No portal accounts are linked to this patient."}
          </PatientFileEmpty>
        )}
      </State>
    </PatientFilePanel>
  );
}
