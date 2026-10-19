import {
  ArrowLeft,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  DoorOpen,
  Users,
} from "lucide-react";
import { field, list, type Row } from "./api";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { RoomExitAction } from "./room-exit";
import { DoctorApplications } from "./doctor-shell";
import { resourceAccess } from "./permissions";
import { Badge, Card, date, More, State, useApp, useResource } from "./ui";
import {
  hasPermission,
  staffWorkspaceRole,
  workspaceNavigation,
} from "./workspace-model";
import "./staff-home.css";

export function StaffHome({ clinic: _clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate } = useApp();
  const can = (permission: string) => hasPermission(actor, permission);
  const canReadTasks = resourceAccess(actor, "tasks.manage");
  const doctor = staffWorkspaceRole(actor) === "doctor";
  const IntroHeading = doctor ? "h1" : "h2";
  const availablePages = new Set(
    workspaceNavigation(actor, "work").map((item) => item.id),
  );
  const dashboard = useResource<Row>(
    can("patients.read") ? "/staff/dashboard" : null,
  );
  const ownTasks = useResource<Row[]>(
    !doctor && canReadTasks && !can("patients.read")
      ? "/staff/tasks?status=pending"
      : null,
  );
  const data = dashboard.data || {};
  const counts = data.counts || data;
  const queue = list(data.queue);
  const waiting = queue.filter((visit) => visit.status === "waiting");
  const handoffs = queue.filter(
    (visit) => visit.status === "post_consultation",
  );
  const rooms: Row[] = data.rooms || (data.room ? [data.room] : []);
  const tasks = can("patients.read") ? list(data.tasks) : ownTasks.data || [];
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
              {visit.chiefComplaint && <span>{visit.chiefComplaint}</span>}
              {visit.clinicalFinalizedAt && (
                <span>
                  {lang === "ar" ? "تم التوقيع السريري" : "Clinically signed"}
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
            <button onClick={() => open(page, visit)}>
              {action}
              <ArrowLeft size={16} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
  return (
    <div className="staff-home">
      <div className="staff-home-intro">
        <div>
          <p className="staff-home-eyebrow">
            {lang === "ar" ? "يوم العمل في العيادة" : "Your clinic workday"}
          </p>
          <IntroHeading>
            {doctor
              ? lang === "ar"
                ? "رعاية مرضاك، خطوة بخطوة"
                : "Patient care, step by step"
              : lang === "ar"
                ? "كل خطوة للطفل، في مكانها"
                : "Every step for the child, in one workflow"}
          </IntroHeading>
          <p>
            {doctor
              ? lang === "ar"
                ? "تابع حالة المريض داخل الغرفة، وراجع قائمة الانتظار والنتائج وخطط المتابعة."
                : "Follow the patient in the room, and review the waiting list, results and follow-up plans."
              : lang === "ar"
                ? "الحجز والحضور والقياسات ومهام الطبيب، مع انتقال مباشر بملف الطفل."
                : "Bookings, arrivals, measurements and doctor tasks with the child's context carried forward."}
          </p>
        </div>
        <span className="staff-home-date">
          <CalendarDays size={18} />
          {date(new Date().toISOString(), lang)}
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
                  lang === "ar" ? "مواعيد اليوم" : "Today's appointments",
                  CalendarDays,
                ],
                [
                  "waiting",
                  lang === "ar" ? "أطفال في الانتظار" : "Children waiting",
                  Users,
                ],
                [
                  "completedToday",
                  lang === "ar"
                    ? "زيارات غادرت الغرفة"
                    : "Visits that left the room",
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
            {canReadTasks && (
              <div>
                <ClipboardCheck size={27} aria-hidden="true" />
                <strong>
                  {tasks.length}
                  {data.tasksHasMore ? "+" : ""}
                </strong>
                <span>
                  {lang === "ar" ? "مهام تحتاج التنفيذ" : "Tasks to complete"}
                </span>
              </div>
            )}
          </div>
          <div className="staff-home-primary-grid">
            <Card
              title={
                doctor
                  ? lang === "ar"
                    ? "المرضى بالغرفة"
                    : "Patients in the room"
                  : lang === "ar"
                    ? "الغرفة وتسليم الطفل"
                    : "Room and patient handoff"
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
                          {roomVisit.chiefComplaint}
                        </p>
                      )}
                      <p>
                        {doctor && <Clock3 size={18} aria-hidden="true" />}
                        {lang === "ar"
                          ? "دخل الغرفة"
                          : "Entered the room"} · {date(room.enteredAt, lang)}
                      </p>
                      {availablePages.has("clinical") && (
                        <button
                          className="primary"
                          onClick={() => open("clinical", room)}
                        >
                          {lang === "ar" ? "متابعة الزيارة" : "Continue visit"}
                          <ArrowLeft size={17} />
                        </button>
                      )}
                      {can("visits.manage") && !doctor && (
                        <button onClick={() => open("queue", room)}>
                          {lang === "ar"
                            ? "فتح إجراءات الغرفة"
                            : "Open room actions"}
                        </button>
                      )}
                      {can("visits.manage") && doctor && roomVisit && (
                        <RoomExitAction
                          visitId={room.visitId}
                          version={roomVisit.version}
                          patientName={room.patientName}
                        >
                          {lang === "ar"
                            ? "تسجيل خروج الطفل من الغرفة"
                            : "Record room exit"}
                        </RoomExitAction>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="staff-home-empty">
                  <DoorOpen size={28} />
                  <strong>
                    {lang === "ar" ? "الغرفة متاحة" : "Room available"}
                  </strong>
                  <p>
                    {waiting.length
                      ? lang === "ar"
                        ? "جهّز الطفل التالي من قائمة الانتظار."
                        : "Prepare the next child from the waiting list."
                      : lang === "ar"
                        ? "تابع قائمة الانتظار وابدأ الكشف عند حضور المريض."
                        : "Follow the waiting list and start the consultation when the patient arrives."}
                  </p>
                  {(can("clinical.read") || can("clinical.write")) && (
                    <button onClick={() => open("clinical")}>
                      {lang === "ar"
                        ? "الكشف على المرضى"
                        : "Clinical workspace"}
                    </button>
                  )}
                </div>
              )}
            </Card>
            <Card
              title={lang === "ar" ? "الأطفال في الانتظار" : "Children waiting"}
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
                      : "Open visit"
                    : lang === "ar"
                      ? "تجهيز الطفل"
                      : "Prepare child",
                )
              ) : (
                <div className="staff-home-empty">
                  <Users size={28} />
                  <p>
                    {lang === "ar"
                      ? "لا يوجد طفل في الانتظار حالياً."
                      : "No children are waiting right now."}
                  </p>
                </div>
              )}
              <More
                resource={dashboard}
                label={
                  lang === "ar"
                    ? "تحميل بقية الانتظار والمهام"
                    : "Load more waiting children and tasks"
                }
              />
            </Card>
          </div>
          {!doctor && handoffs.length > 0 && (
            <Card
              title={
                lang === "ar"
                  ? "بعد الكشف: إتمام رحلة الطفل"
                  : "After consultation: finish the child's visit"
              }
            >
              {visitList(
                handoffs,
                canReadTasks ? "tasks" : "queue",
                lang === "ar" ? "متابعة الإجراءات" : "Continue follow-up",
              )}
            </Card>
          )}
        </State>
      )}
      {!doctor && canReadTasks && (
        <Card
          title={
            lang === "ar"
              ? "أوامر الطبيب التي تحتاج التنفيذ"
              : "Doctor orders ready for completion"
          }
        >
          <State resource={can("patients.read") ? dashboard : ownTasks}>
            {tasks.length ? (
              <div className="staff-home-list">
                {tasks.map((task) => (
                  <div
                    className={`staff-home-person${doctor ? " staff-home-task" : ""}`}
                    key={task.id}
                  >
                    <div>
                      <strong>{task.title}</strong>
                      <p>
                        <PatientName>
                          {task.patientName ||
                            (lang === "ar"
                              ? "مهمة مرتبطة بملف طفل"
                              : "Task linked to a child's file")}
                        </PatientName>
                      </p>
                      <PatientNationalIdBadge patient={task} />
                    </div>
                    {availablePages.has(doctor ? "clinical" : "tasks") && (
                      <button
                        onClick={() =>
                          open(doctor ? "clinical" : "tasks", {
                            ...task,
                            visitId: task.visitId || "",
                          })
                        }
                      >
                        {doctor
                          ? lang === "ar"
                            ? "مراجعة الأمر في الزيارة"
                            : "Review order in visit"
                          : lang === "ar"
                            ? "تنفيذ وتوثيق"
                            : "Complete and document"}
                        <ArrowLeft size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="staff-home-empty">
                <ClipboardCheck size={28} />
                <p>
                  {lang === "ar"
                    ? "لا توجد أوامر معلقة. تظهر هنا مهام الطبيب بعد اعتمادها."
                    : "No pending orders. Doctor tasks appear here once released."}
                </p>
                {!doctor && (
                  <button onClick={() => open("tasks")}>
                    {lang === "ar"
                      ? "مراجعة سجل المهام"
                      : "Review task history"}
                  </button>
                )}
              </div>
            )}
          </State>
        </Card>
      )}
    </div>
  );
}
