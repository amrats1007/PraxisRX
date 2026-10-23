import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  DoorOpen,
  Stethoscope,
  Users,
} from "lucide-react";
import { field, list, type Row } from "./api";
import { displayLocale } from "./i18n";
import { DoctorApplications } from "./doctor-shell";
import { PatientName } from "./patient-name";
import { PageHeading } from "./page-heading";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { RoomExitAction } from "./room-exit";
import { HomeBookingPreview } from "./reception-home-bookings";
import {
  useReceptionDayRefresh,
  useReceptionToday,
} from "./reception-day-clock";
import { receptionCapabilities } from "./reception-model";
import { Badge, Card, date, State, useApp, useResource } from "./ui";
import { hasPermission, workspaceNavigation } from "./workspace-model";
import "./doctor-home.css";
import "./reception-home.css";
import "./home-app-cards.css";

export function DoctorHome({ clinic }: { clinic: Row }) {
  const { actor, lang, navigate } = useApp();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const can = (permission: string) => hasPermission(actor, permission);
  const pages = new Set(
    workspaceNavigation(actor, "work").map((item) => item.id),
  );
  const dashboard = useResource<Row>(
    can("patients.read") ? "/staff/dashboard" : null,
  );
  const data = dashboard.data || {};
  const clock = useMemo(
    () =>
      data.serverNow && data.nextDayAt
        ? {
            serverNow: String(data.serverNow),
            nextDayAt: String(data.nextDayAt),
          }
        : null,
    [data.serverNow, data.nextDayAt],
  );
  useReceptionDayRefresh(clock, dashboard.reload);
  const calendarDay = useReceptionToday(clock);
  const bookingDay = data.day || calendarDay;
  const counts = data.counts || data;
  const allVisits = list(data.queue);
  const queue = allVisits.filter((visit) => visit.lifecycle !== "closed");
  const waiting = queue.filter((visit) => visit.status === "waiting");
  const rooms: Row[] = (data.rooms || (data.room ? [data.room] : [])).filter(
    (room: Row) =>
      room.lifecycle !== "closed" &&
      !allVisits.some(
        (visit) => visit.id === room.visitId && visit.lifecycle === "closed",
      ),
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const relative = new Intl.RelativeTimeFormat(displayLocale(lang), {
    numeric: "auto",
  });
  const elapsed = (value?: string) => {
    const duration = now - Date.parse(value || "");
    if (!Number.isFinite(duration) || duration < 0) return "—";
    const minutes = Math.floor(duration / 60000);
    return minutes
      ? relative.format(-minutes, "minute")
      : ar
        ? "الآن"
        : "Just now";
  };
  const visitType = (visit: Row) => {
    const type = list(clinic.visitTypes).find(
      (item) => item.id === visit.visitType,
    );
    return (
      (ar ? type?.nameAr || type?.nameEn : type?.nameEn || type?.nameAr) ||
      visit.visitType ||
      "—"
    );
  };
  const openVisit = (visit: Row) =>
    navigate?.("clinical", {
      patientId: field(visit, "patientId"),
      patientName: field(visit, "patientName"),
      visitId: field(visit, "visitId", visit.id),
    });
  const metrics = [
    [
      "appointmentsToday",
      ar ? "حجز" : "Today's appointments",
      CalendarClock,
    ],
    ["waiting", ar ? "منتظر" : "Waiting", Users],
    ["inRoom", ar ? "بالغرفة" : "Patients in the room", DoorOpen],
    [
      "completedToday",
      ar ? "تم الكشف" : "Visits that left the room",
      ClipboardCheck,
    ],
  ] as const;
  return (
    <div className="staff-home doctor-home">
      <PageHeading
        className="staff-home-intro"
        Icon={Stethoscope}
        title={ar ? "مساحة الطبيب" : "Doctor workspace"}
        description={
          ar
            ? "كل ما تحتاجه لمتابعة مرضاك اليوم"
            : "Everything you need to care for your patients today"
        }
        actions={
          <span className="staff-home-date">
            <CalendarDays size={17} aria-hidden="true" />
            {new Intl.DateTimeFormat(displayLocale(lang), {
              dateStyle: "full",
              timeZone: "Africa/Cairo",
            }).format(now)}
          </span>
        }
      />
      <div className="doctor-home-launch home-app-launch">
        <DoctorApplications />
      </div>
      {can("patients.read") && (
        <State resource={dashboard}>
          <div className="staff-home-stats">
            {metrics.map(([key, label, Icon]) => (
              <div key={key}>
                <Icon size={24} aria-hidden="true" />
                <strong>{field(counts, key, "—")}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <div className="staff-home-primary-grid">
            <Card
              className="doctor-home-room"
              title={
                <>
                  <span className="doctor-home-panel-heading-copy">
                    {ar ? "المرضى بالغرفة" : "Patients in the room"}
                    <span className="reception-home-panel-count">
                      {numbers.format(counts.inRoom ?? rooms.length)}
                    </span>
                  </span>
                  <DoorOpen size={22} aria-hidden="true" />
                </>
              }
            >
              {rooms.length ? (
                rooms.map((room) => {
                  const visit = queue.find((item) => item.id === room.visitId);
                  return (
                    <div className="doctor-home-room-row" key={room.visitId}>
                      <div className="doctor-home-person-copy">
                        <h3>
                          <PatientName>{room.patientName}</PatientName>
                        </h3>
                        <PatientNationalIdBadge patient={room} />
                        {visit?.chiefComplaint && (
                          <p
                            className="doctor-home-complaint"
                            title={visit.chiefComplaint}
                          >
                            {visit.chiefComplaint}
                          </p>
                        )}
                      </div>
                      <time
                        className="doctor-home-duration"
                        dateTime={room.enteredAt}
                        title={date(room.enteredAt, lang)}
                      >
                        {elapsed(room.enteredAt)}
                      </time>
                      <div className="doctor-home-room-actions">
                        {pages.has("clinical") && (
                          <button
                            className="primary"
                            onClick={() => openVisit(room)}
                          >
                            {ar ? "متابعة الزيارة" : "Continue visit"}
                          </button>
                        )}
                        {can("visits.manage") && visit && (
                          <RoomExitAction
                            visitId={room.visitId}
                            version={visit.version}
                            patientName={room.patientName}
                          >
                            {ar ? "تسجيل الخروج" : "Record room exit"}
                            <Arrow size={16} aria-hidden="true" />
                          </RoomExitAction>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="staff-home-empty">
                  <DoorOpen size={28} aria-hidden="true" />
                  <strong>{ar ? "الغرفة متاحة" : "Room available"}</strong>
                  <p>
                    {waiting.length
                      ? ar
                        ? "جهّز الطفل التالي من قائمة الانتظار."
                        : "Prepare the next child from the waiting list."
                      : ar
                        ? "تابع قائمة الانتظار وابدأ الكشف عند حضور المريض."
                        : "Follow the waiting list and start the consultation when the patient arrives."}
                  </p>
                  {pages.has("clinical") && (
                    <button onClick={() => navigate?.("clinical")}>
                      {ar ? "الكشف على المرضى" : "Clinical workspace"}
                    </button>
                  )}
                </div>
              )}
            </Card>
            <Card
              className="doctor-home-waiting"
              title={
                <>
                  <span className="doctor-home-panel-heading-copy">
                    {ar ? "قائمة الانتظار" : "Waiting list"}
                    <span className="reception-home-panel-count">
                      {numbers.format(counts.waiting ?? waiting.length)}
                    </span>
                  </span>
                  <Users size={22} aria-hidden="true" />
                </>
              }
            >
              {waiting.length ? (
                <div className="staff-home-list">
                  {waiting.slice(0, 4).map((visit) => (
                    <div className="doctor-home-waiting-row" key={visit.id}>
                      <div className="doctor-home-person-copy">
                        <strong>
                          <PatientName>
                            {visit.patientName || (ar ? "المريض" : "Patient")}
                          </PatientName>
                        </strong>
                        <PatientNationalIdBadge patient={visit} />
                        {visit.priority === "urgent" && <Badge>urgent</Badge>}
                      </div>
                      <span className="doctor-home-visit-type">
                        {visitType(visit)}
                      </span>
                      <time
                        className="doctor-home-duration"
                        dateTime={visit.arrivedAt}
                        title={date(visit.arrivedAt, lang)}
                      >
                        {elapsed(visit.arrivedAt)}
                      </time>
                      {pages.has("clinical") && (
                        <button onClick={() => openVisit(visit)}>
                          {ar ? "فتح الزيارة" : "Open visit"}
                          <Arrow size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="staff-home-empty">
                  <Users size={28} aria-hidden="true" />
                  <p>
                    {ar
                      ? "لا يوجد طفل في الانتظار حالياً."
                      : "No children are waiting right now."}
                  </p>
                </div>
              )}
            </Card>
            {receptionCapabilities(actor).booking && (
              <HomeBookingPreview
                day={bookingDay}
                visitType={(id) => visitType({ visitType: id })}
                workspace="doctor"
              />
            )}
          </div>
        </State>
      )}
    </div>
  );
}
