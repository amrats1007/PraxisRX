import {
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
import { PageHeading } from "./page-heading";
import { receptionCapabilities, type ReceptionDay } from "./reception-model";
import {
  useReceptionDayRefresh,
  useReceptionToday,
} from "./reception-day-clock";
import { HomeRoomPreview, HomeWaitingPreview } from "./home-visit-previews";
import { ReceptionHomeBookings } from "./reception-home-bookings";
import { State, useApp, useResource } from "./ui";
import { workspaceNavigation } from "./workspace-model";
import { useActiveWorkspaceRole } from "./active-workspace";
import { ReceptionApplications } from "./reception-shell";
import "./reception-home.css";
import "./home-app-cards.css";

export function ReceptionHome({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending } = useApp();
  const role = useActiveWorkspaceRole();
  const ar = lang === "ar";
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const capabilities = receptionCapabilities(actor);
  const canReadDay = capabilities.queueRead || capabilities.intake;
  const applications = workspaceNavigation(actor, "work", role).filter(
    (item) => item.id !== "dashboard",
  );
  const day = useResource<ReceptionDay>(
    canReadDay && !receptionAccessPending
      ? "/staff/reception/day?status=waiting&sort=queue&limit=200"
      : null,
    "all",
  );
  useReceptionDayRefresh(day.data, day.reload);
  const calendarDay = useReceptionToday(day.data);
  // Bookings follow the clinic's open workday, like the reception desk and the
  // doctor home: it stays open past midnight until it is closed the next day.
  // The heading still shows today's calendar date.
  const bookingDay = day.data?.day || calendarDay;
  const snapshot = day.data;
  const waiting =
    snapshot?.rows.filter((row) => row.status === "waiting") || [];
  const rooms = snapshot?.rooms || (snapshot?.room ? [snapshot.room] : []);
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
            label: ar ? "حجوزات بانتظار الحضور" : "Bookings Awaiting Arrival",
            Icon: CalendarClock,
          },
        ]
      : []),
    {
      key: "waiting" as const,
      label: ar ? "منتظر" : "Patients Waiting",
      Icon: Users,
    },
    {
      key: "inRoom" as const,
      label: ar ? "بالغرفة" : "In the Examination Room",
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
        title={ar ? "مساحة الاستقبال" : "Reception Workspace"}
        description={
          ar
            ? "كل ما تحتاجه لبدء يومك"
            : "Everything you need to start your day"
        }
        actions={
          <time dateTime={calendarDay}>
            <CalendarDays size={17} aria-hidden="true" />
            {new Intl.DateTimeFormat(displayLocale(lang), {
              dateStyle: "full",
              timeZone: "Africa/Cairo",
            }).format(new Date(`${calendarDay}T12:00:00Z`))}
          </time>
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
                <HomeRoomPreview
                  rooms={rooms}
                  count={snapshot.counts.inRoom}
                  visitType={visitType}
                />
                <HomeWaitingPreview
                  rows={waiting}
                  count={snapshot.counts.waiting}
                  day={snapshot.day}
                  serverNow={snapshot.serverNow}
                  visitType={visitType}
                />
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
          <h2>{ar ? "كل خطوة تبدأ من هنا" : "Start Your Next Step Here"}</h2>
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
