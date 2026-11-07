import { displayLocale } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  DoorOpen,
  Stethoscope,
  Users,
} from "lucide-react";
import { field, list, type Row } from "./api";
import { DoctorApplications } from "./doctor-shell";
import { PageHeading } from "./page-heading";
import { HomeRoomPreview, HomeWaitingPreview } from "./home-visit-previews";
import { HomeBookingPreview } from "./reception-home-bookings";
import {
  useReceptionDayRefresh,
  useReceptionToday,
} from "./reception-day-clock";
import { receptionCapabilities, type ReceptionDay } from "./reception-model";
import { State, useApp, useResource } from "./ui";
import { hasPermission } from "./workspace-model";
import "./doctor-home.css";
import "./reception-home.css";
import "./home-app-cards.css";

export function DoctorHome({ clinic }: { clinic: Row }) {
  const { actor, lang } = useApp();
  const ar = lang === "ar";
  const can = (permission: string) => hasPermission(actor, permission);
  const capabilities = receptionCapabilities(actor);
  const useDay = capabilities.queueRead || capabilities.intake;
  const dashboard = useResource<Row>(
    can("patients.read") ? "/staff/dashboard?view=workday" : null,
    useDay ? "page" : "all",
  );
  const day = useResource<ReceptionDay>(
    can("patients.read") && useDay
      ? "/staff/reception/day?status=waiting&sort=queue&limit=200"
      : null,
    "all",
  );
  const data = dashboard.data || {};
  const snapshot = useDay && day.data?.counts ? day.data : undefined;
  const timing = snapshot || data;
  const clock = useMemo(
    () =>
      timing.serverNow && timing.nextDayAt
        ? {
            serverNow: String(timing.serverNow),
            nextDayAt: String(timing.nextDayAt),
          }
        : null,
    [timing.serverNow, timing.nextDayAt],
  );
  useReceptionDayRefresh(clock, () => {
    dashboard.reload();
    if (useDay) day.reload();
  });
  const calendarDay = useReceptionToday(clock);
  const bookingDay = timing.day || calendarDay;
  const counts = data.counts || data;
  const allVisits = list(data.queue);
  const queue = allVisits.filter((visit) => visit.lifecycle !== "closed");
  const waiting = (snapshot?.rows || queue).filter(
    (visit) => visit.status === "waiting",
  );
  const roomData = snapshot || data;
  const rooms: Row[] = (
    roomData.rooms || (roomData.room ? [roomData.room] : [])
  ).filter(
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
  const visitType = (id: string) => {
    const type = list(clinic.visitTypes).find((item) => item.id === id);
    return (
      (ar ? type?.nameAr || type?.nameEn : type?.nameEn || type?.nameAr) ||
      id ||
      "—"
    );
  };
  const metrics = [
    [
      "appointmentsToday",
      ar ? "إجمالي مواعيد اليوم" : "Today's appointments",
      CalendarClock,
    ],
    ["waiting", ar ? "منتظر" : "Waiting", Users],
    ["inRoom", ar ? "بالغرفة" : "Patients in the room", DoorOpen],
    ["completedToday", ar ? "تم الكشف" : "Consulted", ClipboardCheck],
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
        <State
          resource={{
            loading: dashboard.loading || (useDay && day.loading),
            error: dashboard.error || (useDay ? day.error : ""),
            reload: () => {
              dashboard.reload();
              if (useDay) day.reload();
            },
          }}
        >
          <div className="staff-home-stats">
            {metrics.map(([key, label, Icon]) => (
              <div key={key}>
                <Icon size={24} aria-hidden="true" />
                <strong>{field(counts, key, "—")}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <div className="reception-home-panels">
            <HomeRoomPreview
              rooms={rooms.map((room) => ({
                ...queue.find((visit) => visit.id === room.visitId),
                ...room,
              }))}
              count={snapshot?.counts.inRoom ?? counts.inRoom ?? rooms.length}
              visitType={visitType}
              workspace="doctor"
            />
            <HomeWaitingPreview
              rows={waiting}
              count={
                snapshot?.counts.waiting ?? counts.waiting ?? waiting.length
              }
              day={bookingDay}
              serverNow={timing.serverNow}
              visitType={visitType}
              workspace="doctor"
            />
            {capabilities.booking && (
              <HomeBookingPreview
                day={bookingDay}
                visitType={visitType}
                workspace="doctor"
              />
            )}
          </div>
        </State>
      )}
    </div>
  );
}
