import { RotateCcw } from "lucide-react";
import type { Row } from "../shared/api";
import { receptionAppointmentDay } from "./reception-model";
import {
  PreparationForm,
  existingScopedRecord,
} from "../visits/visit-preparation-form";
import { useApp } from "../shared/ui";
import {
  registrationPolicyBlock,
  useRegistrationPolicy,
} from "../registration/registration-policy-access";

export function ReceptionBookingRestore({
  row,
  disabled,
  onSaved,
}: {
  row: Row;
  disabled?: boolean;
  onSaved: () => void;
}) {
  const { lang } = useApp();
  const blocked = registrationPolicyBlock(
    useRegistrationPolicy(),
    "restore",
    lang === "ar",
  );
  disabled = disabled || !!blocked;
  const day = receptionAppointmentDay(row);
  const read = (id: string) => {
    if (id !== row.id)
      throw new Error(
        lang === "ar"
          ? "راجع الحجز الأصلي قبل الاسترجاع"
          : "Review the original booking before restoring",
      );
    const query = new URLSearchParams({
      patientId: row.patientId,
      day,
      status: "scheduled",
    });
    return existingScopedRecord(
      `/staff/appointments?${query}`,
      id,
      (record) =>
        record.patientId === row.patientId &&
        record.status === "scheduled" &&
        receptionAppointmentDay(record) === day &&
        record.version > row.version &&
        !record.arrivedAt &&
        !record.visitId &&
        !record.receptionArrivedAt,
    );
  };
  return (
    <fieldset
      className="reception-visit-restore"
      disabled={disabled}
      data-tooltip={blocked || undefined}
      aria-description={blocked || undefined}
    >
      <PreparationForm
        draftKey={`appointment-restore:${row.id}`}
        stage="appointment.restore"
        section="appointmentRestore"
        version={row.version}
        path={`/staff/appointments/${row.id}/restore`}
        body={(values) => ({ version: values.__version })}
        submitClassName="reception-icon-action"
        submitLabel={
          lang === "ar"
            ? "إرجاع إلى آخر دور بالحجز"
            : "Restore to End of Booking List"
        }
        label={<RotateCcw size={18} aria-hidden="true" />}
        confirmation={{
          title:
            lang === "ar" ? "تأكيد إرجاع الزيارة" : "Confirm Visit Restoration",
          message:
            lang === "ar"
              ? "هل تريد إرجاع الزيارة إلى «محجوز»؟ ستُضاف إلى آخر الدور في قائمة الحجز للتاريخ المحدد."
              : "Restore this visit to Booked? It will be added at the end of the booking list for its scheduled date.",
          confirmLabel: lang === "ar" ? "تأكيد الإرجاع" : "Confirm Restore",
          subtitle:
            lang === "ar"
              ? "إعادة الزيارة إلى قائمة الحجز"
              : "Return the visit to the booking list",
          disabled,
        }}
        recoveryReview={{ scope: row.id, read, onAdopt: onSaved }}
        onSaved={onSaved}
      >
        {null}
      </PreparationForm>
    </fieldset>
  );
}
