import { emptyDataText } from "./i18n";
import { useEffect, type ReactNode } from "react";
import {
  ArrowDown,
  Activity,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  LockKeyhole,
  Stethoscope,
  UserRound,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { fileDate, fileDateTime } from "./patient-file-date";
import { emptyValueProps } from "./empty-value";
import { hasPermission } from "./workspace-model";
import { receptionLabel } from "./reception-model";
import { HistoricalMeasurements } from "./clinical-tab-history";
import { historyMeasurements } from "./clinical-tab-history-model";
import { PatientResultHistory } from "./patient-file-sections";
import { AppointmentSchedule } from "./appointment-schedule";
import { PatientVisitEventTimeline } from "./patient-visit-event-timeline";

export function fileVisitDate(visit: Row, lang: string) {
  return fileDate(visit.arrivedAt || visit.createdAt || visit.slotAt);
}

export function PatientFileVisits({
  patientId,
  selectedVisitId,
  patientNumber,
  clinic,
  onVisit,
  children,
}: {
  patientId: string;
  selectedVisitId?: string;
  patientNumber: string;
  clinic: Row;
  onVisit: (visit: Row) => void;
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
        <header className="file-visits-list-heading">
          <h2 id="file-visits-title">
            <CalendarDays size={20} aria-hidden="true" />
            {ar ? "تفاصيل الزيارات" : "Visit details"}
          </h2>
        </header>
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
                <span className="file-visit-option-main">
                  <strong>
                    <CalendarDays size={16} aria-hidden="true" />
                    <bdi dir="ltr">{fileVisitDate(visit, lang)}</bdi>
                  </strong>
                  <span>{typeName(visit)}</span>
                </span>
                <Chevron
                  className="file-visit-option-chevron"
                  size={18}
                  aria-hidden="true"
                />
                {visit.chiefComplaint && (
                  <span className="file-visit-option-complaint" dir="auto">
                    {visit.chiefComplaint}
                  </span>
                )}
                <span className="file-visit-option-meta">
                  <span
                    className="file-visit-status"
                    data-status={visit.status}
                  >
                    {receptionLabel(visit.status, lang)}
                  </span>
                  <span
                    className="file-visit-lifecycle"
                    data-lifecycle={visit.lifecycle}
                  >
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
              <div className="file-visit-heading-main">
                <span className="file-visit-heading-icon">
                  <CalendarDays size={24} aria-hidden="true" />
                </span>
                <div>
                  {selected && (
                    <p className="file-visit-eyebrow">{typeName(selected)}</p>
                  )}
                  <h2>
                    {ar ? "زيارة" : "Visit"}
                    {selected && (
                      <>
                        {" "}
                        <bdi dir="ltr">{fileVisitDate(selected, lang)}</bdi>
                      </>
                    )}
                  </h2>
                </div>
              </div>
              {selected && (
                <div className="file-visit-heading-status">
                  <span
                    className="file-visit-status"
                    data-status={selected.status}
                  >
                    {receptionLabel(selected.status, lang)}
                  </span>
                  <span
                    className="file-visit-lifecycle"
                    data-lifecycle={selected.lifecycle}
                  >
                    {selected.lifecycle === "closed" && (
                      <LockKeyhole size={13} aria-hidden="true" />
                    )}
                    {selected.lifecycle === "closed"
                      ? ar
                        ? "زيارة مغلقة"
                        : "Closed visit"
                      : ar
                        ? "زيارة مفتوحة"
                        : "Open visit"}
                  </span>
                </div>
              )}
              <div className="file-visit-heading-details">
                <p className="file-visit-source">
                  <UserRound size={15} aria-hidden="true" />
                  {ar ? "رقم المريض: " : "Patient number: "}
                  <bdi dir="ltr">
                    {selected?.patientNumber || patientNumber}
                  </bdi>
                </p>
                {selected && (
                  <p className="file-visit-meta">
                    <Clock3 size={15} aria-hidden="true" />
                    <bdi dir="ltr">
                      {fileDateTime(
                        selected.arrivedAt || selected.createdAt,
                        lang,
                      )}
                    </bdi>
                  </p>
                )}
                {selected?.lifecycle === "closed" && selected.closedAt && (
                  <p className="file-visit-meta">
                    <LockKeyhole size={15} aria-hidden="true" />
                    {ar ? "وقت الإغلاق: " : "Closed at: "}
                    <bdi dir="ltr">{fileDateTime(selected.closedAt, lang)}</bdi>
                  </p>
                )}
              </div>
            </header>
            <div className="file-visit-record-list">
              <PatientVisitEventTimeline
                key={`${selected?.patientId || patientId}|${selectedVisitId}`}
                patientId={selected?.patientId || patientId}
                visitId={selectedVisitId}
                clinic={clinic}
                intakeFields={intakeFields.data?.fields || []}
              />
              {selected && (
                <details className="file-visit-current-details">
                  <summary>
                    <ClipboardList size={18} aria-hidden="true" />
                    {ar ? "البيانات الحالية للزيارة" : "Current visit details"}
                  </summary>
                  <div className="file-visit-current-detail-sections">
                    {selected.appointmentId && (
                      <div className="file-linked-booking">
                        <strong>
                          {ar ? "الحجز المرتبط" : "Linked booking"}
                        </strong>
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
                    <section className="file-visit-section">
                      <h3>
                        <ClipboardList size={18} aria-hidden="true" />
                        {ar ? "بيانات التسجيل" : "Registration details"}
                      </h3>
                      <dl className="patient-file-facts file-visit-facts">
                        {[
                          [
                            ar ? "وقت تسجيل الزيارة" : "Visit registered at",
                            fileDateTime(selected.createdAt, lang),
                            "ltr",
                          ],
                          [
                            ar ? "وقت الحضور" : "Arrival time",
                            fileDateTime(selected.arrivedAt, lang),
                            "ltr",
                          ],
                          [
                            ar ? "الأولوية" : "Priority",
                            receptionLabel(selected.priority, lang),
                          ],
                          [
                            ar ? "المصدر" : "Source",
                            receptionLabel(selected.source, lang),
                          ],
                        ].map(([label, value, direction]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd {...emptyValueProps(value, lang)}>
                              <bdi dir={direction || "auto"}>
                                {value || "—"}
                              </bdi>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                    <section className="file-visit-section file-visit-notes">
                      <h3>
                        <FileText size={18} aria-hidden="true" />
                        {ar ? "الشكوى والملاحظات" : "Complaint and notes"}
                      </h3>
                      <dl className="patient-file-facts file-visit-facts">
                        {[
                          [
                            "complaint",
                            ar ? "الشكوى الرئيسية" : "Chief complaint",
                            selected.chiefComplaint,
                          ],
                          [
                            "notes",
                            ar ? "ملاحظات التسجيل" : "Registration notes",
                            selected.notes,
                          ],
                          [
                            "doctorNote",
                            ar ? "ملاحظة للطبيب" : "Note for the doctor",
                            selected.doctorNote,
                          ],
                          ...(selected.cancellationReason
                            ? [
                                [
                                  "cancellation",
                                  ar ? "سبب الإلغاء" : "Cancellation reason",
                                  selected.cancellationReason,
                                ],
                              ]
                            : []),
                        ].map(([key, label, value]) => (
                          <div key={key} data-field={key}>
                            <dt>{label}</dt>
                            <dd dir="auto" {...emptyValueProps(value, lang)}>
                              {value || "—"}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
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
                    <section className="file-visit-section file-visit-measurements">
                      <h3>
                        <Activity size={18} aria-hidden="true" />
                        {ar
                          ? "القياسات والعلامات الحيوية"
                          : "Measurements and vital signs"}
                      </h3>
                      <State resource={intakeFields}>
                        {historyMeasurements(selected, "visitIntake").length ? (
                          <HistoricalMeasurements
                            visit={selected}
                            tab="visitIntake"
                            fields={intakeFields.data?.fields || []}
                          />
                        ) : (
                          <p className="file-muted" data-empty-state="compact">
                            {ar
                              ? "لا توجد قياسات أو علامات حيوية مسجلة لهذه الزيارة."
                              : "No measurements or vital signs are recorded for this visit."}
                          </p>
                        )}
                      </State>
                    </section>
                  </div>
                </details>
              )}
              <section className="file-visit-section file-visit-clinical">
                <h3>
                  <Stethoscope size={18} aria-hidden="true" />
                  {ar ? "السجلات السريرية" : "Clinical records"}
                </h3>
                {children}
              </section>
              {selected && (
                <section className="file-visit-results">
                  <PatientResultHistory
                    key={selected.id}
                    patientId={selected.patientId || patientId}
                    visitId={selected.id}
                    visits={[selected]}
                  />
                </section>
              )}
              <p className="file-muted file-visit-origin">
                {ar
                  ? "السجلات محفوظة ببيانات الزيارة الأصلية."
                  : "Records retain the original visit identity."}
              </p>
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
