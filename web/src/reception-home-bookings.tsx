import { useState } from "react";
import { emptyDataText, westernDigits } from "./i18n";
import { ArrowLeft, ArrowRight, CalendarClock } from "lucide-react";
import type { Row } from "./api";
import { displayLocale } from "./i18n";
import { PatientName } from "./patient-name";
import { receptionAge } from "./reception-model";
import { State, useApp, useResource } from "./ui";
import { ReceptionPagination } from "./reception-pagination";
import { useListPage } from "./list-page";
import { NumericDateInput } from "./numeric-date-input";

export function HomeBookingPreview({
  day,
  visitType,
  workspace = "reception",
}: {
  day: string;
  visitType: (id: string) => string;
  workspace?: "reception" | "doctor";
}) {
  const { lang, navigate, receptionAccessPending } = useApp();
  const ar = lang === "ar";
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const numbers = new Intl.NumberFormat(displayLocale(lang));
  const titleId = `${workspace}-home-bookings-title`;
  // The doctor can browse another day's bookings. A picked day lasts until the
  // operating day changes; the untouched list keeps following today.
  const [picked, setPicked] = useState<{ base: string; value: string } | null>(
    null,
  );
  const listDay =
    workspace === "doctor" && picked?.base === day && picked.value
      ? picked.value
      : day;
  const bookings = useResource<Row[]>(
    !receptionAccessPending
      ? `/staff/appointments?day=${listDay}&status=scheduled&sort=queue&limit=200`
      : null,
    "all",
  );
  const counts = useResource<{ scheduled: number }>(
    !receptionAccessPending
      ? `/staff/appointments?day=${listDay}&countsOnly=true`
      : null,
  );
  const pagination = useListPage(bookings.data || [], listDay);
  const rows = pagination.rows;
  return (
    <section
      className={`reception-home-panel reception-home-bookings${workspace === "doctor" ? " doctor-home-bookings" : ""}`}
      aria-labelledby={titleId}
    >
      <header>
        <h2 id={titleId}>
          {ar ? "قائمة الحجز" : "Booking List"}
          {counts.data && !counts.error && (
            <span className="reception-home-panel-count">
              {numbers.format(counts.data.scheduled)}
            </span>
          )}
        </h2>
        {workspace === "doctor" && (
          <NumericDateInput
            className="reception-list-date reception-home-booking-date"
            aria-label={ar ? "تاريخ الحجز" : "Booking Date"}
            value={listDay}
            onValue={(value) => setPicked({ base: day, value })}
          />
        )}
        <CalendarClock size={22} aria-hidden="true" />
      </header>
      <State
        resource={{
          error: bookings.error || counts.error,
          loading: bookings.loading || counts.loading,
          reload: () => {
            bookings.reload();
            counts.reload();
          },
        }}
      >
        {bookings.data &&
          (rows.length ? (
            <div className="reception-home-table-scroll">
              <table aria-label={ar ? "قائمة الحجز" : "Booking List"}>
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="reception-home-order-column"
                      aria-label={ar ? "ترتيب الحجز" : "Booking Order"}
                    >
                      <span aria-hidden="true">#</span>
                    </th>
                    <th scope="col">{ar ? "اسم المريض" : "Patient Name"}</th>
                    <th scope="col" className="reception-home-age-column">
                      {ar ? "السن" : "Age"}
                    </th>
                    <th scope="col" className="reception-home-visit-column">
                      {ar ? "نوع الزيارة" : "Visit Type"}
                    </th>
                    <th scope="col" className="reception-home-phone-column">
                      {ar ? "الهاتف" : "Phone"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} data-priority={row.priority}>
                      <td>
                        <span className="reception-home-queue-order">
                          {row.bookingOrder
                            ? numbers.format(row.bookingOrder)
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
                          receptionAge(row.dob, day, lang)}
                      </td>
                      <td className="reception-home-visit-column">
                        {visitType(row.visitType)}
                      </td>
                      <td className="reception-home-phone-column">
                        {row.phone?.trim() ? (
                          <bdi dir="ltr">{westernDigits(row.phone).trim()}</bdi>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="reception-home-empty" data-empty-state="true">
              <p data-empty-state="true">
                {emptyDataText(ar, "receptionScheduledBookings")}
              </p>
            </div>
          ))}
        {pagination.paginated && <ReceptionPagination {...pagination} />}
      </State>
      {workspace === "reception" && (
        <button
          className="reception-home-desk-link"
          onClick={() => navigate?.("reception")}
        >
          {ar ? "عرض قائمة الحجز كاملة" : "View the Full Booking List"}
          <Arrow size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

export { HomeBookingPreview as ReceptionHomeBookings };
