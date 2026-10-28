import { memo, useId } from "react";
import type { Row } from "./api";
import { date, useApp } from "./ui";
import { fileDate } from "./patient-file-date";
import { receptionLabel } from "./reception-model";
import { RegistrationSourceName } from "./registration-sources";
import { visitPaymentLabel } from "./visit-payment-choice";
import {
  VisitDetailBody,
  hasVisitDetail,
  type VisitDetail,
} from "./visit-detail-body";
import "./patient-visit-details.css";

export const PatientAppointmentDetails = memo(
  function PatientAppointmentDetails({
    appointment,
    clinic,
  }: {
    appointment: Row;
    clinic: Row;
  }) {
    const { lang } = useApp();
    const ar = lang === "ar";
    const tableId = useId();
    const timestamp = (value?: string | null) =>
      hasVisitDetail(value) ? (
        <time dateTime={value!}>{date(value, lang)}</time>
      ) : null;
    const fields: VisitDetail[] = [
      [
        ar ? "نوع الزيارة" : "Visit type",
        (clinic.visitTypes || []).find(
          (type: Row) => type.id === appointment.visitType,
        )?.[ar ? "nameAr" : "nameEn"] || appointment.visitType,
      ],
      [
        ar ? "حالة الزيارة" : "Visit status",
        ar && appointment.status === "scheduled"
          ? "حجز"
          : receptionLabel(appointment.status, lang),
      ],
      [
        ar ? "أولوية الزيارة" : "Visit priority",
        receptionLabel(appointment.priority, lang),
      ],
      [
        ar ? "المصدر" : "Source",
        hasVisitDetail(appointment.source) ? (
          <RegistrationSourceName value={appointment.source} />
        ) : null,
      ],
    ];
    const schedule: VisitDetail[] = [
      [
        ar ? "موعد الزيارة" : "Visit date",
        appointment.bookingDay ? (
          <time
            dateTime={appointment.bookingDay}
            data-booking-day={appointment.bookingDay}
            dir="ltr"
          >
            {fileDate(appointment.bookingDay)}
          </time>
        ) : (
          timestamp(appointment.startAt || appointment.slotAt)
        ),
      ],
      [
        ar ? "الدور" : "Position",
        appointment.bookingDay &&
        Number.isInteger(appointment.bookingOrder) &&
        appointment.bookingOrder > 0 ? (
          <bdi dir="ltr" data-booking-order={appointment.bookingOrder}>
            {appointment.bookingOrder}
          </bdi>
        ) : null,
      ],
      [
        ar ? "نهاية الموعد" : "Scheduled end",
        !appointment.bookingDay ? timestamp(appointment.endAt) : null,
      ],
      [ar ? "وقت الحجز" : "Booking time", timestamp(appointment.createdAt)],
      [ar ? "وقت الحضور" : "Arrival time", timestamp(appointment.arrivedAt)],
      [
        ar ? "طريقة الدفع" : "Payment method",
        appointment.paymentMode === "transfer" &&
        !["wallet", "instapay"].includes(appointment.transferType)
          ? ar
            ? "تحويل"
            : "Transfer"
          : ["cash", "later", "transfer"].includes(appointment.paymentMode)
            ? visitPaymentLabel(appointment, lang)
            : null,
      ],
    ];
    return (
      <table
        className="patient-visit-details"
        aria-label={`${ar ? "بيانات الزيارة المحجوزة" : "Booked visit details"} · ${fileDate(appointment.bookingDay || appointment.startAt || appointment.createdAt)}`}
      >
        <colgroup>
          <col className="visit-detail-label" />
          <col />
          <col className="visit-detail-label" />
          <col />
        </colgroup>
        <VisitDetailBody
          prefix={`${tableId}-${appointment.id}-booking`}
          groups={[
            fields,
            schedule,
            [
              [ar ? "الشكوى" : "Complaint", appointment.chiefComplaint],
              [ar ? "ملاحظات الزيارة" : "Visit notes", appointment.notes],
              [
                ar ? "ملاحظة للطبيب" : "Note for the doctor",
                appointment.doctorNote,
              ],
              [
                ar ? "سبب الإلغاء" : "Cancellation reason",
                appointment.cancelledReason,
              ],
            ],
          ]}
        />
      </table>
    );
  },
);
