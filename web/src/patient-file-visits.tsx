import { emptyDataText } from "./i18n";
import { useEffect, type ReactNode } from "react";
import {
  ArrowDown,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  UserRound,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { fileDate, fileDateTime } from "./patient-file-date";
import { hasPermission } from "./workspace-model";
import { receptionLabel } from "./reception-model";
import { HistoricalMeasurements } from "./clinical-tab-history";
import { PatientResultHistory } from "./patient-file-sections";
import { AppointmentSchedule } from "./appointment-schedule";

export function fileVisitDate(visit: Row, lang: string) {
  return fileDate(visit.arrivedAt || visit.createdAt || visit.slotAt);
}

export function PatientFileVisits({
  patientId,
  selectedVisitId,
  patientNumber,
  clinic,
  onVisit,
  onOpen,
  children,
}: {
  patientId: string;
  selectedVisitId?: string;
  patientNumber: string;
  clinic: Row;
  onVisit: (visit: Row) => void;
  onOpen?: (visit: Row) => void;
  children: ReactNode;
}) {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const allowed =
    hasPermission(actor, "clinical.read") && !receptionAccessPending;
  const visits = useResource<Row[]>(
    allowed
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const listed = visits.data?.find((v) => v.id === selectedVisitId);
  const exact = useResource<Row[]>(
    allowed && selectedVisitId && !listed
      ? `/staff/visits?id=${encodeURIComponent(selectedVisitId)}`
      : null,
  );
  const selected = listed || exact.data?.find((v) => v.id === selectedVisitId);
  const intakeFields = useResource<Row>(
    allowed ? "/staff/reception/intake-settings" : null,
  );
  const options =
    selected && !listed
      ? [selected, ...(visits.data || [])]
      : visits.data || [];
  useEffect(() => {
    if (
      allowed &&
      !selectedVisitId &&
      visits.data?.length &&
      !visits.error &&
      !visits.loading
    )
      onVisit(visits.data[0]);
  }, [
    allowed,
    selectedVisitId,
    visits.data,
    visits.error,
    visits.loading,
    onVisit,
  ]);
  if (!allowed) return null;
  const Chevron = ar ? ChevronLeft : ChevronRight;
  const typeName = (visit: Row) =>
    (clinic.visitTypes || []).find(
      (type: Row) => type.id === visit.visitType,
    )?.[ar ? "nameAr" : "nameEn"] ||
    visit.visitType ||
    "—";
  return (
    <div className="file-visits-layout">
      <aside
        className="file-visits-list file-panel"
        aria-labelledby="file-visits-title"
      >
        <h2 id="file-visits-title">
          {ar ? "تفاصيل الزيارات" : "Visit details"}
        </h2>
        {!listed && selected && (
          <p className="file-muted">
            {ar ? "الزيارة المختارة" : "Selected visit"}
          </p>
        )}
        <State resource={{ ...exact, hasMore: false }}>{null}</State>
        <State resource={{ ...visits, hasMore: false }}>
          <div className="file-visit-options">
            {options.map((visit) => (
              <button
                type="button"
                key={visit.id}
                className="file-visit-option"
                aria-pressed={visit.id === selectedVisitId}
                aria-label={`${ar ? "عرض زيارة" : "View visit"} ${fileVisitDate(visit, lang)}`}
                onClick={() => onVisit(visit)}
              >
                <Chevron size={20} aria-hidden="true" />
                <span className="file-visit-option-main">
                  <strong>
                    <bdi dir="ltr">{fileVisitDate(visit, lang)}</bdi>
                  </strong>
                  <span>{visit.chiefComplaint || typeName(visit)}</span>
                </span>
                <span className="file-visit-option-meta">
                  <span>{typeName(visit)}</span>
                  <span>{receptionLabel(visit.status, lang)}</span>
                  <span>
                    {visit.lifecycle === "closed"
                      ? ar
                        ? "زيارة مغلقة"
                        : "Closed visit"
                      : ar
                        ? "زيارة مفتوحة"
                        : "Open visit"}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {visits.data && options.length === 0 && (
            <p data-empty-state="true" className="file-muted">
              {emptyDataText(ar, "patientVisits")}
            </p>
          )}
          {visits.hasMore && (
            <button
              type="button"
              className="file-load-older"
              disabled={visits.loadingMore}
              onClick={visits.loadMore}
            >
              <ArrowDown size={17} aria-hidden="true" />
              {ar ? "تحميل زيارات أقدم" : "Load older visits"}
            </button>
          )}
        </State>
      </aside>
      <section
        className="file-visit-records file-panel"
        aria-label={ar ? "سجلات الزيارة المختارة" : "Selected visit records"}
      >
        {selectedVisitId ? (
          <>
            <header className="file-visit-heading">
              <div>
                <h2>
                  {ar ? "زيارة" : "Visit"}
                  {selected && (
                    <>
                      {" "}
                      <bdi dir="ltr">{fileVisitDate(selected, lang)}</bdi>
                    </>
                  )}
                </h2>
                {selected && (
                  <p className="file-visit-meta">
                    <CalendarDays size={16} aria-hidden="true" />
                    <bdi dir="ltr">
                      {fileDateTime(
                        selected.arrivedAt || selected.createdAt,
                        lang,
                      )}
                    </bdi>
                    <span>{typeName(selected)}</span>
                    <span>{receptionLabel(selected.status, lang)}</span>
                    <span>
                      {selected.lifecycle === "closed"
                        ? ar
                          ? "زيارة مغلقة"
                          : "Closed visit"
                        : ar
                          ? "زيارة مفتوحة"
                          : "Open visit"}
                    </span>
                  </p>
                )}
                {selected?.lifecycle === "closed" && selected.closedAt && (
                  <p className="file-muted">
                    {ar ? "وقت الإغلاق: " : "Closed at: "}
                    <bdi dir="ltr">{fileDateTime(selected.closedAt, lang)}</bdi>
                  </p>
                )}
                <p className="file-visit-source">
                  <UserRound size={16} aria-hidden="true" />
                  {ar ? "رقم المريض: " : "Patient number: "}
                  <bdi dir="ltr">
                    {selected?.patientNumber || patientNumber}
                  </bdi>
                </p>
                <p className="file-muted">
                  {ar
                    ? "السجلات محفوظة ببيانات الزيارة الأصلية."
                    : "Records retain the original visit identity."}
                </p>
              </div>
              {selected && onOpen && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => onOpen(selected)}
                >
                  <ExternalLink size={17} aria-hidden="true" />
                  {ar ? "فتح الزيارة" : "Open visit"}
                </button>
              )}
            </header>
            <div className="file-visit-record-list">
              {selected && (
                <>
                  {selected.appointmentId && (
                    <div className="file-linked-booking">
                      <strong>{ar ? "الحجز المرتبط" : "Linked booking"}</strong>
                      <AppointmentSchedule
                        appointment={{
                          bookingDay: selected.bookingDay,
                          bookingOrder: selected.bookingOrder,
                          startAt: selected.bookingStartAt,
                        }}
                        lang={lang}
                      />
                      {selected.bookingStatus && (
                        <span>
                          {receptionLabel(selected.bookingStatus, lang)}
                        </span>
                      )}
                    </div>
                  )}
                  <dl className="patient-file-facts file-visit-facts">
                    {[
                      [
                        ar ? "وقت تسجيل الزيارة" : "Visit registered at",
                        fileDateTime(selected.createdAt, lang),
                      ],
                      [
                        ar ? "وقت الحضور" : "Arrival time",
                        fileDateTime(selected.arrivedAt, lang),
                      ],
                      [
                        ar ? "الشكوى الرئيسية" : "Chief complaint",
                        selected.chiefComplaint,
                      ],
                      [
                        ar ? "الأولوية" : "Priority",
                        receptionLabel(selected.priority, lang),
                      ],
                      [
                        ar ? "ملاحظات التسجيل" : "Registration notes",
                        selected.notes,
                      ],
                      [
                        ar ? "ملاحظات الطبيب" : "Doctor notes",
                        selected.doctorNote,
                      ],
                      [
                        ar ? "المصدر" : "Source",
                        receptionLabel(selected.source, lang),
                      ],
                      ...(selected.cancellationReason
                        ? [
                            [
                              ar ? "سبب الإلغاء" : "Cancellation reason",
                              selected.cancellationReason,
                            ],
                          ]
                        : []),
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                  {!!selected.roomSessions?.length && (
                    <details className="file-room-sessions">
                      <summary>
                        {ar
                          ? "سجل دخول الغرفة والخروج منها"
                          : "Room entry and exit history"}
                      </summary>
                      {selected.roomSessions.map(
                        (session: Row, index: number) => (
                          <dl
                            className="patient-file-facts"
                            key={session.id || index}
                          >
                            <div>
                              <dt>{ar ? "دخول الغرفة" : "Room entry"}</dt>
                              <dd>{fileDateTime(session.enteredAt, lang)}</dd>
                            </div>
                            <div>
                              <dt>{ar ? "الخروج من الغرفة" : "Room exit"}</dt>
                              <dd>
                                {session.exitedAt
                                  ? fileDateTime(session.exitedAt, lang)
                                  : ar
                                    ? "لم تسجل مغادرة الغرفة"
                                    : "No room exit recorded"}
                              </dd>
                            </div>
                          </dl>
                        ),
                      )}
                    </details>
                  )}
                  <section className="file-visit-measurements">
                    <h3>
                      {ar
                        ? "القياسات والعلامات الحيوية"
                        : "Measurements and vital signs"}
                    </h3>
                    <State resource={intakeFields}>
                      <HistoricalMeasurements
                        visit={selected}
                        tab="visitIntake"
                        fields={intakeFields.data?.fields || []}
                      />
                    </State>
                  </section>
                </>
              )}
              {children}
              {selected && (
                <PatientResultHistory
                  key={selected.id}
                  patientId={selected.patientId || patientId}
                  visitId={selected.id}
                  visits={[selected]}
                />
              )}
            </div>
          </>
        ) : (
          <p className="file-muted">
            {ar
              ? "اختر زيارة لعرض سجلاتها."
              : "Select a visit to view its records."}
          </p>
        )}
      </section>
    </div>
  );
}
