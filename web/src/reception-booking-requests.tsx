import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Folder,
  Search,
  Stethoscope,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { displayLocale } from "./i18n";
import { PatientName } from "./patient-name";
import { RegistrationDialog } from "./registration-dialog";
import { ReceptionPagination } from "./reception-pagination";
import {
  receptionCapabilities,
  type FollowupBookingRequest,
} from "./reception-model";
import "./reception-booking-requests.css";

export function ReceptionBookingRequests({ clinic }: { clinic: Row }) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [status, setStatus] = useState("pending"),
    [day, setDay] = useState(""),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<FollowupBookingRequest | null>(null),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const requests = useResource<FollowupBookingRequest[]>(
    (c.booking || c.review) && !receptionAccessPending
      ? `/staff/reception/followups?status=${status}&limit=25${day ? "&day=" + encodeURIComponent(day) : ""}${query ? "&search=" + encodeURIComponent(query) : ""}`
      : null,
    "page",
  );
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const searchLabel = ar
    ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
    : "Patient name, patient number, phone or address";
  const calendarDate = (value: string) =>
    value
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const visitType = (row: FollowupBookingRequest) => {
    const current = (clinic.visitTypes || []).find(
      (type: Row) => type.id === row.visitType,
    );
    return (
      (ar
        ? row.visitTypeNameAr || current?.nameAr
        : row.visitTypeNameEn || current?.nameEn) || row.visitType
    );
  };
  return (
    <section
      className="reception-booking-requests"
      aria-label={ar ? "طلبات حجز الزيارات" : "Visit booking requests"}
    >
      <p className="reception-page-description">
        {ar
          ? "راجع متابعات الطبيب واستكمل حجز الزيارات المطلوبة للمرضى."
          : "Review doctor follow-ups and complete the requested visit bookings."}
      </p>
      <div className="reception-request-filters">
        <label className="field reception-request-search">
          <span>{searchLabel}</span>
          <span className="reception-request-search-input">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
        </label>
        <label className="field">
          <span>{ar ? "حالة الحجز" : "Booking status"}</span>
          <select
            aria-label={ar ? "حالة الحجز" : "Booking status"}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="pending">
              {ar ? "بانتظار الحجز" : "Awaiting booking"}
            </option>
            <option value="booked">{ar ? "تم الحجز" : "Booked"}</option>
            <option value="all">{ar ? "الكل" : "All"}</option>
          </select>
        </label>
        <label className="field">
          <span>{ar ? "تاريخ المتابعة" : "Follow-up date"}</span>
          <input
            type="date"
            lang="en"
            aria-label={ar ? "تاريخ المتابعة" : "Follow-up date"}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
      </div>
      {notice && (
        <p role="status" className="reception-request-notice">
          {notice}
        </p>
      )}
      <State
        resource={{
          error: requests.error,
          loading: requests.loading,
          reload: requests.reload,
        }}
      >
        <div className="reception-followup-requests">
          {(requests.data || []).map((row) => (
            <article className="reception-followup-request" key={row.id}>
              <div className="reception-request-patient">
                <h2>
                  <PatientName>{row.patientName}</PatientName>
                </h2>
                <div>
                  <span className="reception-request-source">
                    <Stethoscope size={14} aria-hidden="true" />
                    {ar ? "متابعة الطبيب" : "Doctor follow-up"}
                  </span>
                  {row.patientNumber && (
                    <span
                      className="patient-search-result-detail"
                      data-field="file"
                      title={`${ar ? "رقم الملف" : "File number"}: ${row.patientNumber}`}
                    >
                      <Folder size={13} aria-hidden="true" />
                      <bdi dir="ltr">{row.patientNumber}</bdi>
                    </span>
                  )}
                </div>
              </div>
              <dl>
                <div>
                  <dt>{ar ? "نوع الزيارة" : "Visit type"}</dt>
                  <dd>{visitType(row)}</dd>
                </div>
                <div>
                  <dt>{ar ? "تاريخ المتابعة" : "Follow-up date"}</dt>
                  <dd>
                    <CalendarDays size={15} aria-hidden="true" />
                    <time dateTime={row.requestedDate}>
                      {calendarDate(row.requestedDate)}
                    </time>
                  </dd>
                </div>
              </dl>
              <div className="reception-request-disposition">
                <span
                  className="reception-request-status"
                  data-status={row.bookingStatus}
                >
                  {row.bookingStatus === "booked" ? (
                    <CheckCircle2 size={15} aria-hidden="true" />
                  ) : (
                    <Clock3 size={15} aria-hidden="true" />
                  )}
                  {row.bookingStatus === "booked"
                    ? ar
                      ? "تم الحجز"
                      : "Booked"
                    : ar
                      ? "بانتظار الحجز"
                      : "Awaiting booking"}
                </span>
                {row.bookingStatus === "pending" && c.bookingCreate && (
                  <button
                    type="button"
                    className="primary"
                    disabled={receptionAccessPending}
                    onClick={() => {
                      setNotice("");
                      setSelected(row);
                    }}
                  >
                    {ar ? "استكمال الحجز" : "Complete booking"}
                    <Arrow size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              {row.bookingStatus === "booked" && (
                <p className="reception-request-booking">
                  <CalendarDays size={15} aria-hidden="true" />
                  {ar ? "الحجز: " : "Booking: "}
                  {calendarDate(row.bookingDay || row.appointmentStartAt)}
                  {row.bookingOrder != null && (
                    <>
                      {" "}
                      · {ar ? "الدور " : "Position "}
                      {row.bookingOrder}
                    </>
                  )}
                </p>
              )}
              {row.followupChanged && (
                <p className="reception-request-changed">
                  {ar
                    ? "عدّل الطبيب موعد المتابعة أو نوع الزيارة بعد الحجز؛ راجع الحجز المرتبط."
                    : "The doctor changed the follow-up date or visit type after booking; review the linked appointment."}
                </p>
              )}
            </article>
          ))}
          {requests.data?.length === 0 && (
            <div className="reception-requests-empty">
              <ClipboardList size={30} aria-hidden="true" />
              <p>
                {ar
                  ? "لا توجد طلبات حجز تطابق البحث."
                  : "No booking requests match your search."}
              </p>
            </div>
          )}
        </div>
      </State>
      {!requests.error && (
        <ReceptionPagination
          page={requests.page}
          hasPrevious={requests.hasPrevious}
          hasMore={requests.hasMore}
          loading={requests.loading || requests.loadingMore}
          onPrevious={requests.previousPage}
          onNext={requests.loadMore}
        />
      )}
      {selected && !receptionAccessPending && c.bookingCreate && (
        <RegistrationDialog
          clinic={clinic}
          patient={{
            id: selected.patientId,
            name: selected.patientName,
            patientNumber: selected.patientNumber,
          }}
          followupRequest={selected}
          initialMode="booking"
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setNotice(
              ar
                ? "تم حجز الزيارة وربطها بمتابعة الطبيب."
                : "Visit booked and linked to the doctor's follow-up.",
            );
            requests.reload();
          }}
        />
      )}
    </section>
  );
}
