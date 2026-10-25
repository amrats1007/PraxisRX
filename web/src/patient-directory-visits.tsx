import { RegistrationSourceName } from "./registration-sources";
import { orderedMeasurementEntries } from "./measurement-order";
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { parse, type Row } from "./api";
import { Empty, State, date, useApp, useResource } from "./ui";
import { receptionCapabilities, receptionLabel } from "./reception-model";
import { ReceptionPagination } from "./reception-pagination";
import { visitPaymentLabel } from "./visit-payment-choice";
import { roomDuration } from "./room-duration";
import {
  formattedMeasurementValue,
  measurementLabel,
  measurementLinkedDetails,
} from "./intake-measurements";

type VisitDetail = [string, ReactNode];

const hasVisitDetail = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  (typeof value !== "string" || (value.trim() !== "" && value.trim() !== "—"));

function detailRows(fields: VisitDetail[], prefix: string) {
  const populated = fields.filter(([, value]) => hasVisitDetail(value));
  return populated.flatMap((_, index) =>
    index % 2
      ? []
      : [
          <tr key={index}>
            {populated.slice(index, index + 2).map((field, offset) => {
              const position = index + offset;
              const id = `${prefix}-${position}`;
              return (
                <Fragment key={position}>
                  <th scope="row" id={id}>
                    {field[0]}
                  </th>
                  <td
                    headers={id}
                    colSpan={index + 1 === populated.length ? 3 : undefined}
                  >
                    {field[1]}
                  </td>
                </Fragment>
              );
            })}
          </tr>,
        ],
  );
}

export function PatientDirectoryVisits({
  patientId,
  clinic,
}: {
  patientId: string;
  clinic: Row;
}) {
  const { lang, t, actor, receptionAccessPending } = useApp();
  const tableId = useId();
  const access = receptionCapabilities(actor);
  const showMeasurements = access.intakeRead || access.clinicalRead;
  const definitions = useResource<Row>(
    showMeasurements && !receptionAccessPending
      ? "/staff/reception/intake-settings"
      : null,
  );
  const visits = useResource<Row[]>(
    !receptionAccessPending
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=10`
      : null,
    "page",
  );
  const [now, setNow] = useState(Date.now);
  const hasActiveRoomSession = (visits.data || []).some(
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
  return (
    <div className="patient-directory-visits">
      <State
        resource={{
          loading: visits.loading,
          error: visits.error,
          reload: visits.reload,
        }}
      >
        {visits.data?.length ? (
          <div className="patient-directory-visit-list">
            {visits.data.map((visit, index) => {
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
              const duration = roomDuration(visit, now);
              const timestamp = (value: string | null) =>
                hasVisitDetail(value) ? (
                  <time dateTime={value!}>{date(value, lang)}</time>
                ) : null;
              const fields: VisitDetail[] = [
                [timeLabel, timestamp(visitAt)],
                [
                  lang === "ar" ? "نوع الزيارة" : "Visit type",
                  (clinic.visitTypes || []).find(
                    (type: Row) => type.id === visit.visitType,
                  )?.[lang === "ar" ? "nameAr" : "nameEn"] ||
                    visit.visitType ||
                    "—",
                ],
                [t("status"), receptionLabel(visit.status, lang)],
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
              ];
              const roomFields: VisitDetail[] = (
                visit.roomSessions || []
              ).flatMap((session: Row): VisitDetail[] => [
                [
                  lang === "ar" ? "دخول الغرفة" : "Room entry",
                  timestamp(session.enteredAt),
                ],
                [
                  lang === "ar" ? "الخروج من الغرفة" : "Room exit",
                  timestamp(session.exitedAt),
                ],
              ]);
              const labels: Record<string, [string, string]> = {
                weight: ["الوزن", "Weight"],
                height: ["الطول", "Height"],
                temperature: ["درجة الحرارة", "Temperature"],
              };
              const measurements: VisitDetail[] = showMeasurements
                ? orderedMeasurementEntries(
                    Object.entries(parse(visit.observations) || {}),
                    definitions.data?.fields || [],
                  ).flatMap(([key, raw]) => {
                    const observation: Row =
                      typeof raw === "object" && raw !== null
                        ? raw
                        : { value: raw };
                    if (!hasVisitDetail(observation.value)) return [];
                    const definition = (definitions.data?.fields || []).find(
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
                            ...measurementLinkedDetails(
                              definition,
                              observation,
                              lang,
                            ),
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
                <Fragment key={visit.id}>
                  {index > 0 && (
                    <hr className="patient-directory-visit-separator" />
                  )}
                  <table
                    aria-label={`${lang === "ar" ? "بيانات الزيارة" : "Visit details"} · ${visitDate}`}
                  >
                    <colgroup>
                      <col className="visit-detail-label" />
                      <col />
                      <col className="visit-detail-label" />
                      <col />
                    </colgroup>
                    <tbody>
                      {detailRows(fields, `${tableId}-${visit.id}-details`)}
                      {duration !== "—" && (
                        <tr>
                          <th
                            scope="row"
                            colSpan={2}
                            id={`${tableId}-${visit.id}-duration`}
                          >
                            {lang === "ar"
                              ? "إجمالي الوقت بغرفة الكشف"
                              : "Total time in examination room"}
                          </th>
                          <td
                            colSpan={2}
                            headers={`${tableId}-${visit.id}-duration`}
                          >
                            <bdi dir="ltr">{duration}</bdi>
                          </td>
                        </tr>
                      )}
                      {detailRows(roomFields, `${tableId}-${visit.id}-rooms`)}
                      {detailRows(
                        [
                          [
                            lang === "ar" ? "الشكوى" : "Complaint",
                            visit.chiefComplaint,
                          ],
                          [
                            lang === "ar" ? "ملاحظات الزيارة" : "Visit notes",
                            hasVisitDetail(visit.notes) ? (
                              <span className="patient-directory-visit-notes">
                                {visit.notes}
                              </span>
                            ) : null,
                          ],
                        ],
                        `${tableId}-${visit.id}-notes`,
                      )}
                      {hasVisitDetail(visit.doctorNote) && (
                        <tr>
                          <th
                            scope="row"
                            id={`${tableId}-${visit.id}-doctor-note`}
                          >
                            {lang === "ar"
                              ? "ملاحظات للطبيب"
                              : "Notes for the doctor"}
                          </th>
                          <td
                            className="patient-directory-visit-notes"
                            colSpan={3}
                            headers={`${tableId}-${visit.id}-doctor-note`}
                          >
                            {visit.doctorNote}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {showMeasurements && measurements.length > 0 && (
                      <tbody>
                        <tr className="patient-directory-measurements-heading">
                          <th colSpan={4} scope="colgroup">
                            {lang === "ar"
                              ? "القياسات والعلامات الحيوية"
                              : "Measurements and vital signs"}
                          </th>
                        </tr>
                        {detailRows(
                          measurements,
                          `${tableId}-${visit.id}-measurements`,
                        )}
                      </tbody>
                    )}
                  </table>
                </Fragment>
              );
            })}
          </div>
        ) : (
          <Empty context="patientVisits" />
        )}
      </State>
      {!visits.error && (
        <ReceptionPagination
          page={visits.page}
          hasPrevious={visits.hasPrevious}
          hasMore={visits.hasMore}
          loading={visits.fetching}
          onPrevious={visits.previousPage}
          onNext={visits.loadMore}
        />
      )}
    </div>
  );
}
