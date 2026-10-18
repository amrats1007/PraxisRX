import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ContactRound,
  DoorOpen,
  Users,
} from "lucide-react";
import { displayLocale } from "./i18n";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { receptionCapabilities, type ReceptionDay } from "./reception-model";
import { useReceptionDayRefresh } from "./reception-day-clock";
import { State, useApp, useResource } from "./ui";
import { workspaceNavigation, workspacePageTitle } from "./workspace-model";
import { ReceptionApplications } from "./reception-shell";
import "./reception-home.css";

export function ReceptionHome() {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const capabilities = receptionCapabilities(actor);
  const canReadDay = capabilities.queueRead || capabilities.intake;
  const applications = workspaceNavigation(actor, "work").filter(
    (item) => item.id !== "dashboard",
  );
  const primary = applications[0];
  const day = useResource<ReceptionDay>(
    canReadDay && !receptionAccessPending
      ? "/staff/reception/day?status=waiting&sort=queue&limit=4"
      : null,
    "page",
  );
  useReceptionDayRefresh(day.data, day.reload);
  const snapshot = day.data;
  const waiting =
    snapshot?.rows.filter((row) => row.status === "waiting") || [];
  const room = snapshot?.room;
  const rooms = snapshot?.rooms || (room ? [room] : []);
  const metrics = [
    ...(capabilities.queueRead
      ? [
          {
            key: "expected" as const,
            label: ar ? "حجوزات بانتظار الحضور" : "Bookings awaiting arrival",
            Icon: CalendarClock,
          },
        ]
      : []),
    {
      key: "waiting" as const,
      label: ar ? "مرضى في الانتظار" : "Patients waiting",
      Icon: Users,
    },
    {
      key: "inRoom" as const,
      label: ar ? "داخل غرفة الكشف" : "In the examination room",
      Icon: DoorOpen,
    },
    {
      key: "postConsultation" as const,
      label: ar ? "بانتظار استكمال الزيارة" : "After consultation",
      Icon: ClipboardCheck,
    },
  ];
  return (
    <section className="reception-home" aria-labelledby="reception-home-title">
      <header className="reception-home-intro">
        <div>
          <h1 id="reception-home-title">
            {ar ? "متابعة اليوم في لمحة" : "Your day at a glance"}
          </h1>
          <p>
            {canReadDay
              ? ar
                ? "تابع الحضور والانتظار وحركة الغرفة، وانتقل إلى مكتب الحجز والتسجيل لإتمام الإجراءات."
                : "Follow arrivals, waiting patients and room activity, then open the desk to manage each visit."
              : ar
                ? "ابدأ عملك من هنا، وانتقل بسهولة إلى تطبيقات الاستقبال وملفات المرضى."
                : "Start your day here, with easy access to reception applications and patient files."}
          </p>
        </div>
        {snapshot?.day && (
          <time dateTime={snapshot.day}>
            <CalendarDays size={17} aria-hidden="true" />
            {new Intl.DateTimeFormat(displayLocale(lang), {
              dateStyle: "full",
              timeZone: "Africa/Cairo",
            }).format(new Date(`${snapshot.day}T12:00:00Z`))}
          </time>
        )}
      </header>
      <ReceptionApplications />
      {primary && (
        <div className="reception-home-start">
          <button className="primary" onClick={() => navigate?.(primary.id)}>
            {ar ? "فتح " : "Open "}
            {workspacePageTitle(primary.id, lang, t)}
            <Arrow size={17} aria-hidden="true" />
          </button>
        </div>
      )}
      {canReadDay ? (
        <State
          resource={{
            error: day.error,
            loading: day.loading,
            reload: day.reload,
          }}
        >
          {snapshot && (
            <>
              <div className="reception-home-metrics">
                {metrics.map(({ key, label, Icon }) => (
                  <div key={key} data-metric={key}>
                    <span className="reception-home-metric-icon">
                      <Icon size={23} aria-hidden="true" />
                    </span>
                    <span>{label}</span>
                    <strong>{numbers.format(snapshot.counts[key])}</strong>
                  </div>
                ))}
              </div>
              <div className="reception-home-panels">
                <section
                  className="reception-home-panel reception-home-room"
                  aria-labelledby="reception-home-room-title"
                >
                  <header>
                    <h2 id="reception-home-room-title">
                      {ar ? "غرفة الكشف الآن" : "Examination room now"}
                    </h2>
                    <DoorOpen size={21} aria-hidden="true" />
                  </header>
                  <div
                    className="reception-home-room-status"
                    data-occupied={!!room}
                  >
                    <span
                      className="reception-home-status-dot"
                      aria-hidden="true"
                    />
                    <span>
                      {room
                        ? ar
                          ? "الكشف جارٍ"
                          : "Consultation in progress"
                        : ar
                          ? "الغرفة متاحة"
                          : "Room available"}
                    </span>
                  </div>
                  {room ? (
                    <>
                      {rooms.map((visit) => (
                        <div key={visit.visitId || visit.id}>
                          <h3>
                            <PatientName>{visit.patientName}</PatientName>
                          </h3>
                          <PatientNationalIdBadge patient={visit} />
                        </div>
                      ))}
                      <p>
                        {ar
                          ? "تابع حالة الزيارة وإجراءات الخروج من مكتب الحجز والتسجيل."
                          : "Follow the visit and room exit from the booking and registration desk."}
                      </p>
                    </>
                  ) : (
                    <p>
                      {waiting.length
                        ? ar
                          ? "يمكن تجهيز المريض التالي من قائمة الانتظار."
                          : "The next waiting patient can be prepared for their visit."
                        : ar
                          ? "لا توجد زيارة داخل الغرفة حاليًا."
                          : "There is no consultation in the room right now."}
                    </p>
                  )}
                </section>
                <section
                  className="reception-home-panel reception-home-waiting"
                  aria-labelledby="reception-home-waiting-title"
                >
                  <header>
                    <h2 id="reception-home-waiting-title">
                      {ar ? "من قائمة الانتظار" : "From the waiting list"}
                    </h2>
                    <Users size={21} aria-hidden="true" />
                  </header>
                  {waiting.length ? (
                    <ol>
                      {waiting.map((row) => (
                        <li key={row.id}>
                          <span className="reception-home-queue-order">
                            {row.queueOrder
                              ? numbers.format(row.queueOrder)
                              : "—"}
                          </span>
                          <div>
                            <strong>
                              <PatientName>{row.patientName}</PatientName>
                            </strong>
                            <PatientNationalIdBadge patient={row} />
                            <small>
                              {row.operatingDay < snapshot.day
                                ? ar
                                  ? "منتظر من يوم سابق"
                                  : "Waiting from a previous day"
                                : ar
                                  ? "بانتظار الكشف"
                                  : "Waiting for consultation"}
                            </small>
                          </div>
                          {row.priority === "urgent" && (
                            <span className="badge">
                              {ar ? "عاجل" : "Urgent"}
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <div className="reception-home-empty">
                      <Users size={28} aria-hidden="true" />
                      <p>
                        {ar
                          ? "لا يوجد مرضى في الانتظار حاليًا."
                          : "There are no patients waiting right now."}
                      </p>
                    </div>
                  )}
                  <button
                    className="reception-home-desk-link"
                    onClick={() => navigate?.("reception")}
                  >
                    {ar
                      ? "عرض قائمة الانتظار كاملة"
                      : "View the full waiting list"}
                    <Arrow size={16} aria-hidden="true" />
                  </button>
                </section>
              </div>
            </>
          )}
        </State>
      ) : (
        <div className="reception-home-panel reception-home-welcome">
          <ContactRound size={30} aria-hidden="true" />
          <h2>{ar ? "كل خطوة تبدأ من هنا" : "Start your next step here"}</h2>
          <p>
            {ar
              ? "اختر التطبيق المناسب من هذه الصفحة لمتابعة عملك في العيادة."
              : "Choose an application from this page to continue your clinic work."}
          </p>
        </div>
      )}
    </section>
  );
}
