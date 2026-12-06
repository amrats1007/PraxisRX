import { useState } from "react";
import { displayLocale, emptyDataText } from "../shared/i18n";
import { ArrowLeft, ArrowRight, CalendarClock } from "lucide-react";
import type { Row } from "../shared/api";
import { receptionAge } from "./reception-model";
import { State, useApp, useResource } from "../shared/ui";
import { ReceptionPagination } from "./reception-pagination";
import { useListPage } from "../shared/list-page";
import { NumericDateInput } from "../shared/numeric-date-input";
import { useDeviceClass } from "../shared/device-class";
import { HomeVisitRowCells } from "../workspaces/home-visit-row-cells";
import { homeVisitTypeName } from "../workspaces/home-visit-previews";

export function HomeBookingPreview({
  day,
  visitType,
  workspace = "reception",
  deskTarget = workspace === "reception" ? "reception" : undefined,
}: {
  day: string;
  visitType: (id: string) => string;
  workspace?: "reception" | "doctor";
  deskTarget?: string;
}) {
  const { lang, navigate, receptionAccessPending } = useApp();
  const phone = useDeviceClass() === "phone";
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
          errorCode: bookings.error ? bookings.errorCode : counts.errorCode,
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
              <table
                data-touch-table="keep"
                aria-label={ar ? "قائمة الحجز" : "Booking List"}
              >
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
                    <th
                      scope="col"
                      className="reception-home-booking-time-column"
                    >
                      {ar ? "وقت الحجز" : "Booking Time"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} data-priority={row.priority}>
                      <HomeVisitRowCells
                        lang={lang}
                        phone={phone}
                        name={row.patientName}
                        order={
                          row.bookingOrder
                            ? numbers.format(row.bookingOrder)
                            : "—"
                        }
                        orderLabel={ar ? "ترتيب الحجز" : "Booking Order"}
                        age={receptionAge(row.dob, day, lang, phone)}
                        visitType={homeVisitTypeName(row, visitType, ar)}
                        detail={{
                          kind: "booking-time",
                          createdAt: row.createdAt,
                        }}
                      />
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
      {deskTarget && (
        <button
          className="reception-home-desk-link"
          onClick={() => navigate?.(deskTarget)}
        >
          {ar ? "عرض قائمة الحجز كاملة" : "View the Full Booking List"}
          <Arrow size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

export { HomeBookingPreview as ReceptionHomeBookings };
