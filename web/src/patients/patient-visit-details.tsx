import { memo, useEffect, useId, useState } from "react";
import { parse, type Row } from "../shared/api";
import { date, useApp, useResource } from "../shared/ui";
import { fileDate } from "./patient-file-date";
import { visitDateValue } from "../visits/visit-date";
import { RegistrationSourceName } from "../registration/registration-sources";
import { orderedMeasurementEntries } from "../measurements/measurement-order";
import { receptionCapabilities, receptionLabel } from "../reception/reception-model";
import { visitPaymentLabel } from "../finance/visit-payment-choice";
import { visitTypeName } from "./patient-visit-type-name";
import {
  roomDuration,
  roomWaitDuration,
  roomSessionExit,
} from "../reception/room-duration";
import {
  VisitDetailBody,
  hasVisitDetail,
  type VisitDetail,
} from "../visits/visit-detail-body";
import {
  formattedMeasurementResult,
  measurementLabel,
  measurementLinkedDetails,
} from "../measurements/intake-measurements";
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
  showMeasurements: allowMeasurements,
  now,
  guardian = false,
  singleColumnBelow = 0,
}: {
  visit: Row;
  clinic: Row;
  definitions?: Row | null;
  showMeasurements: boolean;
  now?: number;
  guardian?: boolean;
  singleColumnBelow?: number;
}) {
  const { lang } = useApp();
  const tableId = useId();
  const sourceName = guardian
    ? (lang === "ar" ? visit.sourceNameAr : visit.sourceNameEn) ||
      visit.sourceNameAr ||
      visit.sourceNameEn
    : undefined;
  const directRegistration = visit.registrationOrigin === "direct";
  const visitAt = directRegistration
    ? visit.slotAt
    : visit.arrivedAt || visit.createdAt;
  const timeLabel = directRegistration
    ? lang === "ar"
      ? "وقت التسجيل"
      : "Registration Time"
    : lang === "ar"
      ? "وقت الحضور"
      : "Arrival Time";
  const visitDate = fileDate(visitDateValue(visit), lang);
  const stage =
    visit.status === "post_consultation"
      ? lang === "ar"
        ? "تم الكشف"
        : "Consulted"
      : visit.status === "cancelled" && lang === "ar"
        ? "ملغى"
        : receptionLabel(visit.status, lang);
  const roomSessions = guardian ? [] : visit.roomSessions || [];
  const duration = guardian ? "—" : roomDuration(visit, now ?? Date.now());
  const waitingDuration = roomWaitDuration(visitAt, roomSessions);
  const timestamp = (value: string | null) =>
    hasVisitDetail(value) ? (
      <time dateTime={value!}>{date(value, lang)}</time>
    ) : null;
  // Every visit is given a queue position when it is registered.
  const position = [visit.queueOrder, visit.bookingOrder].find(
    (value) => Number.isInteger(value) && value > 0,
  );
  // Rows read in the order the visit happened: what it is, where it stands
  // and how it was registered; then its times from booking to the end of the
  // consultation; then the registration notes and the intake complaint, which
  // the measurements below complete. Each inner list is one row.
  const summary: VisitDetail[][] = [
    [
      [
        lang === "ar" ? "نوع الزيارة" : "Visit Type",
        visitTypeName(visit, clinic, lang === "ar") || "—",
      ],
      [
        lang === "ar" ? "أولوية الزيارة" : "Visit Priority",
        receptionLabel(visit.priority, lang),
      ],
    ],
    [
      [
        lang === "ar" ? "حالة الزيارة" : "Visit Status",
        guardian
          ? null
          : visit.lifecycle === "closed"
            ? lang === "ar"
              ? "مغلقة"
              : "Closed"
            : `${lang === "ar" ? "مفتوحة" : "Open"} (${stage})`,
      ],
      [
        lang === "ar" ? "الدور" : "Position",
        guardian || position === undefined ? null : (
          <bdi dir="ltr" data-queue-order={position}>
            {position}
          </bdi>
        ),
      ],
    ],
    [
      [
        lang === "ar" ? "المصدر" : "Source",
        hasVisitDetail(visit.source)
          ? sourceName || <RegistrationSourceName value={visit.source} />
          : null,
      ],
      [
        lang === "ar" ? "طريقة الدفع" : "Payment Method",
        visit.paymentMode ? visitPaymentLabel(visit, lang) : null,
      ],
    ],
  ];
  const visitTime: VisitDetail = [timeLabel, timestamp(visitAt)];
  const waiting: VisitDetail = [
    lang === "ar" ? "وقت الانتظار" : "Waiting Time",
    waitingDuration === "—" ? null : <bdi dir="ltr">{waitingDuration}</bdi>,
  ];
  // A booking pairs its booking and arrival times; a direct registration
  // pairs its registration time with the wait before the room.
  const timing: VisitDetail[][] =
    visit.registrationOrigin === "booking"
      ? [
          [
            [
              lang === "ar" ? "وقت الحجز" : "Booking Time",
              timestamp(visit.bookingCreatedAt),
            ],
            visitTime,
          ],
          [waiting],
        ]
      : [[visitTime, waiting]];
  const roomFields: VisitDetail[][] = roomSessions.map(
    (session: Row): VisitDetail[] => [
      [
        lang === "ar" ? "دخول الغرفة" : "Room Entry",
        timestamp(session.enteredAt),
      ],
      [
        lang === "ar" ? "الخروج من الغرفة" : "Room Exit",
        timestamp(roomSessionExit(visit, session)),
      ],
    ],
  );
  const labels: Record<string, [string, string]> = {
    weight: ["الوزن", "Weight"],
    height: ["الطول", "Height"],
    temperature: ["درجة الحرارة", "Temperature"],
  };
  const showMeasurements = !guardian && allowMeasurements;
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
                {formattedMeasurementResult(
                  definition,
                  observation.value,
                  observation.unit,
                  lang,
                )}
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
      aria-label={`${lang === "ar" ? "بيانات الزيارة" : "Visit Details"} · ${visitDate}`}
    >
      <colgroup>
        <col className="visit-detail-label" />
        <col />
        <col className="visit-detail-label" />
        <col />
      </colgroup>
      <VisitDetailBody
        singleColumnBelow={singleColumnBelow}
        prefix={`${tableId}-${visit.id}-details`}
        rowPerGroup
        groups={[
          ...summary,
          ...timing,
          ...roomFields,
          [
            [
              lang === "ar" ? "وقت الكشف" : "Examination Time",
              duration === "—" ? null : <bdi dir="ltr">{duration}</bdi>,
            ],
          ],
          [
            [
              lang === "ar" ? "ملاحظات الزيارة" : "Visit Notes",
              !guardian && hasVisitDetail(visit.notes) ? (
                <span className="patient-directory-visit-notes">
                  {visit.notes}
                </span>
              ) : null,
            ],
            [
              lang === "ar" ? "ملاحظة للطبيب" : "Note to Doctor",
              !guardian && hasVisitDetail(visit.doctorNote) ? (
                <span className="patient-directory-visit-notes">
                  {visit.doctorNote}
                </span>
              ) : null,
            ],
            [lang === "ar" ? "الشكوى" : "Complaint", visit.chiefComplaint],
          ],
        ]}
      />
      {showMeasurements && measurements.length > 0 && (
        <VisitDetailBody
          singleColumnBelow={singleColumnBelow}
          prefix={`${tableId}-${visit.id}-measurements`}
          heading={
            lang === "ar"
              ? "القياسات والعلامات الحيوية"
              : "Measurements and Vital Signs"
          }
          groups={[measurements]}
        />
      )}
    </table>
  );
});
