import { useEffect, useRef } from "react";
import { type Row } from "../shared/api";
import { useApp, useResource } from "../shared/ui";
import { fileDate } from "../patients/patient-file-date";
import { receptionAppointmentDay, type ReceptionDay } from "../reception/reception-model";
import { useReceptionToday, useReceptionWorkday } from "../reception/reception-day-clock";

/**
 * Announces, as a toast, the patient's reservation that blocked this save.
 * A same-day rejection names the booking on the chosen day; any other names
 * the earliest booking that is still pending, as the server counts them.
 * A reservation the patient already attended is a registered visit in the
 * waiting list, not a pending booking, so it is named as such; once that
 * visit is closed it has left the waiting list but still holds its day.
 */
export function RegistrationBookingConflict({
  patientId,
  mode,
  code,
  day,
}: {
  patientId: string;
  mode: "arrival" | "booking";
  code: string;
  day?: string;
}) {
  const { lang, notify } = useApp();
  const ar = lang === "ar";
  const bookings = useResource<Row[]>(
    "/staff/appointments?patientId=" + encodeURIComponent(patientId),
    "all",
  );
  const clock = useResource<ReceptionDay>(
    mode === "arrival" ? "/staff/reception/day" : null,
  );
  const today = useReceptionToday(clock.data);
  const workday = useReceptionWorkday(clock.data);
  const announced = useRef(false);
  const ready = !!bookings.data && (mode !== "arrival" || !!clock.data);
  useEffect(() => {
    if (!ready || announced.current) return;
    announced.current = true;
    const kept = (bookings.data || [])
      .filter((row) => row.status !== "cancelled")
      .map((row) => ({ row, day: receptionAppointmentDay(row) }))
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const requestedDay = mode === "arrival" ? workday || today : day;
    const existing =
      (code === "patient_booking_same_day" && requestedDay
        ? kept.find((booking) => booking.day === requestedDay)
        : undefined) ||
      kept.find(
        ({ row, day }) =>
          (day >= today || day === workday) && !row.visitClosed,
      ) ||
      kept.find(({ day }) => day >= today || day === workday);
    const date = existing ? fileDate(existing.day, lang) : "—";
    const closed = !!existing?.row.visitClosed;
    const registered = !!existing?.row.arrivedAt;
    notify(
      closed
        ? ar
          ? `للمريض زيارة بتاريخ ${date} أُغلقت ولم تعد في قائمة الانتظار، ولا يُسمح بحجز آخر للمريض في نفس اليوم. اختر تاريخاً آخر.`
          : `This patient already had a visit on ${date}. It is closed and no longer in the waiting list, and another booking on the same day is not allowed. Choose another date.`
        : registered
          ? ar
            ? `للمريض زيارة مسجلة في قائمة الانتظار بتاريخ ${date}. راجع الزيارة من قائمة الانتظار بدلاً من إنشاء زيارة جديدة.`
            : `This patient has a visit registered in the waiting list on ${date}. Review it in the waiting list instead of creating a new visit.`
          : ar
            ? `يوجد حجز قائم للمريض بتاريخ ${date}. راجع الحجز القائم من قائمة الحجوزات أولاً وعدّله أو ألغِه أو قم بتسجيل الحضور منه بدلاً من إنشاء زيارة مستقلة.`
            : `This patient has an existing booking on ${date}. Review the existing booking in the booking list first, then edit it, cancel it or record attendance from it instead of creating a separate visit.`,
      true,
    );
  }, [ready, bookings.data, today, workday, lang, ar, notify, code, day, mode]);
  return null;
}
