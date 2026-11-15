import { type Row } from "./api";
import { useApp, useResource } from "./ui";
import { fileDate } from "./patient-file-date";
import { receptionAppointmentDay, type ReceptionDay } from "./reception-model";
import { useReceptionToday, useReceptionWorkday } from "./reception-day-clock";

export function RegistrationBookingConflict({
  patientId,
  mode,
}: {
  patientId: string;
  mode: "arrival" | "booking";
}) {
  const { lang } = useApp();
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
  const bookingDay = (bookings.data || [])
    .filter((row) => row.status !== "cancelled")
    .map(receptionAppointmentDay)
    .filter((date) => date >= today || date === workday)
    .sort()[0];
  return (
    <section
      className="notice registration-booking-notice"
      aria-label={ar ? "الحجز القائم للمريض" : "Existing patient booking"}
    >
      <h3>
        {ar
          ? "يوجد حجز قائم للمريض بتاريخ "
          : "This patient has an existing booking on "}
        <bdi dir="ltr">{bookingDay ? fileDate(bookingDay, lang) : "—"}</bdi>.
      </h3>
      <p>
        {ar
          ? "راجع الحجز القائم من قائمة الحجوزات أولاً وعدّله أو ألغِه أو قم بتسجيل الحضور منه بدلاً من إنشاء زيارة مستقلة."
          : "Review the existing booking in the booking list first, then edit it, cancel it or record attendance from it instead of creating a separate visit."}
      </p>
    </section>
  );
}
