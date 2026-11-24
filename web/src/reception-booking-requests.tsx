import { NumericDateInput } from "./numeric-date-input";
import { useOperationNotice } from "./operation-feedback";
import { emptyDataText } from "./i18n";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Inbox,
  Search,
  UsersRound,
} from "lucide-react";
import type { Row } from "./api";
import { State, useApp, useResource } from "./ui";
import { displayLocale } from "./i18n";
import { PatientName } from "./patient-name";
import { RegistrationDialog } from "./registration-dialog";
import { ReceptionPagination } from "./reception-pagination";
import {
  receptionCapabilities,
  type ReceptionBookingRequest,
} from "./reception-model";
import "./reception-booking-requests.css";

export function ReceptionBookingRequests({
  clinic,
  source = "doctor_followup",
}: {
  clinic: Row;
  source?: "doctor_followup" | "guardian_portal";
}) {
  const { actor, lang, receptionAccessPending } = useApp(),
    ar = lang === "ar",
    c = receptionCapabilities(actor);
  const [status, setStatus] = useState("pending"),
    [day, setDay] = useState(""),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<ReceptionBookingRequest | null>(null),
    setNotice = useOperationNotice();
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const guardian = source === "guardian_portal";
  const listPath =
    (c.booking || c.review) && !receptionAccessPending
      ? `/staff/reception/followups?status=${status}&limit=25&source=${source}${guardian ? "&includeGuardian=true" : ""}${day ? "&day=" + encodeURIComponent(day) : ""}`
      : null;
  const requests = useResource<ReceptionBookingRequest[]>(
    listPath && query
      ? `${listPath}&search=${encodeURIComponent(query)}`
      : listPath,
    "page",
    { keepPreviousDataFor: listPath ?? undefined },
  );
  const searchPending = search.trim() !== query || requests.showingPreviousData;
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const searchLabel = ar
    ? "اسم المريض، رقم المريض، الهاتف أو العنوان"
    : "Patient name, file number, phone or address";
  const calendarDate = (value: string) =>
    value
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : "—";
  const visitType = (row: ReceptionBookingRequest) => {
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
      aria-label={ar ? "طلبات حجز الزيارات" : "Visit Booking Requests"}
    >
      <div className="reception-request-filters">
        <label className="field reception-request-search">
          <span>{ar ? "البحث عن مريض" : "Find a Patient"}</span>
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
          <span>{ar ? "حالة الحجز" : "Booking Status"}</span>
          <select
            aria-label={ar ? "حالة الحجز" : "Booking Status"}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="pending">
              {ar ? "بانتظار الحجز" : "Awaiting Booking"}
            </option>
            <option value="booked">{ar ? "تم الحجز" : "Booked"}</option>
            <option value="all">{ar ? "الكل" : "All"}</option>
          </select>
        </label>
        <label className="field reception-request-date-filter">
          <span>{ar ? "تاريخ الزيارة" : "Visit Date"}</span>
          <NumericDateInput
            aria-label={ar ? "تاريخ الزيارة" : "Visit Date"}
            value={day}
            onValue={(value) => setDay(value)}
          />
        </label>
      </div>

      <State
        resource={{
          error: requests.error,
          loading: requests.loading,
          reload: requests.reload,
        }}
      >
        <div
          className="reception-followup-requests"
          aria-busy={searchPending || undefined}
        >
          {!!requests.data?.length && (
            <div className="reception-request-list-header" aria-hidden="true">
              <span>{ar ? "المريض" : "Patient"}</span>
              <span>{ar ? "المصدر" : "Source"}</span>
              <span>{ar ? "نوع الزيارة" : "Visit Type"}</span>
              <span>{ar ? "التاريخ المطلوب" : "Requested Date"}</span>
              <span>{ar ? "الإجراء" : "Action"}</span>
            </div>
          )}
          {(requests.data || []).map((row) => (
            <article
              className="reception-followup-request"
              data-source={row.source}
              key={`${row.source}:${row.id}`}
            >
              <div className="reception-request-patient">
                <h2>
                  <PatientName>{row.patientName}</PatientName>
                </h2>
              </div>
              <dl>
                <div className="reception-request-source-column">
                  <dt>{ar ? "المصدر" : "Source"}</dt>
                  <dd className="reception-request-source">
                    {row.source === "guardian_portal" ? (
                      <>
                        <UsersRound size={15} aria-hidden="true" />
                        {ar ? "بوابة ولي الأمر" : "Guardian Portal"}
                      </>
                    ) : (
                      <>{ar ? "متابعة الطبيب" : "Doctor Follow-Up"}</>
                    )}
                  </dd>
                </div>
                <div className="reception-request-visit-type">
                  <dt>{ar ? "نوع الزيارة" : "Visit Type"}</dt>
                  <dd>{visitType(row)}</dd>
                </div>
                <div className="reception-request-date">
                  <dt>
                    {row.source === "guardian_portal"
                      ? ar
                        ? "التاريخ المطلوب"
                        : "Requested Date"
                      : ar
                        ? "تاريخ المتابعة"
                        : "Follow-Up Date"}
                  </dt>
                  <dd>
                    {row.requestedDate ? (
                      <time dateTime={row.requestedDate}>
                        {calendarDate(row.requestedDate)}
                      </time>
                    ) : (
                      <span>{ar ? "غير محدد" : "Not Specified"}</span>
                    )}
                  </dd>
                </div>
              </dl>
              {row.bookingStatus === "pending" &&
                c.bookingCreate &&
                (row.source === "doctor_followup" || c.review) && (
                  <div className="reception-request-disposition">
                    <button
                      type="button"
                      className="primary"
                      disabled={receptionAccessPending || searchPending}
                      onClick={() => {
                        setNotice("");
                        setSelected(row);
                      }}
                    >
                      {ar ? "استكمال الحجز" : "Complete Booking"}
                      <Arrow size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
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
            <div className="reception-requests-empty" data-empty-state="true">
              <p data-empty-state="true">
                <Inbox size={20} aria-hidden="true" />
                {emptyDataText(
                  ar,
                  query || day
                    ? "receptionVisitRequestMatches"
                    : status === "pending"
                      ? "receptionAwaitingBookings"
                      : status === "booked"
                        ? "receptionBookedVisitRequests"
                        : "receptionVisitRequests",
                )}
              </p>
              <small>
                {guardian
                  ? ar
                    ? "ستظهر هنا طلبات الحجز المرسلة عبر بوابة ولي الأمر."
                    : "Booking requests sent through the guardian portal appear here."
                  : ar
                    ? "ستظهر هنا طلبات متابعة الطبيب المتاحة لحسابك."
                    : "Doctor follow-up requests available to your account appear here."}
              </small>
            </div>
          )}
        </div>
      </State>
      {!requests.error && (
        <ReceptionPagination
          page={requests.page}
          hasPrevious={requests.hasPrevious}
          hasMore={requests.hasMore}
          loading={searchPending || requests.loading || requests.loadingMore}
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
          {...(selected.source === "guardian_portal"
            ? { bookingRequest: selected.guardianRequest }
            : { followupRequest: selected })}
          initialMode="booking"
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setNotice(
              selected.source === "guardian_portal"
                ? ar
                  ? "تم تأكيد الحجز"
                  : "Booking confirmed"
                : ar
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
