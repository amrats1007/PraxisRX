import { displayLocale, type Lang } from "../shared/i18n";
import { receptionAppointmentDay } from "../reception/reception-model";
import { date } from "../shared/ui";

type AppointmentScheduleValue = {
  id?: string;
  bookingDay?: string;
  bookingOrder?: number;
  startAt?: string;
  slotAt?: string;
};

export function AppointmentSchedule({
  appointment,
  lang,
}: {
  appointment: AppointmentScheduleValue;
  lang: Lang;
}) {
  if (!appointment.bookingDay)
    return <>{date(appointment.startAt || appointment.slotAt, lang)}</>;
  const day = new Date(`${appointment.bookingDay}T00:00:00Z`);
  const label = Number.isNaN(day.getTime())
    ? appointment.bookingDay
    : new Intl.DateTimeFormat(displayLocale(lang), {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(day);
  return (
    <span
      dir={lang === "ar" ? "rtl" : "ltr"}
      data-booking-day={appointment.bookingDay}
    >
      <bdi>{label}</bdi>
      {Number.isInteger(appointment.bookingOrder) &&
        Number(appointment.bookingOrder) > 0 && (
          <>
            {" · "}
            {lang === "ar" ? "دور الحجز" : "Booking Position"}{" "}
            <bdi dir="ltr" data-booking-order={appointment.bookingOrder}>
              {appointment.bookingOrder}
            </bdi>
          </>
        )}
    </span>
  );
}

export function compareAppointmentSchedule(
  a: AppointmentScheduleValue,
  b: AppointmentScheduleValue,
) {
  const dayOrder = receptionAppointmentDay(a).localeCompare(
    receptionAppointmentDay(b),
  );
  if (dayOrder) return dayOrder;
  if (!!a.bookingDay !== !!b.bookingDay) return a.bookingDay ? -1 : 1;
  if (a.bookingDay) {
    const first = a.bookingOrder ?? Infinity,
      second = b.bookingOrder ?? Infinity;
    if (first !== second) return first - second;
  } else {
    const first = new Date(a.startAt || a.slotAt || "").getTime(),
      second = new Date(b.startAt || b.slotAt || "").getTime();
    if (Number.isFinite(first) && Number.isFinite(second) && first !== second)
      return first - second;
  }
  return (a.id || "").localeCompare(b.id || "");
}
