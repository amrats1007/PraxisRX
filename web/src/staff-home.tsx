import {
  ArrowLeft,
  CalendarDays,
  ClipboardCheck,
  DoorOpen,
  HeartPulse,
  MessageCircle,
  Search,
  Stethoscope,
  Users,
  Wallet,
} from "lucide-react";
import { field, list, type Row } from "./api";
import {
  Action,
  Badge,
  Card,
  date,
  More,
  State,
  useApp,
  useResource,
} from "./ui";
import {
  hasPermission,
  staffWorkspaceRole,
  workspaceNavigation,
} from "./workspace-model";
import "./staff-home.css";

export function StaffHome({ clinic: _clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate } = useApp();
  const can = (permission: string) => hasPermission(actor, permission);
  const doctor = staffWorkspaceRole(actor) === "doctor";
  const availablePages = new Set(
    workspaceNavigation(actor, "work").map((item) => item.id),
  );
  const dashboard = useResource<Row>(
    can("patients.read") ? "/staff/dashboard" : null,
  );
  const ownTasks = useResource<Row[]>(
    can("tasks.manage") && !can("patients.read")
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
  const room = data.room;
  const roomVisit = room && queue.find((visit) => visit.id === room.visitId);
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
  const shortcuts = [
    {
      page: "patients",
      permission: "patients.read",
      icon: Search,
      ar: "ملفات الأطفال",
      en: "Patient files",
      detailAr: "بحث وتسجيل وربط ولي الأمر",
      detailEn: "Search, registration and guardian access",
    },
    {
      page: "appointments",
      permission: "appointments.manage",
      icon: CalendarDays,
      ar: "المواعيد والحضور",
      en: "Appointments and arrivals",
      detailAr: "حجز وتسجيل حضور الطفل",
      detailEn: "Book appointments and record arrivals",
    },
    {
      page: "queue",
      permission: "visits.manage",
      icon: Users,
      ar: "الاستقبال والانتظار",
      en: "Intake and waiting",
      detailAr: "قياسات وترتيب ودخول الغرفة",
      detailEn: "Measurements, queue order and room entry",
    },
    {
      page: "clinical",
      permission: "clinical.read",
      icon: Stethoscope,
      ar: "الزيارة والسجل السريري",
      en: "Visit and clinical record",
      detailAr: "تاريخ وفحص ووصفة ومتابعة",
      detailEn: "History, examination, prescription and follow-up",
    },
    {
      page: "tasks",
      permission: "tasks.manage",
      icon: ClipboardCheck,
      ar: "مهام المساعد",
      en: "Assistant tasks",
      detailAr: "تنفيذ أوامر الطبيب وتوثيقها",
      detailEn: "Carry out and document doctor orders",
    },
    {
      page: "results",
      permission: "results.capture",
      icon: HeartPulse,
      ar: "استلام نتائج الفحوص",
      en: "Receive test results",
      detailAr: "رفع النتائج لإتمام مراجعة الطبيب",
      detailEn: "Capture results for doctor review",
    },
    {
      page: "finance",
      permission: "payments.record",
      icon: Wallet,
      ar: "حساب الطفل والخزنة",
      en: "Patient account and register",
      detailAr: "تحصيل وتحويلات وطلبات استرداد",
      detailEn: "Receipts, transfers and refund requests",
    },
    {
      page: "chat",
      permission: "chat.use",
      icon: MessageCircle,
      ar: "التواصل مع أولياء الأمور",
      en: "Guardian communication",
      detailAr: "رسائل ومرفقات مرتبطة بالطفل",
      detailEn: "Child-related messages and attachments",
    },
  ].filter((shortcut) => availablePages.has(shortcut.page));
  const visitList = (visits: Row[], page: string, action: string) => (
    <div className="staff-home-list">
      {visits.map((visit) => (
        <div className="staff-home-person" key={visit.id}>
          <div>
            <strong>{field(visit, "patientName", t("patient"))}</strong>
            <div className="staff-home-person-meta">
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
          <h2>
            {doctor
              ? lang === "ar"
                ? "من استقبال الطفل إلى إتمام زيارته"
                : "From arrival to a complete visit"
              : lang === "ar"
                ? "كل خطوة للطفل، في مكانها"
                : "Every step for the child, in one workflow"}
          </h2>
          <p>
            {doctor
              ? lang === "ar"
                ? "ابدأ بالطفل الموجود في الغرفة، ثم راجع المنتظرين والنتائج والمتابعة."
                : "Start with the child in the room, then review waiting children, results and follow-up."
              : lang === "ar"
                ? "الحجز والحضور والقياسات ومهام الطبيب والتحصيل، مع انتقال مباشر بملف الطفل."
                : "Bookings, arrivals, measurements, doctor tasks and receipts with the child's context carried forward."}
          </p>
        </div>
        <span className="staff-home-date">
          <CalendarDays size={18} />
          {date(new Date().toISOString(), lang)}
        </span>
      </div>
      {can("patients.read") && (
        <State resource={dashboard}>
          <div className="staff-home-stats">
            {[
              [
                "appointmentsToday",
                lang === "ar" ? "مواعيد اليوم" : "Today's appointments",
              ],
              [
                "waiting",
                lang === "ar" ? "أطفال في الانتظار" : "Children waiting",
              ],
              [
                "completedToday",
                lang === "ar"
                  ? "زيارات غادرت الغرفة"
                  : "Visits that left the room",
              ],
            ].map(([key, label]) => (
              <div key={key}>
                <strong>{field(counts, key, "—")}</strong>
                <span>{label}</span>
              </div>
            ))}
            {can("tasks.manage") && (
              <div>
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
                    ? "الطفل في الغرفة الآن"
                    : "Child in the room now"
                  : lang === "ar"
                    ? "الغرفة وتسليم الطفل"
                    : "Room and patient handoff"
              }
            >
              {room ? (
                <div className="staff-home-current">
                  <DoorOpen size={28} />
                  <h3>{room.patientName}</h3>
                  <p>
                    {lang === "ar" ? "دخل الغرفة" : "Entered the room"} ·{" "}
                    {date(room.enteredAt, lang)}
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
                    <Action
                      path={"/staff/visits/" + room.visitId + "/room-exit"}
                      body={{ version: roomVisit.version }}
                    >
                      {lang === "ar"
                        ? "تسجيل خروج الطفل من الغرفة"
                        : "Record room exit"}
                    </Action>
                  )}
                </div>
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
                        ? "ابدأ بتسجيل الحضور أو مراجعة المواعيد."
                        : "Start with arrivals or today's appointments."}
                  </p>
                  {can("appointments.manage") && (
                    <button onClick={() => open("appointments")}>
                      {lang === "ar" ? "فتح المواعيد" : "Open appointments"}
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
                  doctor && can("clinical.read") ? "clinical" : "queue",
                  doctor && can("clinical.read")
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
                can("tasks.manage") ? "tasks" : "queue",
                lang === "ar" ? "متابعة الإجراءات" : "Continue follow-up",
              )}
            </Card>
          )}
        </State>
      )}
      {can("tasks.manage") && (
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
                  <div className="staff-home-person" key={task.id}>
                    <div>
                      <strong>{task.title}</strong>
                      <p>
                        {task.patientName ||
                          (lang === "ar"
                            ? "مهمة مرتبطة بملف طفل"
                            : "Task linked to a child's file")}
                      </p>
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
      <section
        className="staff-home-workflow"
        aria-label={
          lang === "ar" ? "مسارات العمل المتاحة" : "Available workflows"
        }
      >
        <h3>{lang === "ar" ? "مسارات العمل" : "Workflows"}</h3>
        <div className="staff-home-shortcuts">
          {shortcuts.map(({ page, icon: Icon, ar, en, detailAr, detailEn }) => (
            <button key={page} onClick={() => open(page)}>
              <Icon size={23} />
              <span>
                <strong>{lang === "ar" ? ar : en}</strong>
                <small>{lang === "ar" ? detailAr : detailEn}</small>
              </span>
              <ArrowLeft size={17} />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
