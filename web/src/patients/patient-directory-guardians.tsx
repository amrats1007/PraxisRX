import { list, type Row } from "../shared/api";
import Modal from "../shared/modal";
import { Rows, State, useApp, useResource } from "../shared/ui";

export function PatientDirectoryGuardians({
  patient,
  onClose,
}: {
  patient: Row;
  onClose: () => void;
}) {
  const { lang, t } = useApp();
  const ar = lang === "ar";
  const profile = useResource<Row>(
    "/staff/patients/" + encodeURIComponent(patient.id),
  );
  return (
    <Modal
      title={ar ? "أولياء الأمور" : "Guardians"}
      subtitle={
        ar
          ? "أولياء الأمور المرتبطون بملف المريض"
          : "Guardians linked to the patient file"
      }
      className="patient-directory-guardians"
      loading={profile.loading}
      onClose={onClose}
      closeLabel={t("close")}
    >
      <State
        resource={{
          loading: profile.loading,
          error: profile.error,
          errorCode: profile.errorCode,
          reload: profile.reload,
        }}
      >
        <Rows
          rows={list(profile.data?.linkedGuardians)}
          emptyContext="patientGuardians"
          scrollLabel={ar ? "جدول أولياء الأمور" : "Guardians Table"}
          columns={[
            {
              key: "name",
              title: t("name"),
              render: (guardian) => guardian.name || "—",
            },
            {
              key: "relationship",
              title: t("relationship"),
              render: (guardian) => guardian.relationship || "—",
            },
            {
              key: "phone",
              title: t("phone"),
              render: (guardian) => (
                <bdi dir="ltr">{guardian.phone || "—"}</bdi>
              ),
            },
            {
              key: "address",
              title: t("address"),
              render: (guardian) => guardian.address || "—",
            },
          ]}
        />
      </State>
    </Modal>
  );
}
