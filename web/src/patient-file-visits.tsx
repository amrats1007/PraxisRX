import { emptyDataText } from "./i18n";
import { useEffect } from "react";
import {
  ArrowDown,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { fileDate } from "./patient-file-date";
import { hasPermission } from "./workspace-model";
import { PatientVisitEventTimeline } from "./patient-visit-event-timeline";

export function fileVisitDate(visit: Row, lang: string) {
  if (visit.kind === "appointment")
    return fileDate(
      visit.bookingDay
        ? `${visit.bookingDay}T12:00:00Z`
        : visit.startAt || visit.createdAt,
    );
  return fileDate(visit.arrivedAt || visit.createdAt || visit.slotAt);
}

export function PatientFileVisits({
  patientId,
  selectedVisitId,
  selectedAppointmentId,
  clinic,
  onVisit,
}: {
  patientId: string;
  selectedVisitId?: string;
  selectedAppointmentId?: string;
  clinic: Row;
  onVisit: (visit: Row) => void;
}) {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const allowed =
    hasPermission(actor, "clinical.read") && !receptionAccessPending;
  const visits = useResource<Row>(
    allowed
      ? `/staff/patient-visit-history?patientId=${encodeURIComponent(patientId)}&kind=all&context=clinical&limit=25`
      : null,
  );
  const items: Row[] = visits.data?.items || [];
  const listed = selectedVisitId
    ? items.find((v) => v.kind === "visit" && v.id === selectedVisitId)
    : selectedAppointmentId
      ? items.find(
          (v) =>
            v.kind === "visit" && v.appointmentId === selectedAppointmentId,
        ) ||
        items.find(
          (v) => v.kind === "appointment" && v.id === selectedAppointmentId,
        )
      : undefined;
  const exact = useResource<Row[]>(
    allowed && selectedVisitId && !listed
      ? `/staff/visits?id=${encodeURIComponent(selectedVisitId)}`
      : null,
  );
  const exactBooking = useResource<Row>(
    allowed && selectedAppointmentId && !listed
      ? `/staff/patient-visit-history?patientId=${encodeURIComponent(patientId)}&kind=all&context=clinical&appointmentId=${encodeURIComponent(selectedAppointmentId)}&limit=1`
      : null,
  );
  const exactVisit = exact.data?.find((v) => v.id === selectedVisitId);
  const selected: Row | undefined =
    listed ||
    (selectedVisitId && exactVisit
      ? { ...exactVisit, kind: "visit" }
      : exactBooking.data?.items?.[0]);
  const isBooking = selected
    ? selected.kind === "appointment"
    : !!selectedAppointmentId && !selectedVisitId;
  const intakeFields = useResource<Row>(
    allowed ? "/staff/reception/intake-settings" : null,
  );
  const options =
    selected && !listed
      ? [
          selected,
          ...items.filter(
            (row) =>
              !(
                selected.kind === "visit" &&
                row.kind === "appointment" &&
                selected.appointmentId === row.id
              ),
          ),
        ]
      : items;
  useEffect(() => {
    if (allowed && selectedAppointmentId && selected?.kind === "visit") {
      onVisit(selected);
      return;
    }
    if (
      allowed &&
      !selectedVisitId &&
      !selectedAppointmentId &&
      items.length &&
      !visits.error &&
      !visits.loading
    )
      onVisit(items[0]);
  }, [
    allowed,
    selectedVisitId,
    selectedAppointmentId,
    selected,
    visits.data,
    visits.error,
    visits.loading,
    onVisit,
  ]);
  if (!allowed) return null;
  const Chevron = ar ? ChevronLeft : ChevronRight;
  return (
    <div className="file-visits-layout">
      <aside
        className="file-visits-list file-panel"
        aria-label={ar ? "تفاصيل الزيارات" : "Visit details"}
      >
        {!listed && selected && (
          <p className="file-muted">
            {ar ? "الزيارة المختارة" : "Selected visit"}
          </p>
        )}
        <State resource={{ ...exact, hasMore: false }}>{null}</State>
        <State resource={{ ...exactBooking, hasMore: false }}>{null}</State>
        <State resource={{ ...visits, hasMore: false }}>
          <div className="file-visit-options">
            {options.map((visit) => (
              <button
                type="button"
                key={`${visit.kind}:${visit.id}`}
                className="file-visit-option"
                aria-pressed={
                  visit.kind === "appointment"
                    ? visit.id === selectedAppointmentId
                    : visit.id ===
                      (selectedVisitId ||
                        (selected?.kind === "visit" ? selected.id : ""))
                }
                aria-label={`${visit.kind === "appointment" ? (ar ? "عرض حجز" : "View booking") : ar ? "عرض زيارة" : "View visit"} ${fileVisitDate(visit, lang)}`}
                data-history-kind={visit.kind}
                data-history-id={visit.id}
                onClick={() => onVisit(visit)}
              >
                <span className="file-visit-option-main">
                  <strong>
                    <CalendarDays size={16} aria-hidden="true" />
                    <bdi dir="ltr">{fileVisitDate(visit, lang)}</bdi>
                  </strong>
                </span>
                <Chevron
                  className="file-visit-option-chevron"
                  size={18}
                  aria-hidden="true"
                />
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
        {selectedVisitId || selectedAppointmentId ? (
          <>
            <div className="file-visit-record-list">
              <PatientVisitEventTimeline
                key={`${selected?.patientId || patientId}|${isBooking ? "appointment" : "visit"}|${selected?.id || selectedVisitId || selectedAppointmentId}`}
                patientId={selected?.patientId || patientId}
                visitId={
                  isBooking ? undefined : selectedVisitId || selected?.id
                }
                appointmentId={isBooking ? selectedAppointmentId : undefined}
                clinic={clinic}
                intakeFields={intakeFields.data?.fields || []}
              />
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
