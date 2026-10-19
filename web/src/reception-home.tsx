import { useEffect, useMemo, useState } from "react";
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
import type { Row } from "./api";
import { displayLocale } from "./i18n";
import { PatientNationalIdBadge } from "./patient-national-id-badge";
import { PatientName } from "./patient-name";
import { receptionCapabilities, type ReceptionDay } from "./reception-model";
import { useReceptionDayRefresh } from "./reception-day-clock";
import { State, useApp, useResource } from "./ui";
import { workspaceNavigation, workspacePageTitle } from "./workspace-model";
import { ReceptionApplications } from "./reception-shell";
import "./reception-home.css";

export function ReceptionHome({ clinic }: { clinic: Row }) {
  const { actor, lang, t, navigate, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const minutes = new Intl.NumberFormat(displayLocale(lang), {
    style: "unit",
    unit: "minute",
    unitDisplay: "long",
  });
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const capabilities = receptionCapabilities(actor);
  const canReadDay = capabilities.queueRead || capabilities.intake;
  const applications = workspaceNavigation(actor, "work").filter(
    (item) => item.id !== "dashboard",
  );
  const primary =
    applications.find((item) => item.id === "reception") || applications[0];
  const PrimaryIcon = primary?.icon || ContactRound;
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
  const rooms = snapshot?.rooms || (snapshot?.room ? [snapshot.room] : []);
  const clock = useMemo(
    () => ({
      serverNow: Date.parse(snapshot?.serverNow || ""),
      receivedAt: performance.now(),
    }),
    [snapshot?.serverNow],
  );
  const [, tick] = useState(0);
  useEffect(() => {
    if (
      !canReadDay ||
      receptionAccessPending ||
      !Number.isFinite(clock.serverNow)
    )
      return;
    const timer = setInterval(() => tick((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, [clock, canReadDay, receptionAccessPending]);
  const currentTime = clock.serverNow + performance.now() - clock.receivedAt;
  const waitingDuration = (arrival?: string) => {
    const duration = currentTime - Date.parse(arrival || "");
    if (!Number.isFinite(duration) || duration < 0) return "—";
    const count = Math.floor(duration / 60000);
    return count ? minutes.format(count) : ar ? "الآن" : "Just now";
  };
  const visitType = (id: string) => {
    const type = (clinic.visitTypes || []).find((item: Row) => item.id === id);
    return (
      (ar ? type?.nameAr || type?.nameEn : type?.nameEn || type?.nameAr) ||
      id ||
      "—"
    );
  };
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
            {ar ? "مساحة الاستقبال" : "Reception workspace"}
          </h1>
          <p>
            {ar
              ? "كل ما تحتاجه لبدء يومك"
              : "Everything you need to start your day"}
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
      {primary && (
        <div
          className="reception-home-launch"
          data-single={applications.length === 1}
        >
          <section
            className="reception-home-feature"
            aria-labelledby="reception-home-feature-title"
          >
            <span className="reception-home-feature-icon">
              <PrimaryIcon size={30} aria-hidden="true" />
            </span>
            <div>
              <h2 id="reception-home-feature-title">
                {workspacePageTitle(primary.id, lang, t)}
              </h2>
              <p>
                {primary.id === "reception"
                  ? ar
                    ? "الحجز وتسجيل الحضور ومتابعة الزيارات"
                    : "Bookings, arrivals and visit follow-up"
                  : ar
                    ? "افتح التطبيق لمتابعة عملك في العيادة"
                    : "Open the application to continue your clinic work"}
              </p>
            </div>
            <button className="primary" onClick={() => navigate?.(primary.id)}>
              {ar ? "فتح " : "Open "}
              {workspacePageTitle(primary.id, lang, t)}
              <Arrow size={20} aria-hidden="true" />
            </button>
          </section>
          {applications.length > 1 && (
            <ReceptionApplications exclude={primary.id} />
          )}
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
                      <Icon size={25} aria-hidden="true" />
                    </span>
                    <span>{label}</span>
                    <strong>{numbers.format(snapshot.counts[key])}</strong>
                  </div>
                ))}
              </div>
              <div className="reception-home-panels">
                <section
                  className="reception-home-panel reception-home-waiting"
                  aria-labelledby="reception-home-waiting-title"
                >
                  <header>
                    <h2 id="reception-home-waiting-title">
                      {ar ? "قائمة الانتظار" : "Waiting list"}
                    </h2>
                    <Users size={22} aria-hidden="true" />
                  </header>
                  {waiting.length ? (
                    <div className="reception-home-table-scroll">
                      <table
                        aria-label={ar ? "قائمة الانتظار" : "Waiting list"}
                      >
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              className="reception-home-order-column"
                              aria-label={ar ? "الدور" : "Queue position"}
                            >
                              <span aria-hidden="true">#</span>
                            </th>
                            <th scope="col">
                              {ar ? "اسم المريض" : "Patient name"}
                            </th>
                            <th
                              scope="col"
                              className="reception-home-visit-column"
                            >
                              {ar ? "نوع الزيارة" : "Visit type"}
                            </th>
                            <th
                              scope="col"
                              className="reception-home-duration-column"
                            >
                              {ar ? "منذ" : "Waiting"}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {waiting.map((row) => (
                            <tr key={row.id}>
                              <td>
                                <span className="reception-home-queue-order">
                                  {row.queueOrder
                                    ? numbers.format(row.queueOrder)
                                    : "—"}
                                </span>
                              </td>
                              <td>
                                <strong>
                                  <PatientName>{row.patientName}</PatientName>
                                </strong>
                                <PatientNationalIdBadge patient={row} />
                                {row.priority === "urgent" && (
                                  <span className="reception-home-urgent">
                                    {ar ? "عاجل" : "Urgent"}
                                  </span>
                                )}
                                {row.operatingDay < snapshot.day && (
                                  <small>
                                    {ar
                                      ? "منتظر من يوم سابق"
                                      : "Waiting from a previous day"}
                                  </small>
                                )}
                              </td>
                              <td className="reception-home-visit-column">
                                {visitType(row.visitType)}
                              </td>
                              <td className="reception-home-duration-column">
                                {waitingDuration(row.arrivedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
                <section
                  className="reception-home-panel reception-home-room"
                  aria-labelledby="reception-home-room-title"
                >
                  <header>
                    <h2 id="reception-home-room-title">
                      {ar ? "غرفة الكشف الآن" : "Examination room now"}
                    </h2>
                    <DoorOpen size={22} aria-hidden="true" />
                  </header>
                  {rooms.length ? (
                    rooms.map((visit) => (
                      <div
                        className="reception-home-room-patient"
                        key={visit.visitId || visit.id}
                      >
                        <span className="reception-home-queue-order">
                          {visit.queueOrder
                            ? numbers.format(visit.queueOrder)
                            : "—"}
                        </span>
                        <div>
                          <h3>
                            <PatientName>{visit.patientName}</PatientName>
                          </h3>
                          <PatientNationalIdBadge patient={visit} />
                          <p>
                            {ar ? "داخل غرفة الكشف" : "In the examination room"}
                          </p>
                        </div>
                        <span className="reception-home-room-status">
                          {ar ? "الكشف جارٍ" : "In progress"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="reception-home-empty">
                      <DoorOpen size={28} aria-hidden="true" />
                      <strong>{ar ? "الغرفة متاحة" : "Room available"}</strong>
                      <p>
                        {waiting.length
                          ? ar
                            ? "يمكن تجهيز المريض التالي من قائمة الانتظار."
                            : "The next waiting patient can be prepared for their visit."
                          : ar
                            ? "لا توجد زيارة داخل الغرفة حاليًا."
                            : "There is no consultation in the room right now."}
                      </p>
                    </div>
                  )}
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
