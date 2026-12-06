import { ActionButton } from "../shared/action-button";
import { emptyDataText } from "../shared/i18n";
import {
  ArrowLeft,
  CalendarDays,
  Stethoscope,
  Clock3,
  DoorOpen,
  Users,
} from "lucide-react";
import { field, list, type Row } from "../shared/api";
import { PatientNationalIdBadge } from "../patients/patient-national-id-badge";
import { PatientName } from "../patients/patient-name";
import { RoomExitAction } from "../reception/room-exit";
import { DoctorApplications } from "../doctor/doctor-shell";
import { DoctorHome } from "../doctor/doctor-home";
import { Badge, Card, date, More, State, useApp, useResource } from "../shared/ui";
import { hasPermission, workspaceNavigation } from "./workspace-model";
import "./staff-home.css";
import "../doctor/doctor-home.css";
import { useActiveWorkspaceRole } from "./active-workspace";

export function StaffHome(props: { clinic: Row }) {
  const role = useActiveWorkspaceRole();
  return role === "doctor" ? (
    <DoctorHome {...props} />
  ) : (
    <StaffWorkday {...props} />
  );
}

function StaffWorkday({ clinic: _clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate } = useApp();
  const role = useActiveWorkspaceRole();
  const can = (permission: string) => hasPermission(actor, permission);
  const doctor = role === "doctor";
  const IntroHeading = doctor ? "h1" : "h2";
  const availablePages = new Set(
    workspaceNavigation(actor, "work", role).map((item) => item.id),
  );
  const dashboard = useResource<Row>(
    can("patients.read") ? "/staff/dashboard?view=workday" : null,
  );
  const data = dashboard.data || {};
  const counts = data.counts || data;
  const queue = list(data.queue);
  const waiting = queue.filter((visit) => visit.status === "waiting");
  const handoffs = queue.filter(
    (visit) => visit.status === "post_consultation",
  );
  const rooms: Row[] = data.rooms || (data.room ? [data.room] : []);
  const open = (page: string, row?: Row) => {
    navigate?.(
      page,
      row
        ? {
            patientId: field(row, "patientId"),
            patientName: field(row, "patientName"),
            visitId: field(row, "visitId", row.id),
          }
        : undefined,
    );
  };
  const visitList = (visits: Row[], page: string, action: string) => (
    <div className="staff-home-list">
      {visits.map((visit) => (
        <div className="staff-home-person" key={visit.id}>
          <div>
            <strong>
              <PatientName>
                {field(visit, "patientName", t("patient"))}
              </PatientName>
            </strong>
            <div className="staff-home-person-meta">
              <PatientNationalIdBadge patient={visit} />
              <Badge>{visit.status}</Badge>
              {visit.priority === "urgent" && <Badge>urgent</Badge>}
              {visit.chiefComplaint && (
                <span className="staff-home-complaint">
                  {visit.chiefComplaint}
                </span>
              )}
            </div>
          </div>
          {doctor && visit.arrivedAt && (
            <span className="staff-home-arrival">
              <Clock3 size={17} aria-hidden="true" />
              {lang === "ar" ? "وقت الحضور" : "Arrived"}{" "}
              <time dateTime={visit.arrivedAt}>
                {new Intl.DateTimeFormat(
                  lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
                  {
                    timeStyle: "short",
                    timeZone: "Africa/Cairo",
                  },
                ).format(new Date(visit.arrivedAt))}
              </time>
            </span>
          )}
          {availablePages.has(page) && (
            <ActionButton action="open" onClick={() => open(page, visit)}>
              {action}
            </ActionButton>
          )}
        </div>
      ))}
    </div>
  );
  return (
    <div className={`staff-home${doctor ? " doctor-home" : ""}`}>
      <div className="staff-home-intro">
        <div>
          {!doctor && (
            <p className="staff-home-eyebrow">
              {lang === "ar" ? "يوم العمل في العيادة" : "Your Clinic Workday"}
            </p>
          )}
          <IntroHeading>
            {doctor
              ? lang === "ar"
                ? "رعاية مرضاك، خطوة بخطوة"
                : "Patient care, step by step"
              : lang === "ar"
                ? "كل خطوة للمريض، في مكانها"
                : "Every step for the patient, in one workflow"}
          </IntroHeading>
          <p>
            {doctor
              ? lang === "ar"
                ? "ابدأ بالمرضى داخل الغرفة، وتابع المرضى في قائمة الانتظار."
                : "Continue care for patients in the room and follow the patients waiting."
              : lang === "ar"
                ? "الحجز والحضور والقياسات، مع انتقال مباشر بملف المريض."
                : "Bookings, arrivals and measurements with the patient's context carried forward."}
          </p>
        </div>
        <span className="staff-home-date">
          <CalendarDays size={doctor ? 17 : 18} aria-hidden="true" />
          {doctor
            ? new Intl.DateTimeFormat(
                lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
                {
                  dateStyle: "full",
                  timeZone: "Africa/Cairo",
                },
              ).format(new Date())
            : date(new Date().toISOString(), lang)}
        </span>
      </div>
      {doctor && <DoctorApplications />}
      {can("patients.read") && (
        <State resource={dashboard}>
          <div className="staff-home-stats">
            {(
              [
                [
                  "appointmentsToday",
                  lang === "ar" ? "مواعيد اليوم" : "Today's Appointments",
                  CalendarDays,
                ],
                [
                  "waiting",
                  lang === "ar" ? "مرضى في الانتظار" : "Patients Waiting",
                  Users,
                ],
                [
                  "completedToday",
                  lang === "ar"
                    ? "زيارات غادرت الغرفة"
                    : "Visits That Left the Room",
                  DoorOpen,
                ],
              ] as const
            ).map(([key, label, Icon]) => (
              <div key={key}>
                <Icon size={27} aria-hidden="true" />
                <strong>{field(counts, key, "—")}</strong>
                <span>{label}</span>
              </div>
            ))}
            <div>
              <Stethoscope size={27} aria-hidden="true" />
              <strong>{field(counts, "inRoom", "—")}</strong>
              <span>
                {lang === "ar" ? "مرضى في غرفة الكشف" : "Patients in the Room"}
              </span>
            </div>
          </div>
          <div className="staff-home-primary-grid">
            <Card
              className={doctor ? "doctor-home-room" : undefined}
              title={
                doctor ? (
                  <>
                    <DoorOpen size={20} aria-hidden="true" />
                    {lang === "ar" ? "المرضى بالغرفة" : "Patients in the Room"}
                  </>
                ) : lang === "ar" ? (
                  "الغرفة وتسليم المريض"
                ) : (
                  "Room and Patient Handoff"
                )
              }
              aside={
                doctor ? (
                  <span className="doctor-home-section-count">
                    {rooms.length}
                  </span>
                ) : undefined
              }
            >
              {rooms.length ? (
                rooms.map((room) => {
                  const roomVisit = queue.find(
                    (visit) => visit.id === room.visitId,
                  );
                  return (
                    <div className="staff-home-current" key={room.visitId}>
                      <DoorOpen size={28} />
                      <h3>
                        <PatientName>{room.patientName}</PatientName>
                      </h3>
                      <PatientNationalIdBadge patient={room} />
                      {doctor && roomVisit?.chiefComplaint && (
                        <p className="staff-home-current-detail">
                          <span className="doctor-home-detail-label">
                            {lang === "ar"
                              ? "الشكوى الرئيسية"
                              : "Chief Complaint"}
                          </span>
                          {roomVisit.chiefComplaint}
                        </p>
                      )}
                      <p>
                        {doctor && <Clock3 size={18} aria-hidden="true" />}
                        {lang === "ar"
                          ? "دخل الغرفة"
                          : "Entered the Room"} · {date(room.enteredAt, lang)}
                      </p>
                      {availablePages.has("clinical") && (
                        <button
                          className="primary"
                          onClick={() => open("clinical", room)}
                        >
                          {lang === "ar" ? "متابعة الزيارة" : "Continue Visit"}
                          <ArrowLeft size={17} />
                        </button>
                      )}
                      {can("visits.manage") && !doctor && (
                        <ActionButton
                          action="open"
                          onClick={() => open("queue", room)}
                        >
                          {lang === "ar"
                            ? "فتح إجراءات الغرفة"
                            : "Open Room Actions"}
                        </ActionButton>
                      )}
                      {can("visits.manage") && doctor && roomVisit && (
                        <RoomExitAction
                          visitId={room.visitId}
                          version={roomVisit.version}
                          patientName={room.patientName}
                        >
                          {lang === "ar"
                            ? "تسجيل خروج المريض من الغرفة"
                            : "Record Room Exit"}
                        </RoomExitAction>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="staff-home-empty" data-empty-state="true">
                  <DoorOpen size={28} />
                  <p data-empty-state="true">
                    {emptyDataText(lang === "ar", "receptionRoomPatients")}
                  </p>
                  {(can("clinical.read") || can("clinical.write")) && (
                    <button onClick={() => open("clinical")}>
                      {lang === "ar"
                        ? "الكشف على المرضى"
                        : "Clinical Workspace"}
                    </button>
                  )}
                </div>
              )}
            </Card>
            <Card
              className={doctor ? "doctor-home-waiting" : undefined}
              title={
                <>
                  {doctor && <Users size={20} aria-hidden="true" />}
                  {lang === "ar" ? "المرضى في الانتظار" : "Patients Waiting"}
                </>
              }
              aside={
                <span className="badge">
                  {waiting.length}
                  {data.queueHasMore ? "+" : ""}
                </span>
              }
            >
              {waiting.length ? (
                visitList(
                  waiting,
                  doctor && availablePages.has("clinical")
                    ? "clinical"
                    : "queue",
                  doctor && availablePages.has("clinical")
                    ? lang === "ar"
                      ? "فتح الزيارة"
                      : "Open Visit"
                    : lang === "ar"
                      ? "تجهيز المريض"
                      : "Prepare Patient",
                )
              ) : (
                <div className="staff-home-empty" data-empty-state="true">
                  <Users size={28} />
                  <p data-empty-state="true">
                    {emptyDataText(lang === "ar", "receptionWaitingPatients")}
                  </p>
                </div>
              )}
              <More
                resource={dashboard}
                label={
                  lang === "ar"
                    ? "تحميل بقية المرضى في الانتظار"
                    : "Load More Waiting Patients"
                }
              />
            </Card>
          </div>
          {!doctor && handoffs.length > 0 && (
            <Card
              title={
                lang === "ar"
                  ? "بعد الكشف: إتمام رحلة المريض"
                  : "After Consultation: Finish the Patient's Visit"
              }
            >
              {visitList(
                handoffs,
                "queue",
                lang === "ar" ? "متابعة الإجراءات" : "Continue Follow-Up",
              )}
            </Card>
          )}
        </State>
      )}
    </div>
  );
}
