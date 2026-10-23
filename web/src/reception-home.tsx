import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ContactRound,
  DoorOpen,
  House,
  Users,
} from "lucide-react";
import type { Row } from "./api";
import { displayLocale } from "./i18n";
import { RoomPatientBadges } from "./room-patient-badges";
import { PatientName } from "./patient-name";
import { PageHeading } from "./page-heading";
import {
  receptionAge,
  receptionCapabilities,
  type ReceptionDay,
} from "./reception-model";
import {
  useReceptionDayRefresh,
  useReceptionToday,
} from "./reception-day-clock";
import { ReceptionHomeBookings } from "./reception-home-bookings";
import { State, useApp, useResource } from "./ui";
import { workspaceNavigation } from "./workspace-model";
import { ReceptionApplications } from "./reception-shell";
import "./reception-home.css";
import "./home-app-cards.css";

export function ReceptionHome({ clinic }: { clinic: Row }) {
  const { actor, lang, navigate, receptionAccessPending } = useApp();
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
  const day = useResource<ReceptionDay>(
    canReadDay && !receptionAccessPending
      ? "/staff/reception/day?status=waiting&sort=queue&limit=4"
      : null,
    "page",
  );
  useReceptionDayRefresh(day.data, day.reload);
  const bookingDay = useReceptionToday(day.data);
  const snapshot = day.data;
  const waiting =
    snapshot?.rows.filter((row) => row.status === "waiting").slice(0, 4) || [];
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
            label: ar ? "حجز" : "Bookings awaiting arrival",
            Icon: CalendarClock,
          },
        ]
      : []),
    {
      key: "waiting" as const,
      label: ar ? "منتظر" : "Patients waiting",
      Icon: Users,
    },
    {
      key: "inRoom" as const,
      label: ar ? "بالغرفة" : "In the examination room",
      Icon: DoorOpen,
    },
    {
      key: "postConsultation" as const,
      label: ar ? "تم الكشف" : "Consulted",
      Icon: ClipboardCheck,
    },
  ];
  return (
    <section className="reception-home" aria-labelledby="reception-home-title">
      <PageHeading
        id="reception-home-title"
        className="reception-home-intro"
        Icon={House}
        title={ar ? "مساحة الاستقبال" : "Reception workspace"}
        description={
          ar
            ? "كل ما تحتاجه لبدء يومك"
            : "Everything you need to start your day"
        }
        actions={
          snapshot?.day && (
            <time dateTime={snapshot.day}>
              <CalendarDays size={17} aria-hidden="true" />
              {new Intl.DateTimeFormat(displayLocale(lang), {
                dateStyle: "full",
                timeZone: "Africa/Cairo",
              }).format(new Date(`${snapshot.day}T12:00:00Z`))}
            </time>
          )
        }
      />
      {applications.length > 0 && (
        <div className="reception-home-launch home-app-launch">
          <ReceptionApplications />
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
                  className="reception-home-panel reception-home-room"
                  aria-labelledby="reception-home-room-title"
                >
                  <header>
                    <h2 id="reception-home-room-title">
                      {ar ? "غرفة الكشف الآن" : "Examination room now"}
                      <span className="reception-home-panel-count">
                        {numbers.format(snapshot.counts.inRoom)}
                      </span>
                    </h2>
                    <DoorOpen size={22} aria-hidden="true" />
                  </header>
                  {rooms.length ? (
                    rooms.map((visit) => (
                      <div
                        className="reception-home-room-patient"
                        key={visit.visitId || visit.id}
                        data-visit-id={visit.visitId || visit.id}
                        data-priority={visit.priority}
                      >
                        <div>
                          <h3>
                            <PatientName>{visit.patientName}</PatientName>
                          </h3>
                          <div className="reception-home-room-badges">
                            <RoomPatientBadges
                              visit={visit}
                              lang={lang}
                              detailsOnly
                            />
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="reception-home-empty">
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
                <section
                  className="reception-home-panel reception-home-waiting"
                  aria-labelledby="reception-home-waiting-title"
                >
                  <header>
                    <h2 id="reception-home-waiting-title">
                      {ar ? "قائمة الانتظار" : "Waiting list"}
                      <span className="reception-home-panel-count">
                        {numbers.format(snapshot.counts.waiting)}
                      </span>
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
                              className="reception-home-age-column"
                            >
                              {ar ? "السن" : "Age"}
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
                            <tr key={row.id} data-priority={row.priority}>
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
                              </td>
                              <td className="reception-home-age-column">
                                {(row.dobEstimated ? "≈ " : "") +
                                  receptionAge(row.dob, snapshot.day, lang)}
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
                {capabilities.booking && (
                  <ReceptionHomeBookings
                    day={bookingDay}
                    visitType={visitType}
                  />
                )}
              </div>
            </>
          )}
        </State>
      ) : capabilities.booking ? (
        <div className="reception-home-panels">
          <ReceptionHomeBookings day={bookingDay} visitType={visitType} />
        </div>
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
