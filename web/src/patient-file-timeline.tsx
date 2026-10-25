import { CalendarDays, ExternalLink } from "lucide-react";
import type { Row } from "./api";
import { Badge, More, State, useApp, useResource } from "./ui";
import { PatientFileEmpty, PatientFilePanel } from "./patient-file-panel";
import { AppointmentSchedule } from "./appointment-schedule";
import { fileDateTime } from "./patient-file-date";
import { receptionCapabilities, receptionLabel } from "./reception-model";
import { hasPermission } from "./workspace-model";

export function PatientFileTimeline({
  patientId,
  clinic,
  onVisit,
}: {
  patientId: string;
  clinic: Row;
  onVisit?: (visit: Row) => void;
}) {
  const { actor, lang, receptionAccessPending } = useApp();
  const ar = lang === "ar",
    access = receptionCapabilities(actor);
  const canReadVisits =
    access.clinicalRead || hasPermission(actor, "visits.read");
  const visits = useResource<Row[]>(
    !receptionAccessPending && canReadVisits
      ? `/staff/visits?patientId=${encodeURIComponent(patientId)}&limit=25`
      : null,
  );
  const appointments = useResource<Row[]>(
    !receptionAccessPending && access.booking
      ? `/staff/appointments?patientId=${encodeURIComponent(patientId)}&status=all&limit=25`
      : null,
  );
  const linked = new Set(
    (visits.data || []).map((visit) => visit.appointmentId).filter(Boolean),
  );
  const rows = [
    ...(visits.data || []).map((visit) => ({
      kind: "visit",
      row: visit,
      at: visit.arrivedAt || visit.slotAt || visit.createdAt || "",
    })),
    ...(appointments.data || [])
      .filter(
        (appointment) =>
          !linked.has(appointment.id) &&
          !(appointment.visitId && canReadVisits),
      )
      .map((appointment) => ({
        kind: "appointment",
        row: appointment,
        at:
          appointment.bookingDay ||
          appointment.startAt ||
          appointment.createdAt ||
          "",
      })),
  ].sort(
    (a, b) =>
      String(b.at).localeCompare(String(a.at)) ||
      a.row.id.localeCompare(b.row.id),
  );
  return (
    <PatientFilePanel
      title={ar ? "زيارات المريض" : "Patient visits"}
      icon={CalendarDays}
      aside={
        <span className="file-muted">
          {ar ? "زيارات مسجلة وحجوزات" : "Registered visits and bookings"}
        </span>
      }
    >
      <State resource={{ ...visits, hasMore: false }}>{null}</State>
      <State resource={{ ...appointments, hasMore: false }}>{null}</State>
      <>
        {!rows.length &&
          !visits.loading &&
          !appointments.loading &&
          !visits.error &&
          !appointments.error && (
            <PatientFileEmpty>
              {ar
                ? "لا توجد زيارات أو حجوزات مسجلة للمريض"
                : "No registered visits or bookings for this patient"}
            </PatientFileEmpty>
          )}
        <div className="file-timeline">
          {rows.map(({ kind, row }) => (
            <article
              key={`${kind}:${row.id}`}
              className="file-timeline-entry"
              data-visit-id={kind === "visit" ? row.id : undefined}
            >
              <span className="file-timeline-icon">
                <CalendarDays size={22} aria-hidden="true" />
              </span>
              <div className="file-timeline-main">
                <header>
                  <h3>
                    {(clinic.visitTypes || []).find(
                      (type: Row) => type.id === row.visitType,
                    )?.[ar ? "nameAr" : "nameEn"] ||
                      row.visitType ||
                      "—"}
                  </h3>
                  <Badge status={row.status}>
                    {receptionLabel(row.status, lang)}
                  </Badge>
                </header>
                {kind === "appointment" ? (
                  <AppointmentSchedule appointment={row} lang={lang} />
                ) : (
                  <time>
                    {fileDateTime(
                      row.arrivedAt || row.slotAt || row.createdAt,
                      lang,
                    )}
                  </time>
                )}
                {kind === "visit" &&
                  row.appointmentId &&
                  (() => {
                    const booking = (appointments.data || []).find(
                      (item) => item.id === row.appointmentId,
                    ) || {
                      bookingDay: row.bookingDay,
                      bookingOrder: row.bookingOrder,
                      startAt: row.bookingStartAt,
                      status: row.bookingStatus,
                    };
                    return (
                      <div className="file-linked-booking">
                        <span>{ar ? "الحجز المرتبط" : "Linked booking"}</span>
                        <AppointmentSchedule
                          appointment={booking}
                          lang={lang}
                        />
                        {booking.status && (
                          <span>{receptionLabel(booking.status, lang)}</span>
                        )}
                      </div>
                    );
                  })()}
                <div className="file-timeline-tags">
                  <span>
                    {kind === "appointment"
                      ? ar
                        ? "حجز"
                        : "Booking"
                      : ar
                        ? "زيارة مسجلة"
                        : "Registered visit"}
                  </span>
                  {kind === "visit" && (
                    <span>
                      {row.lifecycle === "closed"
                        ? ar
                          ? "زيارة مغلقة"
                          : "Closed visit"
                        : ar
                          ? "زيارة مفتوحة"
                          : "Open visit"}
                    </span>
                  )}
                  {kind === "visit" && row.appointmentId && (
                    <span>{ar ? "مرتبطة بحجز" : "Linked booking"}</span>
                  )}
                </div>
                {row.chiefComplaint && <p>{row.chiefComplaint}</p>}
                {row.notes && <p className="file-muted">{row.notes}</p>}
              </div>
              {kind === "visit" && onVisit && (
                <button type="button" onClick={() => onVisit(row)}>
                  <ExternalLink size={16} aria-hidden="true" />
                  {ar ? "تفاصيل الزيارة" : "Visit details"}
                </button>
              )}
            </article>
          ))}
        </div>
        <div className="file-pagination-actions">
          <More resource={visits} />
          <More resource={appointments} />
        </div>
      </>
    </PatientFilePanel>
  );
}
