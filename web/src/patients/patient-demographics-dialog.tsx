import { useId, useState } from "react";
import type { Row } from "../shared/api";
import Modal from "../shared/modal";
import { PatientDemographics } from "./patient-demographics";
import { useApp } from "../shared/ui";
import "../reception/reception-dialogs.css";
import "../registration/registration-design.css";

export function PatientDemographicsDialog({
  patient,
  onClose,
  onSubmit,
}: {
  patient: Row;
  onClose: () => void;
  onSubmit: (values: Row) => Promise<any>;
}) {
  const { lang, t } = useApp();
  const formId = useId();
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <Modal
      id="reception-registration-dialog"
      className="registration-design registration-design--patient-only patient-demographics-dialog"
      title={lang === "ar" ? "تعديل البيانات الأساسية" : "Edit Basic Details"}
      subtitle={
        lang === "ar"
          ? "اسم المريض وبيانات الميلاد والاتصال"
          : "Patient name, birth and contact details"
      }
      closeLabel={t("close")}
      onClose={onClose}
      footer={
        <div className="reception-dialog-footer">
          <div className="registration-footer-actions" ref={setActionsTarget} />
        </div>
      }
    >
      <PatientDemographics
        key={patient.id + "|" + patient.version}
        patient={patient}
        editFirst={false}
        hideIdentityStatus
        registrationLayout
        formId={formId}
        actionsTarget={actionsTarget}
        onCancel={onClose}
        submitLabel={lang === "ar" ? "حفظ" : "Save"}
        onSubmit={onSubmit}
      />
    </Modal>
  );
}
