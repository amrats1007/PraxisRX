import { memo, useEffect, useId, useState } from "react";
import { parse, type Row } from "./api";
import { date, useApp, useResource } from "./ui";
import { RegistrationSourceName } from "./registration-sources";
import { AppointmentSchedule } from "./appointment-schedule";
import { orderedMeasurementEntries } from "./measurement-order";
import { receptionCapabilities, receptionLabel } from "./reception-model";
import { visitPaymentLabel } from "./visit-payment-choice";
import {
  roomDuration,
  roomWaitDuration,
  roomSessionExit,
} from "./room-duration";
import {
  VisitDetailBody,
  hasVisitDetail,
  type VisitDetail,
} from "./visit-detail-body";
import {
  formattedMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";
import "./patient-visit-details.css";

export function usePatientVisitDetails(visits: Row[]) {
  const { actor, receptionAccessPending } = useApp();
  const access = receptionCapabilities(actor);
  const showMeasurements = access.intakeRead || access.clinicalRead;
  const definitions = useResource<Row>(
    showMeasurements && !receptionAccessPending
      ? "/staff/reception/intake-settings"
      : null,
  );
  const [now, setNow] = useState(Date.now);
  const hasActiveRoomSession = visits.some(
    (visit) =>
      visit.status === "in_room" &&
      visit.lifecycle !== "closed" &&
      (visit.roomSessions || []).some(
        (session: Row) => session.exitedAt == null,
      ),
  );
  useEffect(() => {
    if (!hasActiveRoomSession) return;
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [hasActiveRoomSession]);
  return {
    definitions: definitions.data,
    loading: definitions.loading,
    showMeasurements,
    now,
  };
}

export const PatientVisitDetails = memo(function PatientVisitDetails({
  visit,
  clinic,
  definitions,
  showMeasurements,
  now,
  booking,
}: {
  visit: Row;
  clinic: Row;
  definitions?: Row | null;
  showMeasurements: boolean;
  now: number;
  booking?: Row;
}) {
  const { lang } = useApp();
  const tableId = useId();
  const directRegistration = visit.registrationOrigin === "direct";
  const visitAt = directRegistration
    ? visit.slotAt
    : visit.arrivedAt || visit.createdAt;
  const timeLabel = directRegistration
    ? lang === "ar"
      ? "وقت التسجيل"
      : "Registration time"
    : lang === "ar"
      ? "وقت الحضور"
      : "Arrival time";
  const visitDate = date(visitAt, lang);
  const stage =
    visit.status === "post_consultation"
      ? lang === "ar"
        ? "تم الكشف"
        : "Examined"
      : visit.status === "cancelled" && lang === "ar"
        ? "ملغى"
        : receptionLabel(visit.status, lang);
  const duration = roomDuration(visit, now);
  const waitingDuration = roomWaitDuration(visitAt, visit.roomSessions || []);
  const timestamp = (value: string | null) =>
    hasVisitDetail(value) ? (
      <time dateTime={value!}>{date(value, lang)}</time>
    ) : null;
  const fields: VisitDetail[] = [
    [
      lang === "ar" ? "نوع الزيارة" : "Visit type",
      (clinic.visitTypes || []).find(
        (type: Row) => type.id === visit.visitType,
      )?.[lang === "ar" ? "nameAr" : "nameEn"] ||
        visit.visitType ||
        "—",
    ],
    [
      lang === "ar" ? "حالة الزيارة" : "Visit status",
      visit.lifecycle === "closed"
        ? lang === "ar"
          ? "مغلقة"
          : "Closed"
        : `${lang === "ar" ? "مفتوحة" : "Open"} (${stage})`,
    ],
    [
      lang === "ar" ? "أولوية الزيارة" : "Visit priority",
      receptionLabel(visit.priority, lang),
    ],
    [
      lang === "ar" ? "المصدر" : "Source",
      hasVisitDetail(visit.source) ? (
        <RegistrationSourceName value={visit.source} />
      ) : null,
    ],
  ];
  const hasBookingSchedule = hasVisitDetail(
    booking?.bookingDay || booking?.startAt || booking?.slotAt,
  );
  if (booking && (hasBookingSchedule || hasVisitDetail(booking.status)))
    fields.push([
      lang === "ar" ? "الحجز المرتبط" : "Linked booking",
      <>
        {hasBookingSchedule && (
          <AppointmentSchedule appointment={booking} lang={lang} />
        )}
        {hasBookingSchedule && hasVisitDetail(booking.status) && " · "}
        {hasVisitDetail(booking.status) && receptionLabel(booking.status, lang)}
      </>,
    ]);
  if (visit.registrationOrigin === "booking")
    fields.push([
      lang === "ar" ? "وقت الحجز" : "Booking time",
      timestamp(visit.bookingCreatedAt),
    ]);
  fields.push([timeLabel, timestamp(visitAt)]);
  const roomFields: VisitDetail[] = (visit.roomSessions || []).flatMap(
    (session: Row): VisitDetail[] => [
      [
        lang === "ar" ? "دخول الغرفة" : "Room entry",
        timestamp(session.enteredAt),
      ],
      [
        lang === "ar" ? "الخروج من الغرفة" : "Room exit",
        timestamp(roomSessionExit(visit, session)),
      ],
    ],
  );
  const labels: Record<string, [string, string]> = {
    weight: ["الوزن", "Weight"],
    height: ["الطول", "Height"],
    temperature: ["درجة الحرارة", "Temperature"],
  };
  const measurements: VisitDetail[] = showMeasurements
    ? orderedMeasurementEntries(
        Object.entries(parse(visit.observations) || {}),
        definitions?.fields || [],
      ).flatMap(([key, raw]) => {
        const observation: Row =
          typeof raw === "object" && raw !== null ? raw : { value: raw };
        if (!hasVisitDetail(observation.value)) return [];
        const definition = (definitions?.fields || []).find(
          (field: Row) => field.key === key,
        ) || {
          key,
          nameAr: labels[key]?.[0] || key,
          nameEn: labels[key]?.[1] || key,
        };
        const posture =
          key === "height" && observation.posture
            ? observation.posture === "recumbent"
              ? lang === "ar"
                ? "مستلقي"
                : "Recumbent"
              : lang === "ar"
                ? "واقف"
                : "Standing"
            : "";
        return [
          [
            measurementLabel(definition, lang),
            <>
              <bdi>
                {[
                  formattedMeasurementValue(
                    definition,
                    observation.value,
                    lang,
                  ),
                  observation.unit,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </bdi>
              {[
                posture,
                ...measurementLinkedDetails(definition, observation, lang),
              ]
                .filter(Boolean)
                .map((detail, index) => (
                  <span
                    className="patient-directory-measurement-detail"
                    key={index}
                  >
                    {" . "}
                    {detail}
                  </span>
                ))}
            </>,
          ],
        ];
      })
    : [];
  return (
    <table
      className="patient-visit-details"
      aria-label={`${lang === "ar" ? "بيانات الزيارة" : "Visit details"} · ${visitDate}`}
    >
      <colgroup>
        <col className="visit-detail-label" />
        <col />
        <col className="visit-detail-label" />
        <col />
      </colgroup>
      <VisitDetailBody
        prefix={`${tableId}-${visit.id}-details`}
        groups={[
          fields,
          roomFields,
          [
            [
              lang === "ar" ? "وقت الانتظار" : "Waiting time",
              waitingDuration === "—" ? null : (
                <bdi dir="ltr">{waitingDuration}</bdi>
              ),
            ],
            [
              lang === "ar" ? "وقت الكشف" : "Examination time",
              duration === "—" ? null : <bdi dir="ltr">{duration}</bdi>,
            ],
          ],
          [
            [
              lang === "ar" ? "طريقة الدفع" : "Payment method",
              visit.paymentMode === "transfer" &&
              !["wallet", "instapay"].includes(visit.transferType)
                ? lang === "ar"
                  ? "تحويل"
                  : "Transfer"
                : ["cash", "later", "transfer"].includes(visit.paymentMode)
                  ? visitPaymentLabel(visit, lang)
                  : "—",
            ],
            [lang === "ar" ? "الشكوى" : "Complaint", visit.chiefComplaint],
            [
              lang === "ar" ? "ملاحظات الزيارة" : "Visit notes",
              hasVisitDetail(visit.notes) ? (
                <span className="patient-directory-visit-notes">
                  {visit.notes}
                </span>
              ) : null,
            ],
            [
              lang === "ar" ? "ملاحظة للطبيب" : "Note for the doctor",
              hasVisitDetail(visit.doctorNote) ? (
                <span className="patient-directory-visit-notes">
                  {visit.doctorNote}
                </span>
              ) : null,
            ],
          ],
        ]}
      />
      {showMeasurements && measurements.length > 0 && (
        <VisitDetailBody
          prefix={`${tableId}-${visit.id}-measurements`}
          heading={
            lang === "ar"
              ? "القياسات والعلامات الحيوية"
              : "Measurements and vital signs"
          }
          groups={[measurements]}
        />
      )}
    </table>
  );
});
