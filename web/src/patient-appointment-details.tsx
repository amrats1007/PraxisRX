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
    singleColumnBelow = 0,
  }: {
    appointment: Row;
    clinic: Row;
    singleColumnBelow?: number;
  }) {
    const { lang } = useApp();
    const ar = lang === "ar";
    const tableId = useId();
    const timestamp = (value?: string | null) =>
      hasVisitDetail(value) ? (
        <time dateTime={value!}>{date(value, lang)}</time>
      ) : null;
    // Same reading order as a visit's details: what it is, where it stands
    // and how it was registered; then when it is scheduled and was booked or
    // attended; then notes and the complaint. Each inner list is one row.
    const rows: VisitDetail[][] = [
      [
        [
          ar ? "نوع الزيارة" : "Visit Type",
          (clinic.visitTypes || []).find(
            (type: Row) => type.id === appointment.visitType,
          )?.[ar ? "nameAr" : "nameEn"] || appointment.visitType,
        ],
        [
          ar ? "أولوية الزيارة" : "Visit Priority",
          receptionLabel(appointment.priority, lang),
        ],
      ],
      [
        [
          ar ? "حالة الزيارة" : "Visit Status",
          ar && appointment.status === "scheduled"
            ? "حجز"
            : receptionLabel(appointment.status, lang),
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
      ],
      [
        [
          ar ? "المصدر" : "Source",
          hasVisitDetail(appointment.source) ? (
            <RegistrationSourceName value={appointment.source} />
          ) : null,
        ],
        [
          ar ? "طريقة الدفع" : "Payment Method",
          appointment.paymentMode ? visitPaymentLabel(appointment, lang) : null,
        ],
      ],
      [
        [
          ar ? "تاريخ الزيارة" : "Visit Date",
          appointment.bookingDay ? (
            <time
              dateTime={appointment.bookingDay}
              data-booking-day={appointment.bookingDay}
              dir="ltr"
            >
              {fileDate(appointment.bookingDay, lang)}
            </time>
          ) : (
            timestamp(appointment.startAt || appointment.slotAt)
          ),
        ],
        // A timed booking pairs its date with its end; a positioned booking
        // has no end, so its booking time takes that place.
        [
          ar ? "نهاية الموعد" : "Scheduled End",
          !appointment.bookingDay ? timestamp(appointment.endAt) : null,
        ],
        [ar ? "وقت الحجز" : "Booking Time", timestamp(appointment.createdAt)],
        [ar ? "وقت الحضور" : "Arrival Time", timestamp(appointment.arrivedAt)],
      ],
      [
        [ar ? "ملاحظات الزيارة" : "Visit Notes", appointment.notes],
        [ar ? "ملاحظة للطبيب" : "Note to Doctor", appointment.doctorNote],
        [ar ? "الشكوى" : "Complaint", appointment.chiefComplaint],
        [
          ar ? "سبب الإلغاء" : "Cancellation Reason",
          appointment.cancelledReason,
        ],
      ],
    ];
    return (
      <table
        className="patient-visit-details"
        aria-label={`${ar ? "بيانات الزيارة المحجوزة" : "Booked Visit Details"} · ${fileDate(appointment.bookingDay || appointment.startAt || appointment.createdAt, lang)}`}
      >
        <colgroup>
          <col className="visit-detail-label" />
          <col />
          <col className="visit-detail-label" />
          <col />
        </colgroup>
        <VisitDetailBody
          prefix={`${tableId}-${appointment.id}-booking`}
          singleColumnBelow={singleColumnBelow}
          rowPerGroup
          groups={rows}
        />
      </table>
    );
  },
);
