import { useState } from "react";
import { ApiError } from "../shared/api";
import Modal from "../shared/modal";
import { ActionButton } from "../shared/action-button";
import type { ReceptionRow } from "./reception-model";
import { PreparationForm } from "../visits/visit-preparation-form";
import { useApp } from "../shared/ui";

const errorMessages: Record<string, [string, string]> = {
  attendance_revert_blocked: [
    "لا يمكن إلغاء تسجيل الحضور بعد تسجيل قياسات أو مدفوعات أو بيانات أخرى على الزيارة.",
    "Attendance can't be undone after measurements, payments or other visit data were recorded.",
  ],
  attendance_not_from_booking: [
    "إلغاء تسجيل الحضور متاح لزيارات الحجز فقط.",
    "Only visits registered from a booking can return to the booking list.",
  ],
  attendance_day_mismatch: [
    "يمكن إرجاع زيارات يوم العمل الحالي فقط إلى قائمة الحجز.",
    "Only visits of the current workday can return to the booking list.",
  ],
  visit_not_waiting: [
    "لم تعد الزيارة في قائمة الانتظار.",
    "The visit is no longer waiting.",
  ],
};

// Undo a booking's attendance: the waiting visit is removed and its booking
// returns to the same day's booking list.
export function ReceptionVisitUnarriveDialog({
  row,
  onClose,
  onSaved,
}: {
  row: ReceptionRow;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { lang, notify } = useApp();
  const ar = lang === "ar";
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const formId = `reception-unarrive-${row.visitId}`;
  const label = ar ? "تأكيد إلغاء الحضور" : "Confirm Undo";
  return (
    <Modal
      id="reception-unarrive-dialog"
      title={ar ? "إلغاء تسجيل الحضور" : "Undo Attendance"}
      subtitle={
        ar
          ? "إعادة الزيارة إلى قائمة الحجوزات"
          : "Return the visit to the bookings list"
      }
      className="reception-restore-confirmation reception-unarrive-confirmation"
      closeLabel={ar ? "إغلاق" : "Close"}
      onClose={onClose}
      footer={
        <div className="reception-dialog-footer" ref={setFooter}>
          <ActionButton action="cancel" type="button" onClick={onClose}>
            {ar ? "إلغاء" : "Cancel"}
          </ActionButton>
        </div>
      }
    >
      <p>
        {ar
          ? "هل تريد إلغاء تسجيل حضور المريض؟ ستُحذف الزيارة من قائمة الانتظار ويعود الحجز إلى آخر قائمة الحجز لنفس اليوم."
          : "Undo this patient's attendance? The visit leaves the waiting list and the booking returns to the end of the same day's booking list."}
      </p>
      <PreparationForm
        draftKey={`unarrive:${row.visitId}`}
        stage="visit.unarrive"
        section="unarrive"
        version={row.version}
        path={`/staff/visits/${encodeURIComponent(row.visitId || "")}/unarrive`}
        body={(values) => ({ version: values.__version })}
        formId={formId}
        submitTarget={footer}
        submitClassName="primary"
        submitLabel={label}
        label={label}
        onSaved={() => {
          onSaved?.();
          onClose();
        }}
        onError={(error) => {
          if (!(error instanceof ApiError)) return false;
          const message = errorMessages[error.code || ""];
          if (!message) return false;
          notify(message[ar ? 0 : 1]);
          return true;
        }}
      >
        {null}
      </PreparationForm>
    </Modal>
  );
}
